import {
  digestText,
  validateStructure,
  standardMapping,
  type Draft,
  type Mapping,
} from "./configuration";
import { manifest as demoManifest } from "../providers/DemoDataProvider";
import { pathKm } from "../emissions/DemoEmissionProvider";
export type Row = Record<string, unknown>;
/** RFC4180 quoted fields, escaped quotes, CRLF, BOM and embedded newlines. */
export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (!quoted && field.length) throw Error("CSV 引号位置无效");
      else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw Error("CSV 引号未闭合");
  row.push(field);
  if (row.some(Boolean)) rows.push(row);
  const header = rows.shift();
  if (
    !header?.length ||
    header.some((h) => !h.trim()) ||
    new Set(header).size !== header.length
  )
    throw Error("CSV 缺少表头或字段重复");
  return rows.map((r, i) => {
    if (r.length !== header.length) throw Error(`CSV 第${i + 2}行列数不一致`);
    return Object.fromEntries(header.map((h, j) => [h, r[j]]));
  });
}
export function parseTabular(text: string, filename: string): Row[] {
  if (filename.toLowerCase().endsWith(".csv")) return parseCsv(text);
  const json = JSON.parse(text);
  if (
    json?.crs &&
    json.format !== "wuhan-flow-local-observations-v1" &&
    !/^(EPSG:4326|WGS84|urn:ogc:def:crs:OGC:1.3:CRS84)$/i.test(
      json.crs.properties?.name ?? json.crs,
    )
  )
    throw Error("坐标系与 WGS84 不一致。");
  if (json?.type === "FeatureCollection") {
    if (
      !Array.isArray(json.features) ||
      json.features.some(
        (f: { geometry?: { type: string } }) =>
          f.geometry?.type !== "LineString",
      )
    )
      throw Error(
        "轨迹 GeoJSON 仅接收带逐点时刻的 LineString；道路/区域请使用配套配置入口",
      );
    return json.features.map(
      (f: { properties: Row; geometry: { coordinates: number[][] } }) => ({
        ...f.properties,
        path: f.geometry.coordinates,
      }),
    );
  }
  const rows = Array.isArray(json) ? json : json?.records;
  if (
    !Array.isArray(rows) ||
    rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))
  )
    throw Error("JSON 需为对象数组或 records 数组");
  return rows;
}
export function suggestMapping(rows: Row[]): Mapping {
  const fields = Object.keys(rows[0] || {}),
    result = { ...standardMapping };
  const candidates: Record<string, string[]> = {
    vehicle_token: [
      "vehicle_token",
      "vehicleId",
      "vehicle_id",
      "车辆编号",
      "车辆标识",
    ],
    start: ["start", "start_time", "起点时间"],
    end: ["end", "end_time", "终点时间"],
    path: ["path", "geometry", "路线"],
    timestamps: ["timestamps", "times", "逐点时刻"],
    energy: ["energy", "energyType", "能源类型"],
    vehicle_class: ["vehicle_class", "vehicleClass", "车辆类别"],
    operation: ["operation", "mode", "运行模式"],
  };
  for (const key of Object.keys(result) as (keyof Mapping)[])
    result[key] = fields.find((f) => candidates[key].includes(f)) || "";
  return result;
}
/** Reject implicit device timezones and Date.parse's calendar rollovers. */
export function parseInstant(value: unknown) {
  const match =
    typeof value === "string" &&
    /^(\d{4}-\d\d-\d\d)[T ]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.exec(
      value,
    );
  if (!match) throw Error("时间需含有效日期和明确时区，例如 +08:00 或 Z。");
  const date = new Date(match[1]);
  const ms = Date.parse(match[0].replace(" ", "T"));
  if (
    !Number.isFinite(ms) ||
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== match[1]
  )
    throw Error("日期或时区无效。");
  return ms;
}

