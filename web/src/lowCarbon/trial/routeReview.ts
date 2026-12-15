import type { Corridor, LinkSpec, Passage, TrialInput } from './types'
import type { Permission } from '../contracts'
import { timeText } from './input'

export interface Issue {
  code: string
  message: string
  level: 'failed' | 'unknown' | 'conditional'
}
const duration = (n: number) => Number.isSafeInteger(n) && n >= 0

// The schedule builder only propagates driving and service times. It cannot grant permission.
export function sequence(
  input: TrialInput,
  links: LinkSpec[],
  adjusted: boolean,
): {
  legs: (LinkSpec & { entry_time: number; exit_time: number })[]
  pickup: number | null
  delivery: number | null
} {
  let next = input.origin_route.departureS
  let pickup: number | null = null,
    delivery: number | null = null
  const legs = links.map((link, i) => {
    const entry_time = next,
      exit_time = entry_time + link.drive_s
    next = exit_time
    if (i === 0) next = input.available_at
    if (adjusted && i === 1) {
      pickup = Math.max(exit_time, input.pickup_earliest)
      next = pickup + input.pickup_service_s
    }
    if (adjusted && i === 2) {
      delivery = Math.max(exit_time, input.delivery_earliest)
      next = delivery + input.delivery_service_s
    }
    return { ...link, entry_time, exit_time }
  })
  return { legs, pickup, delivery }
}
export function closedAt(entry: number, periods: [number, number][]) {
  const t = entry % 86400
  return periods.some(([start, end]) => (start < end ? t >= start && t < end : t >= start || t < end))
}

