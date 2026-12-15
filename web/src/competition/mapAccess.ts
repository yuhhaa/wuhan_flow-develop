import { pathKm } from '../emissions/DemoEmissionProvider';
import type { Arc, Graph, RoutingNetwork } from "../demo/DemoOdSchedule";

export type Point = [number, number];
export interface RoadChoice {
  id: string;
  point: Point;
  meters: number;
  label: string;
}
const interior = /^pick:(osm-\d+):(\d+):([1-9]\d{0,5})$/;
export const isMapStop = (id: string) =>
  /^node:\d+$/.test(id) || interior.test(id);
export const stopNode = (id: string) => id.replace(/^node:/, "");
const mix = (a: number[], b: number[], t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

function project(a: number[], b: number[], click: Point, lon: number) {
  const x = (a[0] - click[0]) * lon,
    y = (a[1] - click[1]) * 111195;
  const dx = (b[0] - a[0]) * lon,
    dy = (b[1] - a[1]) * 111195;
  const fraction = Math.round(
    1e6 *
      Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1))),
  );
  const t = fraction / 1e6;
  return { fraction, t, meters: Math.hypot(x + t * dx, y + t * dy) };
}
const deniesTruck = (tags: Record<string, string>) =>
  ["access", "vehicle", "motor_vehicle", "hgv"].some((k) =>
    ["no", "private"].includes(tags[k]),
  );
export function missingRoadReason(net: RoutingNetwork, click: Point) {
  const lon = 111195 * Math.cos((click[1] * Math.PI) / 180);
  const near = net.ways.filter((w) =>
    w.coordinates.some(
      (b, i) =>
        i > 0 && project(w.coordinates[i - 1], b, click, lon).meters <= 75,
    ),
  );
  if (!near.length) return "本版道路数据未覆盖所选位置周围 75 米，请重新选点。";
  if (near.every((w) => deniesTruck(w.tags)))
    return "附近道路登记了禁行或私人通行限制，无法接入本次货车。";
  return "附近有道路记录，但缺少符合本次要求的可规划路段，请重新选点。";
}

