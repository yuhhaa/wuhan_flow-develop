import { conflict, plans, type Plan, type Report, type Request24, type Route } from './engine'
import { planningNotice } from './planningText'

export function reportNotice(report: Report) {
  const layers = report.connectivity?.layers
  if (report.status === 'directed_disconnected' && layers) {
    if (layers.physical === false) return '两端位于不同路网分量。请核对桥隧、匝道和接入点，实际道路连接仍需查证。'
    if (layers.direction === false) return '道路物理相连，但单行或所选方向不通。请重新核对两端行驶方向。'
    if (layers.turns === false) return '有向道路相连，但转向或路口隔离阻断接续。请核对路口、桥隧与层级。'
    if (layers.access === false) return '考虑车辆准入后路网断开。请核对权限、总质量和门禁条件。'
  }
  return planningNotice(report.status)
}

const near = (a: number, b: number) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.00001

// Check that the UI received a complete witness for the submitted query. Network,
// access and polygon checks belong to the independent 2.4 referee on the server.
function completeRoute(route: Route, plan: Plan, q: Request24) {
  const { audit, edges } = route
  if (!Array.isArray(edges) || !edges.length || !audit || audit.edges !== edges.length || !Array.isArray(audit.gates) ||
      !near(audit.unknownMeters, route.pendingMeters) ||
      ![route.drive,route.wait,route.meters,route.kg,route.pendingMeters].every(x => Number.isFinite(x) && x >= 0) ||
      !route.hash || route.hash !== route.witnessSha256 ||
      !Array.isArray(route.policyConflicts) || (plan !== 'S0' && route.policyConflicts.length) ||
      (q.mode === 'strict' && (audit.gates.length || audit.unknownMeters !== 0)) ||
      (plan !== 'S2' && route.wait !== 0) || route.wait > q.window ||
      route.wait + route.drive > q.deadline + 0.00001) return false
  const first = edges[0], last = edges[edges.length - 1]
  if (first.sid !== q.origin.sid || first.direction !== q.origin.direction ||
      last.sid !== q.destination.sid || last.direction !== q.destination.direction) return false
  let meters = 0, kg = 0, pending = 0, time = q.depart + route.wait
  for (const [i, edge] of edges.entries()) {
    if (![edge.sid, edge.way, edge.from, edge.to].every(Number.isSafeInteger)) return false
    const prev = edges[i - 1]
    if (prev && (prev.to !== edge.from || prev.coordinates[1].some((value, axis) =>
      Math.abs(value - edge.coordinates[0][axis]) > 1e-8))) return false
    if (!near(time, edge.enter) || !Number.isFinite(edge.leave) || edge.leave < edge.enter ||
        !Number.isFinite(edge.meters) || !Number.isFinite(edge.kg) || edge.meters < 0 || edge.kg < 0 || ![1, -1].includes(edge.direction) ||
        edge.coordinates.length !== 2 || !edge.coordinates.every(p => p.length === 2 && p.every(Number.isFinite)) ||
        (!['common_positive', 'vehicle_positive'].includes(edge.roadAccessEvidence) &&
          !(q.mode === 'simulation' && edge.roadAccessEvidence === 'truck_positive_missing')) ||
        !Array.isArray(edge.zones) || (plan !== 'S0' && edge.zones.some(z =>
          !['区内延续', '放行', '不适用或豁免'].includes(z.decision)))) return false
    if (edge.roadAccessEvidence === 'truck_positive_missing') pending += edge.meters
    time = edge.leave
    meters += edge.meters
    kg += edge.kg
  }
  return near(meters, route.meters) && near(kg, route.kg) &&
    near(pending, route.pendingMeters) && near(time, q.depart + route.wait + route.drive)
}

function sortedKeys(_key: string, value: unknown) {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
}

export function completeReport(report: Report, q: Request24) {
  if (JSON.stringify(report.request, sortedKeys) !== JSON.stringify(q, sortedKeys)) return false
  if (report.status !== 'evaluated') return Object.keys(report.scenarios).length === 0
  return plans.every(plan => {
    const s = report.scenarios[plan]
    if (!s || !Array.isArray(s.routes) || !s.quality) return false
    if (!s.routes.length) return s.status !== 'verified_feasible'
    return s.status === 'verified_feasible' &&
      s.policyCheck === (plan === 'S0' ? 'counterfactual_replay' : 'independently_verified') &&
      s.routes.every(route => completeRoute(route, plan, q))
  })
}

function cell(value: string | number | undefined) {
  if (typeof value === 'number') return String(value)
  const text = value ?? ''
  // Keep numeric layer labels (e.g. -1) lossless, escape spreadsheet formulas.
  const escaped = /^\s*[=+@-]/.test(text) && !/^[-+]?\d+(?:\.\d+)?$/.test(text) ? "'" + text : text
  return '"' + escaped.replaceAll('"', '""') + '"'
}

// Timestamps retain the original fraction and day offset. Do not reproject,
// deduplicate or reorder edges, including repeated or zero-length endpoints.
export function edgeCsv(report: Report, plan: Plan, rank: number, historical: boolean) {
  const section = report.scenarios[plan], route = section?.routes[rank]
  if (!route || !section) throw Error('未选中路线')
  const q = report.request
  const header = 'version,request_sha256,route_hash,mode,vehicle,energy,date_Asia_Shanghai,plan,rank,scope,proof,edge,sid,way,name,direction,from_node,to_node,fraction,highway,bridge,tunnel,layer,level,coordinates_lon_lat,access,origin_wait_s,enter_s,leave_s,meters,kg_co2,policy_zones,policy_conflicts'
  const conflictsByEdge = new Map<Route['edges'][number], Route['policyConflicts']>()
  for (const hit of route.policyConflicts) {
    const edge = conflict(route, hit)?.e
    if (edge) {
      const hits = conflictsByEdge.get(edge) ?? []
      hits.push(hit)
      conflictsByEdge.set(edge, hits)
    }
  }
  const rows = route.edges.map((e, i) => [
    report.version, report.requestSha256, route.witnessSha256 ?? route.hash, q.mode, q.vehicle, q.energy, q.date, plan, rank,
    historical ? '历史对照' : plan === 'S0' ? '反事实基准' : q.mode === 'simulation' ? '研究模拟，实际许可未知' : '模型逐段复核',
    rank === 0 && section.quality.provedInScope ? '模型内已证明' : '尚未证明',
    i + 1, e.sid, e.way, e.name, e.direction, e.from, e.to, JSON.stringify(e.fraction),
    e.highway, e.bridge, e.tunnel, e.layer, e.level, JSON.stringify(e.coordinates), e.roadAccessEvidence,
    i === 0 ? route.wait : 0, e.enter, e.leave, e.meters, e.kg, JSON.stringify(e.zones),
    JSON.stringify(conflictsByEdge.get(e) ?? []),
  ].map(cell).join(','))
  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n'
}
