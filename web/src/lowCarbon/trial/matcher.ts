import { VERSION } from '../contracts'
import type { Matching, Permission } from '../contracts'
import type { TrialInput, Corridor, MatchOutput, MatchingPort, Passage } from './types'
import { sequence, reviewRoute, type Issue } from './routeReview'
import { fuel, truckClass } from '../../features/low-carbon-analysis/language'

// The adapter is deliberately closed to executable decisions. It never signs a road review.
export function externalStatus(
  raw: unknown,
  permission: Permission,
  review: MatchOutput['independent_review_status'],
  refs: string[],
): Matching {
  if (raw === 'no' || raw === 'rejected' || permission === 'prohibited' || review === 'failed')
    return 'rejected'
  if (raw === 'conditional') return 'conditional'
  if (raw !== 'yes' && raw !== 'matchable') return 'unknown'
  if (permission === 'conditional') return 'conditional'
  return permission === 'verified' &&
    review === 'verified' &&
    Array.isArray(refs) &&
    refs.some((x) => typeof x === 'string' && x.trim())
    ? 'matchable'
    : 'unknown'
}
const seconds = (n: number) => Number.isSafeInteger(n) && n >= 0
const amount = (n: number) => Number.isFinite(n) && n >= 0
const sum = (rows: Passage[], key: 'meters' | 'drive_s') => rows.reduce((n, x) => n + x[key], 0)
const fmt = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 6 })

