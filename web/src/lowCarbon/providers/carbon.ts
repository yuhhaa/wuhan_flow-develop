import {
  VERSION,
  type CarbonResult,
  type Factor,
  type FleetData,
  type Provenance,
  type Scenario,
  type TransportActivity,
} from '../contracts'
import { close, sameSet, scenarios } from '../facade'
import { demandKey, record as isRecord, type BatchMeta } from './batch'

type Notes = Partial<Record<Scenario, string[]>>
interface Accounting {
  carbon: CarbonResult[]
  activities: TransportActivity[]
  factors: Factor[]
  evidence: Notes
  issues: Notes
}

function references(c: CarbonResult, rows: TransportActivity[]) {
  return [
    'CarbonResult.' + c.id,
    ...c.routeIds.map((id) => 'RouteResult.' + id),
    ...rows.map((a) => 'TransportActivity.' + a.id),
    ...c.factorIds.map((id) => 'Factor.' + id),
  ]
}

// Encode a module response for the local provider only. The decoder has no mock fallback.
export function carbonInput(data: FleetData, meta: BatchMeta) {
  const trace = (r: Provenance) => ({
    contract_version: r.version,
    batch_id: meta.batch_id,
    source_type: r.source_type,
    data_quality: r.quality,
    factor_version: meta.factor_version,
  })
  return {
    carbon: data.carbon.map((c) => ({
      ...trace(c),
      carbon_id: c.id,
      scenario_id: c.scenario,
      order_set_id: meta.order_set_id,
      vehicle_set_id: meta.vehicle_set_id,
      route_ids: [...c.routeIds],
      total_distance_m: c.totalM,
      loaded_distance_m: c.loadedM,
      empty_distance_m: c.emptyM,
      detour_distance_m: c.detourM,
      wait_s: c.waitS,
      energy_consumption: { diesel: c.dieselL, electric: c.electricKWh },
      energy_unit: { diesel: 'L', electric: 'kWh' },
      co2e_kg: c.kgCO2e,
      drive_co2e_kg: c.driveKg,
      wait_co2e_kg: c.waitKg,
      emission_factor_id: [...c.factorIds],
      calculation_method: c.methodVersion,
      boundary_id: c.boundary,
      calculation_timestamp: meta.calculation_timestamp,
      evidence_refs: references(
        c,
        data.activities.filter((a) => a.scenario === c.scenario),
      ),
    })),
    activities: data.activities.map((a) => ({
      ...trace(a),
      activity_id: a.id,
      scenario_id: a.scenario,
      route_id: a.routeId,
      vehicle_id: a.vehicleId,
      order_id: a.orderId,
      road_segment_id: a.roadId,
      activity_type: a.state === 'wait' ? 'wait' : 'drive',
      loaded_or_empty: a.state === 'wait' ? (a.loadKg > 0 ? 'loaded' : 'empty') : a.state,
      detour_flag: a.isDetour,
      detour_distance_m: a.detourM,
      distance_m: a.meters,
      duration_s: a.durationS,
      start_stop: a.start,
      end_stop: a.end,
      enter_s: a.enterS,
      leave_s: a.leaveS,
      load_kg: a.loadKg,
      energy_type: a.energy,
      energy_rate: a.rate,
      rate_unit: a.rateUnit,
      energy_consumption: a.usage,
      energy_unit: a.unit,
      emission_factor_id: a.factorId,
      co2e_kg: a.kgCO2e,
      calculation_method: a.methodVersion,
    })),
    factors: data.factors.map((f) => ({
      ...trace(f),
      emission_factor_id: f.id,
      energy_type: f.energy,
      factor_unit: f.unit,
      factor_value: f.value,
      source: f.source,
      boundary_id: f.boundary,
      year: f.year,
      region: f.region,
    })),
  }
}