// Return separate choices for overlapping carriageways or levels. The user
// confirms the actual road; a visual intersection never joins OSM nodes.
export function nearbyRoads(
  graph: Graph,
  net: RoutingNetwork,
  click: Point,
): RoadChoice[] {
  const tags = new Map(net.ways.map((w) => [w.id, w.tags]));
  const choices = new Map<string, RoadChoice>();
  const lon = 111195 * Math.cos((click[1] * Math.PI) / 180);
  for (const arc of graph.arcs) {
    if (arc.reverse && !arc.oneway) continue;
    const a = arc.reverse ? arc.b : arc.a,
      b = arc.reverse ? arc.a : arc.b;
    const { fraction, t, meters } = project(a, b, click, lon);
    if (!(meters <= 75) || meters >= (choices.get(arc.way)?.meters ?? Infinity))
      continue;
    const node =
      t === 0
        ? arc.reverse
          ? arc.to
          : arc.from
        : t === 1
          ? arc.reverse
            ? arc.from
            : arc.to
          : null;
    const id = node
      ? "node:" + node
      : "pick:" + arc.id.slice(0, -2) + ":" + fraction;
    const road = tags.get(arc.way) ?? {};
    const bearing = Math.atan2((arc.b[0]-arc.a[0])*lon,(arc.b[1]-arc.a[1])*111195);
    const heading = ["北","东北","东","东南","南","西南","西","西北"][(Math.round(bearing/(Math.PI/4))+8)%8];
    const structure =
      road.bridge && road.bridge !== "no"
        ? "桥梁"
        : road.tunnel && road.tunnel !== "no"
          ? "隧道"
          : "道路";
    choices.set(arc.way, {
      id,
      point: mix(a, b, t),
      meters,
      label: [
        road.name ?? "未命名道路",
        structure,
        road.layer ? "层级 " + road.layer : "",
        arc.oneway ? "单向 · 向"+heading : "双向",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  return [...choices.values()].sort((a, b) => a.meters - b.meters).slice(0, 8);
}

// Split only the selected OSM segment, at ordered fractions in each legal
// direction. Other ways, including coincident structures, retain their nodes.
export function attachStops(graph: Graph, ids: string[]): Graph {
  const splits = new Map<string, { id: string; t: number }[]>();
  for (const id of new Set(ids)) {
    const found = interior.exec(id);
    if (!found) continue;
    const key = found[1] + ":" + found[2];
    splits.set(key, [
      ...(splits.get(key) ?? []),
      { id, t: Number(found[3]) / 1e6 },
    ]);
  }
  if (!splits.size) return graph;
  const outgoing = new Map(graph.outgoing);
  const arcs: Arc[] = [];
  for (const arc of graph.arcs) {
    const cuts = splits.get(arc.id.slice(0, -2));
    if (!cuts) {
      arcs.push(arc);
      continue;
    }
    const stops = [
      { id: arc.from, t: 0 },
      ...cuts
        .map((s) => ({ ...s, t: arc.reverse ? 1 - s.t : s.t }))
        .sort((a, b) => a.t - b.t),
      { id: arc.to, t: 1 },
    ];
    outgoing.set(
      arc.from,
      (outgoing.get(arc.from) ?? []).filter((a) => a !== arc),
    );
    for (let i = 1; i < stops.length; i++) {
      const left = stops[i - 1],
        right = stops[i];
      const a = mix(arc.a, arc.b, left.t), b = mix(arc.a, arc.b, right.t);
      const part = {
        ...arc,
        id: arc.id + "@" + i,
        from: left.id,
        to: right.id,
        a, b,
        meters: pathKm([a,b]) * 1000,
      };
      arcs.push(part);
      outgoing.set(part.from, [...(outgoing.get(part.from) ?? []), part]);
    }
  }
  return { ...graph, arcs, outgoing };
}

export function endpointPoint(graph: Graph, id: string) {
  return (
    graph.outgoing.get(id)?.[0]?.a ??
    graph.arcs.find((a) => a.to === id)?.b ??
    null
  );
}

export function diagnoseDisconnected(
  graph: Graph,
  net: RoutingNetwork,
  o: string,
  d: string,
) {
  const anchors = (id: string) => {
    const part = interior.exec(id);
    return part
      ? net.ways.find((w) => w.id === part[1])?.nodes[Number(part[2])]
      : id;
  };
  const origin = anchors(o),
    destination = anchors(d);
  for (const [id, label] of [
    [o, "起点"],
    [d, "终点"],
  ]) {
    if (endpointPoint(graph, id)) continue;
    const ways = net.ways.filter((w) => w.nodes.includes(id));
    if (ways.length && ways.every((w) => deniesTruck(w.tags)))
      return label + "附近登记的道路通行限制排除了本次货车。";
    return label + "未接入本版可规划路网，请重新选点。";
  }
  function sameComponent(skipDenied: boolean) {
    const parent = new Map<string, string>();
    function root(n: string): string {
      while (parent.has(n) && parent.get(n) !== n) {
        const p = parent.get(n)!;
        parent.set(n, parent.get(p) ?? p);
        n = p;
      }
      return n;
    }
    for (const way of net.ways) {
      if (skipDenied && deniesTruck(way.tags)) continue;
      const head = root(way.nodes[0]);
      for (const node of way.nodes) {
        const r = root(node);
        if (r !== head) parent.set(r, head);
      }
    }
    return !!origin && !!destination && root(origin) === root(destination);
  }
  if (!sameComponent(false))
    return "两端都已接入，但属于本版道路数据中互不相连的片区。关闭假设限行也无法连通。";
  if (net.ways.some((w) => deniesTruck(w.tags)) && !sameComponent(true))
    return "所有跨越这两个片区的连接都需要经过登记为禁行或私有的道路，本次货车无法通行。";
  // A path surviving direction and the no-U-turn rule when only the registered
  // turn relations are relaxed proves a turn restriction is necessary here.
  const queue = [...(graph.outgoing.get(o) ?? [])],
    visited = new Set<string>();
  while (queue.length) {
    const arc = queue.pop()!;
    if (visited.has(arc.id)) continue;
    visited.add(arc.id);
    if (arc.to === d) return "登记的转向限制阻断了这组起终点之间的行驶路径。";
    for (const next of graph.outgoing.get(arc.to) ?? [])
      if (next.to !== arc.from) queue.push(next);
  }
  return "本版货车路网按道路方向、通行资格和转向约束搜索后，两端之间没有静态路径。";
}
