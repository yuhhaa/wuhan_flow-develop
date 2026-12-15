import type {
  TripSegment,
  QueryFilter,
  EdgeFlow,
  Stats,
  MetricValue,
} from "../contracts";
export const overlaps = (s: TripSegment, f: QueryFilter) =>
  s.start < f.end && s.end > f.start;
export function matches(s: TripSegment, f: QueryFilter) {
  return (
    overlaps(s, f) &&
    (!f.vehicleTokens?.length || f.vehicleTokens.includes(s.vehicle_token)) &&
    (!f.regions.length || f.regions.some((r) => s.region_ids.includes(r))) &&
    f.energies.includes(s.energy) &&
    f.classes.includes(s.vehicle_class) &&
    f.operations.includes(s.operation)
  );
}
export function positionAt(
  s: Pick<TripSegment, "path" | "timestamps">,
  time: number,
): number[] {
  let i = 0,
    hi = s.timestamps.length - 1;
  while (i + 1 < hi) {
    const mid = (i + hi) >> 1;
    if (s.timestamps[mid] <= time) i = mid;
    else hi = mid;
  }
  const a = s.timestamps[i],
    b = s.timestamps[i + 1];
  const p = Math.max(0, Math.min(1, (time - a) / (b - a || 1)));
  return s.path[i].map((v, j) => v + (s.path[i + 1][j] - v) * p);
}
export function clipSegment(
  s: TripSegment,
  start: number,
  end: number,
): TripSegment {
  const a = Math.max(start, s.start),
    b = Math.min(end, s.end);
  const indices = s.timestamps
    .map((t, i) => ({ t, i }))
    .filter((v) => v.t > a && v.t < b);
  return {
    ...s,
    start: a,
    end: b,
    path: [
      positionAt(s, a),
      ...indices.map((v) => s.path[v.i]),
      positionAt(s, b),
    ],
    timestamps: [a, ...indices.map((v) => v.t), b],
  };
}
export function aggregate(
  events: TripSegment[],
  filter: QueryFilter,
): EdgeFlow[] {
  const groups = new Map<string, EdgeFlow>();
  for (const s of events) {
    const start = Math.max(filter.start, Math.floor(s.event_time / 300) * 300),
      end = Math.min(filter.end, Math.floor(s.event_time / 300) * 300 + 300);
    const key = JSON.stringify([s.edge_id, start, s.energy, s.vehicle_class]);
    const old = groups.get(key);
    if (old) old.count++;
    else
      groups.set(key, {
        edge_id: s.edge_id,
        bucket_start: start,
        bucket_end: end,
        energy: s.energy,
        vehicle_class: s.vehicle_class,
        count: 1,
        path: s.path,
      });
  }
  return [...groups.values()];
}
export interface Particle {
  vehicleClass?: string;
  edgeId?: string;
  alpha?: number;
  id: string;
  path: number[][];
  timestamps: number[];
  start: number;
  end: number;
  weight: number;
  energy: TripSegment["energy"];
  operation: TripSegment["operation"];
  speed: number;
}
// Neutral volume rendering groups categories after filtering. Directions and
// their complete event counts stay separate; only the display grouping changes.
export function volumeFlows(flows: EdgeFlow[]): EdgeFlow[] {
  const grouped = new Map<string, EdgeFlow>();
  for (const flow of flows) {
    const key = JSON.stringify([
      flow.edge_id,
      flow.bucket_start,
      flow.bucket_end,
      flow.path,
    ]);
    const existing = grouped.get(key);
    if (existing) existing.count += flow.count;
    else
      grouped.set(key, {
        ...flow,
        energy: "unknown",
        vehicle_class: "unknown",
      });
  }
  return [...grouped.values()];
}
export function pathTimes(path: number[][], start: number, end: number) {
  const distances = [0];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    distances.push(
      distances[i - 1] + Math.hypot((a[0] - b[0]) * 0.861, a[1] - b[1]),
    );
  }
  return distances.map((d, i) =>
    i === 0
      ? start
      : i === distances.length - 1
        ? end
        : start + ((end - start) * d) / (distances.at(-1) || 1),
  );
}
export function weightedParticles(
  flows: EdgeFlow[],
  weight: number,
): Particle[] {
  if (!Number.isInteger(weight) || weight < 1) throw Error("Invalid weight");
  return flows.flatMap((g, gi) => {
    const count = Math.ceil(g.count / weight);
    return Array.from({ length: count }, (_, i) => {
      const crossing =
        g.bucket_start + ((i + 0.5) * (g.bucket_end - g.bucket_start)) / count;
      const duration = Math.min(75, (g.bucket_end - g.bucket_start) / 2);
      const start = crossing - duration / 2,
        end = crossing + duration / 2;
      return {
        id: `p-${gi}-${i}`,
        path: g.path,
        timestamps: pathTimes(g.path, start, end),
        start,
        end,
        weight: Math.min(weight, g.count - i * weight),
        energy: g.energy,
        operation: "unknown" as const,
        speed: 30,
      };
    });
  });
}
export function calculateStats(
  segments: TripSegment[],
  events: TripSegment[],
  end = 3600,
): Stats {
  const metric = (value: number | null, unit: string): MetricValue => ({
    value,
    unit,
    status: value === null ? "empty" : "ready",
    reason: value === null ? "当前查询无片段" : undefined,
    method_version: "synthetic-query-v1",
  });
  const energy = { electric: 0, fuel: 0, unknown: 0 };
  const operation = { Idle: 0, Cruise: 0, Accel: 0, Decel: 0, unknown: 0 };
  const trend = Array<number>(Math.ceil(end / 300)).fill(0);
  const vehicles = new Map<string, TripSegment>();
  for (const s of segments) {
    vehicles.set(s.vehicle_token, s);
    operation[s.operation]++;
  }
  for (const s of vehicles.values()) energy[s.energy]++;
  for (const s of events)
    trend[Math.min(trend.length - 1, Math.floor(s.event_time / 300))]++;
  return {
    vehicles: metric(vehicles.size, "辆"),
    segments: metric(segments.length, "段"),
    passages: metric(events.length, "模拟车次"),
    meanSpeed: metric(
      segments.length
        ? segments.reduce((a, s) => a + s.speed, 0) / segments.length
        : null,
      "km/h",
    ),
    energy,
    operation,
    trend,
  };
}
export class QueryGate {
  private revision = 0;
  next() {
    return ++this.revision;
  }
  accept(id: number) {
    return id === this.revision;
  }
}