type Row = Record<string, unknown>
function record(v: unknown): Row {
  if (!isRecord(v)) throw Error('核算记录须为对象')
  return v
}
function records(v: unknown, name: string) {
  if (!Array.isArray(v)) throw Error(name + '须为数组')
  return v.map(record)
}
function text(v: unknown, key: string) {
  if (typeof v !== 'string' || !v.trim() || v !== v.trim()) throw Error(key + ' 缺失或文本无效')
  return v
}
function ids(v: unknown, key: string) {
  if (!Array.isArray(v)) throw Error(key + ' 须为编号列表')
  return v.map((id) => text(id, key))
}
function quantity(v: unknown, key: string) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw Error(key + ' 缺失或不是非负有限数')
  return v
}
const metric = (v: unknown, key: string) => (v === null ? null : quantity(v, key))
function choice<const T extends string>(value: unknown, values: readonly T[], key: string) {
  const result = values.find((v) => v === value)
  if (!result) throw Error(key + ' 枚举无效')
  return result
}
function provenance(r: Row): Provenance {
  if (r.contract_version !== VERSION) throw Error('核算合同版本不一致')
  return {
    version: VERSION,
    source_type: choice(r.source_type, ['synthetic', 'observed', 'public', 'estimated'], '来源'),
    quality: choice(r.data_quality, ['verified', 'estimated', 'assumption', 'unknown'], '质量'),
  }
}
const energy = (r: Row) => choice(r.energy_type, ['diesel', 'electric', 'fuel', 'unknown'], '能源')
const scenario = (r: Row) => choice(r.scenario_id, scenarios, '核算情景')
function decodeFactor(r: Row): Factor {
  return {
    ...provenance(r),
    id: text(r.emission_factor_id, '因子编号'),
    energy: energy(r),
    value: metric(r.factor_value, '因子值'),
    unit: choice(r.factor_unit, ['kgCO2e/L', 'kgCO2e/kWh'], '因子单位'),
    source: text(r.source, '因子出处'),
    boundary: text(r.boundary_id, '因子边界'),
    year: quantity(r.year, '因子年份'),
    region: text(r.region, '因子区域'),
  }
}
function decodeActivity(r: Row): TransportActivity {
  const wait = choice(r.activity_type, ['drive', 'wait'], '活动类型') === 'wait'
  const state = choice(r.loaded_or_empty, ['loaded', 'empty'], '运输状态')
  if (typeof r.detour_flag !== 'boolean') throw Error('绕行标志无效')
  const loadKg = quantity(r.load_kg, '载重')
  if ((state === 'loaded') !== loadKg > 0) throw Error('载重与运输状态不一致')
  return {
    ...provenance(r),
    id: text(r.activity_id, '活动编号'),
    scenario: scenario(r),
    routeId: text(r.route_id, '路线编号'),
    vehicleId: text(r.vehicle_id, '车辆编号'),
    orderId: r.order_id === null ? null : text(r.order_id, '订单编号'),
    roadId: r.road_segment_id === null ? null : text(r.road_segment_id, '道路编号'),
    start: text(r.start_stop, '起站'),
    end: text(r.end_stop, '终站'),
    enterS: quantity(r.enter_s, '开始时刻'),
    leaveS: quantity(r.leave_s, '结束时刻'),
    durationS: quantity(r.duration_s, '活动时长'),
    meters: quantity(r.distance_m, '活动距离'),
    state: wait ? 'wait' : state,
    isDetour: r.detour_flag,
    detourM: quantity(r.detour_distance_m, '绕行距离'),
    loadKg,
    energy: energy(r),
    rate: metric(r.energy_rate, '能耗率'),
    rateUnit: choice(r.rate_unit, ['L/km', 'L/h', 'kWh/km', 'kWh/h'], '能耗率单位'),
    usage: metric(r.energy_consumption, '活动能耗'),
    unit: choice(r.energy_unit, ['L', 'kWh'], '能源单位'),
    factorId: r.emission_factor_id === null ? null : text(r.emission_factor_id, '因子编号'),
    kgCO2e: metric(r.co2e_kg, '活动排放'),
    methodVersion: text(r.calculation_method, '活动核算方法'),
  }
}
function decodeCarbon(r: Row): CarbonResult {
  const use = r.energy_consumption === null ? null : record(r.energy_consumption)
  return {
    ...provenance(r),
    id: text(r.carbon_id, '核算编号'),
    scenario: scenario(r),
    routeIds: ids(r.route_ids, '路线'),
    factorIds: ids(r.emission_factor_id, '因子'),
    totalM: quantity(r.total_distance_m, '总里程'),
    loadedM: quantity(r.loaded_distance_m, '载货里程'),
    emptyM: quantity(r.empty_distance_m, '空驶里程'),
    detourM: quantity(r.detour_distance_m, '绕行里程'),
    waitS: quantity(r.wait_s, '等待时长'),
    dieselL: use && metric(use.diesel, '柴油用量'),
    electricKWh: use && metric(use.electric, '电力用量'),
    driveKg: metric(r.drive_co2e_kg, '行驶排放'),
    waitKg: metric(r.wait_co2e_kg, '等待排放'),
    kgCO2e: metric(r.co2e_kg, '总排放'),
    boundary: text(r.boundary_id, '核算边界'),
    methodVersion: text(r.calculation_method, '核算方法'),
  }
}

