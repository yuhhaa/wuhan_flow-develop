import { route, seeded, type Arc, type DemoVehicle, type Graph } from '../demo/DemoOdSchedule';
import { pathKm } from '../emissions/DemoEmissionProvider';

/** The catalog is made from real node-ID connections, independent of selected
 * analysis geometry. A pair is admitted only with two legal directed routes. */
export function citywideOdCatalog(graph: Graph, seed: number, maximum = 112, channels: {from:string;to:string}[] = []) {
  const rng = seeded(seed ^ 0x13476);
  const representatives = new Map<string, { node: string; position: number[] }>();
  const links = new Map<string, Set<string>>();
  for (const arc of graph.arcs) {
    for (const [a, b] of [[arc.from, arc.to], [arc.to, arc.from]]) {
      const adjacent = links.get(a) || new Set<string>(); adjacent.add(b); links.set(a, adjacent);
    }
    if (!/^(motorway|trunk|primary|secondary|tertiary)/.test(arc.level)) continue;
    const cell = `${Math.floor(arc.a[0] * 160)}:${Math.floor(arc.a[1] * 180)}`;
    if (!representatives.has(cell)) representatives.set(cell, { node: arc.from, position: arc.a });
  }
  const component = new Map<string, number>();
  const componentSizes: number[] = [];
  for (const node of links.keys()) {
    if (component.has(node)) continue;
    const id = componentSizes.length, todo = [node]; component.set(node, id);
    for (let i = 0; i < todo.length; i++) for (const next of links.get(todo[i]) || [])
      if (!component.has(next)) { component.set(next, id); todo.push(next); }
    componentSizes.push(todo.length);
  }
  const candidates = [...representatives.values()].filter(p => componentSizes[component.get(p.node)!] >= 30);
  const pairs: { outbound: Arc[]; inbound: Arc[] }[] = [], known = new Set<string>();
  const admit = (origin: string, destination: string) => {
    if (known.has(`${origin}|${destination}`)) return;
    const outbound = route(graph, origin, destination, undefined, 24000);
    const inbound = outbound && route(graph, destination, origin, outbound.at(-1), 28000);
    if (!outbound || !inbound || !graph.allowed(inbound.at(-1), outbound[0])) return;
    const distance = outbound.reduce((s, a) => s + a.meters, 0);
    if (distance < 350 || distance > 24000) return;
    known.add(`${origin}|${destination}`); pairs.push({ outbound, inbound });
  };
  // Start with a few geographically distributed tunnel/bridge routes. Their
  // road/node identities, not a 2D crossing, establish channel membership.
  for (const arc of channels.slice(0, 8)) admit(arc.from, arc.to);
  for (let attempt = 0; attempt < maximum * 36 && pairs.length < maximum; attempt++) {
    const origin = candidates[Math.floor(rng() * candidates.length)];
    if (!origin) break;
    const near = candidates.filter(d => component.get(d.node) === component.get(origin.node) &&
      pathKm([origin.position, d.position]) >= 0.45 && pathKm([origin.position, d.position]) <= 11);
    const destination = near[Math.floor(rng() * near.length)];
    if (destination) admit(origin.node, destination.node);
  }
  if (pairs.length < 4) throw Error('已取得路网无法提供足够的合法跨节点往返；未编造道路连接');
  const vehicles: DemoVehicle[] = pairs.map((pair, i) => ({
    id: `SYN-CITY-OD-${i}`, seed: seed + i, factor: 1,
    origin: pair.outbound[0].from, destination: pair.inbound[0].from,
    originPosition: pair.outbound[0].a, destinationPosition: pair.inbound[0].a,
    originDwell: 0, destinationDwell: 0, ...pair, stages: [], demoRegions: [],
  }));
  return { vehicles, componentSizes: componentSizes.sort((a,b)=>b-a), candidates: candidates.length };
}
