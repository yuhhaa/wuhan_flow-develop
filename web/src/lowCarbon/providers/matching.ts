import {
  VERSION,
  type FleetData,
  type MatchResult,
  type Matching,
  type Permission,
  type RouteResult,
} from '../contracts'
import { measured, sameSet } from '../facade'
import { demandKey, record, type BatchMeta } from './batch'

type Review = 'verified' | 'failed' | 'pending' | 'unknown' | 'unverified'
type NullableAmounts = 'extraM' | 'arrivalC' | 'arrivalD' | 'waitS'
export interface MatchingRow extends Omit<MatchResult, NullableAmounts> {
  extraM: number | null
  extraDriveS: number | null
  arrivalC: number | null
  arrivalD: number | null
  waitS: number | null
  validation_status: Review
  executable: boolean
  reasonCodes: string[]
}

const descriptions = new Map(
  Object.entries({
    FIT: '返程车辆可按原时窗取送，载重与容积满足需求',
    WAIT_300: '需要等待取货时间窗开放',
    EXCESS_KG: '超过车辆剩余载重',
    EXCESS_M3: '超过车辆剩余容积',
    PICKUP_LATE: '无法在取货期限内到达',
    DELIVERY_LATE: '无法在送达期限内到达',
    POLICY: '道路政策限制',
    EXTRA_DISTANCE: '超过允许绕行距离',
    ACCESS_UNKNOWN: '道路权限待核验',
    ENERGY: '车辆能源类型不符',
    CLASS: '车辆类型不符',
  }),
)

function id(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.trim() !== v) throw Error('匹配标识缺失或格式错误')
  return v
}
function choice<T extends string>(v: unknown, options: readonly T[], field: string): T {
  const value = options.find((x) => x === v)
  if (!value) throw Error('匹配结果的' + field + '无效')
  return value
}
function quantity(v: unknown): number | null {
  if (v == null) return null
  if (typeof v !== 'number' || !measured(v)) throw Error('匹配距离或时长必须是非负有限数')
  return v
}
function seconds(v: unknown, midnight: number) {
  if (v == null) return null
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)
  )
    throw Error('匹配时间必须为带时区的 ISO 时间')
  const day = Date.parse(v.slice(0, 10))
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== v.slice(0, 10))
    throw Error('匹配日期无效')
  return quantity((Date.parse(v) - midnight) / 1000)
}

function checkBatch(data: FleetData, meta: BatchMeta) {
  if (
    meta.contract_version !== VERSION ||
    data.context.version !== VERSION ||
    meta.source_type !== data.context.source_type ||
    meta.network_version !== data.context.network ||
    !sameSet(meta.order_ids, data.context.orderSet) ||
    meta.demand_key !== demandKey(data) ||
    !sameSet(
      meta.vehicle_ids,
      data.vehicles.map((v) => v.id),
    )
  )
    throw Error('匹配批次的合同、订单、车辆、路网或来源不一致')
  const midnight = Date.parse(data.context.date + 'T00:00:00+08:00')
  if (data.context.timezone !== 'Asia/Shanghai' || !Number.isFinite(midnight))
    throw Error('匹配批次日期或时区无效')
  return midnight
}

