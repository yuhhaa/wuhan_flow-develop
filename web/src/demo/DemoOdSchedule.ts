import { splitMotionOperations } from "./MotionOperations";
import { vehicleClasses } from "../filters/dictionaries";
import type { Roads, TripSegment, Energy } from "../contracts";
import { pathKm } from "../emissions/DemoEmissionProvider";
import { positionAt } from "../traffic/engine";
export const OD_DATASET = "demo_wuhan_od_cycles_v1";
export const OD_VERSION = "od-v1-seed-20260927-envelope-5m-window-1800";
export const CONTINUOUS_DATASET = "demo_wuhan_continuous_v2";
export type Phase =
  | "origin_dwell"
  | "outbound"
  | "destination_dwell"
  | "inbound";
export interface RoutingNetwork {
  version: string;
  sourceSha256: string;
  restrictionCoverage: string;
  ways: {
    id: string;
    nodes: string[];
    coordinates: number[][];
    tags: Record<string, string>;
  }[];
  restrictions: {
    id: string;
    tags: Record<string, string>;
    members: { type: string; ref: string; role: string }[];
  }[];
}
export interface Arc {
  id: string;
  way: string;
  from: string;
  to: string;
  a: number[];
  b: number[];
  meters: number;
  level: string;
  reverse: boolean;
  oneway: boolean;
  regions: string[];
}
export interface Graph {
  arcs: Arc[];
  outgoing: Map<string, Arc[]>;
  allowed: (previous: Arc | undefined, next: Arc) => boolean;
  rejected: string[];
}
const drivable = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "service",
  "motorway_link",
  "trunk_link",
  "primary_link",
  "secondary_link",
  "tertiary_link",
]);
export function buildGraph(network: RoutingNetwork, roads: Roads): Graph {
  const loaded = new Map(roads.features.map((r) => [r.properties.edge_id, r]));
  const arcs: Arc[] = [],
    outgoing = new Map<string, Arc[]>(),
    rejected: string[] = [];
  const blockedWays = new Set<string>();
  const turns: { from: string; to: string; via: string; only: boolean }[] = [];
  for (const r of network.restrictions) {
    const from = r.members.find((m) => m.role === "from"),
      to = r.members.find((m) => m.role === "to"),
      via = r.members.filter((m) => m.role === "via");
    const rule = r.tags["restriction:hgv"] || r.tags.restriction;
    if (
      from?.type === "way" &&
      to?.type === "way" &&
      via.length === 1 &&
      via[0].type === "node" &&
      /^(no_|only_)/.test(rule) &&
      !Object.keys(r.tags).some((k) => k.includes("conditional"))
    ) {
      turns.push({
        from: `osm-${from.ref}`,
        to: `osm-${to.ref}`,
        via: via[0].ref,
        only: rule.startsWith("only_"),
      });
    } else {
      r.members
        .filter((m) => m.type === "way")
        .forEach((m) => blockedWays.add(`osm-${m.ref}`));
      rejected.push(
        `restriction-${r.id}: unsupported relation; involved ways excluded`,
      );
    }
  }
  for (const w of network.ways) {
    const r = loaded.get(w.id),
      t = w.tags;
    if (
      !r ||
      blockedWays.has(w.id) ||
      !drivable.has(t.highway) ||
      [t.access, t.vehicle, t.motor_vehicle, t.motorcar, t.hgv].some((v) =>
        ["no", "private", "destination", "delivery"].includes(v),
      ) ||
      Object.keys(t).some((k) => k.includes("conditional"))
    )
      continue;
    if (
      JSON.stringify(r.geometry.coordinates) !==
        JSON.stringify(w.coordinates) ||
      w.nodes.length !== w.coordinates.length
    ) {
      rejected.push(`${w.id}: source geometry mismatch`);
      continue;
    }
    const direction =
      t.oneway ??
      (t.junction === "roundabout" || t.highway === "motorway" ? "yes" : "no"); // OSM default, explicitly applied to verified OSM source only.
    if (!["yes", "1", "true", "-1", "no", "0", "false"].includes(direction)) {
      rejected.push(`${w.id}: unsupported direction ${direction}`);
      continue;
    }
    const forward = direction !== "-1",
      reverse = ["no", "0", "false", "-1"].includes(direction);
    for (let i = 0; i < w.nodes.length - 1; i++) {
      const a = w.coordinates[i],
        b = w.coordinates[i + 1],
        meters = pathKm([a, b]) * 1000;
      if (meters < 0.01) continue;
      for (const rev of [false, true]) {
        if (rev ? !reverse : !forward) continue;
        const arc: Arc = {
          id: `${w.id}:${i}:${rev ? "r" : "f"}`,
          way: w.id,
          from: w.nodes[rev ? i + 1 : i],
          to: w.nodes[rev ? i : i + 1],
          a: rev ? b : a,
          b: rev ? a : b,
          meters,
          level: t.highway,
          reverse: rev,
          oneway: !(forward && reverse),
          regions: r.properties.region_ids,
        };
        arcs.push(arc);
        outgoing.set(arc.from, [...(outgoing.get(arc.from) || []), arc]);
      }
    }
  }
  const turnIndex = new Map<string, typeof turns>();
  for (const turn of turns) {
    const key = `${turn.from}|${turn.via}`, list = turnIndex.get(key) || [];
    list.push(turn); turnIndex.set(key, list);
  }
  const allowed = (previous: Arc | undefined, next: Arc) => {
    if (!previous) return true;
    if (previous.to !== next.from || previous.from === next.to) return false; // no invented U-turns
    return (turnIndex.get(`${previous.way}|${next.from}`) || [])
      .every((r) => (r.only ? next.way === r.to : next.way !== r.to));
  };
  return { arcs, outgoing, allowed, rejected };
}
/** Edge-state Dijkstra: node IDs establish connectivity, not 2D intersections. */
export function route(
  graph: Graph,
  origin: string,
  destination: string,
  previous?: Arc,
  maxMeters = 4500,
): Arc[] | null {
  const target = graph.outgoing.get(destination)?.[0]?.a;
  return searchGraph(graph, origin, destination, previous, maxMeters, (next) => next.meters,
    target ? arc => pathKm([arc.b, target]) * 999 : undefined);
}
/** Heap Dijkstra over directed edges. Paths are linked until a destination is
 * reached; searching a city graph never copies every partial path. */
