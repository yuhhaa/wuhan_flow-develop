import type { Polygon, MultiPolygon } from 'geojson'
import { dailyCarbonFactor, FACTOR_VERSION } from '../../simulation/daily'
import { pathKm } from '../../emissions/DemoEmissionProvider'
import type { Scenario, TransportActivity } from '../../lowCarbon/contracts'
import { parseTime, periods } from './ledger'

export const version = 'osm-acquired-city-network-20261019-v1'
export const batch = 'demand-v2.0.2-citywide-multishift-2026-10-18-20261018-2000'
export const boundary = 'operational-co2-only'
export const factorVersion = FACTOR_VERSION
export const scenarios: Scenario[] = ['BASE', 'POLICY', 'COOP']
export const labels = { BASE: '基准运输', POLICY: '政策约束', COOP: '低碳协同' }
export const sources = {
  observed: '观测',
  public: '公共数据',
  synthetic: '模拟数据',
  estimated: '模型估算',
  unverified: '待核验',
}
export const unsupported = '当前数据不足以单独识别该措施的减排贡献'
export type Metric = 'intensity' | 'total'
type Point = [number, number]
export type Segment = { id: string; way: string; name: string; from: string; to: string; a: Point; b: Point }
type Leg = { profile: number; start: number }
export type Demand = {
  id: string
  vehicle: string
  category: 'light' | 'medium' | 'heavy'
  energy: 'fuel' | 'electric'
  baseline: Leg[]
  policy: Leg[]
}
export interface Pack {
  metadata: {
    network: string
    batch: string
    scope: string
    sourceType: string
    policy: string
    totalDemand: number
    input: { date: string }
  }
  arc: Segment[]
  zone: Polygon | MultiPolygon
  paths: number[][]
  profiles: { route: number; times: number[] }[]
  orders: Demand[]
}
export type Range = readonly [number, number]
export type PeriodName = keyof typeof periods | '自定义'
// Only complete replay minutes. At midnight do not borrow activity from another date.
export function recentMinutes(time: number): Range {
  const end = Math.max(0, Math.min(86400, Math.floor(time / 60) * 60))
  return [Math.max(0, end - 300), end]
}
export function interval(period: PeriodName, start: string, end: string): Range | null {
  if (period !== '自定义') return periods[period]
  const a = parseTime(start),
    b = parseTime(end)
  if (!Number.isFinite(a + b) || a === b) return null
  return [a, b < a ? b + 86400 : b]
}
// Local seconds from a dated Asia/Shanghai midnight. Never wrap a missing next day to this day's morning.
export const included = (time: number, [from, to]: Range) => time >= from && time < to
export const clock = (s: number) =>
  [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
export function describe([lo, hi]: Range) {
  return (
    clock(lo).slice(0, 5) +
    '–' +
    (hi === 86400 ? '24:00' : (hi > 86400 ? '次日 ' : '') + clock(hi).slice(0, 5))
  )
}
export function ensure(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg)
}
export function verifySegment(x: Segment, network: string) {
  ensure(
    network === version &&
      /^osm-\d+$/.test(x.way) &&
      new RegExp('^' + x.way + ':\\d+:[fr]$').test(x.id) &&
      x.from &&
      x.to &&
      x.from !== x.to,
    '路段编号、方向或路网版本不一致',
  )
  for (const p of [x.a, x.b])
    ensure(
      p.length === 2 && p.every(Number.isFinite) && p[0] > 113 && p[0] < 116 && p[1] > 29 && p[1] < 32,
      '路段端点缺失',
    )
  const length = pathKm([x.a, x.b])
  ensure(length > 0, '道路距离无效')
  return length
}
export type Task = { order: Demand; orders: string[]; legs: Leg[]; rate: number }
export function tasks(pack: Pack, scenario: Scenario): Task[] {
  const rows = pack.orders.map((order) => {
    const rate = dailyCarbonFactor(order.energy, order.category)
    ensure(typeof rate === 'number' && Number.isFinite(rate) && rate >= 0, '缺少车型或能源因子')
    return { order, orders: [order.id], legs: scenario === 'BASE' ? order.baseline : order.policy, rate }
  })
  if (scenario !== 'COOP') return rows
  // Explicit sensitivity study, no inference of available capacity. Pair only identical policy round trips.
  const queue = new Map<string, Task>(),
    kept: Task[] = []
  for (const row of rows.sort((a, b) => a.legs[0].start - b.legs[0].start)) {
    const { order, legs } = row
    const key = [order.category, order.energy, ...legs.map((l) => pack.profiles[l.profile].route)].join('/')
    const earlier = queue.get(key)
    if (
      earlier &&
      earlier.order.vehicle !== order.vehicle &&
      legs.every((l, i) => {
        const other = earlier.legs[i],
          dt = l.start - other.start
        const de = dt + pack.profiles[l.profile].times.at(-1)! - pack.profiles[other.profile].times.at(-1)!
        return dt >= 0 && dt <= 900 && Math.abs(de) <= 900
      })
    ) {
      row.orders.push(earlier.order.id)
      kept.push(row)
      queue.delete(key)
    } else {
      if (earlier) kept.push(earlier)
      queue.set(key, row)
    }
  }
  return kept.concat([...queue.values()])
}
export function checkPlan(pack: Pack, plan: Task[], scenario: Scenario) {
  const seen = new Set<string>(),
    demand = new Map(pack.orders.map((x) => [x.id, x]))
  for (const row of plan) {
    const { order, legs, orders } = row
    ensure(
      demand.get(order.id) === order &&
        orders[0] === order.id &&
        legs === (scenario === 'BASE' ? order.baseline : order.policy),
      '活动归属、车辆或情景不符',
    )
    for (const id of orders) {
      ensure(!seen.has(id) && demand.has(id), '运输需求重复或跨批次')
      seen.add(id)
    }
  }
  ensure(seen.size === pack.orders.length, '情景缺少运输任务，不能比较')
}
export function createNetwork(p: Pack) {
  const m = p.metadata
  ensure(
    m.batch === batch &&
      m.network === version &&
      m.scope === boundary &&
      m.sourceType === 'synthetic' &&
      m.input.date === '2026-10-18' &&
      m.policy === 'demo-policy-v1-2026-10-18-7-19-occupancy' &&
      p.orders.length,
    '批次、边界、政策或路网版本不同',
  )
  const index = new Map<string, number>()
  const distances = p.arc.map((x, i) => {
    ensure(!index.has(x.id), '道路编号重复')
    index.set(x.id, i)
    return verifySegment(x, m.network)
  })
  const paths = p.paths.map((path) => {
    ensure(path.length, '缺少运输路径')
    let km = 0
    path.forEach((k, i) => {
      const x = p.arc[k]
      ensure(x && (!i || p.arc[path[i - 1]].to === x.from), '路段引用无效或方向断开')
      km += distances[k]
    })
    return km
  })
  for (const { route, times } of p.profiles) {
    ensure(
      p.paths[route] &&
        times.length === p.paths[route].length + 1 &&
        times[0] === 0 &&
        times.every((v, i) => Number.isFinite(v) && (!i || v > times[i - 1])),
      '无效的逐段时间序列',
    )
  }
  const pathOf = (leg: Leg) => p.paths[p.profiles[leg.profile].route]
  const origin = (l: Leg) => p.arc[pathOf(l)[0]].from
  const dest = (l: Leg) => p.arc[pathOf(l).at(-1)!].to
  const seen = new Set<string>()
  for (const d of p.orders) {
    ensure(d.vehicle && d.id.startsWith(d.vehicle + '-D') && !seen.has(d.id), '需求重复或车辆不一致')
    seen.add(d.id)
    for (const legs of [d.baseline, d.policy]) {
      ensure(legs.length === 2, '缺少往返记录')
      let end = 0
      for (const l of legs) {
        ensure(Number.isFinite(l.start) && l.start >= end && p.profiles[l.profile], '缺少运输活动或时间冲突')
        end = l.start + p.profiles[l.profile].times.at(-1)!
        ensure(end <= 86400, '超出已核验的整日覆盖')
      }
      ensure(
        origin(legs[0]) === dest(legs[1]) &&
          origin(legs[1]) === dest(legs[0]) &&
          origin(legs[0]) === origin(d.baseline[0]) &&
          dest(legs[0]) === dest(d.baseline[0]),
        '起终点不一致',
      )
    }
  }
  const plans = { BASE: tasks(p, 'BASE'), POLICY: tasks(p, 'POLICY'), COOP: tasks(p, 'COOP') }
  for (const scenario of scenarios) checkPlan(p, plans[scenario], scenario)
  return { p, index, distances, paths, plans }
}
export type Network = ReturnType<typeof createNetwork>
export function intensity(kg: number | null, km: number) {
  return kg !== null && Number.isFinite(kg) && kg >= 0 && Number.isFinite(km) && km > 0 ? kg / km : null
}
export const colors = ['#4e9aff', '#28ceb2', '#f2cf64', '#fb954f', '#ee565b']
// Reference a single versioned demand packet. Each task has exactly two trips and each position
// in an ordered trip has one segment. This key deliberately excludes the road id.
export const activityKey = (scenario: Scenario, order: string, leg: number, pos: number) =>
  [batch, scenario, order, leg ? 'return' : 'out', pos].join('/')
