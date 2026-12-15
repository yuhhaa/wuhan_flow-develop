import { pathKm } from "../emissions/DemoEmissionProvider";
import { parseInstant, type Row, type TabularOptions } from "./tabular";
import type { LocalData, LocalObservation } from "./localObservations";

const aliases = {
  vehicle_token: [
    "vehicle_token",
    "vehicle_id",
    "vehicleid",
    "车辆编号",
    "车辆标识",
  ],
  observed_at: [
    "observed_at",
    "timestamp",
    "gps_time",
    "time",
    "定位时间",
    "采集时间",
  ],
  longitude: ["longitude", "lon", "lng", "经度"],
  latitude: ["latitude", "lat", "纬度"],
  speed: ["speed", "speed_kmh", "analysis_speed_kmh", "速度"],
  heading: ["heading", "direction", "bearing", "方向", "航向"],
  crs: ["crs", "坐标系"],
};
export const pointLabels = {
  vehicle_token: "车辆编号",
  observed_at: "定位时间",
  longitude: "经度",
  latitude: "纬度",
  speed: "速度（可选）",
  heading: "航向角 °（可选）",
  crs: "坐标系（可选）",
};
export type PointMapping = Record<keyof typeof aliases, string>;
export const pointKeys = Object.keys(aliases) as (keyof PointMapping)[];
export function suggestPoints(row: Row) {
  const fields = Object.keys(row);
  return Object.fromEntries(
    pointKeys.map((k) => [
      k,
      fields.find((f) => aliases[k].includes(f.trim().toLowerCase())) ?? "",
    ]),
  ) as PointMapping;
}
export function pointDefaults(
  rows: Row[],
  mapping: PointMapping,
): TabularOptions {
  const value = String(rows[0]?.[mapping.observed_at] ?? "");
  const timeUnit = /^\d{13}$/.test(value)
    ? "epoch_milliseconds"
    : /^\d{10}$/.test(value)
      ? "epoch_seconds"
      : "formatted";
  let origin = "";
  try {
    const ms = rows.reduce((earliest, r) => {
      const t = r[mapping.observed_at];
      return Math.min(
        earliest,
        timeUnit === "formatted"
          ? parseInstant(t)
          : Number(t) * (timeUnit === "epoch_seconds" ? 1000 : 1),
      );
    }, Infinity);
    origin = new Date(ms + 8 * 3600000).toISOString().slice(0, 10) + "T00:00";
  } catch {
    /* User can remap or correct the time encoding before checking. */
  }
  return { origin, timeUnit, speedUnit: "kmh", crsConfirmed: false };
}
const missing = (v: unknown) => v == null || String(v).trim() === "";
function numeric(v: unknown) {
  return typeof v === "number" ||
    (typeof v === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(v.trim()))
    ? Number(v)
    : NaN;
}