type Reject = (reason: string) => void
const sum = (rows: TransportActivity[], key: 'meters' | 'detourM' | 'durationS' | 'usage' | 'kgCO2e') =>
  rows.reduce((n, a) => n + (a[key] ?? NaN), 0)

function reconcileRoutes(
  data: FleetData,
  meta: BatchMeta,
  c: CarbonResult,
  rows: TransportActivity[],
  reject: Reject,
) {
  const s = data.scenarios.find((s) => s.id === c.scenario)
  const routes = data.routes.filter((r) => r.scenario === c.scenario)
  if (
    !s ||
    s.carbonId !== c.id ||
    !routes.length ||
    !sameSet(s.routeIds, c.routeIds) ||
    !sameSet(
      c.routeIds,
      routes.map((r) => r.id),
    )
  )
    reject('核算记录与情景路线不一致')
  if (s?.kgCO2e != null && c.kgCO2e !== null && !close(s.kgCO2e, c.kgCO2e))
    reject('情景引用排放与核算总量不一致')
  if (
    !s ||
    !sameSet(s.orderIds, meta.order_ids) ||
    !sameSet(data.context.orderSet, meta.order_ids) ||
    !sameSet(s.completedIds, [
      ...new Set(rows.filter((a) => a.state === 'loaded').map((a) => a.orderId ?? '')),
    ])
  )
    reject('订单批次或完成订单与载货记录不一致')
  if (
    !sameSet(
      rows.map((a) => a.id),
      routes.flatMap((r) => r.activities),
    )
  )
    reject('运输活动缺失、重复或多出')
  for (const route of routes) {
    const assigned = rows.filter((a) => a.routeId === route.id)
    const byId = new Map(assigned.map((a) => [a.id, a]))
    const vehicle = data.vehicles.find((v) => v.id === route.vehicleId)
    if (
      !vehicle ||
      !meta.vehicle_ids.includes(vehicle.id) ||
      route.network !== data.context.network ||
      !sameSet(
        route.activities,
        assigned.map((a) => a.id),
      ) ||
      !assigned.length
    ) {
      reject(route.id + ' 车辆、路网或活动清单不一致')
      continue
    }
    const loads = new Map<string, TransportActivity[]>()
    let clock = route.departureS,
      stop = 0
    for (const id of route.activities) {
      const a = byId.get(id)!
      const wait = a.state === 'wait'
      const origin = route.stops[stop]
      if (!wait) stop++
      if (
        a.vehicleId !== vehicle.id ||
        a.energy !== vehicle.energy ||
        a.start !== origin ||
        a.end !== route.stops[stop]
      )
        reject(id + ' 车辆、能源或站点接续错误')
      if (
        a.enterS < clock ||
        a.leaveS > route.arrivalS ||
        !a.durationS ||
        !close(a.leaveS - a.enterS, a.durationS)
      )
        reject(id + ' 活动时刻、顺序或时长不一致')
      clock = a.leaveS
      if (wait ? a.roadId !== null || a.meters !== 0 : !a.roadId || !a.meters)
        reject(id + ' 活动类型与道路或距离不符')
      if (a.detourM > a.meters || a.isDetour !== a.detourM > 0) reject(id + ' 绕行标志或分摊里程不符')
      if (a.loadKg > 0) {
        const order = data.orders.find((o) => o.id === a.orderId)
        if (
          !order ||
          !meta.order_ids.includes(order.id) ||
          a.loadKg !== order.weightKg ||
          a.loadKg > vehicle.capacityKg
        )
          reject(id + ' 载货订单或载重不一致')
        else if (!wait) {
          const legs = loads.get(order.id) ?? []
          legs.push(a)
          loads.set(order.id, legs)
        }
      } else if (a.orderId !== null) reject(id + ' 无载荷却关联了订单')
    }
    for (const [orderId, legs] of loads) {
      const order = data.orders.find((o) => o.id === orderId)!
      if (
        legs[0].start !== order.pickup ||
        legs[legs.length - 1].end !== order.delivery ||
        legs.some((leg, i) => i > 0 && legs[i - 1].end !== leg.start)
      )
        reject(orderId + ' 载货活动与取送站点不一致')
    }
    if (
      stop !== route.stops.length - 1 ||
      !close(route.meters, sum(assigned, 'meters')) ||
      !close(
        route.driveS,
        sum(
          assigned.filter((a) => a.state !== 'wait'),
          'durationS',
        ),
      ) ||
      !close(
        route.waitS,
        sum(
          assigned.filter((a) => a.state === 'wait'),
          'durationS',
        ),
      ) ||
      !close(route.arrivalS - route.departureS, route.driveS + route.waitS + route.serviceS)
    )
      reject(route.id + ' 站点、里程或驾驶/等待/服务时长不守恒')
  }
}

