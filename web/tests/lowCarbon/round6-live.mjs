// Read-only handover check. Run from web/ with a batch identifier. This has no mock fallback.
// Prints structural checks only, never the input IDs, coordinates, evidence payloads or server errors.
import { build } from 'esbuild'
import { resolve } from 'node:path'

const batch = process.argv[2]
if (!batch || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(batch)) throw Error('请提供合法的运输批次编号')
const code = await build({
  entryPoints: [resolve('src/lowCarbon/providers/index.ts')],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { assemble, modules, moduleReaders, readPackets } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].contents).toString('base64')
)
const origin = 'http://127.0.0.1:5257'
const get = globalThis.fetch
const http = new Map()
globalThis.fetch = async (path, init) => {
  const url = new URL(path, origin)
  const id = url.pathname.split('/').at(-1)
  if (url.origin !== origin || !modules.includes(id) || (init?.method && init.method !== 'GET')) throw Error()
  const response = await get(url, init)
  http.set(id, response.status)
  return response
}
const packet = await readPackets(moduleReaders(batch, AbortSignal.timeout(12000)))
const s = assemble(packet, Date.now(), batch)
const feeds = Object.fromEntries(
  modules.map((id) => {
    const r = s.reports[id]
    return [
      id,
      { http: http.get(id) ?? null, status: r.status, issues: r.issues.length, checks: r.check?.checks },
    ]
  }),
)
const scenarios = Object.fromEntries(
  ['BASE', 'POLICY', 'COOP'].map((id) => [id, s.assessment(id).comparable]),
)
const matches = s.reports.matching.value?.rows ?? []
const verified = matches.filter((m) => m.executable)
const coop = s.data?.scenarios.find((x) => x.id === 'COOP')
const transferred = verified.filter(
  (m) =>
    m.after &&
    coop?.routeIds.includes(m.after) &&
    s.data.activities.some((a) => a.routeId === m.after && a.orderId === m.orderId && a.state === 'loaded') &&
    s.data.activities.some(
      (a) => a.routeId === m.replaces && a.orderId === m.orderId && a.state === 'loaded',
    ),
)
const ready =
  modules.every((k) => feeds[k].status === 'connected') &&
  Object.values(scenarios).every(Boolean) &&
  s.meta?.source_type === 'observed' &&
  transferred.length > 0 &&
  s.data.attributions.some((a) => a.target === 'COOP' && a.quality !== 'unknown')
console.log(
  JSON.stringify(
    {
      origin,
      feeds,
      source: s.meta?.source_type ?? null,
      scenarios,
      matches: matches.length,
      declaredVerifiedTransfers: transferred.length,
      readyForManualReview: ready,
    },
    null,
    2,
  ),
)
// Exit 2 is a blocked handover. Exit 0 only admits the batch to manual evidence review.
if (!ready) process.exitCode = 2