export function unavailable(i: TrialInput, reason: string): MatchOutput {
  return {
    match_id: i.batch_id + '-' + i.vehicle_id + '-' + i.order_id + '-' + i.request_seq,
    request_seq: i.request_seq,
    input_version: i.input_version,
    match_status: 'unknown',
    reason_codes: ['INVALID_INPUT'],
    reasons: [reason],
    before_route: [],
    after_route: [],
    additional_distance_m: null,
    additional_driving_duration_s: null,
    pickup_actual_time: null,
    delivery_actual_time: null,
    pickup_arrival: null,
    delivery_arrival: null,
    wait_s: null,
    baseline_permission_status: 'unknown',
    road_permission_status: 'unknown',
    independent_review_status: 'unknown',
    simulation_review: 'unknown',
    executable: false,
    evidence_refs: [],
  }
}
export const mockMatcher: MatchingPort = {
  calculate(i: TrialInput, c: Corridor): MatchOutput {
    const invalid = (msg: string) => unavailable(i, msg)
    if (
      i.source_type !== 'synthetic' ||
      i.batch_id !== 'DEMO-COOP' ||
      i.contract_version !== VERSION ||
      !seconds(i.request_seq) ||
      i.network_version !== 'mock-road-1' ||
      i.policy_version !== 'demo-policy-v1' ||
      i.route_version !== 'demo-route-v1' ||
      !c ||
      !Array.isArray(c.original) ||
      !Array.isArray(c.adjusted) ||
      !c.rules ||
      !i.order_id ||
      !i.vehicle_id ||
      !i.input_version ||
      !i.order_set_id ||
      !i.origin_route ||
      !i.candidate_route ||
      !i.origin ||
      !i.depot ||
      !i.pickup_node ||
      !i.delivery_node
    )
      return invalid('请重新选择有完整模拟路线的订单和车辆。')
    if (
      !c.assignment ||
      !i.date ||
      !i.original_order_id ||
      (['batch_id', 'order_set_id', 'order_id', 'vehicle_id', 'original_order_id', 'date'] as const).some(
        (k) => i[k] !== c.assignment[k],
      ) ||
      ![...c.original, ...c.adjusted].every((x) => x && typeof x.road_segment_id === 'string')
    )
      return invalid('订单、车辆与原任务不属于同一份路线资料，请核对批次。')
    if (
      [i.origin_route, i.candidate_route].some(
        (x) =>
          x.source_type !== 'synthetic' ||
          !x.simulationEligible ||
          x.access !== 'unverified' ||
          !Array.isArray(x.activities) ||
          !Array.isArray(x.stops),
      )
    )
      return invalid('路线来源或权限已经变化，请重新核实模拟批次。')
    if (
      !amount(i.cargo_kg) ||
      !i.cargo_kg ||
      !amount(i.volume_m3) ||
      !i.volume_m3 ||
      !seconds(i.max_detour_m) ||
      !amount(i.remaining_payload_kg) ||
      !amount(i.remaining_volume_m3)
    )
      return invalid('请填写正数重量和体积，绕行上限须为非负整数米。')
    if (
      ![
        i.available_at,
        i.pickup_earliest,
        i.pickup_latest,
        i.delivery_earliest,
        i.delivery_latest,
        i.pickup_service_s,
        i.delivery_service_s,
      ].every(seconds)
    )
      return invalid('请补齐取送时刻，按时、分、秒填写。')
    if (i.pickup_earliest > i.pickup_latest || i.delivery_earliest > i.delivery_latest)
      return invalid(
        '最早' + (i.pickup_earliest > i.pickup_latest ? '取货' : '送达') + '时间晚于截止时间。跨日请选次日。',
      )
    if (
      [i.vehicle_type, i.energy_type, i.required_type, i.required_energy].some((x) => !x || x === 'unknown')
    )
      return invalid('车型或能源尚未核实，请补齐后重试。')
    if (
      !Object.hasOwn(truckClass, i.vehicle_type) ||
      !Object.hasOwn(truckClass, i.required_type) ||
      !Object.hasOwn(fuel, i.energy_type) ||
      !Object.hasOwn(fuel, i.required_energy)
    )
      return invalid('不支持该车型或能源，请重新选择。')
    if (
      [...c.adjusted, ...c.original].some(
        (x) => !seconds(x.meters) || !x.meters || !seconds(x.drive_s) || !x.drive_s,
      )
    )
      return invalid('缺少有效路段里程或驾驶时间。回场延长距离须为非负整数米。')
    const issues: Issue[] = []
    const reject = (code: string, message: string) => issues.push({ code, message, level: 'failed' })
    if (i.cargo_kg > i.remaining_payload_kg)
      reject(
        'EXCESS_KG',
        '需装 ' +
          fmt(i.cargo_kg) +
          ' kg，剩余载重 ' +
          fmt(i.remaining_payload_kg) +
          ' kg，超出 ' +
          fmt(i.cargo_kg - i.remaining_payload_kg) +
          ' kg。',
      )
    if (i.volume_m3 > i.remaining_volume_m3)
      reject(
        'EXCESS_M3',
        '需装 ' +
          fmt(i.volume_m3) +
          ' m³，剩余容积 ' +
          fmt(i.remaining_volume_m3) +
          ' m³，超出 ' +
          fmt(i.volume_m3 - i.remaining_volume_m3) +
          ' m³。',
      )
    if (i.required_type !== i.vehicle_type)
      reject(
        'CLASS',
        '订单要求' + truckClass[i.required_type] + '，当前为' + truckClass[i.vehicle_type] + '。',
      )
    if (i.required_energy !== i.energy_type)
      reject('ENERGY', '订单要求' + fuel[i.required_energy] + '，当前为' + fuel[i.energy_type] + '。')
    const before = reviewRoute(i, c, sequence(i, c.original, false), false)
    const proposed = sequence(i, c.adjusted, true)
    const after = reviewRoute(i, c, proposed, true)
    const routes = [...before.passages, ...after.passages]
    const checks = [...before.issues, ...after.issues]
    const broken = checks.some((x) =>
      [
        'VERSION',
        'MISSING_ACTIVITY',
        'GAP',
        'DIRECTION',
        'DISCONNECTED',
        'TIME',
        'ORIGINAL',
        'BASE_TIME',
      ].includes(x.code),
    )
    const delta = broken ? null : sum(after.passages, 'meters') - sum(before.passages, 'meters')
    const drive = broken ? null : sum(after.passages, 'drive_s') - sum(before.passages, 'drive_s')
    if (delta !== null && delta > i.max_detour_m)
      reject(
        'EXTRA_DISTANCE',
        '新增绕行 ' +
          fmt(delta) +
          ' m，上限 ' +
          fmt(i.max_detour_m) +
          ' m，超出 ' +
          fmt(delta - i.max_detour_m) +
          ' m。',
      )
    // A blocked original route invalidates the baseline, not the candidate's own road permissions.
    issues.push(...before.issues.map((x) => ({ ...x, level: 'unknown' as const })), ...after.issues)
    const status = issues.some((x) => x.level === 'failed')
      ? 'rejected'
      : issues.some((x) => x.level === 'unknown')
        ? 'unknown'
        : issues.length
          ? 'conditional'
          : 'matchable'
    const access = (review: typeof after): Permission => {
      const statuses = review.passages.map((x) => x.restriction_status)
      if (statuses.includes('prohibited')) return 'prohibited'
      if (
        !statuses.length ||
        statuses.includes('unknown') ||
        review.issues.some((x) =>
          ['VERSION', 'MISSING_ACTIVITY', 'GAP', 'DIRECTION', 'DISCONNECTED', 'TIME'].includes(x.code),
        )
      )
        return 'unknown'
      return statuses.includes('conditional') ? 'conditional' : 'unverified'
    }
    const failed = checks.some((x) => x.level === 'failed')
    const missing = checks.some((x) => x.level === 'unknown')
    const pick = after.passages[1]?.exit_time,
      drop = after.passages[2]?.exit_time
    const service = proposed.pickup,
      delivery = proposed.delivery
    return {
      ...unavailable(i, ''),
      match_status: status,
      reasons: issues.length
        ? issues.map((x) => x.message)
        : [
            '载重、容积、车型和取送时窗符合要求，新增绕行 ' +
              fmt(delta!) +
              ' m，未超过 ' +
              fmt(i.max_detour_m) +
              ' m。',
          ],
      reason_codes: issues.length ? [...new Set(issues.map((x) => x.code))] : ['FIT'],
      before_route: before.passages,
      after_route: after.passages,
      additional_distance_m: delta,
      additional_driving_duration_s: drive,
      pickup_arrival: broken ? null : pick,
      delivery_arrival: broken ? null : drop,
      pickup_actual_time: broken ? null : service,
      delivery_actual_time: broken ? null : delivery,
      wait_s: broken || service === null || delivery === null ? null : service - pick + delivery - drop,
      baseline_permission_status: access(before),
      road_permission_status: access(after),
      simulation_review: failed ? 'failed' : missing ? 'unknown' : 'passed',
      independent_review_status: failed ? 'failed' : missing ? 'unknown' : 'unverified',
      evidence_refs: [
        ...new Set(
          routes.flatMap((x) => [x.evidence_ref, ...(x.rule_id ? [x.rule_id] : [])]).filter(Boolean),
        ),
      ],
    }
  },
}
