import type { Roads } from "../contracts";
import { buildGraph, searchGraph, type Arc, type RoutingNetwork } from "../demo/DemoOdSchedule";
import { pathKm } from "../emissions/DemoEmissionProvider";
import type { OdCandidate, OdQualityOptions, RoutedOdTrip, RoutedOdEdge } from "./contracts";

export const OD_ROUTING_VERSION = "candidate-node-route-v2-ground-access";
type AccessVersion = typeof OD_ROUTING_VERSION | "candidate-node-route-v1";
export const defaultOdQuality: OdQualityOptions = {
  minimumDistanceM: 300, minimumDurationSeconds: 60, maximumDurationSeconds: 36 * 3600,
  maximumStraightLineSpeedKmh: 100, maximumSnapDistanceM: 75,
  ambiguousSnapToleranceM: 5, maximumRouteMeters: 80000,
  routeTimeToleranceRatio: 1.5, cacheEntries: 256,
};
const roadSpeeds = [["motorway",45],["trunk",45],["primary",35],["secondary",30],["tertiary",25],["service",12]] as const;
const otherRoadSpeed = 18;
export const maxReferenceSpeed = Math.max(otherRoadSpeed,...roadSpeeds.map(([,v])=>v));
export const estimatedRoadSpeed = (level:string) => roadSpeeds.find(([prefix])=>level.startsWith(prefix))?.[1] ?? otherRoadSpeed;
export function lowerBoundSeconds(meters:number, certifiedMaximum:number|null) {
  return certifiedMaximum!==null && Number.isFinite(certifiedMaximum) && certifiedMaximum>0 ? meters*3.6/certifiedMaximum : 0;
}
const coordinateValid = (p: number[]) => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
const meters = (a: number[], b: number[]) => pathKm([a, b]) * 1000;
const legacyGroundWay = (tags: Record<string, string>) =>
  !["yes", "true", "1"].includes(tags.bridge) && !["yes", "true", "1", "building_passage"].includes(tags.tunnel) &&
  (!tags.layer || Number(tags.layer) === 0) && !tags.level;

/** Conservative ground-level node access: never join roads at planar crossings.
 * Elevated/tunnel endpoints need independent access evidence and are rejected.
 * The public map may show much more geography than this routing graph covers. */
