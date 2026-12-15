import { create } from 'zustand'
import type { Geometry } from 'geojson'
import type { Map as GLMap } from 'maplibre-gl'
export const unified = import.meta.env.VITE_UNIFIED === '1'
export function isPlanning(path: string, search: string) {
  const p = new URLSearchParams(search)
  return (
    unified &&
    path.replace(/\/+$/, '') === '/routing' &&
    !p.has('task') &&
    !p.has('request') &&
    p.get('engine') !== 'classic' &&
    (import.meta.env.VITE_ROUTING_V24 === '1' || p.get('engine') === 'v24')
  )
}
export type Coord = [number, number]
export type Side = 'origin' | 'destination'
export type Plan = 'S0' | 'S1' | 'S2'
export type Endpoint = { point: Coord; sid?: number; direction?: number }
export type Pick = Required<Endpoint> & {
  name: string
  highway: string
  way: number
  layer: string
  bridge: string
  tunnel: string
  meters: number
  roadAccessEvidence: string
  selectable: boolean
  snapped: Coord
  coordinates: Coord[]
  tags: Record<string, string>
}
export type Rule = {
  id: string
  geometry: Geometry
  start: number
  end: number
  exempt: string[]
  vehicles: string[]
  margin: number
  mode: string
  weekdays: number[]
  from: string
  to: string
}
export type Request24 = Record<Side, Endpoint> & {
  mode: 'strict' | 'simulation'
  massT: number | null
  date: string
  depart: number
  window: number
  deadline: number
  maxDetour: number
  objective: 'distance' | 'time'
  rules: Rule[]
  energy: string
  vehicle: string
  avoid: boolean
}
export type Edge = {
  sid: number
  way: number
  name: string
  direction: number
  layer: string
  bridge: string
  tunnel: string
  level?: string
  from?: number
  to?: number
  fraction?: [number, number]
  coordinates: [Coord, Coord]
  meters: number
  enter: number
  leave: number
  kg: number
  highway: string
  roadAccessEvidence: string
  zones: { rule: string; enter: number; leave: number; decision: string; active: boolean }[]
}
type Hit = { sid: number; rule: string; enter: number; leave: number }
export type Route = {
  edges: Edge[]
  drive: number
  wait: number
  meters: number
  kg: number
  policyConflicts: Hit[]
  pendingMeters: number
  hash: string
  repeatedSegments: number
  revisitedNodes: number
  witnessSha256?: string
  audit?: { gates: number[]; edges: number; unknownMeters: number }
}
export type Report = {
  status: string
  request: Request24
  requestSha256: string
  version: string
  connectivity?: { layers: Record<'physical' | 'direction' | 'turns' | 'access', boolean> }
  scenarios: Partial<
    Record<
      Plan,
      {
        status: string
        routes: Route[]
        policyCheck?: string
        quality: {
          lower: number | null
          upper: number | null
          provedInScope: boolean
          termination: string
        }
        unit: string
      }
    >
  >
}
export const sides: Side[] = ['origin', 'destination']
export const plans: Plan[] = ['S0', 'S1', 'S2']
export const reasons: Record<string, string> = {
  vehicle_weight_required: '需要填写车辆总质量',
  truck_positive_missing: '货车权限待核',
  vehicle_positive: '当前车型有正证据',
  common_positive: '有共同准入依据',
  node_constraint: '节点已隔离',
  unresolved_clause: '限制条款待核',
  denied: '明确禁止',
  water_separates_click: '原点击与接入点隔水',
  zone_side_ambiguous: '吸附跨越政策边界，请重选',
  directed_disconnected: '选定方向下路网不连通',
  infeasible_in_scope: '当前约束下不可行',
  fastest_exceeds_deadline: '最快路线仍超过期限',
  fixed_origin_policy_conflict: '起点在禁行时窗内无法出发',
  full_window_exterior_infeasible: '禁行全程生效，外沿不通或超过绕行上限',
  fixed_destination_policy_conflict: '终点路段必在禁行时窗内',
  budget_unknown: '预算耗尽，可行性未知',
  verification_failed: '逐边验证失败',
  unsupported_turn_relation: '转向关系待核',
  building_or_water_conflict: '空间冲突隔离',
  outside_motor_profile: '非机动车接入范围',
  confirmation_required: '请确认道路与方向',
  candidate_ambiguous: '候选道路待选',
  no_record_within_1km: '附近没有道路记录',
  outside_75m: '75 米内没有候选道路',
}
export const describe = (s: string) => reasons[s] || s
export const hms = (t: number) => new Date(t * 1000).toISOString().slice(11, 19)
export const moment = (t: number) => (t >= 86400 ? '次日 ' : '') + hms(t)
export const metric = (r: Route, q: Request24) =>
  q.energy === 'fuel' ? (r.kg / 2.65).toFixed(2) + ' L' : (r.kg / 0.55).toFixed(2) + ' kWh'
