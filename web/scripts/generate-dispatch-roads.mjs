// Run from web/. Only synthetic demonstration stops are input. All routing is local.
// Use --check to reproduce and compare every directed edge without writing the asset.
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { outputFiles } = await build({
  stdin: {
    contents:
      'export {buildGraph,searchGraph} from "./src/demo/DemoOdSchedule"; export {pathKm} from "./src/emissions/DemoEmissionProvider"',
    resolveDir: process.cwd(),
  },
  format: 'cjs',
  platform: 'node',
  bundle: true,
  write: false,
})
const lib = {}
new Function('module', 'require', outputFiles[0].text)(lib, createRequire(import.meta.url))
const { buildGraph, searchGraph, pathKm } = lib.exports
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const { context } = read('src/lowCarbon/fleet-demo.json')
const network = read('public/geo/citywide-network.json')
const graph = buildGraph(network, read('public/geo/citywide-roads.geojson'))
const tags = new Map(network.ways.map((w) => [w.id, w.tags]))
const nodes = new Map()
for (const arc of graph.arcs) {
  const t = tags.get(arc.way)
  if (
    (t.bridge && t.bridge !== 'no') ||
    (t.tunnel && t.tunnel !== 'no') ||
    t.level ||
    Number(t.layer || 0) !== 0 ||
    t.highway.startsWith('motorway')
  )
    continue
  if (graph.outgoing.has(arc.to)) nodes.set(arc.to, arc.b)
}
const stops = {}
for (const [id, origin] of Object.entries(context.stops)) {
  let meters = Infinity
  for (const [node, point] of nodes) {
    const d = pathKm([point, origin]) * 1000
    if (d < meters) {
      meters = d
      stops[id] = { node, point, offsetM: Math.round(d) }
    }
  }
}
console.log(stops)
const paths = {}
for (const key of Object.keys(context.directedMeters)) {
  const arcs = searchGraph(graph, stops[key[0]].node, stops[key[1]].node, undefined, 40000, (a) => a.meters)
  console.log(
    key,
    arcs?.length,
    arcs?.reduce((n, a) => n + a.meters, 0),
  )
  if (
    !arcs?.length ||
    arcs.some(
      (a, i) =>
        i &&
        (arcs[i - 1].to !== a.from ||
          JSON.stringify(arcs[i - 1].b) !== JSON.stringify(a.a) ||
          !graph.allowed(arcs[i - 1], a)),
    )
  )
    throw Error('unreachable ' + key)
  paths[key] = { arcs: arcs.map((a) => a.id), points: [arcs[0].a, ...arcs.map((a) => a.b)] }
}
const data = { version: network.version, network: context.network, anchors: context.stops, stops, paths }
const file = 'src/dispatch/demo-roads.json'
if (process.argv.includes('--check')) {
  if (JSON.stringify(read(file)) !== JSON.stringify(data))
    throw Error('Dispatch roads differ from the local graph')
} else writeFileSync(file, JSON.stringify(data) + '\n')
