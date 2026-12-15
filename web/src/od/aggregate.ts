import type { OdAggregateGroup, OdAggregateResult, RoutedOdTrip } from "./contracts";

export function shanghaiDate(ms: number) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); }
export function shanghaiOrigin(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid date");
  const ms = Date.parse(`${date}T00:00:00+08:00`);
  if (!Number.isFinite(ms) || shanghaiDate(ms) !== date) throw Error("Invalid date");
  return ms;
}
/** No client API is allowed to promote controlled records by supplying its own
 * approved=true flag. This builds synthetic output or PRIVATE review output. */
export function aggregateRoutedOd(trips: RoutedOdTrip[], options: { bucketSeconds?: number; minimumGroupSize?: number; mode: "public_synthetic" | "private_review" }): OdAggregateResult {
  const bucket = options.bucketSeconds ?? 300, minimum = options.minimumGroupSize ?? 3;
  if (!Number.isInteger(bucket) || bucket < 300 || 86400 % bucket || !Number.isInteger(minimum) || minimum < 2) throw Error("Invalid aggregate disclosure thresholds");
  const kinds = new Set(trips.map(t => t.sourceKind));
  if (kinds.size > 1) throw Error("Synthetic and controlled sources cannot be mixed");
  const sourceKind = trips[0]?.sourceKind ?? "synthetic_test";
  if (sourceKind === "controlled_candidate" && options.mode !== "private_review") throw Error("Controlled candidate publication requires an external reviewed release pipeline; client-side approval is not supported");
  const groups = new Map<string, { group: OdAggregateGroup; candidates: Set<string>; contributors: Set<string>; unknownContributor: boolean }>();
  let passageCount = 0;
  const successful = trips.filter(t => t.status === "routed");
  for (const trip of successful) for (const edge of trip.baselineRoute) {
    const date = shanghaiDate(edge.estimatedStartMs), origin = shanghaiOrigin(date);
    const start = Math.floor(((edge.estimatedStartMs - origin) / 1000) / bucket) * bucket;
    const key = `${date}:${start}:${edge.arcId}`;
    let value = groups.get(key);
    if (!value) {
      value = { group: {
        id: `od-road-bucket:${key}`, edgeId: edge.edgeId, arcId: edge.arcId, direction: edge.direction,
        date, bucketStart: start, bucketEnd: start + bucket, path: edge.path, count: 0, distinctContributors: 0,
        estimatedTraversalSeconds: (edge.estimatedEndMs - edge.estimatedStartMs) / 1000,
        estimatedSpeedKmh: edge.estimatedSpeedKmh, energy: "unknown", vehicleClass: "unknown", operation: "unknown",
        regionIds: edge.regionIds, geometrySource: "routed_from_candidate_od",
      }, candidates: new Set(), contributors: new Set(), unknownContributor: false };
      groups.set(key, value);
    }
    if (value.candidates.has(trip.candidateId)) continue;
    value.candidates.add(trip.candidateId); passageCount++;
    if (trip.privacyVehicleGroup) value.contributors.add(trip.privacyVehicleGroup);
    else if (sourceKind === "synthetic_test") value.contributors.add(trip.candidateId);
    else value.unknownContributor = true;
  }
  const published: OdAggregateGroup[] = [];
  let publishedCount = 0;
  for (const { group, candidates, contributors, unknownContributor } of groups.values()) {
    // A single vehicle's repeated OD records cannot be used to fabricate k.
    if (contributors.size < minimum || unknownContributor) continue;
    group.count = candidates.size; group.distinctContributors = contributors.size;
    published.push(group); publishedCount += group.count;
  }
  return {
    groups: published.sort((a, b) => a.date.localeCompare(b.date) || a.bucketStart - b.bucketStart || a.arcId.localeCompare(b.arcId)),
    inputCandidateCount: trips.length, successfulRouteCount: successful.length,
    routedRoadPassageCount: passageCount, publishedRoadPassageCount: publishedCount,
    suppressedRoadPassageCount: passageCount - publishedCount, minimumGroupSize: minimum, sourceKind,
    suppressedGroupCount: groups.size - published.length,
    publicationStatus: sourceKind === "controlled_candidate" ? "private_review_blocked" : "synthetic_validation_only",
  };
}

/** Arc-length timestamping. Vertices are not assigned equal time intervals. */
export function lengthInterpolatedTimes(path: number[][], start: number, end: number) {
  const distances = [0];
  for (let i = 1; i < path.length; i++) {
    const latitude = (path[i][1] + path[i - 1][1]) * Math.PI / 360;
    const x = (path[i][0] - path[i - 1][0]) * Math.cos(latitude), y = path[i][1] - path[i - 1][1];
    distances.push(distances[i - 1] + Math.hypot(x, y));
  }
  const total = distances.at(-1) || 1;
  return distances.map((d, i) => i === path.length - 1 ? end : start + d / total * (end - start));
}