// This encoder projects the old fixture. It never runs a matcher or claims that a route was reviewed.
export function matchingInput(data: FleetData, meta: BatchMeta) {
  const midnight = checkBatch(data, meta)
  const iso = (s: number) => (measured(s) ? new Date(midnight + s * 1000).toISOString() : null)
  return data.matches
    .filter((m) => meta.order_ids.includes(m.orderId))
    .map((m) => {
      const prev = data.routes.find((r) => r.id === m.before)
      const next = data.routes.find((r) => r.id === m.after)
      return {
        match_id: m.id,
        batch_id: meta.batch_id,
        order_id: m.orderId,
        vehicle_id: m.vehicleId,
        match_status: m.status,
        pickup_time: measured(m.arrivalC) && measured(m.waitS) ? iso(m.arrivalC + m.waitS) : null,
        delivery_time: iso(m.arrivalD),
        additional_distance_m: m.extraM,
        additional_duration_s:
          prev && next && measured(prev.driveS) && measured(next.driveS) ? next.driveS - prev.driveS : null,
        wait_s: m.waitS,
        permission_status: m.access,
        validation_status: 'unverified' as Review,
        reason_codes: [m.reason],
        data_source: m.source_type,
        simulation_eligible: m.simulationEligible,
        route_result: {
          before_route_id: m.before,
          after_route_id: m.after,
          replaced_route_id: m.replaces,
          route_version: meta.route_version,
          network_version: meta.network_version,
          review_id: null as string | null,
        },
      }
    })
}

