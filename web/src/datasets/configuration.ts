import { vehicleClasses, operations } from "../filters/dictionaries";
import type { DemoSchedule } from "../demo/DemoOdSchedule";
import type {
  DatasetManifest,
  TripSegment,
  RegionFeature,
  Energy,
  VehicleClass,
  Operation,
  QueryFilter,
  QuerySnapshot,
  DataProvider,
} from "../contracts";
import type { Geometry, FeatureCollection } from "geojson";
import { manifest as defaultManifest } from "../providers/DemoDataProvider";
import { aggregate, calculateStats, matches } from "../traffic/engine";
import {
  assignRegions,
  coordinates,
  coverageLabel,
} from "../map/geography";
import catalog from "./trusted-assets.json";
import { regionActivity } from '../analytics/regionActivity';
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
export const fieldNames = [
  "vehicle_token",
  "start",
  "end",
  "path",
  "timestamps",
  "energy",
  "vehicle_class",
  "operation",
] as const;
export type Mapping = Record<(typeof fieldNames)[number], string>;
export const standardMapping = Object.fromEntries(
  fieldNames.map((k) => [k, k]),
) as Mapping;
export interface Issue {
  severity: "error" | "warning" | "info";
  path: string;
  message: string;
}
export interface Report {
  revision: number;
  issues: Issue[];
  valid: number;
  invalid: number;
  vehicles: number;
  energyCoverage: number;
  classCoverage: number;
  coverage: { start: number; end: number } | null;
  segments: TripSegment[];
  manifest: DatasetManifest | null;
  digest: string;
}
export interface Configuration {
  activityMeta?: import('../simulation/activityProtocol').ActivityMeta;
  /** A playable window does not certify complete-day business statistics. */
  activityIndexReady?: boolean;
  activityIndexError?: string;
  validationStatus?: 'passed';
  validationReport?: Pick<Report,'issues'|'valid'|'invalid'|'vehicles'|'energyCoverage'|'classCoverage'|'coverage'>;
  fieldMapping?: Mapping | import("./pointRows").PointMapping;
  sourceFile?: { name:string; bytes:number; digest:string };
  processingOptions?: Record<string,string|number|boolean>;
  scenarioRunId?: string;
  schemaVersion?: string;
  mappingVersion?: string;
  processingVersion?: string;
  sourceType?: string;
  localObservations?: import('./localObservations').LocalData;
  dailyPair?: import('../simulation/daily').DailyPair;
  odSchedule?: DemoSchedule;
  id: string;
  name: string;
  savedAt: string;
  digest: string;
  manifest: DatasetManifest;
  segments: TripSegment[];
  regions: RegionFeature[];
  regionVersion: string;
  attributeVersion: string;
  sessionOnly: boolean;
  warnings: string[];
}
export interface Draft {
  revision: number;
  text: string;
  filename: string;
  mapping: Mapping;
  report: Report | null;
  regions: RegionFeature[] | null;
  regionVersion: string;
  attributes: AttributeRow[] | null;
  attributeVersion: string;
}
export interface AttributeRow {
  vehicle_token: string;
  energy?: Energy | null;
  vehicle_class?: VehicleClass | null;
}
export const energies: Energy[] = ["electric", "fuel", "unknown"];
export const classes = vehicleClasses;
export { operations };
const object = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : {};
export const trustedAssets = catalog;
export async function digestText(text: string) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  ]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
export async function recognize(text: string, kind = "trajectory") {
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES)
    throw Error("文件超过 32 MiB 限制");
  const digest = await digestText(text);
  const asset = catalog.find((a) => a.digest === digest && a.kind === kind);
  if (!asset)
    throw Error(
      "未登记的演示资产：仅接受本页下载的样例。未知来源需要受信后端审核，文件自报标签无效。",
    );
  return { digest, asset };
}
// The structural validator grants no trust. Only this entry verifies the maintained catalogue.
export async function validateDraft(
  draft: Draft,
  signal?: AbortSignal,
): Promise<Report> {
  try {
    const { digest } = await recognize(draft.text);
    const report = await validateStructure(draft, signal);
    report.digest = digest;
    return report;
  } catch (e) {
    if (signal?.aborted) throw e;
    return {
      revision: draft.revision,
      issues: [
        {
          severity: "error",
          path: "file",
          message: e instanceof Error ? e.message : "文件无法读取",
        },
      ],
      valid: 0,
      invalid: 0,
      vehicles: 0,
      energyCoverage: 0,
      classCoverage: 0,
      coverage: null,
      segments: [],
      manifest: null,
      digest: "",
    };
  }
}
export async function validateStructure(
  draft: Draft,
  signal?: AbortSignal,
): Promise<Report> {
  const report: Report = {
    revision: draft.revision,
    issues: [],
    valid: 0,
    invalid: 0,
    vehicles: 0,
    energyCoverage: 0,
    classCoverage: 0,
    coverage: null,
    segments: [],
    manifest: null,
    digest: "",
  };
  const issue = (severity: Issue["severity"], path: string, message: string) =>
    report.issues.push({ severity, path, message });
  try {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const json = object(parseJson(draft.text)),
      m = object(json.manifest);
    if (
      ["dataset_id", "name", "data_version"].some(
        (k) => typeof m[k] !== "string" || !m[k],
      )
    )
      issue("error", "manifest", "缺少数据集名称、标识或版本");
    if (draft.text.length > MAX_FILE_BYTES)
      issue("error", "file", "文件超过体积限制");
    if (json.format !== "wuhan-flow-trajectories" || json.version !== 1)
      issue("error", "format/version", "仅支持标准轨迹 JSON v1");
    if (
      json.crs !== "EPSG:4326" ||
      json.coordinate_order !== "longitude,latitude"
    )
      issue(
        "error",
        "crs",
        "必须提供已确认的 WGS84 经度、纬度；本工具不转换坐标",
      );
    if (m.timezone !== "Asia/Shanghai" || !Number.isFinite(m.time_origin_ms))
      issue("error", "manifest.time_origin_ms", "时间基准或时区无效");
    const rows = Array.isArray(json.segments) ? json.segments : [];
    if (!rows.length) issue("error", "segments", "无轨迹记录");
    const ids = new Set<string>(),
      duplicates = new Set<string>();
    for (let i = 0; i < rows.length; i++) {
      if (i % 500 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      }
      const r = object(rows[i]),
        at = `segments[${i}]`,
        before = report.issues.length;
      const get = (key: (typeof fieldNames)[number]) => r[draft.mapping[key]];
      const token = get("vehicle_token"),
        start = get("start"),
        end = get("end"),
        path = get("path"),
        times = get("timestamps");
      if (typeof token !== "string" || !/^SYN-[ABT]?\d+$/.test(token))
        issue("error", at + ".vehicle_token", "缺少合成车辆标识或映射错误");
      if (
        typeof start !== "number" ||
        typeof end !== "number" ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end <= start
      )
        issue("error", at + ".time", "起终时间必须为有效递增的相对秒数");
      if (
        !Array.isArray(path) ||
        path.length < 2 ||
        path.some(
          (p) =>
            !Array.isArray(p) ||
            p.length !== 2 ||
            !p.every(Number.isFinite) ||
            Math.abs(p[0]) > 180 ||
            Math.abs(p[1]) > 90,
        )
      )
        issue("error", at + ".path", "路径需至少两点，坐标为有效经度、纬度");
      if (
        !Array.isArray(times) ||
        !Array.isArray(path) ||
        times.length !== path.length ||
        times.some(
          (t, j) =>
            typeof t !== "number" ||
            !Number.isFinite(t) ||
            (j > 0 && t <= times[j - 1]),
        ) ||
        times[0] !== start ||
        times.at(-1) !== end
      )
        issue(
          "error",
          at + ".timestamps",
          "路径与时间数量必须相等、严格递增并对应起终时刻",
        );
      const signature = JSON.stringify([token, start, end, path]);
      if (
        typeof r.render_id !== "string" ||
        ids.has(r.render_id) ||
        duplicates.has(signature)
      )
        issue("error", at + ".render_id", "缺少片段编号或重复轨迹");
      ids.add(String(r.render_id));
      duplicates.add(signature);
      if (
        !Number.isFinite(r.speed) ||
        typeof r.speed !== "number" ||
        r.speed < 0 ||
        typeof r.event_time !== "number" ||
        !(
          r.event_time === -1 ||
          (r.event_time >= Number(start) && r.event_time < Number(end))
        )
      )
        issue("error", at + ".event_time", "速度或道路通过事件时刻无效");
      if (report.issues.length > before) {
        report.invalid++;
        continue;
      }
      const energy = energies.includes(get("energy") as Energy)
        ? (get("energy") as Energy)
        : "unknown";
      const vehicle_class = classes.includes(
        get("vehicle_class") as VehicleClass,
      )
        ? (get("vehicle_class") as VehicleClass)
        : "unknown";
      const operation = operations.includes(get("operation") as Operation)
        ? (get("operation") as Operation)
        : "unknown";
      // Explicit allowlist: never spread imported row into a client DTO.
      report.segments.push({
        render_id: String(r.render_id),
        vehicle_token: token as string,
        edge_id: String(r.edge_id),
        region_ids: [],
        start: start as number,
        end: end as number,
        path: path as number[][],
        timestamps: times as number[],
        energy,
        vehicle_class,
        operation,
        operation_mode_raw: operation === "unknown" ? null : operation,
        operation_match_status: "not_checked",
        acceleration_mps2: null,
        speed: r.speed as number,
        event_time: r.event_time as number,
      });
    }
    if (draft.attributes) {
      const joined = matchAttributes(report.segments, draft.attributes);
      report.segments = joined.segments;
      if (joined.conflicts)
        issue("error", "attributes", "车辆属性冲突，不能任取一条或复制车辆");
      issue(
        "info",
        "attributes",
        `已匹配 ${joined.matched}；未匹配 ${joined.unmatched}；冲突 ${joined.conflicts}`,
      );
    }
    if (draft.regions && report.segments.length) {
      const assigned = assignRegions(report.segments, draft.regions),
        covered = new Set(assigned.flatMap((s) => s.region_ids)),
        codes = new Set(draft.regions.map((r) => r.properties.code));
      const missing = [...codes].filter((c) => !covered.has(c)).length;
      if (missing)
        issue(
          "warning",
          "regions",
          `${missing} 份区域未与轨迹相交或仅支持定位；不补齐车辆，不宣称全区域覆盖`,
        );
    }
    report.valid = report.segments.length;
    const vehicles = new Map(report.segments.map((s) => [s.vehicle_token, s]));
    report.vehicles = vehicles.size;
    report.energyCoverage = vehicles.size
      ? [...vehicles.values()].filter((s) => s.energy !== "unknown").length /
        vehicles.size
      : 0;
    report.classCoverage = vehicles.size
      ? [...vehicles.values()].filter((s) => s.vehicle_class !== "unknown")
          .length / vehicles.size
      : 0;
    if (report.valid) {
      report.coverage = {
        start: Math.min(...report.segments.map((s) => s.start)),
        end: Math.max(...report.segments.map((s) => s.end)),
      };
      const cover = object(m.coverage);
      if (
        typeof cover.start !== "number" ||
        typeof cover.end !== "number" ||
        !Number.isFinite(cover.start) ||
        !Number.isFinite(cover.end) ||
        cover.start < 0 ||
        cover.end <= cover.start ||
        cover.start > report.coverage.start ||
        cover.end < report.coverage.end
      )
        issue("error", "manifest.coverage", "声明覆盖没有包含实际轨迹");
      report.manifest = {
        ...defaultManifest,
        dataset_id: String(m.dataset_id),
        name: String(m.name),
        data_version: String(m.data_version),
        time_origin_ms: Number(m.time_origin_ms),
        coverage: { start: Number(cover.start), end: Number(cover.end) },
      };
    }
    if (
      report.energyCoverage < 1 ||
      report.classCoverage < 1 ||
      report.segments.some((s) => s.operation === "unknown")
    )
      issue(
        "warning",
        "attributes",
        "存在未知属性；保留片段并归入未知，不补造类别",
      );
    issue(
      "info",
      "geometry",
      "登记样例使用实际 OSM 独立有向路段；不代表完整行程或真实道路匹配结果",
    );
  } catch (e) {
    if (signal?.aborted) throw e;
    issue("error", "file", e instanceof Error ? e.message : "文件无法解析");
  }
  return report;
}
export function matchAttributes(segments: TripSegment[], rows: AttributeRow[]) {
  const groups = new Map<string, AttributeRow[]>();
  rows.forEach((r) =>
    groups.set(r.vehicle_token, [...(groups.get(r.vehicle_token) || []), r]),
  );
  const vehicles = [...new Set(segments.map((s) => s.vehicle_token))];
  let matched = 0,
    unmatched = 0,
    conflicts = 0;
  const attrs = new Map<string, AttributeRow>();
  vehicles.forEach((key) => {
    const unique = [
      ...new Map(
        (groups.get(key) || []).map((r) => [
          JSON.stringify([r.energy ?? "unknown", r.vehicle_class ?? "unknown"]),
          r,
        ]),
      ).values(),
    ];
    if (unique.length > 1) conflicts++;
    else if (!unique.length) unmatched++;
    else {
      matched++;
      attrs.set(key, unique[0]);
    }
  });
  const result = segments.map((s) => ({
    ...s,
    energy: attrs.get(s.vehicle_token)?.energy || ("unknown" as Energy),
    vehicle_class:
      attrs.get(s.vehicle_token)?.vehicle_class || ("unknown" as VehicleClass),
  }));
  return {
    segments: result,
    matched,
    unmatched,
    conflicts,
    energyCoverage: vehicles.length
      ? vehicles.filter(
          (v) => attrs.get(v)?.energy && attrs.get(v)?.energy !== "unknown",
        ).length / vehicles.length
      : 0,
    classCoverage: vehicles.length
      ? vehicles.filter(
          (v) =>
            attrs.get(v)?.vehicle_class &&
            attrs.get(v)?.vehicle_class !== "unknown",
        ).length / vehicles.length
      : 0,
  };
}
export function parseRegions(
  text: string,
  nameField = "name",
  codeField = "code",
): RegionFeature[] {
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES)
    throw Error("区域文件超过限制");
  const json = parseJson(text) as FeatureCollection;
  if (
    json.type !== "FeatureCollection" ||
    !Array.isArray(json.features) ||
    !json.features.length
  )
    throw Error("需要非空 GeoJSON FeatureCollection");
  const output: RegionFeature[] = [],
    names = new Map<string, string>();
  for (const [index, f] of json.features.entries()) {
    const props = object(f.properties),
      code = props[codeField],
      name = props[nameField];
    if (
      typeof code !== "string" ||
      typeof name !== "string" ||
      !code ||
      !name ||
      name.length > 120 ||
      code.length > 60
    )
      throw Error(`features[${index}]：名称或编码字段无效`);
    if (names.has(code) && names.get(code) !== name)
      throw Error(`features[${index}]：编码对应不同名称`);
    if ([...names].some(([c, n]) => n === name && c !== code))
      throw Error(`features[${index}]：名称对应不同编码`);
    names.set(code, name);
    const visit = (g: Geometry) => {
      if (
        !g ||
        ![
          "Polygon",
          "MultiPolygon",
          "LineString",
          "MultiLineString",
          "Point",
          "MultiPoint",
          "GeometryCollection",
        ].includes(g.type)
      )
        throw Error(`features[${index}]：不支持的几何`);
      if (g.type === "GeometryCollection") {
        g.geometries.forEach(visit);
        return;
      }
      const points = coordinates(g);
      if (
        !points.length ||
        points.some(
          (p) =>
            p.length < 2 ||
            !p.slice(0, 2).every(Number.isFinite) ||
            Math.abs(p[0]) > 180 ||
            Math.abs(p[1]) > 90,
        )
      )
        throw Error(`features[${index}]：无效坐标`);
      const rings =
        g.type === "Polygon"
          ? g.coordinates
          : g.type === "MultiPolygon"
            ? g.coordinates.flat()
            : [];
      if (
        rings.some(
          (r) =>
            r.length < 4 || JSON.stringify(r[0]) !== JSON.stringify(r.at(-1)),
        )
      )
        throw Error(`features[${index}]：面环未闭合`);
      if (g.type === "LineString" && g.coordinates.length < 2)
        throw Error(`features[${index}]：线缺少坐标`);
      output.push({
        type: "Feature",
        geometry: g,
        properties: {
          code,
          name,
          alias: [],
          parent_code: code,
          type: typeof props.type === "string" ? props.type : "自定义研究区域",
          source_version: "本次会话区域草稿",
          verification: "pending",
        },
      });
    };
    visit(f.geometry);
  }
  if (!output.length) throw Error("区域集合为空");
  return output;
}
export function buildConfiguration(
  draft: Draft,
  fallbackRegions: RegionFeature[],
): Configuration {
  const r = draft.report;
  if (
    !r ||
    r.revision !== draft.revision ||
    !r.manifest ||
    r.issues.some((i) => i.severity === "error") ||
    !catalog.some((a) => a.kind === "trajectory" && a.digest === r.digest)
  )
    throw Error("请完成当前版本校验；存在阻断错误或校验已失效");
  let segments = r.segments;
  if (draft.attributes) {
    const joined = matchAttributes(segments, draft.attributes);
    if (joined.conflicts) throw Error("车辆属性冲突，不能启用");
    segments = joined.segments;
  }
  const regions = draft.regions || fallbackRegions;
  const version = `${r.digest.slice(0, 12)}-${draft.regionVersion}-${draft.attributeVersion}-${JSON.stringify(draft.mapping)}`;
  return {
    id: version,
    name: r.manifest.name,
    savedAt: new Date().toISOString(),
    digest: r.digest,
    schemaVersion:'trajectories-v1',
    processingVersion:'standard-json-validation-v1',
    mappingVersion:JSON.stringify(draft.mapping),
    fieldMapping:structuredClone(draft.mapping),
    validationStatus:'passed',
    validationReport:{issues:structuredClone(r.issues),valid:r.valid,invalid:r.invalid,vehicles:r.vehicles,energyCoverage:r.energyCoverage,classCoverage:r.classCoverage,coverage:r.coverage?{...r.coverage}:null},
    sourceType:'standard_json',
    sourceFile:{name:draft.filename,bytes:new TextEncoder().encode(draft.text).byteLength,digest:r.digest},
    manifest: { ...r.manifest, data_version: version },
    segments: assignRegions(segments, regions),
    regions,
    regionVersion: draft.regionVersion,
    attributeVersion: draft.attributeVersion,
    sessionOnly:
      !!draft.regions ||
      !!draft.attributes ||
      JSON.stringify(draft.mapping) !== JSON.stringify(standardMapping),
    warnings: r.issues
      .filter((i) => i.severity === "warning")
      .map((i) => i.message),
  };
}
export function configurationFilter(c: Configuration): QueryFilter {
  return {
    regions: [],
    ...c.manifest.coverage,
    energies: c.activityMeta?.energies ?? (c.activityIndexReady === false
      ? [...energies]
      : [...new Set(c.segments.map((s) => s.energy))]),
    classes: [...vehicleClasses],
    operations: [...operations],
  };
}
export class ConfigurationProvider implements DataProvider {
  constructor(readonly config: Configuration) {}
  async datasets() {
    return [this.config.manifest];
  }
  async manifest(id: string) {
    if (id !== this.config.manifest.dataset_id) throw Error("未配置受信服务");
    return this.config.manifest;
  }
  async regions() {
    return this.config.regions;
  }
  async query(
    filter: QueryFilter,
    query_id: string,
    signal?: AbortSignal,
  ): Promise<QuerySnapshot> {
    await Promise.resolve();
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const c = this.config,
      m = c.manifest;
    if (
      filter.start < m.coverage.start ||
      filter.end > m.coverage.end ||
      filter.start >= filter.end
    )
      throw Error("查询超出覆盖时段");
    if (c.activityIndexReady === false) {
      const failed = !!c.activityIndexError;
      const reason = failed
        ? `完整统计索引读取失败：${c.activityIndexError}；当前回放窗口仍可用`
        : "完整统计索引后台加载，回放已可用";
      const stats = calculateStats([], [], m.coverage.end);
      for (const metric of [stats.vehicles, stats.segments, stats.passages, stats.meanSpeed]) {
        metric.value = null;
        metric.status = failed ? "error" : "loading";
        metric.reason = reason;
      }
      stats.trips = { ...stats.segments, unit: "有向行程", method_version: "od-v1-overlapping-distinct-trip-id" };
      return {
        query_id,
        activity_index_status: failed ? "failed" : "loading",
        selection_state: failed ? "index_failed" : "index_loading",
        selection_reason: reason,
        road_network_version: c.odSchedule?.networkVersion,
        region_version: c.regionVersion,
        dataset_id: m.dataset_id,
        data_version: m.data_version,
        source_kind: "synthetic",
        release_profile: "public_demo",
        time_origin_ms: m.time_origin_ms,
        timezone: m.timezone,
        coverage: m.coverage,
        geometry_method: m.geometry_method,
        time_method: m.time_method,
        warnings: [...c.warnings, reason],
        filter: structuredClone(filter),
        segments: [],
        events: [],
        stats,
        status: "partial",
      };
    }
    const spatial=c.segments.filter(s=>!filter.regions.length||filter.regions.some(r=>s.region_ids.includes(r)));
    const inWindow=spatial.filter(s=>s.start<filter.end&&s.end>filter.start);
    const segments = inWindow.filter((s) => matches(s, filter)),
      events = segments.filter(
        (s) => s.event_time >= filter.start && s.event_time < filter.end,
      );
    const labels = filter.regions.map((code) =>
      coverageLabel(code, c.regions, c.segments),
    );
    const noCoverage = filter.regions.length>0 && !spatial.length;
    const selection_state = noCoverage ? 'no_coverage' : !inWindow.length ? 'zero_time' : !segments.length ? 'filtered_empty' : 'covered';
    const selection_reason = selection_state==='no_coverage'
      ? labels.every(l=>l==='仅定位查看') ? '所选区域缺少可用闭合面或通道定义，不能计算空间覆盖' : '当前数据集没有经过所选区域或通道的活动；不代表真实交通为零'
      : selection_state==='zero_time' ? '该范围已有活动覆盖，但当前时段没有行程记录'
      : selection_state==='filtered_empty' ? '当前时段已有活动，但能源、车型或运行模式筛选没有匹配记录'
      : '按实际轨迹与区域相交统计；线状通道采用明确的距离容差';
    const stats = calculateStats(segments, events, m.coverage.end);
    if(c.localObservations){
      for(const metric of [stats.vehicles,stats.segments,stats.meanSpeed])metric.method_version="local-observation-interval-v1";
      stats.passages={value:null,unit:"次",status:"unconfigured",reason:"未匹配道路，观测区间不计作路段通过事件",method_version:"local-observation-no-road-count"};
    }
    if (noCoverage)
      for (const metric of [
        stats.vehicles,
        stats.segments,
        stats.passages,
        stats.meanSpeed,
      ]) {
        metric.value = null;
        metric.status = "unconfigured";
        metric.reason = selection_reason;
      }
    return this.readySnapshot(query_id,filter,selection_reason,{
      region_activity: noCoverage ? undefined : regionActivity(segments, c.regions, filter, c.segments),
      selection_state,
      segments, events, stats, status: segments.length ? "ready" : "empty",
    });
  }
  /** Bind a computed result to the currently active dataset and query. */
  readySnapshot(query_id: string, filter: QueryFilter, selection_reason: string,
    result: Pick<QuerySnapshot, "region_activity" | "selection_state" | "segments" | "events" | "stats" | "status">): QuerySnapshot {
    const c = this.config, m = c.manifest;
    return {
      ...result,
      query_id,
      activity_index_status: "ready",
      selection_reason,
      road_network_version: c.localObservations ? "unmatched-observations" : "osm-hankou-2026-09-22",
      region_version: c.regionVersion,
      dataset_id: m.dataset_id,
      data_version: m.data_version,
      source_kind: m.source_kind,
      release_profile: m.release_profile,
      time_origin_ms: m.time_origin_ms,
      timezone: m.timezone,
      coverage: m.coverage,
      geometry_method: m.geometry_method,
      time_method: m.time_method,
      warnings: [
        ...c.warnings,
        selection_reason,
      ],
      filter: structuredClone(filter),
    };
  }
  async stats(s: QuerySnapshot) {
    return s.stats;
  }
  async trips(s: QuerySnapshot) {
    return s.segments;
  }
  async edgeFlows(s: QuerySnapshot) {
    return aggregate(s.events, s.filter);
  }
}
export function trafficBounds(c: Configuration) {
  if(c.activityMeta)return c.activityMeta.bounds;
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
  for(const s of c.segments)for(const p of s.path){
    west=Math.min(west,p[0]);east=Math.max(east,p[0]);south=Math.min(south,p[1]);north=Math.max(north,p[1]);
  }
  return Number.isFinite(west) ? [west,south,east,north] as [number,number,number,number] : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("JSON 语法无效；未回显原始内容");
  }
}
