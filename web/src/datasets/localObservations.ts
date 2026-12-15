import {
  digestText,
  standardMapping,
  trustedAssets,
  type Configuration,
  type Draft,
  type Mapping,
  type Report,
} from "./configuration";
import { verifyObservationPair } from "../traffic/continuity";
import {
  parseInstant,
  parseTabular,
  type TabularOptions,
  type Row,
} from "./tabular";
import { normalizePoints, type PointMapping } from "./pointRows";
import type { DatasetManifest, TripSegment, QueryFilter } from "../contracts";
export interface LocalObservation {
  vehicle_token: string;
  observed_at: string;
  t_us: number;
  longitude: number;
  latitude: number;
  analysis_speed_kmh: number | null;
  heading?: number | null;
}
export interface LocalData {
  crs: "unknown" | "EPSG:4326";
  observations: LocalObservation[];
  gaps: { vehicle: string; from: string; to: string; reason: string }[];
}
export function selectedObservations(c: Configuration, filter: QueryFilter) {
  const from = (c.manifest.time_origin_ms + filter.start * 1000) * 1000;
  const to = (c.manifest.time_origin_ms + filter.end * 1000) * 1000;
  const vehicles = new Set(filter.vehicleTokens);
  // Include the terminating sample as the endpoint of the last visible interval.
  return (
    c.localObservations?.observations.filter(
      (p) =>
        p.t_us >= from &&
        p.t_us <= to &&
        (!vehicles.size || vehicles.has(p.vehicle_token)),
    ) ?? []
  );
}

const grants = new WeakSet<Configuration>();
const drafts = new WeakMap<Draft, LocalData>();
export const isLocalObservation = (c: Configuration | null | undefined) =>
  !!c && grants.has(c);
