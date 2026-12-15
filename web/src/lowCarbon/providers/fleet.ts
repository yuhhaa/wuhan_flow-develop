import {
  VERSION,
  type FleetData,
  type CandidateInput,
  type Provenance,
  type ScenarioResult,
} from '../contracts'
import { scenarios, sameSet, close } from '../facade'
import { type BatchMeta, demandKey, ensure, record, ids, text } from './batch'

type Fleet = Pick<FleetData, 'context' | 'orders' | 'vehicles' | 'routes'>
type Plans = Pick<FleetData, 'scenarios' | 'attributions' | 'candidates'>
const energy = ['diesel', 'electric', 'fuel', 'unknown']
const vehicleClass = ['light', 'medium', 'heavy', 'unknown']
const access = ['verified', 'unknown', 'unverified', 'prohibited', 'conditional']
const validNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const numeric = (...xs: unknown[]) => xs.every(validNumber)
const validTime = (v: number) => Number.isFinite(+new Date(v * 1000))
const optional = (v: unknown) => v === null || validNumber(v)
function provenance(p: Provenance, m: BatchMeta) {
  return (
    record(p) &&
    p.version === VERSION &&
    p.source_type === m.source_type &&
    ['assumption', 'estimated', 'verified'].includes(p.quality)
  )
}
function unique(rows: unknown) {
  return Array.isArray(rows) && rows.every(record) && ids(rows.map((row) => row.id))
}
export function adaptFleet(value: unknown, m: BatchMeta) {
  ensure(record(value), '车队数据需要对象')
  const f = value as unknown as Fleet
  const { context: c, orders, vehicles, routes } = f
  ensure(
    provenance(c, m) && text(c.corridor) && c.network === m.network_version,
    '车队来源、质量、合同或路网版本不符',
  )
  ensure(
    c.timezone === 'Asia/Shanghai' &&
      c.crs === 'WGS84 longitude,latitude' &&
      /^\d{4}-\d{2}-\d{2}$/.test(c.date) &&
      Number.isFinite(Date.parse(c.date)) &&
      new Date(c.date).toISOString().slice(0, 10) === c.date,
    '业务日、时区或坐标单位不符',
  )
  const l = c.limits
  ensure(
    record(l) &&
      numeric(l.carbonKg, l.costCny, l.completion, l.punctuality) &&
      l.completion <= 1 &&
      l.punctuality <= 1,
    '预算或履约门槛无效',
  )
  ensure(
    record(c.stops) &&
      Object.values(c.stops).every(
        (v) =>
          Array.isArray(v) &&
          v.length === 2 &&
          v.every(Number.isFinite) &&
          Math.abs(v[0]) <= 180 &&
          Math.abs(v[1]) <= 90,
      ),
    '站点坐标无效',
  )
  const site = (id: string) => text(id) && Object.hasOwn(c.stops, id)
  ensure(
    ids(c.orderSet) &&
      sameSet(c.orderSet, m.order_ids) &&
      unique(orders) &&
      sameSet(
        orders.map((o) => o.id),
        c.orderSet,
      ),
    '订单集合与批次不一致',
  )
  ensure(
    unique(vehicles) &&
      sameSet(
        vehicles.map((v) => v.id),
        m.vehicle_ids,
      ),
    '车辆集合与批次不一致',
  )
  for (const o of orders) {
    ensure(
      provenance(o, m) &&
        site(o.pickup) &&
        site(o.delivery) &&
        numeric(
          o.weightKg,
          o.volumeM3,
          o.earliestPickup,
          o.latestPickup,
          o.earliestDelivery,
          o.latestDelivery,
          o.pickupServiceS,
          o.dropServiceS,
        ) &&
        validTime(o.latestPickup) &&
        validTime(o.latestDelivery) &&
        o.earliestPickup <= o.latestPickup &&
        o.earliestDelivery <= o.latestDelivery &&
        vehicleClass.includes(o.requiredClass) &&
        energy.includes(o.requiredEnergy),
      '订单需求、单位或来源不完整',
    )
  }
  ensure(demandKey(f) === m.demand_key, '运输需求与批次快照不符')
  for (const v of vehicles) {
    ensure(
      provenance(v, m) &&
        site(v.origin) &&
        site(v.depot) &&
        energy.includes(v.energy) &&
        vehicleClass.includes(v.vehicleClass) &&
        numeric(v.capacityKg, v.capacityM3, v.freeKg, v.freeM3, v.availableAt, v.maxExtraM) &&
        v.freeKg <= v.capacityKg &&
        v.freeM3 <= v.capacityM3,
      '车辆记录或来源不完整',
    )
  }
  ensure(unique(routes), '路线缺失或编号重复')
  for (const r of routes) {
    ensure(
      provenance(r, m) &&
        r.network === m.network_version &&
        m.vehicle_ids.includes(r.vehicleId) &&
        scenarios.includes(r.scenario) &&
        ids(r.activities) &&
        r.activities.length > 0 &&
        Array.isArray(r.stops) &&
        r.stops.length > 1 &&
        r.stops.every(site) &&
        numeric(r.departureS, r.arrivalS, r.driveS, r.waitS, r.serviceS, r.meters) &&
        validTime(r.arrivalS) &&
        r.arrivalS - r.departureS === r.driveS + r.waitS + r.serviceS &&
        access.includes(r.access) &&
        typeof r.simulationEligible === 'boolean' &&
        ['unknown', 'candidate_set_only', 'proven'].includes(r.proof_scope),
      '路线版本、时间、站点、来源或关联错误',
    )
  }
  ensure(ids(routes.flatMap((r) => r.activities)), '运输活动编号跨路线重复')
  return { context: c, orders, vehicles, routes }
}