// Recheck each directed passage against the registered version, independent of the provider verdict.
export function reviewRoute(
  input: TrialInput,
  c: Corridor,
  schedule: ReturnType<typeof sequence>,
  adjusted: boolean,
) {
  const { legs, pickup, delivery } = schedule
  const issues: Issue[] = []
  const label = adjusted ? '插单后' : '原路线'
  function issue(code: string, detail: string, level: Issue['level'] = 'failed') {
    issues.push({ code, message: label + ' · ' + detail, level })
  }
  const route = adjusted ? input.candidate_route : input.origin_route
  const stops = [
    input.depot,
    input.origin,
    ...(adjusted ? [input.pickup_node, input.delivery_node] : []),
    input.depot,
  ]
  if (
    route.vehicleId !== input.vehicle_id ||
    route.network !== input.network_version ||
    route.scenario !== (adjusted ? 'COOP' : 'BASE') ||
    c.network_version !== input.network_version ||
    c.policy_version !== input.policy_version
  ) {
    issue('VERSION', '车辆或道路、政策版本不一致，请重新选择批次。', 'unknown')
  }
  if (
    legs.length !== stops.length - 1 ||
    route.stops.join('/') !== stops.join('/') ||
    route.activities.length !== legs.length
  )
    issue('DISCONNECTED', '行程不完整，需补齐全部有向路段。')
  if (
    !adjusted &&
    (legs.reduce((n, l) => n + l.meters, 0) !== route.meters ||
      legs.reduce((n, l) => n + l.drive_s, 0) !== route.driveS)
  )
    issue('ORIGINAL', '原路线的里程或用时与原始任务不一致。')
  const first = c.original[0],
    kept = legs[0]
  if (
    !kept ||
    !first ||
    !input.original_order_id ||
    first.road_segment_id !== kept.road_segment_id ||
    first.drive_s !== kept.drive_s ||
    first.meters !== kept.meters ||
    route.departureS !== input.origin_route.departureS ||
    kept.exit_time + input.origin_route.serviceS !== input.available_at
  )
    issue('ORIGINAL', '原去程或卸货完成时间与返程起点不一致。')
  if (!adjusted && legs.at(-1)?.exit_time !== route.arrivalS) issue('BASE_TIME', '原路线结束时刻不一致。')
  if (adjusted && legs.length === 4) {
    for (const [name, arrival, service, start, end, code] of [
      ['取货', legs[1].exit_time, pickup, input.pickup_earliest, input.pickup_latest, 'PICKUP'],
      ['送达', legs[2].exit_time, delivery, input.delivery_earliest, input.delivery_latest, 'DELIVERY'],
    ] as const) {
      if (service == null || !duration(service) || service !== Math.max(arrival, start) || start > end)
        issue(code + '_TIME', name + '服务时间或时间窗无效。')
      else if (service > end)
        issue(
          code + '_LATE',
          name +
            '时间 ' +
            timeText(service) +
            '，截止 ' +
            timeText(end) +
            '，晚 ' +
            (service - end) +
            ' 秒。',
        )
      else if (service > arrival)
        issue(
          code + '_WAIT',
          name + '需等待 ' + (service - arrival) + ' 秒，' + timeText(service) + ' 才能开始服务。',
          'conditional',
        )
    }
  }
  const passages: Passage[] = legs.map((leg, i) => {
    const { entry_time: enter, exit_time: exit, road_segment_id: id, from_node: from, to_node: to } = leg
    const prior = legs[i - 1]
    const source = (adjusted ? c.adjusted : c.original)[i]
    const expected = [
      input.origin_route.departureS,
      input.available_at,
      pickup == null ? null : pickup + input.pickup_service_s,
      delivery == null ? null : delivery + input.delivery_service_s,
    ][i]
    const rule = Object.hasOwn(c.rules, id) ? c.rules[id] : undefined
    let status: Permission = 'unverified'
    const notes: string[] = []
    function flag(code: string, msg: string, level: Issue['level'] = 'failed') {
      notes.push(msg)
      issue(code, from + ' → ' + to + ' ' + timeText(enter) + '，' + msg, level)
    }
    if (
      !source ||
      source.road_segment_id !== id ||
      source.meters !== leg.meters ||
      source.drive_s !== leg.drive_s ||
      source.evidence_ref !== leg.evidence_ref ||
      !route.activities[i] ||
      !leg.evidence_ref?.split('-extension-')[0] ||
      leg.evidence_ref.split('-extension-')[0] !== route.activities[i]
    )
      flag('MISSING_ACTIVITY', '路段与活动引用不一致。', 'unknown')
    if (
      !duration(enter) ||
      !duration(exit) ||
      enter !== expected ||
      exit <= enter ||
      exit - enter !== leg.drive_s ||
      !duration(leg.meters) ||
      !leg.meters ||
      (prior && prior.exit_time > enter)
    )
      flag('TIME', '行驶时间或里程无效，请核对路段资料。')
    if (from !== stops[i] || to !== stops[i + 1] || (prior && prior.to_node !== from))
      flag('GAP', '与站点顺序不连续。')
    if (leg.direction !== 'forward' || (rule && (from !== rule.from || to !== rule.to)))
      flag('DIRECTION', '道路方向与路线不符。')
    if (notes.length) status = 'unknown'
    if (
      !rule?.rule_id ||
      !leg.evidence_ref ||
      !Array.isArray(rule.allowed_from) ||
      !Array.isArray(rule.vehicles) ||
      !Array.isArray(rule.energies) ||
      !Array.isArray(rule.closures) ||
      rule.closures.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 2 ||
          !duration(p[0]) ||
          !duration(p[1]) ||
          p[0] >= 86400 ||
          p[1] > 86400 ||
          p[0] === p[1],
      )
    ) {
      status = 'unknown'
      flag('MISSING_RULE', '缺少完整的道路或转向依据。', 'unknown')
    } else {
      const forbid = (code: string, msg: string) => {
        status = 'prohibited'
        flag(code, msg)
      }
      if (rule.permission === 'prohibited' || closedAt(enter, rule.closures))
        forbid('POLICY', '进入路段时禁行。')
      if (!rule.allowed_from.includes(prior?.road_segment_id ?? 'start')) forbid('TURN', '此方向不允许转入。')
      if (!rule.vehicles.includes(input.vehicle_type)) forbid('TRUCK_POLICY', '道路限制该车型。')
      if (!rule.energies.includes(input.energy_type)) forbid('ENERGY_POLICY', '道路限制该能源类型。')
      if (!notes.length) {
        if (rule.permission === 'conditional') {
          status = 'conditional'
          flag('ACCESS_CONDITION', '道路通行还需确认条件。', 'conditional')
        } else if (rule.permission !== 'demo' && rule.permission !== 'verified') {
          status = rule.permission === 'unverified' ? 'unverified' : 'unknown'
          flag('UNKNOWN_ACCESS', '缺少已核实的道路通行依据。', 'unknown')
        }
      }
    }

    return { ...leg, rule_id: rule?.rule_id ?? null, restriction_status: status, notes }
  })
  return { issues, passages }
}