export async function validateLocalObservations(
  text: string,
  rows: Row[],
  mapping: Mapping,
  options: TabularOptions,
  signal: AbortSignal,
  pointMapping?: PointMapping,
  filename = "input.csv",
) {
  signal.throwIfAborted();
  if (!options.crsConfirmed) throw Error("请先核对来源、坐标状态和时间单位。");
  const hash = await digestText(text);
  const test =
    !!pointMapping &&
    trustedAssets.some((a) => a.kind === "point-test" && a.digest === hash);
  const normalized = pointMapping
    ? await normalizePoints(
        parseTabular(text, filename),
        pointMapping,
        options,
        signal,
      )
    : null;
  if (normalized) {
    rows = normalized.records;
    mapping = standardMapping;
  }
  if (!test && !import.meta.env.VITE_LOCAL_GPS_TEST)
    throw Error("请使用开启本地GPS测试的服务；普通演示模式不能启用真实观测。");
  if (
    !test &&
    typeof location !== "undefined" &&
    !["127.0.0.1", "localhost"].includes(location.hostname)
  )
    throw Error("本地观测仅允许在本机服务校验。");
  const response = test
    ? null
    : await fetch("/api/local-observations", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sha256: hash }),
      });
  if (response && !response.ok)
    throw Error("本机未授权此文件。请使用管理员登记的测试文件与本机启动方式。");
  const grant = response
    ? await response.json()
    : {
        authorized: true,
        sha256: hash,
        crs: "EPSG:4326",
        points: normalized!.observations.length,
        vehicles: normalized!.vehicles,
      };
  signal.throwIfAborted();
  const json = normalized
    ? {
        ...normalized,
        format: "wuhan-flow-local-observations-v1",
        crs: "EPSG:4326",
        origin: new Date(normalized.origin).toISOString(),
      }
    : JSON.parse(text);
  if (!["unknown", "EPSG:4326"].includes(json.crs))
    throw Error("不支持该坐标系。");
  if (
    json.format !== "wuhan-flow-local-observations-v1" ||
    grant.sha256 !== hash ||
    grant.authorized !== true ||
    json.crs !== grant.crs ||
    !Array.isArray(json.observations) ||
    json.observations.length !== grant.points ||
    !Array.isArray(json.gaps)
  )
    throw Error("观测文件与本机登记不一致。");
  if (!normalized && options.speedUnit !== "kmh")
    throw Error("该观测包的速度单位为 km/h，请保留文件声明的单位。");
  if (!normalized && options.timeUnit !== "formatted")
    throw Error("本地观测需要选择带时区的格式化时刻。");
  const origin = parseInstant(options.origin + "+08:00");
  if (!Number.isFinite(origin) || origin !== parseInstant(json.origin))
    throw Error("导入时间基准须与文件的观测日期零点一致。");
  const time = (x: unknown) => {
    return (parseInstant(x) - origin) / 1000;
  };
  // Index only the authorized in-memory file. Never join observations across datasets.
  const byTime = new Map<string, { point: LocalObservation; prior?: number }>();
  const lastTime = new Map<string, number>();
  for (const p of json.observations as LocalObservation[]) {
    if (
      !(normalized ? /^GPS-\d{4,}$/ : /^REAL-T\d{3}$/).test(p.vehicle_token) ||
      (p.analysis_speed_kmh != null &&
        !Number.isFinite(p.analysis_speed_kmh)) ||
      !Number.isFinite(p.longitude) ||
      !Number.isFinite(p.latitude) ||
      Math.abs(p.longitude) > 180 ||
      Math.abs(p.latitude) > 90 ||
      p.t_us / 1000 !== parseInstant(p.observed_at)
    )
      throw Error("原始观测字段或匿名编号无效。");
    const key = p.vehicle_token + "|" + p.t_us;
    const prior = lastTime.get(p.vehicle_token);
    if (byTime.has(key)) throw Error("同车同采集时刻存在重复观测。");
    if (prior !== undefined && p.t_us < prior)
      throw Error("同一车辆的观测时间倒序，请按采集时刻重新导出。");
    byTime.set(key, { point: p, prior });
    lastTime.set(p.vehicle_token, p.t_us);
  }
  if (lastTime.size !== grant.vehicles) throw Error("匿名车辆数量与登记不符。");
  const segments: TripSegment[] = rows.map((r, i) => {
    const token = String(r[mapping.vehicle_token]),
      path = r[mapping.path] as number[][],
      times = r[mapping.timestamps] as string[];
    if (
      !Array.isArray(path) ||
      path.length !== 2 ||
      !Array.isArray(times) ||
      times.length !== 2
    )
      throw Error("本机逐点观测仅接受相邻两点的显示区间。");
    const start = time(r[mapping.start]),
      end = time(r[mapping.end]);
    if (
      start < 0 ||
      end <= start ||
      end > 366 * 86400 ||
      end - start > 60 ||
      time(times[0]) !== start ||
      time(times[1]) !== end
    )
      throw Error("相邻观测间隔无效、超过60秒或超出基准后一年。");
    for (let j = 0; j < 2; j++) {
      const sample = byTime.get(token + "|" + Date.parse(times[j]) * 1000);
      const point = sample?.point;
      if (
        !point ||
        point.observed_at !== times[j] ||
        JSON.stringify([point.longitude, point.latitude]) !==
          JSON.stringify(path[j])
      )
        throw Error("显示位置与原观测不一致。");
      if (j === 1 && sample.prior !== Date.parse(times[0]) * 1000)
        throw Error("显示区间跳过了中间的车辆观测。");
    }
    verifyObservationPair(path[0], path[1], end - start);
    if (
      !Number.isFinite(r.speed) ||
      Number(r.speed) < 0 ||
      Number(r.speed) > 160
    )
      throw Error("相邻观测的位移速度异常。");
    return {
      render_id: "obs-" + i,
      vehicle_token: token,
      start,
      end,
      path,
      timestamps: times.map(time),
      speed: Number(r.speed),
      energy: "unknown",
      vehicle_class: "unknown",
      operation: "unknown",
      edge_id: "unmatched",
      event_time: -1,
      region_ids: [],
      operation_mode_raw: null,
      operation_match_status: "not_checked",
      acceleration_mps2: null,
    };
  });
  if (!segments.length)
    throw Error(
      "没有可播放的连续观测区间，请检查是否有单点、超过 60 秒的断点或异常跳点。",
    );
  segments.sort((a, b) => a.start - b.start);
  const byVehicle = new Map<string, TripSegment[]>();
  for (const s of segments) {
    const last = byVehicle.get(s.vehicle_token)?.at(-1);
    if (last && s.start < last.end) throw Error("同一车辆观测区间重叠。");
    const list = byVehicle.get(s.vehicle_token) ?? [];
    list.push(s);
    byVehicle.set(s.vehicle_token, list);
  }
  const coverage = {
    start: segments[0].start,
    end: segments.reduce((t, s) => Math.max(t, s.end), 0),
  };
  const warnings = [
    test
      ? "三车跨日合成测试数据，仅用于演示。"
      : "本地真实GPS测试，历史观测，非实时监控。",
    ...(normalized ? [normalized.quality] : []),
    "观测间直线插值仅用于显示，超过60秒或源片段断开时不连线。",
    json.crs === "unknown"
      ? "坐标基准未核验，按源经纬度数值定位；道路对齐与位置偏移无法确认。"
      : "来源声明WGS84，设备定位精度未标定。",
    "区间速度与定位点速度分别保留，车型和能源未核验，不计算政策减排。",
  ];
  const version = (
    await digestText(
      JSON.stringify({ hash, fields: pointMapping ?? mapping, options }),
    )
  ).slice(0, 16);
  signal.throwIfAborted();
  const manifest: DatasetManifest = {
    dataset_id: (test ? "test_points_" : "local_real_gps_") + version,
    name: test ? "逐点合成测试数据" : "本地真实GPS测试",
    data_version: "local-observations-v2-" + version,
    source_kind: test ? "synthetic" : "observed",
    release_profile: "analyst_internal",
    time_origin_ms: origin,
    timezone: "Asia/Shanghai",
    coverage,
    geometry_method:
      json.crs === "unknown"
        ? "observed-points-linear-display-unverified-crs"
        : "points-linear-display-wgs84",
    time_method: "actual-observation-times",
    warnings,
    capabilities: {
      emissions: { status: "blocked", reason: "缺少车型、能源及配对基准。" },
    },
    evidence: [
      test ? "registered-synthetic-sample" : "loopback-digest-authorization",
    ],
  };
  const report: Report = {
    revision: 1,
    issues: warnings.map((message) => ({
      severity: "warning",
      path: "observations",
      message,
    })),
    valid: segments.length,
    invalid: 0,
    vehicles: byVehicle.size,
    energyCoverage: 0,
    classCoverage: 0,
    coverage,
    manifest,
    digest: hash,
    segments,
  };
  const draft: Draft = {
    revision: 1,
    text,
    filename: "本机定位文件",
    mapping,
    report,
    regions: null,
    regionVersion:
      json.crs === "unknown" ? "none-unverified-crs" : "none-wgs84",
    attributes: null,
    attributeVersion: "unknown",
  };
  drafts.set(draft, {
    crs: json.crs,
    observations: json.observations,
    gaps: json.gaps,
  });
  return { draft, report };
}
export function buildLocalObservations(draft: Draft): Configuration {
  const data = drafts.get(draft),
    report = draft.report;
  if (!data || !report?.manifest)
    throw Error("本机观测授权已失效，请重新选择文件并校验。");
  const c: Configuration = {
    id: report.manifest.dataset_id,
    name: report.manifest.name,
    savedAt: new Date().toISOString(),
    digest: report.digest,
    manifest: report.manifest,
    segments: report.segments,
    regions: [],
    regionVersion: draft.regionVersion,
    attributeVersion: "unknown",
    sessionOnly: true,
    warnings: report.issues.map((i) => i.message),
    sourceType:
      report.manifest.source_kind === "synthetic"
        ? "point_test"
        : "local_real_gps",
    validationStatus: "passed",
    validationReport: {
      valid: report.valid,
      invalid: report.invalid,
      vehicles: report.vehicles,
      issues: report.issues,
      coverage: report.coverage,
      energyCoverage: 0,
      classCoverage: 0,
    },
    localObservations: data,
  };
  grants.add(c);
  return c;
}
