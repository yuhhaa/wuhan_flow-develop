import type { Snapshot } from '../providers'
import type { Order, RouteResult } from '../contracts'
import type { Corridor, LinkSpec, RoadRule, TrialInput } from './types'

export const conditions = {
  normal: '固定线路 · 正常模拟',
  timed: 'C → D 08:33–08:45 禁行',
  turn: 'B → C 后禁止转入 C → D',
  unknown: 'C → D 缺少通行依据',
  unverified: 'C → D 路权未核实',
  alternate: '模拟绕行 · 延长回场路段',
} as const

export interface Draft {
  weight: string
  volume: string
  detour: string
  pickupStart: string
  pickupEnd: string
  deliveryStart: string
  deliveryEnd: string
  vehicleType: Order['requiredClass']
  vehicleEnergy: Order['requiredEnergy']
  truck: Order['requiredClass']
  energy: Order['requiredEnergy']
  condition: keyof typeof conditions
  extra: string
}
export function timeText(seconds: number) {
  if (!Number.isInteger(seconds) || seconds < 0) return '待核对'
  const day = Math.floor(seconds / 86400)
  const t = seconds % 86400
  return (
    (day ? '+' + day + '日 ' : '') +
    [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60]
      .map((x) => String(x).padStart(2, '0'))
      .join(':')
  )
}
export function parseTime(value: string) {
  const m = /^(?:\+([1-7])日 )?([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value)
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0) : NaN
}
function number(value: string) {
  return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN
}

// Use only the public fixed-corridor transport inputs. Never read MatchResult or a carbon total.
export function template(s: Snapshot, vid: string, oid: string) {
  const m = s.meta,
    d = s.data
  if (
    !d ||
    !m ||
    m.batch_id !== 'DEMO-COOP' ||
    m.source_type !== 'synthetic' ||
    m.network_version !== 'mock-road-1' ||
    m.policy_version !== 'demo-policy-v1' ||
    m.route_version !== 'demo-route-v1' ||
    d.context.timezone !== 'Asia/Shanghai'
  )
    return null
  const v = d.vehicles.find((v) => v.id === vid),
    o = d.orders.find((o) => o.id === oid)
  const base = d.routes.find((x) => x.scenario === 'BASE' && x.vehicleId === vid)
  const coop = d.routes.find((x) => x.scenario === 'COOP' && x.vehicleId === vid)
  if (
    !v ||
    !o ||
    !base ||
    !coop ||
    v.source_type !== 'synthetic' ||
    o.source_type !== 'synthetic' ||
    !m.order_ids.includes(oid) ||
    !m.vehicle_ids.includes(vid) ||
    [base, coop].some(
      (t) => !t.simulationEligible || t.access !== 'unverified' || t.network !== m.network_version,
    )
  )
    return null
  const get = (t: RouteResult) =>
    t.activities.map((id) =>
      d.activities.find(
        (a) => a.id === id && a.routeId === t.id && a.vehicleId === vid && a.scenario === t.scenario,
      ),
    )
  const original = get(base),
    adjusted = get(coop)
  const outbound = original[0]?.orderId
  if (
    original.length !== 2 ||
    adjusted.length !== 4 ||
    !outbound ||
    outbound === oid ||
    adjusted[0]?.orderId !== outbound ||
    adjusted[2]?.orderId !== oid ||
    !m.order_ids.includes(outbound) ||
    [...original, ...adjusted].some(
      (a) => !a || a.source_type !== 'synthetic' || !a.roadId || a.state === 'wait',
    )
  )
    return null
  const spec = (rows: typeof original): LinkSpec[] =>
    rows.flatMap((a) =>
      a && a.roadId
        ? [
            {
              road_segment_id: a.roadId,
              from_node: a.start,
              to_node: a.end,
              direction: 'forward' as const,
              meters: a.meters,
              drive_s: a.durationS,
              evidence_ref: a.id,
            },
          ]
        : [],
    )
  const draft: Draft = {
    weight: String(o.weightKg),
    volume: String(o.volumeM3),
    detour: String(v.maxExtraM),
    pickupStart: timeText(o.earliestPickup),
    pickupEnd: timeText(o.latestPickup),
    deliveryStart: timeText(o.earliestDelivery),
    deliveryEnd: timeText(o.latestDelivery),
    vehicleType: v.vehicleClass,
    vehicleEnergy: v.energy,
    truck: o.requiredClass,
    energy: o.requiredEnergy,
    condition: 'normal',
    extra: '1000',
  }
  const key = JSON.stringify([
    m.batch_id,
    m.demand_key,
    m.network_version,
    m.policy_version,
    m.route_version,
    o,
    v,
    base,
    coop,
    spec(original),
    spec(adjusted),
  ])
  return {
    key,
    draft,
    v,
    o,
    m,
    base,
    coop,
    outbound,
    date: d.context.date,
    original: spec(original),
    adjusted: spec(adjusted),
  }
}
export type Template = NonNullable<ReturnType<typeof template>>