function reconcileTotals(c: CarbonResult, rows: TransportActivity[], reject: Reject) {
  const waits = rows.filter((a) => a.state === 'wait')
  if (
    !close(c.loadedM + c.emptyM, c.totalM) ||
    !close(
      c.loadedM,
      sum(
        rows.filter((a) => a.state === 'loaded'),
        'meters',
      ),
    ) ||
    !close(
      c.emptyM,
      sum(
        rows.filter((a) => a.state === 'empty'),
        'meters',
      ),
    ) ||
    !close(c.detourM, sum(rows, 'detourM')) ||
    c.detourM > c.totalM ||
    !close(c.waitS, sum(waits, 'durationS'))
  )
    reject('载货、空驶、绕行或等待汇总不守恒，绕行不得重复计入')
  if (
    c.dieselL === null ||
    c.electricKWh === null ||
    !close(
      c.dieselL,
      sum(
        rows.filter((a) => a.unit === 'L'),
        'usage',
      ),
    ) ||
    !close(
      c.electricKWh,
      sum(
        rows.filter((a) => a.unit === 'kWh'),
        'usage',
      ),
    )
  )
    reject('分能源用量缺失或合计不一致')
  if (
    c.kgCO2e === null ||
    c.driveKg === null ||
    c.waitKg === null ||
    !close(c.kgCO2e, c.driveKg + c.waitKg) ||
    !close(
      c.driveKg,
      sum(
        rows.filter((a) => a.state !== 'wait'),
        'kgCO2e',
      ),
    ) ||
    !close(c.waitKg, sum(waits, 'kgCO2e'))
  )
    reject('行驶、等待或总排放缺失或不守恒')
  if (!c.factorIds.length || !sameSet(c.factorIds, [...new Set(rows.map((a) => a.factorId ?? ''))]))
    reject('引用因子清单与活动不一致')
}

function auditActivity(a: TransportActivity, f: Factor | undefined, c: CarbonResult, reject: Reject) {
  const wait = a.state === 'wait'
  const unit = a.energy === 'diesel' ? 'L' : a.energy === 'electric' ? 'kWh' : null
  if (!unit || a.unit !== unit || a.rateUnit !== unit + (wait ? '/h' : '/km'))
    reject(a.id + ' 能源类型或计量单位错误')
  if (a.methodVersion !== c.methodVersion) reject(a.id + ' 活动与车队核算方法不一致')
  if (!f || f.value === null || f.quality === 'unknown') reject(a.id + ' 排放因子缺失或待核验')
  else {
    if (f.boundary !== c.boundary || f.energy !== a.energy || f.unit !== 'kgCO2e/' + a.unit)
      reject(a.id + ' 排放因子边界、能源或单位不一致')
    if (a.kgCO2e === null || a.usage === null || !close(a.kgCO2e, a.usage * f.value))
      reject(a.id + ' 排放缺失或与能耗和因子不符')
  }
  // Verify supplied values only. Never infer idle fuel use from time spent waiting.
  if (a.usage === null || (a.rate === null && !(a.source_type === 'observed' && a.quality === 'verified')))
    reject(a.id + (wait ? ' 等待能耗依据缺失，不能按怠速推算' : ' 行驶能耗依据缺失'))
  else if (a.rate !== null && !close(a.usage, a.rate * (wait ? a.durationS / 3600 : a.meters / 1000)))
    reject(a.id + ' 能耗与申报强度不一致')
}