export function createCandidateRouter(network: RoutingNetwork, roads: Roads, options: Partial<OdQualityOptions> = {}, version: AccessVersion = OD_ROUTING_VERSION) {
  const settings = { ...defaultOdQuality, ...options };
  if (Object.values(settings).some(n => !Number.isFinite(n) || n < 0) || settings.cacheEntries < 1) throw Error("Invalid OD quality options");
  const graph = buildGraph(network, roads);
  const ways = new Map(network.ways.map(w => [w.id, w]));
  const nodes = new Map<string, number[]>();
  for (const arc of graph.arcs) {
    const tags = ways.get(arc.way)?.tags;
    if (!tags) continue;
    const ground = version === "candidate-node-route-v1" ? legacyGroundWay(tags) :
      (!tags.bridge || tags.bridge === "no") && (!tags.tunnel || tags.tunnel === "no") &&
      (!tags.layer || tags.layer === "0") && !tags.level;
    if (ground) {
      nodes.set(arc.from, arc.a); nodes.set(arc.to, arc.b);
    }
  }
  const grid = new Map<string, string[]>();
  const cellSize = Math.max(0.0002, settings.maximumSnapDistanceM / 111000);
  const cell = (p: number[]) => [Math.floor(p[0] / cellSize), Math.floor(p[1] / cellSize)];
  for (const [id, p] of nodes) {
    const key = cell(p).join(":"); grid.set(key, [...(grid.get(key) || []), id]);
  }
  const snap = (p: number[]) => {
    const [x, y] = cell(p), matches: { id: string; distance: number }[] = [];
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++)
      for (const id of grid.get(`${x + dx}:${y + dy}`) || []) {
        const distance = meters(p, nodes.get(id)!);
        if (distance <= settings.maximumSnapDistanceM) matches.push({ id, distance });
      }
    matches.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
    if (!matches.length) return null;
    const first = matches[0], other = matches[1];
    // Exact node coordinates are deterministic. Two differently keyed nodes at
    // almost the same coordinate remain ambiguous, rather than being merged.
    const ambiguous = !!other && other.distance - first.distance < settings.ambiguousSnapToleranceM &&
      (first.distance > 0.05 || other.distance < 0.05);
    return { ...first, ambiguous };
  };
  const cache = new Map<string, Arc[] | null>();
  let cacheHits = 0;
  const route = (candidate: OdCandidate): RoutedOdTrip => {
    const result: RoutedOdTrip = {
      candidateId: candidate.candidateId, sourceBatch: candidate.sourceBatch, sourceKind: candidate.sourceKind,
      status: "quality_rejected", reasons: [], warnings: [
        "候选停车配对不是确认运输活动；路径为路网推演，不是历史GPS轨迹。",
        "接入仅验证地面道路节点距离，停车场出口和实际道路可达性未经实地核验。",
        `路网限制覆盖：${network.restrictionCoverage}；未知车辆属性及未提供的限高限重不作真实通行许可。`,
      ],
      originSnapDistanceM: null, destinationSnapDistanceM: null,
      departureObservedMs: candidate.departureObservedMs, arrivalObservedMs: candidate.arrivalObservedMs,
      geometrySource: "routed_from_candidate_od", actualGpsPathVerified: false,
      rawTravelTrajectoryChecked: candidate.rawTravelTrajectoryChecked,
      vehicleClass: "unknown", energyType: "unknown", activityPurpose: "unknown",
      networkVersion: network.version, ruleVersion: "loaded-osm-directions-and-turns-only", routingVersion: version,
      policyRoute: { status: "blocked", reason: "候选车辆属性和相应历史政策版本未核验；只提供基准路网推演，未默认豁免或补造政策路径。" },
      baselineRoute: [], lengthM: 0, estimatedDurationSeconds: 0, privacyVehicleGroup: candidate.privacyVehicleGroup,
    };
    if (!coordinateValid(candidate.origin) || !coordinateValid(candidate.destination)) result.reasons.push("invalid_coordinates");
    if (![candidate.departureObservedMs, candidate.arrivalObservedMs].every(Number.isFinite)) result.reasons.push("invalid_observed_time");
    const duration = (candidate.arrivalObservedMs - candidate.departureObservedMs) / 1000;
    if (duration <= 0) result.reasons.push("invalid_time_order");
    if (duration > settings.maximumDurationSeconds) result.reasons.push("candidate_interval_too_long");
    if (duration < settings.minimumDurationSeconds) result.reasons.push("candidate_interval_too_short");
    const distance = result.reasons.includes("invalid_coordinates") ? NaN : meters(candidate.origin, candidate.destination);
    if (distance < settings.minimumDistanceM) result.reasons.push("near_zero_or_short_displacement");
    if (Number.isFinite(distance) && duration > 0 && distance / duration * 3.6 > settings.maximumStraightLineSpeedKmh) result.reasons.push("minimum_speed_infeasible");
    if (!candidate.basicConnectionPass) result.reasons.push("source_connection_failed");
    if (candidate.blockReasons.length) result.reasons.push("source_blocked");
    if (candidate.quality?.status === "rejected") result.reasons.push(...candidate.quality.reasons);
    if (result.reasons.length) return result;
    const o = snap(candidate.origin), d = snap(candidate.destination);
    result.originSnapDistanceM = o?.distance ?? null; result.destinationSnapDistanceM = d?.distance ?? null;
    if (!o || !d) { result.status = "outside_network"; result.reasons.push("no_ground_access_node_within_tolerance"); return result; }
    if (o.ambiguous || d.ambiguous) { result.status = "ambiguous_access"; result.reasons.push("multiple_access_nodes_or_layers_unverified"); return result; }
    if (o.id === d.id) { result.status = "same_access_node"; result.reasons.push("same_network_access_node"); return result; }
    const key = JSON.stringify([network.version, network.sourceSha256, version, o.id, d.id, settings.maximumRouteMeters, "baseline:loaded-direction-turns"]);
    let arcs: Arc[] | null;
    if (cache.has(key)) { arcs = cache.get(key)!; cache.delete(key); cache.set(key, arcs); cacheHits++; }
    else {
      arcs = searchGraph(graph, o.id, d.id, undefined, settings.maximumRouteMeters, arc => arc.meters);
      cache.set(key, arcs);
      while (cache.size > settings.cacheEntries) cache.delete(cache.keys().next().value!);
    }
    if (!arcs?.length) { result.status = "directed_path_unavailable"; result.reasons.push("no_directed_path_within_loaded_network_or_distance_budget"); return result; }
    let time = candidate.departureObservedMs;
    const edges: RoutedOdEdge[] = arcs.map(arc => {
      const speed = estimatedRoadSpeed(arc.level), start = time;
      time += arc.meters / (speed / 3.6) * 1000;
      return { arcId: arc.id, edgeId: `${arc.way}-${arc.reverse ? "reverse" : "forward"}`, direction: arc.reverse ? "reverse" : "forward", from: arc.from, to: arc.to, path: [arc.a, arc.b], lengthM: arc.meters, estimatedSpeedKmh: speed, estimatedStartMs: start, estimatedEndMs: time, regionIds: arc.regions };
    });
    result.status = "routed"; result.baselineRoute = edges;
    result.lengthM = arcs.reduce((sum, arc) => sum + arc.meters, 0);
    result.estimatedDurationSeconds = (time - candidate.departureObservedMs) / 1000;
    if (result.estimatedDurationSeconds > duration * settings.routeTimeToleranceRatio)
      result.warnings.push("候选时间间隔小于道路估算行程时间；动画保留估算时长，不强制追赶候选到达时刻。");
    if (Math.abs(distance - candidate.straightLineDistanceM) > Math.max(50, distance * 0.1))
      result.warnings.push("源直线距离与重新计算距离存在差异；质量判断使用重新计算值。");
    return result;
  };
  return { graph, settings, route, routeBatch: (candidates: OdCandidate[]) => candidates.map(route), diagnostics: () => ({ nodes: nodes.size, arcs: graph.arcs.length, rejectedSourceFeatures: graph.rejected.length, cacheSize: cache.size, cacheHits }) };
}