export interface Stats {
  scenario: Scenario
  range: Range
  kg: Float64Array
  counts: Uint32Array
  total: number | null
  count: number
  vehicles: number
  km: number
  ways: number
  segments: number
  demand: number
  merged: number
}
export function aggregate(n: Network, scenario: Scenario, range: Range): Stats {
  const { p, distances } = n
  const kg = new Float64Array(p.arc.length),
    counts = new Uint32Array(p.arc.length)
  const vehicles = new Set<string>(),
    ways = new Set<string>()
  let total = 0,
    count = 0,
    km = 0,
    segments = 0,
    demand = 0,
    merged = 0
  for (const task of n.plans[scenario]) {
    let hit = false
    for (const l of task.legs) {
      const { times, route } = p.profiles[l.profile],
        path = p.paths[route]
      if (l.start >= range[1] || l.start + times.at(-1)! <= range[0]) continue
      for (let i = 0; i < path.length; i++) {
        if (!included(l.start + times[i], range)) continue
        const k = path[i],
          mass = distances[k] * task.rate
        if (!counts[k]) {
          segments++
          ways.add(p.arc[k].way)
        }
        counts[k]++
        kg[k] += mass
        total += mass
        km += distances[k]
        count++
        hit = true
      }
    }
    if (hit) {
      vehicles.add(task.order.vehicle)
      demand += task.orders.length
      merged += task.orders.length - 1
    }
  }
  return {
    scenario,
    range,
    kg,
    counts,
    total: count ? total : null,
    km,
    count,
    vehicles: vehicles.size,
    ways: ways.size,
    segments,
    demand,
    merged,
  }
}
export function value(n: Network, s: Stats, k: number, metric: Metric) {
  return s.counts[k] ? (metric === 'total' ? s.kg[k] : intensity(s.kg[k], n.distances[k])) : null
}
export function compare(n: Network, range: Range) {
  const all = {
    BASE: aggregate(n, 'BASE', range),
    POLICY: aggregate(n, 'POLICY', range),
    COOP: aggregate(n, 'COOP', range),
  }
  const comparable =
    range[0] === 0 &&
    range[1] === 86400 &&
    scenarios.every((k) => all[k].demand === n.p.orders.length && all[k].total !== null)
  return { all, comparable }
}
export function palette(n: Network, stats: Record<Scenario, Stats>, metric: Metric) {
  const values: number[] = []
  for (const s of Object.values(stats))
    s.counts.forEach((cnt, k) => {
      if (cnt) values.push(value(n, s, k, metric)!)
    })
  values.sort((a, b) => a - b)
  const stops = values.length
    ? [...new Set([0, 0.2, 0.4, 0.6, 0.8].map((q) => values[Math.floor(q * values.length)]))]
    : []
  const inks = stops.map((_, i) => colors[stops.length === 1 ? 1 : Math.round((i * 4) / (stops.length - 1))])
  return { stops, inks, paint: (v: number) => inks[Math.max(0, stops.filter((t) => v >= t).length - 1)] }
}
// Only project available WF-TEAM-2.0 fields. A return leg is not proof of an empty truck.
export type Trace = Pick<
  TransportActivity,
  | 'vehicleId'
  | 'id'
  | 'routeId'
  | 'roadId'
  | 'enterS'
  | 'leaveS'
  | 'meters'
  | 'kgCO2e'
  | 'scenario'
  | 'methodVersion'
  | 'factorId'
  | 'source_type'
  | 'quality'
