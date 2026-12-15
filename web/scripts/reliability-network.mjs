import fs from "node:fs";
const geo = new URL("../public/geo/", import.meta.url);
const net = JSON.parse(fs.readFileSync(new URL("citywide-network.json", geo)));
const undirected = new Map(),
  directed = new Map(),
  points = new Map();
function link(index, a, b) {
  if (!index.has(a)) index.set(a, []);
  index.get(a).push(b);
}
for (const w of net.ways) {
  const direction =
    w.tags.oneway ??
    (w.tags.highway === "motorway" || w.tags.junction === "roundabout"
      ? "yes"
      : "no");
  w.nodes.forEach((n, i) => points.set(n, w.coordinates[i]));
  for (let i = 1; i < w.nodes.length; i++) {
    const [a, b] = [w.nodes[i - 1], w.nodes[i]];
    link(undirected, a, b);
    link(undirected, b, a);
    if (direction !== "-1") link(directed, a, b);
    if (["no", "0", "false", "-1"].includes(direction)) link(directed, b, a);
  }
}
function visit(index, start) {
  const seen = new Set([start]),
    queue = [start];
  for (let i = 0; i < queue.length; i++)
    for (const n of index.get(queue[i]) ?? [])
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
  return seen;
}
const pending = new Set(points.keys()),
  sizes = [];
for (const id of pending) {
  const component = visit(undirected, id);
  sizes.push(component.size);
  for (const n of component) pending.delete(n);
}
const describe = (id) => ({
  id,
  point: points.get(id),
  incidentWays: net.ways
    .filter((w) => w.nodes.includes(id))
    .map((w) => ({ id: w.id, tags: w.tags })),
  weakSize: visit(undirected, id).size,
});
const a = "4739304773",
  b = "4513931652";
const report = {
  version: net.version,
  source: net.sourceSha256,
  ways: net.ways.length,
  uniqueNodes: points.size,
  turnRelations: net.restrictions.length,
  rawWeakComponents: sizes.length,
  largest: sizes.sort((x, y) => y - x).slice(0, 10),
  origin: describe(a),
  destination: describe(b),
  rawWeaklyConnected: visit(undirected, a).has(b),
  rawDirectedReachable: visit(directed, a).has(b),
  defaultWeaklyConnected: visit(undirected, a).has("1230843748"),
};
console.log(JSON.stringify(report, null, 2));
