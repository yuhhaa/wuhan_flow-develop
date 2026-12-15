import type {
  DataProvider,
  DatasetManifest,
  Roads,
  RegionFeature,
  TripSegment,
  QueryFilter,
  QuerySnapshot,
  VehicleAttributes,
} from "../contracts";
import {
  matches,
  calculateStats,
  aggregate,
  pathTimes,
} from "../traffic/engine";
export const manifest: DatasetManifest = {
  dataset_id: "demo_wuhan_v1",
  name: "武汉 · 汉口沿江演示",
  source_kind: "synthetic",
  data_version: "demo-v1-seed-20260922",
  release_profile: "public_demo",
  time_origin_ms: Date.parse("2026-09-22T08:00:00+08:00"),
  timezone: "Asia/Shanghai",
  coverage: { start: 0, end: 3600 },
  geometry_method: "OSM independent directed ways; no complete trips",
  time_method: "seeded synthetic schedule, relative seconds",
  warnings: [
    "用于功能展示，不代表实际交通量",
    "研究参考边界，待核验",
    "运行模式为合成片段设定；Idle不等于已确认发动机怠速",
  ],
  capabilities: {
    replay: { status: "ready" },
    aggregation: { status: "ready" },
    real_source: {
      status: "blocked",
      reason: "无受信发布服务及坐标/质量/属性/授权核验",
    },
    environment: { status: "blocked", reason: "缺因子、模型、适用车辆核验" },
  },
  evidence: ["合成数据", "地理素材已取得；研究区域待核验"],
};
export const initialFilter: QueryFilter = {
  regions: [],
  start: 0,
  end: 3600,
  energies: ["electric", "fuel", "unknown"],
  classes: ["light", "medium", "heavy"],
  operations: ["Idle", "Cruise", "Accel", "Decel", "unknown"],
};
function random(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function generate(
  roads: Roads,
  seed = 20260922,
  count = 18000,
): TripSegment[] {
  const rng = random(seed);
  const usable = roads.features.filter(
    (r) => r.properties.length > 80 && r.properties.length < 2200,
  );
  if (!usable.length) return [];
  const vehicles: VehicleAttributes[] = Array.from(
    { length: 2400 },
    (_, i) => ({
      vehicle_token: `SYN-${i}`,
      company_label: `企业${String((i % 24) + 1).padStart(2, "0")}`,
      energy: rng() < 0.57 ? "electric" : rng() < 0.9 ? "fuel" : "unknown",
      vehicle_class: rng() < 0.65 ? "light" : rng() < 0.75 ? "medium" : "heavy",
      source: "synthetic",
    }),
  );
  return Array.from({ length: count }, (_, i) => {
    const vehicle = vehicles[i % vehicles.length];
    const r = usable[Math.floor(rng() * usable.length)];
    const reverse =
      r.properties.oneway === "-1" ||
      (r.properties.oneway !== "yes" && rng() < 0.5);
    const path = reverse
      ? [...r.geometry.coordinates].reverse()
      : r.geometry.coordinates;
    const mode = rng();
    const operation =
      mode < 0.08
        ? "Idle"
        : mode < 0.65
          ? "Cruise"
          : mode < 0.82
            ? "Accel"
            : mode < 0.97
              ? "Decel"
              : "unknown";
    const speed = operation === "Idle" ? 0 : 18 + rng() * 28;
    const duration =
      operation === "Idle"
        ? 40 + rng() * 60
        : Math.min(180, Math.max(25, r.properties.length / (speed / 3.6)));
    const start = rng() * (3600 - duration);
    const displayedPath = operation === "Idle" ? [path[0], path[0]] : path;
    return {
      render_id: `demo-segment-${i}`,
      vehicle_token: vehicle.vehicle_token,
      edge_id: `${r.properties.edge_id}-${reverse ? "reverse" : "forward"}`,
      region_ids: r.properties.region_ids,
      start,
      end: start + duration,
      path: displayedPath,
      timestamps: pathTimes(displayedPath, start, start + duration).map(
        (t, j) => (operation === "Idle" ? start + j * duration : t),
      ),
      energy: vehicle.energy,
      vehicle_class: vehicle.vehicle_class,
      operation,
      operation_mode_raw: operation === "unknown" ? null : operation,
      operation_match_status: "not_checked",
      acceleration_mps2: null,
      speed,
      event_time: operation === "Idle" ? -1 : start + duration / 2,
    };
  });
}
export class DemoDataProvider implements DataProvider {
  readonly all: TripSegment[];
  constructor(
    readonly roads: Roads,
    readonly regionData: RegionFeature[],
  ) {
    this.all = generate(roads);
  }
  async datasets() {
    return [manifest];
  }
  async manifest(id: string) {
    if (id !== manifest.dataset_id)
      throw Error("blocked：真实源尚未配置受信发布服务");
    return manifest;
  }
  async regions() {
    return this.regionData;
  }
  async query(
    filter: QueryFilter,
    query_id: string,
    signal?: AbortSignal,
  ): Promise<QuerySnapshot> {
    await Promise.resolve();
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (filter.start < 0 || filter.end > 3600 || filter.start >= filter.end)
      throw Error("时间范围超出覆盖");
    const segments = this.all.filter((s) => matches(s, filter));
    const events = segments.filter(
      (s) => s.event_time >= filter.start && s.event_time < filter.end,
    );
    return {
      query_id,
      dataset_id: manifest.dataset_id,
      data_version: manifest.data_version,
      source_kind: "synthetic",
      release_profile: "public_demo",
      time_origin_ms: manifest.time_origin_ms,
      timezone: manifest.timezone,
      geometry_method: manifest.geometry_method,
      time_method: manifest.time_method,
      coverage: manifest.coverage,
      warnings: manifest.warnings,
      filter: structuredClone(filter),
      segments,
      events,
      status: segments.length ? "ready" : "empty",
      stats: calculateStats(segments, events),
    };
  }
  async stats(snapshot: QuerySnapshot) {
    return snapshot.stats;
  }
  async trips(snapshot: QuerySnapshot) {
    return snapshot.segments;
  }
  async edgeFlows(snapshot: QuerySnapshot) {
    return aggregate(snapshot.events, snapshot.filter);
  }
}