export function adaptMatching(payload: unknown, data: FleetData, meta: BatchMeta) {
  const midnight = checkBatch(data, meta)
  if (!Array.isArray(payload)) throw Error('匹配结果必须是数组')
  const issues: string[] = []
  const matches: MatchResult[] = []
  const counts: Record<Matching, number> = { matchable: 0, conditional: 0, rejected: 0, unknown: 0 }
  const seen = new Set<string>(),
    orders = new Set<string>()
  function lookup<T extends FleetData['orders'][number] | FleetData['vehicles'][number] | RouteResult>(
    rows: T[],
    key: string,
  ): T {
    const found = rows.filter((r) => r.id === key)
    if (found.length !== 1 || found[0].source_type !== meta.source_type || found[0].version !== VERSION)
      throw Error('匹配关联的订单、车辆或路线不唯一，或合同、来源不一致')
    return found[0]
  }
  const rows = payload.map((v: unknown): MatchingRow => {
    if (!record(v) || v.batch_id !== meta.batch_id || v.data_source !== meta.source_type)
      throw Error('匹配记录的批次或来源不一致')
    const key = id(v.match_id),
      orderId = id(v.order_id),
      vehicleId = id(v.vehicle_id)
    if (seen.has(key) || orders.has(orderId)) throw Error('匹配编号或订单重复，无法按订单统计')
    seen.add(key)
    orders.add(orderId)
    if (!meta.order_ids.includes(orderId) || !meta.vehicle_ids.includes(vehicleId))
      throw Error('匹配结果包含批次外订单或车辆')
    const order = lookup(data.orders, orderId),
      vehicle = lookup(data.vehicles, vehicleId)
    let status = choice<Matching>(
      v.match_status,
      ['matchable', 'conditional', 'rejected', 'unknown'],
      '承接状态',
    )
    const permission = choice<Permission>(
      v.permission_status ?? 'unknown',
      ['unknown', 'verified', 'conditional', 'unverified', 'prohibited'],
      '通行权限',
    )
    const review = choice<Review>(
      v.validation_status ?? 'unknown',
      ['verified', 'failed', 'pending', 'unknown', 'unverified'],
      '复核状态',
    )
    if (!Array.isArray(v.reason_codes)) throw Error('缺少承接原因代码列表')
    const reasonCodes = v.reason_codes.map(id)
    const route = record(v.route_result) ? v.route_result : null
    if (
      v.route_result != null &&
      (!route || route.network_version !== meta.network_version || route.route_version !== meta.route_version)
    )
      throw Error('匹配路线或路网版本不一致')
    const before = route?.before_route_id == null ? '' : id(route.before_route_id)
    const after = route?.after_route_id == null ? null : id(route.after_route_id)
    const replaces = route?.replaced_route_id == null ? null : id(route.replaced_route_id)
    const prev = before ? lookup(data.routes, before) : null
    const next = after ? lookup(data.routes, after) : null
    const replaced = replaces ? lookup(data.routes, replaces) : null
    if (
      (prev &&
        (prev.network !== meta.network_version ||
          prev.vehicleId !== vehicleId ||
          prev.scenario !== 'BASE')) ||
      (next &&
        (next.network !== meta.network_version ||
          next.vehicleId !== vehicleId ||
          next.scenario !== 'COOP')) ||
      (replaced &&
        (replaced.network !== meta.network_version ||
          replaced.scenario !== 'BASE' ||
          replaced.vehicleId === vehicleId ||
          !meta.vehicle_ids.includes(replaced.vehicleId)))
    )
      throw Error('匹配前后路线的车辆、情景或路网不一致')
    const extraM = quantity(v.additional_distance_m),
      extraDriveS = quantity(v.additional_duration_s)
    const waitS = quantity(v.wait_s),
      pickup = seconds(v.pickup_time, midnight),
      arrivalD = seconds(v.delivery_time, midnight)
    const arrivalC = pickup == null || waitS == null ? null : quantity(pickup - waitS)
    if (
      prev &&
      next &&
      ((extraM !== null && Math.abs(next.meters - prev.meters - extraM) > 1e-6) ||
        (extraDriveS !== null && Math.abs(next.driveS - prev.driveS - extraDriveS) > 1e-6))
    )
      throw Error('匹配新增里程或驾驶时长与前后路线不一致')
    if (arrivalD !== null && pickup !== null && arrivalD < pickup) throw Error('匹配送达时刻早于取货')

    const quality = choice<MatchResult['quality']>(
      v.data_quality ?? (meta.source_type === 'synthetic' ? 'assumption' : 'unknown'),
      ['assumption', 'verified', 'estimated', 'unknown'],
      '数据质量',
    )
    const simulated = meta.source_type === 'synthetic'
    const complete =
      !!prev &&
      !!next &&
      [prev, next].every(
        (r) =>
          [r.meters, r.driveS, r.waitS, r.serviceS, r.departureS, r.arrivalS].every(measured) &&
          r.arrivalS - r.departureS === r.driveS + r.waitS + r.serviceS &&
          r.activities.length > 0 &&
          r.quality !== 'unknown',
      )
    const permissions = [permission, prev?.access, next?.access]
    const access: Permission = permissions.includes('prohibited')
      ? 'prohibited'
      : !complete || permissions.some((value) => !value || value === 'unknown')
        ? 'unknown'
        : permissions.includes('conditional')
          ? 'conditional'
          : simulated || permissions.includes('unverified')
            ? 'unverified'
            : permissions.every((value) => value === 'verified')
              ? 'verified'
              : 'unknown'
    // A flag on an unknown or prohibited road never qualifies it for simulation.
    const simulationEligible =
      simulated &&
      review !== 'failed' &&
      access === 'unverified' &&
      permission === 'unverified' &&
      v.simulation_eligible === true &&
      prev?.simulationEligible === true &&
      next?.simulationEligible === true &&
      prev.access === 'unverified' &&
      next.access === 'unverified'
    const reviewed =
      review === 'verified' &&
      meta.source_type === 'observed' &&
      quality === 'verified' &&
      complete &&
      order.quality === 'verified' &&
      vehicle.quality === 'verified' &&
      prev.quality === 'verified' &&
      next.quality === 'verified' &&
      access === 'verified' &&
      typeof route?.review_id === 'string' &&
      !!route.review_id.trim()
    const validation_status = review === 'verified' && !reviewed ? 'unverified' : review
    const notes: string[] = []
    const active = status === 'matchable' || status === 'conditional'
    if (active) {
      if (review === 'failed' || access === 'prohibited') {
        status = 'rejected'
        notes.push(review === 'failed' ? '路线复核未通过' : '道路禁止通行')
      } else if (
        !complete ||
        extraM === null ||
        extraDriveS === null ||
        arrivalC === null ||
        pickup === null ||
        arrivalD === null ||
        !reasonCodes.length
      ) {
        status = 'unknown'
        notes.push('缺少路线、时间、绕行或原因依据')
      } else if (access === 'unknown' || (access === 'unverified' && !simulationEligible)) {
        status = 'unknown'
        notes.push('道路通行依据不足')
      } else if (access === 'conditional') {
        status = 'conditional'
        notes.push('需核实道路通行条件')
      } else if (
        order.requiredClass === 'unknown' ||
        order.requiredEnergy === 'unknown' ||
        order.weightKg > vehicle.freeKg ||
        order.volumeM3 > vehicle.freeM3 ||
        order.requiredClass !== vehicle.vehicleClass ||
        order.requiredEnergy !== vehicle.energy ||
        pickup < order.earliestPickup ||
        pickup > order.latestPickup ||
        arrivalD < order.earliestDelivery ||
        arrivalD > order.latestDelivery ||
        extraM > vehicle.maxExtraM ||
        pickup < vehicle.availableAt ||
        arrivalD > next.arrivalS ||
        next.stops.indexOf(order.pickup) < 0 ||
        next.stops.lastIndexOf(order.delivery) <= next.stops.indexOf(order.pickup)
      ) {
        status = 'unknown'
        notes.push('承接结论与订单、车辆或路线记录冲突')
      }
    }
    // A future reason code must be reviewed before it can support a positive decision.
    if (
      status === 'matchable' &&
      reasonCodes.some((code) => code !== 'FIT' && !(code === 'WAIT_300' && waitS === 300))
    ) {
      status = 'unknown'
      notes.push(
        reasonCodes.some((code) => !descriptions.has(code))
          ? '承接原因尚未识别'
          : '匹配结论与限制原因或等待时间冲突',
      )
    }
    if (status === 'matchable' && reasonCodes.includes('WAIT_300')) {
      status = 'conditional'
      notes.push('需确认等待取货的附加条件')
    }
    if (v.data_quality === 'unknown' && status === 'matchable') {
      status = 'unknown'
      notes.push('匹配数据质量待核验')
    }
    if (review !== validation_status) notes.push('缺少可核实的实车路线复核记录')
    issues.push(...notes.map((note) => orderId + ' · ' + note))
    const executable = status === 'matchable' && reviewed
    const reasons = notes.length
      ? notes
      : reasonCodes.map((code) =>
          code === 'FIT' && status !== 'matchable'
            ? '承接条件待核实'
            : (descriptions.get(code) ?? '承接原因待核实'),
        )
    const reason = [...new Set(reasons)].join('，') || '承接原因待核实'
    const core: Omit<MatchResult, NullableAmounts | 'reason'> = {
      id: key,
      orderId,
      vehicleId,
      before,
      after,
      replaces,
      status,
      access,
      simulationEligible: simulationEligible && status === 'matchable',
      source_type: meta.source_type,
      version: VERSION,
      quality: simulated ? 'assumption' : reviewed ? 'verified' : quality,
    }
    // WF-TEAM-2.0 MatchResult requires all four quantities. Keep partial evidence in rows only.
    if (before && extraM !== null && waitS !== null && arrivalC !== null && arrivalD !== null)
      matches.push({ ...core, extraM, waitS, arrivalC, arrivalD, reason: reasonCodes.join(',') || 'UNKNOWN' })
    counts[status]++
    return {
      ...core,
      reasonCodes,
      reason,
      extraM,
      waitS,
      arrivalC,
      arrivalD,
      extraDriveS,
      validation_status,
      executable,
    }
  })
  const accepted = rows.filter((row) => row.status === 'matchable')
  if (new Set(accepted.map((r) => r.vehicleId)).size !== accepted.length)
    throw Error('同一返程车辆存在多笔可承接订单，无法按单车单单统计')
  const total = (field: 'extraM' | 'extraDriveS') =>
    accepted.length && accepted.every((r) => measured(r[field]))
      ? accepted.reduce((n, r) => n + r[field]!, 0)
      : null
  return { matches, rows, issues, counts, extraM: total('extraM'), extraDriveS: total('extraDriveS') }
}