export async function normalizePoints(
  rows: Row[],
  fields: PointMapping,
  options: TabularOptions,
  signal: AbortSignal,
) {
  const mapped = Object.values(fields).filter(Boolean);
  if (
    !rows.length ||
    pointKeys.slice(0, 4).some((k) => !fields[k]) ||
    new Set(mapped).size !== mapped.length
  )
    throw Error("请分别映射车辆编号、定位时间、经度、纬度，不能复用同一列。");
  const origin = parseInstant(options.origin + "+08:00");
  const groups = new Map<string, LocalObservation[]>(),
    observations: LocalObservation[] = [];
  const gaps: LocalData["gaps"] = [];
  let reordered = 0,
    missingSpeed = 0,
    missingHeading = 0;
  for (const [index, row] of rows.entries()) {
    if (index % 500 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      signal.throwIfAborted();
    }
    const at = "第 " + (index + 1) + " 条记录";
    const id = row[fields.vehicle_token];
    if (missing(id) || !(typeof id === "string" || Number.isSafeInteger(id)))
      throw Error(at + "缺少有效车辆编号。");
    const key = String(id).trim();
    const list = groups.get(key) ?? [];
    if (!groups.has(key)) groups.set(key, list);
    const token =
      list[0]?.vehicle_token ?? "GPS-" + String(groups.size).padStart(4, "0");
    const lng = numeric(row[fields.longitude]),
      lat = numeric(row[fields.latitude]);
    if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 90) || (!lng && !lat))
      throw Error(at + "经纬度无效，请核对顺序及缺失值。");
    for (const name of new Set([
      fields.crs,
      ...Object.keys(row).filter((k) => /^(crs|坐标系)$/i.test(k.trim())),
    ])) {
      if (name && !/^(EPSG:4326|WGS84)$/i.test(String(row[name]).trim()))
        throw Error(at + "坐标系未确认或非 WGS84。");
    }
    const value = row[fields.observed_at],
      n = numeric(value);
    const ms =
      options.timeUnit === "formatted"
        ? parseInstant(value)
        : (options.timeUnit.startsWith("epoch_") ? 0 : origin) +
          n * (options.timeUnit.endsWith("milliseconds") ? 1 : 1000);
    if (
      !Number.isSafeInteger(ms) ||
      !Number.isSafeInteger(ms * 1000) ||
      ms < origin ||
      ms - origin > 366 * 86400000
    )
      throw Error(
        at + "时间无效，须在基准后一年内且精度到毫秒，请核对时间单位和起点。",
      );
    const speed = row[fields.speed],
      heading = row[fields.heading];
    const kmh = missing(speed)
      ? null
      : numeric(speed) * (options.speedUnit === "mps" ? 3.6 : 1);
    const degrees = missing(heading) ? null : numeric(heading);
    if (kmh == null) missingSpeed++;
    else if (!(kmh >= 0 && kmh <= 160))
      throw Error(at + "速度异常，请核对单位。");
    if (degrees == null) missingHeading++;
    else if (!(degrees >= 0 && degrees < 360))
      throw Error(at + "航向角须在 0 至 360 度之间，不含 360。");
    const point = {
      vehicle_token: token,
      longitude: lng,
      latitude: lat,
      t_us: ms * 1000,
      observed_at: new Date(ms).toISOString(),
      analysis_speed_kmh: kmh,
      heading: degrees,
    };
    if (list.length && list.at(-1)!.t_us > point.t_us) reordered++;
    list.push(point);
    observations.push(point);
  }
  const records: Row[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.t_us - b.t_us);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i],
        seconds = (b.t_us - a.t_us) / 1e6;
      if (!seconds)
        throw Error("同一车辆同一时刻重复或位置冲突，请核对源记录。");
      const path = [
        [a.longitude, a.latitude],
        [b.longitude, b.latitude],
      ];
      const speed = (pathKm(path) * 3600) / seconds;
      if (seconds > 60 || speed > 160) {
        gaps.push({
          vehicle: a.vehicle_token,
          from: a.observed_at,
          to: b.observed_at,
          reason: seconds > 60 ? "长时间断点" : "异常跳点",
        });
        continue;
      }
      records.push({
        vehicle_token: a.vehicle_token,
        start: a.observed_at,
        end: b.observed_at,
        path,
        timestamps: [a.observed_at, b.observed_at],
        speed,
      });
    }
  }
  return {
    origin,
    observations: observations.sort((a, b) => a.t_us - b.t_us),
    gaps,
    records,
    vehicles: groups.size,
    quality:
      "已按车排序，倒序 " +
      reordered +
      " 处，缺速度 " +
      missingSpeed +
      " 点，缺方向 " +
      missingHeading +
      " 点。长断点 " +
      gaps.filter((g) => g.reason === "长时间断点").length +
      " 处，异常跳点 " +
      gaps.filter((g) => g.reason === "异常跳点").length +
      " 处。只播放有连续区间的车辆。",
  };
}