function planValid(s: ScenarioResult, m: BatchMeta) {
  return (
    provenance(s, m) &&
    scenarios.includes(s.id) &&
    ids(s.orderIds) &&
    ids(s.completedIds) &&
    ids(s.onTimeIds) &&
    ids(s.routeIds) &&
    text(s.carbonId) &&
    [s.costCny, s.kgCO2e, s.completion, s.punctuality].every(optional) &&
    (s.savedTask === null || text(s.savedTask))
  )
}
export function candidateIssues(c: CandidateInput, data: FleetData) {
  const messages: string[] = []
  if (!sameSet(c.orderIds, data.context.orderSet)) messages.push('候选订单集合不一致')
  if (
    c.source_type !== data.context.source_type ||
    c.version !== VERSION ||
    !['verified', 'estimated', 'assumption'].includes(c.quality)
  )
    messages.push('候选来源或质量不明')
  if (
    !numeric(c.total_cost, c.total_co2e, c.completion_rate, c.on_time_rate) ||
    (c.completion_rate != null && c.completion_rate > 1) ||
    (c.on_time_rate != null && c.on_time_rate > 1)
  )
    messages.push('成本、排放或履约数据不完整')
  if (!access.includes(c.access) || typeof c.simulationEligible !== 'boolean')
    messages.push('候选约束依据缺失')
  if (
    !c.scenario &&
    c.completion_rate != null &&
    c.completion_rate >= data.context.limits.completion &&
    (c.completion_rate !== 1 ||
      !sameSet(data.scenarios.find((s) => s.id === 'BASE')?.completedIds ?? [], data.context.orderSet))
  )
    messages.push('缺少同一完成订单集合的证明')
  if (!c.scenario && data.context.source_type !== 'synthetic') messages.push('业务候选缺少完整路线与核算依据')
  return messages
}
export function adaptScenarios(value: unknown, data: FleetData, m: BatchMeta) {
  ensure(record(value), '情景数据需要对象')
  const { scenarios: plans, candidates, attributions } = value as unknown as Plans
  ensure(unique(plans) && plans.every((s) => planValid(s, m)), '情景结构、版本或来源无效')
  const issues: Partial<Record<ScenarioResult['id'], string[]>> = {}
  for (const id of scenarios) {
    const s = plans.find((s) => s.id === id)
    const errs: string[] = []
    if (!s) errs.push('情景未接入')
    else {
      if (!sameSet(s.orderIds, m.order_ids)) errs.push('情景订单集合不一致')
      if (
        !s.completedIds.every((k) => s.orderIds.includes(k)) ||
        !s.onTimeIds.every((k) => s.completedIds.includes(k)) ||
        s.completion === null ||
        !close(s.completion, s.completedIds.length / s.orderIds.length) ||
        (s.completedIds.length === 0
          ? s.punctuality !== null
          : s.punctuality === null || !close(s.punctuality, s.onTimeIds.length / s.completedIds.length))
      )
        errs.push('履约订单与比例不符')
      const routes = data.routes.filter((t) => t.scenario === id)
      if (
        !routes.length ||
        !sameSet(
          s.routeIds,
          routes.map((t) => t.id),
        )
      )
        errs.push('路线集合不一致')
      if (s.savedTask && !data.routes.some((t) => t.id === s.savedTask && t.scenario === 'BASE'))
        errs.push('省去任务缺少基准路线')
      if (!numeric(s.kgCO2e, s.costCny)) errs.push('情景成本或排放待接入')
    }
    if (errs.length) issues[id] = errs
  }
  ensure(
    Array.isArray(attributions) &&
      unique(attributions) &&
      attributions.every(
        (a) =>
          provenance(a, m) &&
          a.baseline === 'BASE' &&
          scenarios.includes(a.target) &&
          a.target !== 'BASE' &&
          text(a.method) &&
          [a.emptyDeltaKg, a.loadedDeltaKg, a.waitDeltaKg, a.totalDeltaKg].every(Number.isFinite) &&
          [a.detourIncludedKg, a.routeDeltaKg, a.shiftDeltaKg, a.energyDeltaKg].every(
            (v) => v === null || Number.isFinite(v),
          ),
      ) &&
      ids(attributions.map((a) => a.target)),
    '减排归因结构或来源错误',
  )
  ensure(
    Array.isArray(candidates) && candidates.every(record) && ids(candidates.map((c) => c.candidate_id)),
    '候选编号缺失或重复',
  )
  const points = candidates.map((c): CandidateInput => {
    const shape =
      ids(c.orderIds) &&
      (c.scenario === null || scenarios.includes(c.scenario)) &&
      access.includes(c.access) &&
      typeof c.simulationEligible === 'boolean' &&
      provenance(c, m)
    const num = (v: unknown) => (validNumber(v) ? v : null)
    if (!shape)
      return {
        candidate_id: c.candidate_id,
        scenario: null,
        orderIds: [],
        source_type: ['observed', 'synthetic', 'estimated', 'public'].includes(c.source_type)
          ? c.source_type
          : m.source_type,
        quality: 'unknown',
        version: VERSION,
        access: 'unknown',
        simulationEligible: false,
        total_cost: null,
        total_co2e: null,
        total_distance: null,
        total_duration: null,
        total_energy: null,
        completion_rate: null,
        on_time_rate: null,
      }
    return {
      ...c,
      total_cost: num(c.total_cost),
      total_co2e: num(c.total_co2e),
      completion_rate: num(c.completion_rate),
      on_time_rate: num(c.on_time_rate),
      total_distance: null,
      total_energy: null,
      total_duration: null,
    }
  })
  const input = { ...data, scenarios: plans }
  const candidateWarnings = points.flatMap((c) => {
    const warnings = candidateIssues(c, input)
    return warnings.length ? [c.candidate_id + ' · ' + warnings.join('、')] : []
  })
  return { scenarios: plans, candidates: points, attributions, issues, candidateWarnings }
}
