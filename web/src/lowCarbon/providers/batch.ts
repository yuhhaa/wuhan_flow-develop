import { VERSION, type FleetData, type SourceType } from '../contracts'
import { sameSet } from '../facade'

export const units = { distance: 'm', duration: 's', mass: 'kg', carbon: 'kgCO2e', currency: 'CNY' } as const
export interface BatchMeta {
  contract_version: typeof VERSION
  batch_id: string
  order_set_id: string
  order_ids: string[]
  demand_key: string
  vehicle_set_id: string
  vehicle_ids: string[]
  route_version: string
  network_version: string
  policy_version: string
  carbon_method_version: string
  boundary_id: string
  factor_version: string
  calculation_timestamp: string
  valid_until: string
  source_type: SourceType
  units: typeof units
}
export const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
export const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
export const ids = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(text) && new Set(v).size === v.length
export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw Error(message)
}

// Stable demand projection. Preserve load, windows and service durations as well as stop coordinates.
export function demandKey(data: Pick<FleetData, 'orders' | 'context'>) {
  const { context, orders } = data
  return JSON.stringify([
    context.date,
    context.timezone,
    context.crs,
    [...context.orderSet].sort().map((id) => {
      const o = orders.find((x) => x.id === id)
      ensure(o, '运输需求缺少订单')
      return [
        id,
        o.pickup,
        context.stops[o.pickup],
        o.delivery,
        context.stops[o.delivery],
        o.weightKg,
        o.volumeM3,
        o.earliestPickup,
        o.latestPickup,
        o.earliestDelivery,
        o.latestDelivery,
        o.pickupServiceS,
        o.dropServiceS,
        o.requiredClass,
        o.requiredEnergy,
      ]
    }),
  ])
}
export function demoMeta(data: FleetData): BatchMeta {
  const { context: c } = data
  const now = Date.now()
  return {
    contract_version: VERSION,
    batch_id: 'DEMO-COOP',
    order_set_id: 'demo-orders-' + [...c.orderSet].sort().join('-'),
    order_ids: [...c.orderSet],
    demand_key: demandKey(data),
    vehicle_set_id: 'demo-fleet-v1',
    vehicle_ids: data.vehicles.map((x) => x.id),
    route_version: 'demo-route-v1',
    network_version: c.network,
    policy_version: 'demo-policy-v1',
    carbon_method_version: 'demo-activity-v1',
    boundary_id: 'DEMO-WTW-road-v1',
    factor_version: 'demo-factor-v1',
    calculation_timestamp: new Date(now).toISOString(),
    valid_until: new Date(now + 86400000).toISOString(),
    source_type: 'synthetic',
    units: { ...units },
  }
}

function timestamp(v: unknown) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v))
    return NaN
  const day = new Date(v.slice(0, 10))
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== v.slice(0, 10)) return NaN
  return Date.parse(v)
}
export function validateBatch(expected: BatchMeta | null, value: unknown, now = Date.now()) {
  const m = record(value) ? value : {}
  const pairs = (key: keyof BatchMeta) => text(m[key]) && (!expected || expected[key] === m[key])
  const set = (key: 'order_ids' | 'vehicle_ids') => {
    const list = m[key]
    return ids(list) && list.length > 0 && (!expected || sameSet(list, expected[key]))
  }
  const u = m.units
  const at = timestamp(m.calculation_timestamp),
    until = timestamp(m.valid_until)
  const checks = {
    contract: m.contract_version === VERSION,
    batch: pairs('batch_id'),
    orders: pairs('order_set_id') && set('order_ids'),
    demand: pairs('demand_key'),
    vehicles: pairs('vehicle_set_id') && set('vehicle_ids'),
    boundary: pairs('boundary_id'),
    factor: pairs('factor_version'),
    method: pairs('carbon_method_version'),
    route: pairs('route_version'),
    network: pairs('network_version'),
    policy: pairs('policy_version'),
    units: record(u) && Object.entries(units).every(([k, v]) => u[k] === v),
    source:
      pairs('source_type') &&
      ['synthetic', 'observed', 'public', 'estimated'].includes(String(m.source_type)),
    time:
      Number.isFinite(at) &&
      Number.isFinite(until) &&
      at <= now &&
      at < until &&
      (!expected || timestamp(expected.calculation_timestamp) === at),
    fresh: !Number.isFinite(until) || until > now,
  }
  const labels: Record<keyof typeof checks, string> = {
    contract: '合同版本不匹配',
    batch: '批次编号不一致或缺失',
    orders: '订单集合不一致或缺失',
    demand: '运输需求不一致或缺失',
    vehicles: '车辆集合不一致或缺失',
    boundary: '核算边界不一致或缺失',
    factor: '排放因子版本不一致或缺失',
    method: '核算方法版本不一致或缺失',
    route: '路线版本不一致或缺失',
    network: '路网版本不一致或缺失',
    policy: '政策版本不一致或缺失',
    units: '单位不一致或缺失',
    source: '数据来源不同或无法识别',
    time: '计算时间、时区或有效期不一致',
    fresh: '结果已过期',
  }
  const issues = (Object.keys(checks) as (keyof typeof checks)[])
    .filter((k) => !checks[k])
    .map((k) => labels[k])
  return { checks, issues, comparable: !issues.length, stale: !checks.fresh || !checks.contract }
}
export type BatchCheck = ReturnType<typeof validateBatch>