// Synthetic test policy only. Explicit directions and turns are independent of the returned legs.
function rule(from: string, to: string, prev: string): RoadRule {
  return {
    from,
    to,
    rule_id: 'demo-policy-v1/' + from + to,
    permission: 'demo',
    allowed_from: [prev],
    vehicles: ['medium'],
    energies: ['diesel'],
    closures: [],
  }
}
export function prepare(t: Template, f: Draft, seq: number) {
  if (!Object.hasOwn(conditions, f.condition)) throw Error('Unknown policy')
  const { v, o, m } = t
  const input: TrialInput = {
    batch_id: m.batch_id,
    order_set_id: m.order_set_id,
    contract_version: m.contract_version,
    policy_version: m.policy_version,
    network_version: m.network_version,
    route_version: m.route_version,
    source_type: m.source_type,
    order_id: o.id,
    vehicle_id: v.id,
    original_order_id: t.outbound,
    origin_route: t.base,
    candidate_route: t.coop,
    remaining_payload_kg: v.freeKg,
    remaining_volume_m3: v.freeM3,
    vehicle_type: f.vehicleType,
    energy_type: f.vehicleEnergy,
    cargo_kg: number(f.weight),
    volume_m3: number(f.volume),
    required_type: f.truck,
    required_energy: f.energy,
    pickup_earliest: parseTime(f.pickupStart),
    pickup_latest: parseTime(f.pickupEnd),
    delivery_earliest: parseTime(f.deliveryStart),
    delivery_latest: parseTime(f.deliveryEnd),
    pickup_node: o.pickup,
    delivery_node: o.delivery,
    pickup_service_s: o.pickupServiceS,
    delivery_service_s: o.dropServiceS,
    max_detour_m: number(f.detour),
    available_at: v.availableAt,
    origin: v.origin,
    depot: v.depot,
    date: t.date,
    request_seq: seq,
    input_version: JSON.stringify([t.key, f, seq]),
  }
  const corridor: Corridor = {
    assignment: {
      batch_id: m.batch_id,
      order_set_id: m.order_set_id,
      order_id: o.id,
      vehicle_id: v.id,
      original_order_id: t.outbound,
      date: t.date,
    },
    original: t.original.map((x) => ({ ...x })),
    adjusted: t.adjusted.map((x) => ({ ...x })),
    policy_version: m.policy_version,
    network_version: m.network_version,
    rules: {
      AB: rule('A', 'B', 'start'),
      BA: rule('B', 'A', 'AB'),
      BC: rule('B', 'C', 'AB'),
      CD: rule('C', 'D', 'BC'),
      DA: rule('D', 'A', 'CD'),
    },
  }
  const cd = corridor.rules.CD
  if (f.condition === 'timed') cd.closures = [[30780, 31500]]
  if (f.condition === 'turn') cd.allowed_from = []
  if (f.condition === 'unknown' || f.condition === 'unverified') cd.permission = f.condition
  if (f.condition === 'alternate') {
    const end = corridor.adjusted.at(-1)
    const extra = number(f.extra)
    if (end) {
      // Explicit synthetic stretch at the sample link's speed. Never use it as a real road.
      end.drive_s += Math.ceil((extra * end.drive_s) / end.meters)
      end.meters += Number.isSafeInteger(extra) ? extra : NaN
      end.evidence_ref += '-extension-' + f.extra
    }
  }
  cd.rule_id += '/' + f.condition
  return { input, corridor }
}