> & {
  orders: string[]
  leg: number
  position: number
  task: Task
  segment: number
  network: string
  batch: string
}
export function trace(n: Network, s: Stats, k: number) {
  const rows: Trace[] = [],
    ids = new Set<string>()
  for (const task of n.plans[s.scenario]) {
    task.legs.forEach((l, leg) => {
      const { times, route } = n.p.profiles[l.profile],
        path = n.p.paths[route]
      for (let i = path.indexOf(k); i >= 0; i = path.indexOf(k, i + 1)) {
        const enterS = l.start + times[i]
        if (!included(enterS, s.range)) continue
        const id = activityKey(s.scenario, task.order.id, leg, i)
        ensure(!ids.has(id), '活动重复引用')
        ids.add(id)
        rows.push({
          id,
          orders: task.orders,
          vehicleId: task.order.vehicle,
          scenario: s.scenario,
          roadId: n.p.arc[k].id,
          enterS,
          leaveS: l.start + times[i + 1],
          meters: n.distances[k] * 1000,
          kgCO2e: n.distances[k] * task.rate,
          methodVersion: 'directed-entry-co2-v1',
          factorId: factorVersion,
          source_type: 'synthetic',
          quality: 'estimated',
          leg,
          task,
          position: i,
          segment: k,
          network: version,
          batch,
          routeId: task.order.id + (leg ? ':return' : ':out'),
        })
      }
    })
  }
  ensure(
    rows.length === s.counts[k] && Math.abs(rows.reduce((sum, x) => sum + x.kgCO2e!, 0) - s.kg[k]) < 1e-6,
    '路段活动未能对账',
  )
  return rows.sort((a, b) => a.enterS - b.enterS)
}
export function routeDelta(n: Network, t: Trace) {
  const length = (legs: Leg[]) => n.paths[n.p.profiles[legs[t.leg].profile].route]
  const change = length(t.task.legs) - length(t.task.order.baseline)
  return {
    change,
    kg: change * t.task.rate,
    original: length(t.task.order.baseline),
    current: length(t.task.legs),
  }
}
export function attribution(kg: number | null) {
  return [
    {
      label: '基础行驶',
      kg,
      share: kg !== null && kg > 0 ? 100 : null,
      reason: '路段长度 × 分车型能源因子，仅估算行驶 CO₂',
    },
    { label: '载重附加', kg: null, share: null, reason: '缺实际载重及载重能耗模型' },
    { label: '低速损失', kg: null, share: null, reason: '有模拟通行时长，缺速度与能耗曲线' },
    { label: '怠速等待', kg: null, share: null, reason: '缺发动机状态和怠速能耗记录' },
  ]
}