export const interpolate = (e: Edge, t: number): Coord => {
  const [a, b] = e.coordinates,
    f = Math.max(0, Math.min(1, (t - e.enter) / (e.leave - e.enter || 1)))
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
}
export function conflict(r: Route, hit: Hit) {
  // A legal U-turn can traverse the same segment twice at one timestamp.
  // Assign the shared boundary to the new traversal, just as the referee does.
  const e = r.edges.find(edge => edge.sid === hit.sid && edge.enter <= hit.enter &&
    hit.enter < edge.leave && hit.leave <= edge.leave) ??
    (hit.enter === hit.leave
      ? r.edges.find(edge => edge.sid === hit.sid && edge.leave === hit.enter)
      : undefined)
  return (
    e && {
      e,
      segment:
        hit.leave === hit.enter ? e.coordinates : [interpolate(e, hit.enter), interpolate(e, hit.leave)],
    }
  )
}
export async function api<T>(op: string, data: unknown, signal?: AbortSignal) {
  const r = await fetch('/api/routing/v24/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  })
  const raw = await r.text()
  if (!r.ok) throw Error(raw.startsWith('{') ? JSON.parse(raw).error : '服务暂不可用')
  return { data: JSON.parse(raw) as T, raw }
}
type State = {
  map: GLMap | null
  live?: Report
  archive?: Report
  raw?: string
  past: boolean
  plan: Plan
  rank: number
  edge: number | null
  show: boolean
  vehicle?: string
  locate: number
  target?: Side
  error: string
  elapsed: number
  running: boolean
}
export const useJourney = create<State>(() => ({
  map: null,
  past: false,
  plan: 'S1',
  rank: 0,
  edge: null,
  show: true,
  locate: 0,
  error: '',
  elapsed: 0,
  running: false,
}))
export const setJourney = useJourney.setState
export const report = (s: State) => (s.past ? s.archive : s.live)
export const current = (s: State) => report(s)?.scenarios[s.plan]?.routes[s.rank]
export const cleared = { edge: null, elapsed: 0, running: false, rank: 0 }
export function clearReport() {
  setJourney({ ...cleared, archive: undefined, past: false, live: undefined, raw: undefined, error: '' })
}
export function frame(map: GLMap | null, p: Coord[], padding = 70) {
  if (!map || !p.length) return
  const xs = p.map((c) => c[0]),
    ys = p.map((c) => c[1])
  const pad = Math.min(
    padding,
    Math.min(map.getContainer().clientWidth, map.getContainer().clientHeight) / 4,
  )
  map.fitBounds(
    [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ],
    { padding: pad, maxZoom: 17, duration: 0 },
  )
}
export function routePoints(r?: Route) {
  return r ? r.edges.flatMap((e) => e.coordinates) : []
}
export type FleetTask = { vehicle: string; order: string; engine: string; routeHash: string }
export type CarbonFlow = {
  networkVersion: string
  segments: { way: number; kgCO2e: number; vehicleCount: number }[]
  method: string
}
export type ScenarioSet = { unit: 'kgCO2e'; budget: number; scenarios: { name: string; value: number }[] }
export interface TeamModules {
  matching?: (tasks: FleetTask[]) => Promise<FleetTask[]>
  emissions?: (tasks: FleetTask[]) => Promise<CarbonFlow>
  comparison?: (flows: CarbonFlow[]) => Promise<ScenarioSet>
}
export const modules: TeamModules = {}