export function searchGraph(
  graph: Graph, origin: string, destination: string, previous: Arc | undefined,
  maximum: number, costOf: (next: Arc, previous: Arc | undefined, elapsed: number) => number | null,
  heuristic?: (arc: Arc) => number,
): Arc[] | null {
  type Entry = { node: string; cost: number; rank: number; previous?: Arc; parent?: Entry };
  const queue: Entry[] = [{ node: origin, cost: 0, rank: 0, previous }];
  const best = new Map<string, number>();
  const push = (value: Entry) => {
    let i = queue.length; queue.push(value);
    while (i) { const p = (i - 1) >> 1; if (queue[p].rank <= value.rank) break; queue[i] = queue[p]; i = p; }
    queue[i] = value;
  };
  const pop = () => {
    const result = queue[0], last = queue.pop()!;
    if (queue.length) {
      let i = 0;
      while (i * 2 + 1 < queue.length) {
        let c = i * 2 + 1; if (c + 1 < queue.length && queue[c + 1].rank < queue[c].rank) c++;
        if (queue[c].rank >= last.rank) break; queue[i] = queue[c]; i = c;
      }
      queue[i] = last;
    }
    return result;
  };
  while (queue.length) {
    const item = pop();
    if (item.previous && item.parent && item.cost > (best.get(item.previous.id) ?? Infinity)) continue;
    if (item.node === destination && item.parent) {
      const path: Arc[] = []; let current: Entry | undefined = item;
      while (current?.parent) { path.push(current.previous!); current = current.parent; }
      return path.reverse();
    }
    if (item.cost > maximum) continue;
    for (const next of graph.outgoing.get(item.node) || []) {
      if (!graph.allowed(item.previous, next)) continue;
      const duration = costOf(next, item.previous, item.cost);
      if (duration === null) continue;
      const cost = item.cost + duration;
      if (cost > maximum || cost >= (best.get(next.id) ?? Infinity)) continue;
      best.set(next.id, cost);
      push({
        node: next.to,
        cost,
        rank: cost + (heuristic?.(next) || 0),
        previous: next,
        parent: item,
      });
    }
  }
  return null;
}
export interface Motion {
  distances: number[];
  speeds: number[];
  times: number[];
  path: number[][];
  pathTimes: number[];
  length: number;
  duration: number;
}
export interface Stage {
  phase: Phase;
  start: number;
  end: number;
  tripId?: string;
  motion?: Motion;
  arcs?: Arc[];
  position?: number[];
  segments: TripSegment[];
}
export interface DemoVehicle {
  id: string;
  seed: number;
  factor: number;
  origin: string;
  destination: string;
  originPosition: number[];
  destinationPosition: number[];
  originDwell: number;
  destinationDwell: number;
  outbound: Arc[];
  inbound: Arc[];
  stages: Stage[];
  demoRegions?: string[];
  /** Fixed synthetic members with exactly the same OD, attributes and script. */
  displayGroupId?: string;
}
export interface DemoSchedule {
  daily?: import('../simulation/daily').DailyMetadata;
  presentation?: "continuous-v2";
  version: string;
  seed: number;
  coverageEnd: number;
  vehicles: DemoVehicle[];
  segments: TripSegment[];
  networkVersion: string;
  sourceSha256: string;
  diagnostics: {
    arcs: number;
    candidateRejections: number;
    excluded: string[];
    generationMs: number;
  };
}
export function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function interval(values: number[], target: number) {
  let lo = 0,
    hi = values.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] <= target) lo = mid;
    else hi = mid;
  }
  return lo;
}
/** Exact anchor lookup without repeatedly scanning a whole motion profile. */
export function knotIndex(values: number[], target: number) {
  let lo=0,hi=values.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(values[mid]<target)lo=mid+1;else hi=mid;}
  return values[lo]===target?lo:-1;
}
const lerp = (a: number[], b: number[], t: number) =>
  a.map((v, i) => v + (b[i] - v) * t);
