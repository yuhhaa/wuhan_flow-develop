import type { QuerySnapshot } from "../contracts";
import { queryDistanceKm } from "./queryDistance";
/** All totals derive from the same schedule; no render-time counters. */
export function adaptDemoStats(snapshot: QuerySnapshot) {
  if (snapshot.activity_index_status === "loading" || snapshot.activity_index_status === "failed")
    return snapshot;
  if (snapshot.stats.vehicles.status === "unconfigured") {
    snapshot.stats.trips = {
      ...snapshot.stats.segments,
      unit: "有向行程",
      method_version: "od-v1-overlapping-distinct-trip-id",
    };
    return snapshot;
  }
  const seen = new Set<string>();
  snapshot.events = snapshot.events.filter((s) => {
    if (seen.has(s.render_id)) return false;
    seen.add(s.render_id);
    return true;
  });
  let meters = 0,
    seconds = 0;
  const distanceKm = queryDistanceKm(snapshot.filter);
  for (const segment of snapshot.segments) {
    if (segment.trip_id) {
      meters += distanceKm(segment) * 1000;
      seconds += Math.min(segment.end, snapshot.filter.end) - Math.max(segment.start, snapshot.filter.start);
    }
  }
  snapshot.stats.meanSpeed = {
    ...snapshot.stats.meanSpeed,
    value: seconds
      ? (meters / seconds) * 3.6
      : snapshot.segments.length
        ? 0
        : null,
    method_version: "od-v1-moving-distance-over-time",
  };
  snapshot.stats.trips = {
    ...snapshot.stats.segments,
    value: new Set(
      snapshot.segments.flatMap((s) => (s.trip_id ? [s.trip_id] : [])),
    ).size,
    unit: "有向行程",
    method_version: "od-v1-overlapping-distinct-trip-id",
  };
  return snapshot;
}
