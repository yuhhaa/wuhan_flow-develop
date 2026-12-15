import { roadClass } from "../map/RoadHierarchyPolicy";
import type { FeatureCollection, LineString } from "geojson";
import type { QuerySnapshot, Roads } from "../contracts";
export const ROAD_BUCKET_SECONDS = 300;
export const ROAD_NETWORK_VERSION = "osm-hankou-2026-09-22";
export interface RoadActivity {
  query_id: string;
  network_version: string;
  region_version: string;
  geometry: FeatureCollection<
    LineString,
    { edges: string[]; roadClass: string; connector: boolean }
  >;
  buckets: Map<number, Map<string, number>>;
  maximum: number;
  skipped: number;
  directedEdges: number;
  eventCount: number;
}
const pairKey = (a: number[], b: number[]) =>
  JSON.stringify(a < b ? [a, b] : [b, a]);
const cache = new WeakMap<
  QuerySnapshot,
  { roads: Roads; value: RoadActivity }
>();
/** Geometry is the union of query-clipped, verified OSM path portions. Opposite
 * directions share a visual stroke but their event counts always stay separate. */
export function buildRoadActivity(
  snapshot: QuerySnapshot,
  roads: Roads,
): RoadActivity {
  const old = cache.get(snapshot);
  if (old?.roads === roads) return old.value;
  const properties = new Map(
    roads.features.map((r) => [r.properties.edge_id, r.properties]),
  );
  const network = new Map(
    roads.features.map((r) => [
      r.properties.edge_id,
      r.geometry.coordinates
        .slice(1)
        .map((b, i) => ({ a: r.geometry.coordinates[i], b })),
    ]),
  );
  const fraction = (p: number[], a: number[], b: number[]) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length2 = dx * dx + dy * dy;
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2;
    return t >= -1e-8 &&
      t <= 1 + 1e-8 &&
      Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < 1e-9
      ? Math.max(0, Math.min(1, t))
      : null;
  };
  // Only OD links whose actual node-connected route joins a major corridor qualify.
  const connectors = new Set<string>();
  for (const v of snapshot.odSchedule?.vehicles || [])
    for (const path of [v.outbound, v.inbound])
      path.forEach((a, i) => {
        if (
          a.level.endsWith("_link") &&
          [path[i - 1], path[i + 1]].some(
            (n) => n && ["motorway", "trunk", "primary"].includes(n.level),
          )
        )
          connectors.add(a.way);
      });
  const pieces = new Map<
    string,
    {
      a: number[];
      b: number[];
      intervals: [number, number][];
      edges: Set<string>;
    }
  >();
  const known = new Set<string>();
  let skipped = 0;
  for (const s of snapshot.segments) {
    const road = network.get(s.edge_id.replace(/-(forward|reverse)$/, ""));
    let valid = false;
    for (let i = 0; i < s.path.length - 1; i++) {
      const a = s.path[i],
        b = s.path[i + 1];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      const source = road?.find(
        (pair) =>
          fraction(a, pair.a, pair.b) !== null &&
          fraction(b, pair.a, pair.b) !== null,
      );
      if (!source) continue; // Both endpoints must lie on one original OSM primitive: no chords across a bend.
      const t0 = s.timestamps[i],
        t1 = s.timestamps[i + 1];
      const start = Math.max(snapshot.filter.start, t0),
        end = Math.min(snapshot.filter.end, t1);
      if (end <= start || t1 <= t0) continue;
      valid = true;
      const reverse = !(source.a < source.b),
        key = pairKey(source.a, source.b);
      const ca = reverse ? source.b : source.a,
        cb = reverse ? source.a : source.b;
      const fa = fraction(a, ca, cb)!,
        fb = fraction(b, ca, cb)!;
      const f0 = fa + ((fb - fa) * (start - t0)) / (t1 - t0),
        f1 = fa + ((fb - fa) * (end - t0)) / (t1 - t0);
      const lo = Math.min(f0, f1),
        hi = Math.max(f0, f1);
      const part = pieces.get(key) || {
        a: ca,
        b: cb,
        intervals: [],
        edges: new Set<string>(),
      };
      if (
        !(
          part.intervals.length === 1 &&
          part.intervals[0][0] === 0 &&
          part.intervals[0][1] === 1
        )
      ) {
        if (lo === 0 && hi === 1) part.intervals = [[0, 1]];
        else part.intervals.push([lo, hi]);
      }
      part.edges.add(s.edge_id);
      pieces.set(key, part);
    }
    if (valid) known.add(s.edge_id);
    else if (s.path.some((p) => p[0] !== s.path[0][0] || p[1] !== s.path[0][1]))
      skipped++;
  }
  const geometry: RoadActivity["geometry"] = {
    type: "FeatureCollection",
    features: [],
  };
  for (const p of pieces.values()) {
    const merged: [number, number][] = [];
    for (const interval of p.intervals.sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1);
      if (last && interval[0] <= last[1] + 1e-10)
        last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    const position = (t: number) => p.a.map((n, i) => n + (p.b[i] - n) * t);
    for (const [lo, hi] of merged)
      geometry.features.push({
        type: "Feature",
        id: geometry.features.length,
        properties: {
          edges: [...p.edges],
          roadClass: roadClass({
            ...properties.get(
              [...p.edges][0].replace(/-(forward|reverse)$/, ""),
            ),
          }),
          connector: [...p.edges].some((e) =>
            connectors.has(e.replace(/-(forward|reverse)$/, "")),
          ),
        },
        geometry: {
          type: "LineString",
          coordinates: [position(lo), position(hi)],
        },
      });
  }
  const buckets = new Map<number, Map<string, number>>(),
    seen = new Set<string>();
  let maximum = 0;
  for (const event of snapshot.events) {
    // In registered demo packages a render_id is exactly one independent passage event.
    if (
      seen.has(event.render_id) ||
      event.event_time < snapshot.filter.start ||
      event.event_time >= snapshot.filter.end
    )
      continue;
    seen.add(event.render_id);
    if (!known.has(event.edge_id)) continue;
    const bucket =
      Math.floor(event.event_time / ROAD_BUCKET_SECONDS) * ROAD_BUCKET_SECONDS;
    const counts = buckets.get(bucket) || new Map<string, number>();
    const count = (counts.get(event.edge_id) || 0) + 1;
    counts.set(event.edge_id, count);
    buckets.set(bucket, counts);
    maximum = Math.max(maximum, count);
  }
  const value = {
    query_id: snapshot.query_id,
    network_version: snapshot.road_network_version || ROAD_NETWORK_VERSION,
    region_version: snapshot.region_version || "unknown",
    geometry,
    buckets,
    maximum,
    skipped,
    directedEdges: known.size,
    eventCount: seen.size,
  };
  cache.set(snapshot, { roads, value });
  return value;
}
export function roadBucketValues(activity: RoadActivity, time: number) {
  const counts = activity.buckets.get(
    Math.floor(time / ROAD_BUCKET_SECONDS) * ROAD_BUCKET_SECONDS,
  );
  return activity.geometry.features.map((f) =>
    Math.max(0, ...f.properties.edges.map((e) => counts?.get(e) || 0)),
  );
}
