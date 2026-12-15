import type { Roads } from "../contracts";
import type { RoutingNetwork, Arc } from "../demo/DemoOdSchedule";
import type { OdCandidate } from "./contracts";
import { createCandidateRouter, OD_ROUTING_VERSION } from "./router";
import { aggregateRoutedOd, shanghaiOrigin } from "./aggregate";
import { pathKm } from "../emissions/DemoEmissionProvider";

export const OD_VALIDATION_DATASET = "od_route_synthetic_validation_v1";
export const OD_VALIDATION_DATES = ["2025-01-15", "2025-01-16"] as const;
export function roadsFromRoutingNetwork(network: RoutingNetwork): Roads {
  return { type: "FeatureCollection", features: network.ways.map(w => ({
    type: "Feature", geometry: { type: "LineString", coordinates: w.coordinates }, properties: {
      edge_id: w.id, name: "", highway: w.tags.highway, oneway: w.tags.oneway || "no",
      length: pathKm(w.coordinates) * 1000, region_ids: [], layer: w.tags.layer, bridge: w.tags.bridge, tunnel: w.tags.tunnel,
    },
  })) };
}
/** Fixed validation fixtures derived only from public OSM topology. No random
 * demand, VIN, observed candidate coordinates or observed dates are embedded. */
export function buildSyntheticValidationDataset(network: RoutingNetwork, roads = roadsFromRoutingNetwork(network), date: string = OD_VALIDATION_DATES[0]) {
  if (!OD_VALIDATION_DATES.includes(date as typeof OD_VALIDATION_DATES[number])) throw Error("合成OD验证样例仅有列明的两个测试日期；它们不代表源观测日期。");
  const origin = shanghaiOrigin(date), router = createCandidateRouter(network, roads);
  const anchors = router.graph.arcs.filter(a => /^(primary|secondary|tertiary)/.test(a.level)).sort((a, b) => a.id.localeCompare(b.id));
  const fixtures: { origin: number[]; destination: number[] }[] = [];
  for (let probe = 0; probe < 96 && fixtures.length < 4; probe++) {
    const first = anchors[Math.floor(probe * anchors.length / 96)];
    if (!first || fixtures.some(f => pathKm([f.origin, first.a]) < 0.3)) continue;
    const trace: Arc[] = [first], visited = new Set([first.from, first.to]);
    let length = first.meters;
    for (let step = 0; step < 160 && length < 1300; step++) {
      const previous = trace.at(-1)!;
      const next = (router.graph.outgoing.get(previous.to) || []).filter(a => router.graph.allowed(previous, a) && !visited.has(a.to))
        .sort((a, b) => b.meters - a.meters || a.id.localeCompare(b.id))[0];
      if (!next) break;
      trace.push(next); visited.add(next.to); length += next.meters;
    }
    const destination = trace.at(-1)!.b;
    if (pathKm([first.a, destination]) < 0.35) continue;
    const trial: OdCandidate = {
      candidateId: `SYNTHETIC-VALIDATION-PROBE-${probe}`, sourceBatch: "synthetic-validation-only", sourceKind: "synthetic_test",
      origin: first.a as [number, number], destination: destination as [number, number],
      departureObservedMs: origin + 8 * 3600000, arrivalObservedMs: origin + 8 * 3600000 + 1800000,
      straightLineDistanceM: pathKm([first.a, destination]) * 1000, basicConnectionPass: true, blockReasons: [], rawTravelTrajectoryChecked: false,
    };
    if (router.route(trial).status === "routed") fixtures.push({ origin: first.a, destination });
  }
  if (!fixtures.length) throw Error("已加载有向路网无法提供合成OD验证路径；未生成直线替代路线。");
  const candidates: OdCandidate[] = fixtures.flatMap((fixture, pair) => Array.from({ length: 6 }, (_, member) => {
    const departure = origin + 8 * 3600000 + (member * 23 + pair * 13) * 1000;
    return {
      candidateId: `SYNTHETIC-OD-VALIDATION-${pair}-${member}`, sourceBatch: "synthetic-validation-only", sourceKind: "synthetic_test",
      origin: fixture.origin as [number, number], destination: fixture.destination as [number, number],
      departureObservedMs: departure, arrivalObservedMs: departure + 1800000,
      straightLineDistanceM: pathKm([fixture.origin, fixture.destination]) * 1000,
      basicConnectionPass: true, blockReasons: [], rawTravelTrajectoryChecked: false,
      privacyVehicleGroup: `SYNTHETIC-CONTRIBUTOR-${pair}-${member}`,
    };
  }));
  const routes = router.routeBatch(candidates), aggregate = aggregateRoutedOd(routes, { mode: "public_synthetic", minimumGroupSize: 3 });
  return {
    datasetId: OD_VALIDATION_DATASET, date, availableDates: [...OD_VALIDATION_DATES], timeOriginMs: origin,
    networkVersion: network.version, version: `${OD_ROUTING_VERSION}:${network.version}:${date}:fixed-validation-v1`,
    routes, groups: aggregate.groups, aggregate,
    coverage: { start: 8 * 3600, end: 9 * 3600 },
    summary: { candidateCount: candidates.length, qualityPassedCount: candidates.length, successfulRouteCount: routes.filter(r => r.status === "routed").length,
      failedRouteCount: routes.filter(r => r.status !== "routed").length, roadPassageCount: aggregate.routedRoadPassageCount, aggregateGroupCount: aggregate.groups.length },
    warnings: ["合成OD验证样例；不来自return_small.zip、不代表实际2025观测或完整OD数据。", "每组六个独立合成测试贡献者用于聚合权重验收；不用于补足真实候选数量。", "仅展示方向道路×5分钟桶聚合；粒子是统计代表，不是可回溯单车。", "道路速度为明确假设；属性及运行模式均未知，无排放或政策效果结论。"],
  };
}