export function adaptCarbon(payload: unknown, data: FleetData, meta: BatchMeta): Accounting {
  const source = record(payload)
  const rawCarbon = records(source.carbon, '核算结果')
  const rawActivities = records(source.activities, '运输活动')
  const rawFactors = records(source.factors, '因子台账')
  const out: Accounting = { carbon: [], activities: [], factors: [], issues: {}, evidence: {} }
  const batchMismatch =
    meta.contract_version !== VERSION ||
    meta.network_version !== data.context.network ||
    meta.source_type !== data.context.source_type ||
    !sameSet(
      data.vehicles.map((v) => v.id),
      meta.vehicle_ids,
    ) ||
    demandKey(data) !== meta.demand_key
  const duplicates = new Set<string>(),
    seen = new Set<string>()
  for (const r of rawActivities) {
    const key = r.activity_id
    if (typeof key === 'string') {
      if (seen.has(key)) duplicates.add(key)
      seen.add(key)
    }
  }
  const factorErrors = new Map<string, string>()
  const byFactor = new Map<string, Factor>()
  for (const row of rawFactors) {
    const id = text(row.emission_factor_id, '因子编号')
    try {
      const f = decodeFactor(row)
      out.factors.push(f)
      if (byFactor.has(id)) factorErrors.set(id, '因子编号重复')
      else if (row.batch_id !== meta.batch_id || row.factor_version !== meta.factor_version)
        factorErrors.set(id, '因子批次或版本不一致')
      else if (f.source_type !== meta.source_type && f.source_type !== 'public')
        factorErrors.set(id, '因子来源与批次不符')
      else if (!Number.isInteger(f.year) || f.year === 0) factorErrors.set(id, '因子适用年份待核验')
      byFactor.set(id, f)
    } catch (e) {
      factorErrors.set(id, e instanceof Error ? e.message : '因子结构错误')
    }
  }
  for (const id of scenarios) {
    const errors = new Set<string>()
    const reject = (msg: string) => errors.add(msg)
    if (batchMismatch) reject('车队、运输需求、来源或路网与核算批次不一致')
    const checks = (r: Row) => {
      if (r.batch_id !== meta.batch_id || r.source_type !== meta.source_type)
        reject('核算批次或数据来源不一致')
      if (r.factor_version !== meta.factor_version) reject('排放因子版本不一致')
      if (r.data_quality === 'unknown') reject('核算或活动数据质量待核验')
    }
    const rows: TransportActivity[] = []
    for (const r of rawActivities.filter((r) => scenario(r) === id)) {
      try {
        checks(r)
        const a = decodeActivity(r)
        rows.push(a)
        if (duplicates.has(a.id)) reject(a.id + ' 活动编号重复')
      } catch (e) {
        reject(e instanceof Error ? e.message : '活动结构错误')
      }
    }
    out.activities.push(...rows)
    const results = rawCarbon.filter((r) => scenario(r) === id)
    if (results.length !== 1) reject('情景核算结果缺失或重复')
    for (const r of results) {
      try {
        checks(r)
        const c = decodeCarbon(r)
        out.carbon.push(c)
        if (rawCarbon.filter((v) => v.carbon_id === c.id).length !== 1) reject('核算编号重复')
        if (r.vehicle_set_id !== meta.vehicle_set_id || r.order_set_id !== meta.order_set_id)
          reject('车辆集或订单集编号不一致')
        if (c.boundary !== meta.boundary_id || c.methodVersion !== meta.carbon_method_version)
          reject('核算边界或方法版本不一致')
        if (
          r.calculation_timestamp !== meta.calculation_timestamp ||
          !Number.isFinite(Date.parse(meta.calculation_timestamp)) ||
          !/(Z|[+-]\d\d:\d\d)$/.test(meta.calculation_timestamp) ||
          !(Date.parse(meta.calculation_timestamp) < Date.parse(meta.valid_until))
        )
          reject('核算时间与批次不一致或无效')
        if (
          !isRecord(r.energy_unit) ||
          r.energy_unit.diesel !== 'L' ||
          r.energy_unit.electric !== 'kWh' ||
          !sameSet(Object.keys(r.energy_unit), ['diesel', 'electric']) ||
          (isRecord(r.energy_consumption) &&
            !sameSet(Object.keys(r.energy_consumption), ['diesel', 'electric']))
        )
          reject('总能耗须分别使用 L 和 kWh')
        reconcileRoutes(data, meta, c, rows, reject)
        reconcileTotals(c, rows, reject)
        for (const a of rows) {
          const key = a.factorId ?? ''
          const problem = factorErrors.get(key)
          if (problem) reject(key + ' ' + problem)
          auditActivity(a, byFactor.get(key), c, reject)
        }
        const refs = ids(r.evidence_refs, '核算证据')
        out.evidence[id] = refs
        if (!sameSet(refs, references(c, rows))) reject('核算证据引用缺失、重复或跨情景')
      } catch (e) {
        reject(e instanceof Error ? e.message : '核算结果结构错误')
      }
    }
    if (errors.size) out.issues[id] = [...errors]
  }
  return out
}