export function motionFor(arcs: Arc[], factor: number, spacing = 5, sampleStep = 0.2): Motion {
  const cumulative = [0];
  arcs.forEach((a) => cumulative.push(cumulative.at(-1)! + a.meters));
  const length = cumulative.at(-1)!;
  const point = (s: number) => {
    const i = interval(cumulative, s);
    return lerp(
      arcs[i].a,
      arcs[i].b,
      Math.min(1, (s - cumulative[i]) / arcs[i].meters),
    );
  };
  const distances = [
    ...new Set([
      ...cumulative,
      ...Array.from(
        { length: Math.floor(length / spacing) },
        (_, i) => (i + 1) * spacing,
      ).filter((s) => s < length),
    ]),
  ].sort((a, b) => a - b);
  const speeds = distances.map((s) => {
    const arc = arcs[interval(cumulative, s)];
    const base: Record<string, number> = {
      motorway: 13,
      trunk: 12,
      primary: 10,
      secondary: 8,
      tertiary: 6,
      residential: 4,
      service: 3,
      living_street: 3,
      unclassified: 5,
    };
    // 25 m chords ignore tiny digitization kinks; this is a demonstration turn response.
    const a = point(Math.max(0, s - 25)),
      b = point(s),
      c = point(Math.min(length, s + 25));
    const u = [(b[0] - a[0]) * 0.861, b[1] - a[1]],
      v = [(c[0] - b[0]) * 0.861, c[1] - b[1]];
    const angle = Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          (u[0] * v[0] + u[1] * v[1]) /
            (Math.hypot(...u) * Math.hypot(...v) || 1),
        ),
      ),
    );
    return (
      (base[arc.level.replace(/_link$/, "")] || 5) *
      factor *
      (angle > 0.44 ? Math.max(0.4, 1 - (angle / Math.PI) * 0.8) : 1)
    );
  });
  speeds[0] = 0;
  speeds[speeds.length - 1] = 0;
  for (let i = 1; i < speeds.length; i++)
    speeds[i] = Math.min(
      speeds[i],
      Math.sqrt(
        speeds[i - 1] ** 2 + 2 * 0.8 * (distances[i] - distances[i - 1]),
      ),
    );
  for (let i = speeds.length - 2; i >= 0; i--)
    speeds[i] = Math.min(
      speeds[i],
      Math.sqrt(
        speeds[i + 1] ** 2 + 2 * 1.0 * (distances[i + 1] - distances[i]),
      ),
    );
  const times = [0];
  for (let i = 1; i < distances.length; i++)
    times.push(
      times.at(-1)! +
        (2 * (distances[i] - distances[i - 1])) / (speeds[i] + speeds[i - 1]),
    );
  const duration = times.at(-1)!;
  // Exact constant-acceleration integration between distance knots; include every
  // original vertex and densify at 0.2 s for the TripsLayer's linear interpolation.
  const pathTimes = [
    ...new Set([
      ...times,
      ...Array.from(
        { length: Math.floor(duration / sampleStep) },
        (_, i) => (i + 1) * sampleStep,
      ).filter((t) => t < duration),
    ]),
  ].sort((a, b) => a - b);
  const path = pathTimes.map((t) => {
    const i = interval(times, t),
      dt = t - times[i],
      acc = (speeds[i + 1] - speeds[i]) / (times[i + 1] - times[i]);
    return point(distances[i] + speeds[i] * dt + 0.5 * acc * dt * dt);
  });
  // Knot positions, in particular arc boundaries, must remain exact OSM vertices.
  times.forEach((t, i) => {
    path[knotIndex(pathTimes,t)] = point(distances[i]);
  });
  return { distances, speeds, times, path, pathTimes, length, duration };
}
export function generateSchedule(
  network: RoutingNetwork,
  roads: Roads,
  seed = 20260927,
  coverageEnd = 1800,
  continuous = false,
  area?: {
    bbox: [number, number, number, number];
    fleet: number;
    pairs: number;
    prefix: string;
    fixedPairs?: { outbound: Arc[]; inbound: Arc[] }[];
  },
): DemoSchedule {
  const begin = performance.now(),
    graph = buildGraph(network, roads),
    rng = seeded(seed);
  const candidates = [
    ...new Map(
      graph.arcs
        .filter(
          (a) =>
            ["primary", "secondary"].includes(a.level) &&
            a.a[0] > (area?.bbox[0] ?? 114.283) &&
            a.a[0] < (area?.bbox[2] ?? 114.31) &&
            a.a[1] > (area?.bbox[1] ?? 30.575) &&
            a.a[1] < (area?.bbox[3] ?? 30.597),
        )
        .map((a) => [a.from, a.a]),
    ).entries(),
  ];
  const pairs: { outbound: Arc[]; inbound: Arc[] }[] = area?.fixedPairs ? [...area.fixedPairs] : [];
  if(area?.fixedPairs){
    const known=new Set(graph.arcs.map(a=>a.id));
    for(const pair of pairs){
      const path=[...pair.outbound,...pair.inbound];
      if(!pair.outbound.length||!pair.inbound.length||path.some((a,i)=>!known.has(a.id)||(i>0&&(path[i-1].to!==a.from||!graph.allowed(path[i-1],a))))||path.at(-1)!.to!==path[0].from||!graph.allowed(path.at(-1),path[0]))throw Error('通道模板没有合法连续往返路径');
    }
  }
  let candidateRejections = 0;
  const pairCount = area?.pairs ?? (continuous ? 6 : 3);
  for (let attempt = 0; attempt < 360 && pairs.length < pairCount; attempt++) {
    const o = candidates[Math.floor(rng() * candidates.length)],
      d = candidates[Math.floor(rng() * candidates.length)];
    if (!o || !d || pathKm([o[1], d[1]]) < 0.4 || pathKm([o[1], d[1]]) > 1.1)
      continue;
    const outbound = route(graph, o[0], d[0]);
    const inbound = outbound && route(graph, d[0], o[0], outbound.at(-1));
    if (
      !outbound ||
      !inbound ||
      (!area && ![...outbound, ...inbound].some((a) => a.oneway)) ||
      !graph.allowed(inbound.at(-1), outbound[0]) ||
      outbound.reduce((s, a) => s + a.meters, 0) > 1800 ||
      inbound.reduce((s, a) => s + a.meters, 0) > 2200 ||
      pairs.some((p) => pathKm([p.outbound[0].a, o[1]]) < 0.15)
    ) {
      candidateRejections++;
      continue;
    }
    pairs.push({ outbound, inbound });
  }
  if (pairs.length < pairCount)
    throw Error("已加载有向路网不足以支持三组可靠往返 OD；没有生成伪造返程");
  const vehicles: DemoVehicle[] = [],
    segments: TripSegment[] = [];
  for (let i = 0; i < (area?.fleet ?? (continuous ? 48 : 12)); i++) {
    const pair = pairs[i % pairCount],
      vr = seeded(seed + i * 997),
      factor = 0.82 + vr() * 0.36;
    const vehicle: DemoVehicle = {
      id: `${area?.prefix ?? "SYN-OD"}-${String(i + 1).padStart(2, "0")}`,
      seed: seed + i * 997,
      factor,
      origin: pair.outbound[0].from,
      destination: pair.inbound[0].from,
      originPosition: pair.outbound[0].a,
      destinationPosition: pair.inbound[0].a,
      originDwell: continuous ? 4 + vr() * 116 : 10 + vr() * 30,
      destinationDwell: 60 + vr() * 120,
      ...pair,
      stages: [],
    };
    const energy: Energy =
      i % 3 === 0 ? "electric" : i % 3 === 1 ? "fuel" : "unknown";
    const attrs = {
      vehicle_token: vehicle.id,
      energy,
      vehicle_class: continuous
        ? vehicleClasses[(i + Math.abs(seed)) % vehicleClasses.length]
        : ("medium" as const),
      operation_mode_raw: null,
      operation_match_status: "not_checked" as const,
      acceleration_mps2: null,
    };
    const outgoing = motionFor(pair.outbound, factor),
      incoming = motionFor(pair.inbound, factor * (0.94 + vr() * 0.12));
    let time = 0,
      cycle = 0;
    const dwell = (
      phase: Phase,
      position: number[],
      duration: number,
      arc: Arc,
    ) => {
      const s: TripSegment = {
        ...attrs,
        render_id: `${vehicle.id}:${cycle}:${phase}`,
        edge_id: `${arc.way}-${arc.reverse ? "reverse" : "forward"}`,
        region_ids: arc.regions,
        start: time,
        end: time + duration,
        path: [position, position],
        timestamps: [time, time + duration],
        operation: "Idle",
        speed: 0,
        event_time: -1,
      };
      vehicle.stages.push({
        phase,
        start: time,
        end: time + duration,
        position,
        segments: [s],
      });
      time += duration;
    };
    const drive = (phase: Phase, arcs: Arc[], motion: Motion) => {
      const start = time,
        tripId = `${vehicle.id}:${cycle}:${phase}`,
        parts: TripSegment[] = [];
      const arcDistances = [0];
      arcs.forEach((a) => arcDistances.push(arcDistances.at(-1)! + a.meters));
      let first = 0;
      while (first < arcs.length) {
        let last = first + 1;
        while (
          last < arcs.length &&
          arcs[last].way === arcs[first].way &&
          arcs[last].reverse === arcs[first].reverse
        )
          last++;
        const t0 = motion.times[motion.distances.indexOf(arcDistances[first])],
          t1 = motion.times[motion.distances.indexOf(arcDistances[last])];
        const from = motion.pathTimes.indexOf(t0),
          to = motion.pathTimes.indexOf(t1);
        const arc = arcs[first];
        parts.push({
          ...attrs,
          render_id: `${tripId}:${first}`,
          trip_id: tripId,
          edge_id: `${arc.way}-${arc.reverse ? "reverse" : "forward"}`,
          region_ids: [
            ...new Set(arcs.slice(first, last).flatMap((a) => a.regions)),
          ],
          start: start + t0,
          end: start + t1,
          path: motion.path.slice(from, to + 1),
          timestamps: motion.pathTimes
            .slice(from, to + 1)
            .map((t) => start + t),
          operation: "Cruise",
          speed: (3.6 * (arcDistances[last] - arcDistances[first])) / (t1 - t0),
          event_time: start + t0,
        });
        first = last;
      }
      vehicle.stages.push({
        phase,
        start,
        end: start + motion.duration,
        tripId,
        motion,
        arcs,
        segments: continuous
          ? splitMotionOperations(parts, motion, start)
          : parts,
      });
      time += motion.duration;
    };
    while (time < coverageEnd) {
      dwell(
        "origin_dwell",
        vehicle.originPosition,
        vehicle.originDwell,
        pair.outbound[0],
      );
      drive("outbound", pair.outbound, outgoing);
      dwell(
        "destination_dwell",
        vehicle.destinationPosition,
        vehicle.destinationDwell,
        pair.inbound[0],
      );
      drive("inbound", pair.inbound, incoming);
      cycle++;
    }
    vehicles.push(vehicle);
    segments.push(
      ...vehicle.stages
        .flatMap((s) => s.segments)
        .filter((s) => s.start < coverageEnd),
    );
  }
  return {
    ...(continuous ? { presentation: "continuous-v2" as const } : {}),
    version: continuous
      ? `continuous-v3-seed-${seed}-fleet48-od6-modes-window-${coverageEnd}`
      : seed === 20260927 && coverageEnd === 1800
        ? OD_VERSION
        : `od-v1-seed-${seed}-envelope-5m-window-${coverageEnd}`,
    seed,
    coverageEnd,
    vehicles,
    segments,
    networkVersion: network.version,
    sourceSha256: network.sourceSha256,
    diagnostics: {
      arcs: graph.arcs.length,
      candidateRejections,
      excluded: graph.rejected,
      generationMs: performance.now() - begin,
    },
  };
}
/** Pure seekable state. Stable head identity is the vehicle, not a road segment. */
export function stateAt(vehicle: DemoVehicle, time: number) {
  if (!vehicle.stages.length || time < vehicle.stages[0].start || time >= vehicle.stages.at(-1)!.end) return null;
  let lo = 0,
    hi = vehicle.stages.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (vehicle.stages[mid].start <= time) lo = mid;
    else hi = mid;
  }
  const stage = vehicle.stages[lo],
    segment = stage.segments.find((s) => s.start <= time && time < s.end);
  if (!segment || time >= stage.end || segment.path.length < 2 || segment.timestamps.length !== segment.path.length) return null;
  const local = time - stage.start,
    m = stage.motion;
  const at = m ? interval(m.times, local) : 0;
  const speed = m
    ? m.speeds[at] +
      ((m.speeds[at + 1] - m.speeds[at]) * (local - m.times[at])) /
        (m.times[at + 1] - m.times[at])
    : 0;
  return {
    id: vehicle.id,
    phase: stage.phase,
    stage,
    segment,
    position: positionAt(segment, time),
    speed: Math.max(0, speed * 3.6),
  };
}