export interface TabularOptions {
  origin: string;
  timeUnit:
    | "seconds"
    | "milliseconds"
    | "epoch_seconds"
    | "epoch_milliseconds"
    | "formatted";
  speedUnit: "kmh" | "mps";
  crsConfirmed: boolean;
}
export async function validateTabular(
  text: string,
  rows: Row[],
  mapping: Mapping,
  options: TabularOptions,
  signal: AbortSignal,
) {
  if (!rows.length) throw Error("文件没有记录");
  if (
    rows.some(
      (r) => r.crs !== undefined && !/^(EPSG:4326|WGS84)$/i.test(String(r.crs)),
    )
  )
    throw Error("坐标系与 WGS84 不一致");
  if (!options.crsConfirmed) throw Error("请确认 WGS84 与经度、纬度顺序");
  const originMs = parseInstant(options.origin + "+08:00");
  if (!Number.isFinite(originMs)) throw Error("时间基准无效");
  const time = (value: unknown) => {
    if (options.timeUnit === "formatted") {
      return (parseInstant(value) - originMs) / 1000;
    }
    const n = Number(value);
    if (
      !Number.isFinite(n) ||
      (typeof value === "string" ? !value.trim() : typeof value !== "number") ||
      value === null ||
      value === undefined
    )
      throw Error("时间字段缺失或无效");
    return options.timeUnit === "milliseconds"
      ? n / 1000
      : options.timeUnit === "epoch_seconds"
        ? n - originMs / 1000
        : options.timeUnit === "epoch_milliseconds"
          ? (n - originMs) / 1000
          : n;
  };
  const array = (value: unknown) =>
    typeof value === "string" ? JSON.parse(value) : value;
  const segments: Row[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i % 500 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    }
    const r = rows[i],
      start = time(r[mapping.start]),
      end = time(r[mapping.end]),
      path = array(r[mapping.path]),
      rawTimes = array(r[mapping.timestamps]);
    if (!Array.isArray(rawTimes)) throw Error(`记录${i + 1}缺少逐点时刻数组`);
    const timestamps = rawTimes.map(time),
      speed =
        r.speed === undefined ||
        r.speed === null ||
        (typeof r.speed === "string" && !r.speed.trim())
          ? (pathKm(path) * 3600) / (end - start)
          : Number(r.speed) * (options.speedUnit === "mps" ? 3.6 : 1);
    if (!Number.isFinite(speed) || speed < 0 || speed > 150)
      throw Error(`记录${i + 1}速度超出货运演示范围，请确认单位`);
    segments.push({
      render_id: `import-${i}`,
      vehicle_token: r[mapping.vehicle_token],
      start,
      end,
      path,
      timestamps,
      energy: r[mapping.energy],
      vehicle_class: r[mapping.vehicle_class],
      operation: r[mapping.operation],
      edge_id: typeof r.edge_id === "string" ? r.edge_id : "unmatched",
      speed,
      event_time: r.event_time === undefined ? start : time(r.event_time),
    });
  }
  const normalized = {
    format: "wuhan-flow-trajectories",
    version: 1,
    crs: "EPSG:4326",
    coordinate_order: "longitude,latitude",
    manifest: {
      ...demoManifest,
      dataset_id: "demo_import_" + (await digestText(text)).slice(0, 12),
      name: "登记合成文件 · 本机会话",
      data_version: "import-v1",
      time_origin_ms: originMs,
      timezone: "Asia/Shanghai",
    },
    segments,
  };
  const draft: Draft = {
    revision: 1,
    text: JSON.stringify(normalized),
    filename: "normalized.json",
    mapping: standardMapping,
    report: null,
    regions: null,
    regionVersion: "research-20260922",
    attributes: null,
    attributeVersion: "embedded",
  };
  const report = await validateStructure(draft, signal);
  report.digest = await digestText(text);
  const byVehicle = new Map<string, typeof report.segments>();
  for (const s of report.segments) {
    const list = byVehicle.get(s.vehicle_token) || [];
    list.push(s);
    byVehicle.set(s.vehicle_token, list);
  }
  for (const list of byVehicle.values()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i];
      if (b.start < a.end)
        report.issues.push({
          severity: "error",
          path: "time_order",
          message: "同一车辆存在重叠或倒序行程",
        });
      const gap = pathKm([a.path.at(-1)!, b.path[0]]),
        seconds = b.start - a.end;
      if (gap > 0.05 && (seconds <= 0 || (gap / seconds) * 3600 > 150))
        report.issues.push({
          severity: "error",
          path: "trajectory_jump",
          message: "车辆记录之间存在异常跳点",
        });
    }
  }
  report.issues.push({
    severity: "warning",
    path: "matching",
    message:
      "本机不执行真实 GPS 自动贴路；只有登记合成文件可启用。缺失类别保持 unknown。",
  });
  return { draft: { ...draft, report }, report };
}
