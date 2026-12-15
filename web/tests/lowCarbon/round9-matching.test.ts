import { describe, it, expect, afterEach } from 'vitest'
import { assemble, demoPackets } from '../../src/lowCarbon/providers'
import { template, prepare, parseTime, timeText, type Draft } from '../../src/lowCarbon/trial/input'
import { externalStatus, mockMatcher } from '../../src/lowCarbon/trial/matcher'
import { sequence, reviewRoute, closedAt } from '../../src/lowCarbon/trial/routeReview'
import { runTrial, useTrial, resetTrial, carbonHold } from '../../src/lowCarbon/trial/session'
import { preview } from '../../src/dispatch/bridge'

const snap = assemble(demoPackets())
const t = template(snap, 'V01', 'O01')!
function sample(f: Partial<Draft> = {}) {
  return structuredClone(prepare(t, { ...t.draft, ...f }, 1))
}
function run(f: Partial<Draft> = {}) {
  const { input, corridor } = sample(f)
  const result = mockMatcher.calculate(input, corridor)
  expect(result.executable).toBe(false)
  return result
}
describe('WF-TEAM-2.0 模拟接入', () => {
  it('输入来自车队活动，匹配记录与碳值均不作为匹配条件', () => {
    const s = assemble(demoPackets())
    s.data!.matches.length = 0
    s.reports.matching.value = undefined
    const x = template(s, 'V01', 'O01')!
    expect(x.draft).toEqual(t.draft)
    const { input } = prepare(x, x.draft, 1)
    expect(input).toMatchObject({
      contract_version: 'WF-TEAM-2.0',
      batch_id: 'DEMO-COOP',
      order_id: 'O01',
      vehicle_id: 'V01',
      remaining_payload_kg: 3000,
      remaining_volume_m3: 16,
      vehicle_type: 'medium',
      energy_type: 'diesel',
      origin_route: { id: 'BASE-V01' },
      max_detour_m: 4000,
      pickup_earliest: 30660,
      pickup_latest: 31200,
      delivery_earliest: 31000,
      delivery_latest: 32040,
      network_version: 'mock-road-1',
      policy_version: 'demo-policy-v1',
    })
  })
  it('不为待核批次、原任务或非返程车合成行程', () => {
    expect(template(assemble(demoPackets(undefined, true)), 'V01', 'O09')).toBeNull()
    expect(template(snap, 'V01', 'O02')).toBeNull()
    expect(template(snap, 'V02', 'O01')).toBeNull()
  })
  it.each(['unknown', 'unverified', 'conditional', 'prohibited'] as const)('yes 不越过 %s 路权', (p) => {
    expect(externalStatus('yes', p, 'verified', ['audit'])).not.toBe('matchable')
  })
  it('只有站点的旧预览允许看行程，但不推断匹配和执行许可', () => {
    const d = snap.data!,
      r = snap.reports.matching.value!.rows[0]
    const row = {
      id: r.id,
      status: 'yes',
      orderId: r.orderId,
      vehicleId: r.vehicleId,
      before: r.before,
      after: r.after,
      reason: r.reason,
      replaces: r.replaces,
    }
    const old = preview(
      {
        Vehicle: [],
        Order: [],
        RouteResult: d.routes,
        TransportActivity: [],
        RoadCarbonAggregate: [],
        MatchResult: [row],
      },
      r.vehicleId,
      r.orderId,
    )
    expect(old.candidate?.stops).toEqual(['A', 'B', 'C', 'D', 'A'])
    expect(old).toMatchObject({ status: 'unknown', diagramOnly: true, executable: false })
  })
  it('旧界面缺少核验字段的 yes 不能用于返程', () => {
    const d = snap.data!,
      r = snap.reports.matching.value!.rows[0]
    const old = preview(
      {
        Vehicle: d.vehicles,
        Order: d.orders,
        RouteResult: d.routes,
        TransportActivity: [],
        RoadCarbonAggregate: [],
        MatchResult: [{ ...r, status: 'yes', validation_status: undefined }],
      },
      'V01',
      'O01',
    )
    expect(old.status).toBe('unknown')
    expect(old.candidate).toBeUndefined()
  })
  it.each(['no', 'rejected', 'unknown', 'yes', 'matchable', 'conditional', 'other'])(
    '外部 %s 不覆盖复核失败',
    (s) => {
      expect(externalStatus(s, 'verified', 'failed', ['r'])).toBe('rejected')
    },
  )
  it('承接意向需要两项核实及证据，保留拒绝和附加条件', () => {
    expect(externalStatus('yes', 'verified', 'verified', [])).toBe('unknown')
    expect(externalStatus('yes', 'verified', 'pending', ['r'])).toBe('unknown')
    expect(externalStatus('yes', 'verified', 'verified', ['r'])).toBe('matchable')
    expect(externalStatus('no', 'unknown', 'unknown', [])).toBe('rejected')
    expect(externalStatus('conditional', 'verified', 'verified', ['r'])).toBe('conditional')
    expect(externalStatus('unknown', 'verified', 'verified', ['r'])).toBe('unknown')
  })
  it.each([
    'remaining_payload_kg',
    'remaining_volume_m3',
    'cargo_kg',
    'max_detour_m',
    'origin_route',
    'network_version',
    'policy_version',
    'order_id',
    'order_set_id',
    'vehicle_id',
    'contract_version',
    'delivery_latest',
    'energy_type',
    'vehicle_type',
    'batch_id',
  ] as const)('输入缺少 %s 不补零', (k) => {
    const { input, corridor } = sample()
    Object.assign(input, { [k]: null })
    expect(mockMatcher.calculate(input, corridor)).toMatchObject({
      match_status: 'unknown',
      additional_distance_m: null,
      executable: false,
    })
  })
  it.each(['order_id', 'vehicle_id', 'order_set_id', 'original_order_id', 'date'] as const)(
    '防止跨单拼接 %s',
    (k) => {
      const { input, corridor } = sample()
      input[k] += '-wrong'
      expect(mockMatcher.calculate(input, corridor).match_status).toBe('unknown')
    },
  )
  it('修改模拟车辆也会触发需求和道路两类限制', () => {
    const r = run({ vehicleType: 'heavy', vehicleEnergy: 'electric' })
    expect(r.reason_codes).toEqual(
      expect.arrayContaining(['CLASS', 'ENERGY', 'TRUCK_POLICY', 'ENERGY_POLICY']),
    )
    expect(r.match_status).toBe('rejected')
  })
  it('原路线禁行只使对照失效，不判定候选路线禁行', () => {
    const { input, corridor } = sample()
    corridor.rules.BA.permission = 'prohibited'
    expect(mockMatcher.calculate(input, corridor)).toMatchObject({
      match_status: 'unknown',
      baseline_permission_status: 'prohibited',
      road_permission_status: 'unverified',
      executable: false,
    })
  })
  it('缺失转向证据不能放行', () => {
    const { input, corridor } = sample()
    Object.assign(corridor.rules.CD, { allowed_from: null })
    expect(mockMatcher.calculate(input, corridor)).toMatchObject({
      match_status: 'unknown',
      road_permission_status: 'unknown',
    })
  })
  it('空白的延长距离不替换成零', () => {
    expect(run({ condition: 'alternate', extra: '' })).toMatchObject({
      match_status: 'unknown',
      additional_distance_m: null,
    })
  })
  it('拒绝其他来源嵌入', () => {
    const { input, corridor } = sample()
    input.source_type = 'observed'
    expect(mockMatcher.calculate(input, corridor).match_status).toBe('unknown')
  })
})
describe('同单 O01 的逐段模拟', () => {
  it('原任务不变，逐段记录，驾驶和服务分开', () => {
    const out = run()
    expect(out).toMatchObject({
      match_status: 'matchable',
      road_permission_status: 'unverified',
      independent_review_status: 'unverified',
      simulation_review: 'passed',
      executable: false,
      additional_distance_m: 3000,
      additional_driving_duration_s: 600,
      wait_s: 0,
      pickup_actual_time: 30660,
      delivery_actual_time: 31380,
    })
    expect(out.before_route.map((l) => l.road_segment_id)).toEqual(['AB', 'BA'])
    expect(out.after_route.map((l) => [l.road_segment_id, l.entry_time, l.exit_time])).toEqual([
      ['AB', 28800, 30000],
      ['BC', 30300, 30660],
      ['CD', 30780, 31380],
      ['DA', 31500, 32340],
    ])
    expect(out.after_route.every((l) => l.rule_id && out.evidence_refs.includes(l.evidence_ref))).toBe(true)
  })
  it.each([
    [{ weight: '3000' }, 'FIT'],
    [{ weight: '3001' }, 'EXCESS_KG'],
    [{ volume: '16' }, 'FIT'],
    [{ volume: '16.1' }, 'EXCESS_M3'],
    [{ detour: '3000' }, 'FIT'],
    [{ detour: '2999' }, 'EXTRA_DISTANCE'],
    [{ condition: 'alternate', extra: '1', detour: '3000' }, 'EXTRA_DISTANCE'],
    [{ truck: 'heavy' }, 'CLASS'],
    [{ energy: 'electric' }, 'ENERGY'],
    [{ energy: 'unknown' }, 'INVALID_INPUT'],
    [{ pickupStart: '08:30:00', pickupEnd: '08:30:59' }, 'PICKUP_LATE'],
    [{ deliveryEnd: '08:42:59' }, 'DELIVERY_LATE'],
    [{ pickupEnd: '08:31:00', deliveryEnd: '08:43:00' }, 'FIT'],
    [{ pickupStart: '08:40:01' }, 'INVALID_INPUT'],
    [{ deliveryStart: '08:54:01' }, 'INVALID_INPUT'],
    [{ weight: '' }, 'INVALID_INPUT'],
    [{ volume: '0' }, 'INVALID_INPUT'],
    [{ condition: 'turn' }, 'TURN'],
    [{ condition: 'timed' }, 'POLICY'],
  ] satisfies [Partial<Draft>, string][])('修改 %j 触发 %s', (draft, code) => {
    const r = run(draft)
    expect(r.reason_codes).toContain(code)
    expect(r.match_status).toBe(
      code === 'FIT' ? 'matchable' : code === 'INVALID_INPUT' ? 'unknown' : 'rejected',
    )
  })
  it('绕行 3001 m 超 1 米，线路用时也更新', () => {
    const r = run({ condition: 'alternate', extra: '1', detour: '3000' })
    expect(r.additional_distance_m).toBe(3001)
    expect(r.additional_driving_duration_s).toBe(601)
  })
  it('最早送达先等候再服务，返场随之推后', () => {
    const r = run({ deliveryStart: '08:50:00' })
    expect(r).toMatchObject({
      match_status: 'conditional',
      delivery_arrival: 31380,
      delivery_actual_time: 31800,
      wait_s: 420,
    })
    expect(r.after_route[3].entry_time).toBe(31920)
  })
  it('最早取货等待也改变禁行命中', () => {
    const { input, corridor } = sample({ pickupStart: '08:36:00' })
    corridor.rules.CD.closures = [[31080, 31081]]
    const r = mockMatcher.calculate(input, corridor)
    expect(r.reason_codes).toEqual(['PICKUP_WAIT', 'POLICY'])
    expect(r.after_route[2].entry_time).toBe(31080)
    expect(r.match_status).toBe('rejected')
  })
  it('出发时禁行、实际进入已解除，不误拒', () => {
    const { input, corridor } = sample()
    corridor.rules.CD.closures = [[28800, 30780]]
    expect(mockMatcher.calculate(input, corridor).match_status).toBe('matchable')
  })
  it('中途进入禁行时段，不用出发时刻代替', () => {
    const out = run({ condition: 'timed' })
    expect(out.after_route[2]).toMatchObject({ entry_time: 30780, restriction_status: 'prohibited' })
    expect(out.independent_review_status).toBe('failed')
  })
  it.each(['unknown', 'unverified'] as const)('路权 %s 保留并暂停判断', (condition) => {
    expect(run({ condition })).toMatchObject({
      road_permission_status: condition,
      match_status: 'unknown',
      simulation_review: 'unknown',
    })
  })
  it('跨日取送不把次日时刻提前到当天，跨零点禁行有效', () => {
    const { input, corridor } = sample({
      pickupStart: '23:59:00',
      pickupEnd: '+1日 00:02:00',
      deliveryStart: '+1日 00:01:00',
      deliveryEnd: '+1日 00:20:00',
    })
    corridor.rules.CD.closures = [[86300, 120]]
    const r = mockMatcher.calculate(input, corridor)
    expect(r.after_route[2].entry_time).toBe(86460)
    expect(timeText(r.delivery_actual_time!)).toBe('+1日 00:11:00')
    expect(r.reason_codes).toContain('POLICY')
    expect(closedAt(86520, [[86300, 120]])).toBe(false)
    expect(parseTime('24:00:00')).toBeNaN()
  })
  it.each(['original', 'adjusted'] as const)('%s 不连通不回填距离', (which) => {
    const { input, corridor } = sample()
    corridor[which][1].from_node = 'X'
    const r = mockMatcher.calculate(input, corridor)
    expect(r.reason_codes).toContain('GAP')
    expect(r.match_status).not.toBe('matchable')
    expect(r.additional_distance_m).toBeNull()
    expect(r.executable).toBe(false)
  })
  it('反向道路不可通行', () => {
    const { input, corridor } = sample()
    corridor.adjusted[2].direction = 'reverse'
    expect(mockMatcher.calculate(input, corridor).reason_codes).toContain('DIRECTION')
  })
  it('缺失道路依据不能核实', () => {
    const { input, corridor } = sample()
    delete corridor.rules.DA
    expect(mockMatcher.calculate(input, corridor)).toMatchObject({
      match_status: 'unknown',
      road_permission_status: 'unknown',
    })
  })
  it('无法替换原去程', () => {
    const { input, corridor } = sample()
    corridor.adjusted[0].meters++
    expect(mockMatcher.calculate(input, corridor).reason_codes).toContain('ORIGINAL')
  })
  it('道路车型、能源限制分别命中', () => {
    const { input, corridor } = sample()
    corridor.rules.DA.vehicles = ['light']
    corridor.rules.BC.energies = ['electric']
    expect(mockMatcher.calculate(input, corridor).reason_codes).toEqual(['ENERGY_POLICY', 'TRUCK_POLICY'])
  })
  it('独立复核拒绝伪造的进入时刻和服务时间', () => {
    const { input, corridor } = sample()
    const s = sequence(input, corridor.adjusted, true)
    s.legs[2].entry_time = input.origin_route.departureS
    s.delivery = input.delivery_earliest - 1
    const errors = reviewRoute(input, corridor, s, true).issues.map((x) => x.code)
    expect(errors).toEqual(expect.arrayContaining(['TIME', 'DELIVERY_TIME']))
  })
})
describe('重算与旧减排结论隔离', () => {
  afterEach(resetTrial)
  it('同单反复修改产生独立版本，原数据不变', () => {
    const a = runTrial(t, t.draft),
      b = runTrial(t, { ...t.draft, weight: '3001' }),
      c = runTrial(t, t.draft)
    expect([a, b, c].map((x) => x.result.match_status)).toEqual(['matchable', 'rejected', 'matchable'])
    expect(new Set([a, b, c].map((x) => x.result.input_version)).size).toBe(3)
    expect(useTrial.getState().active).toBe(c)
    expect(t.o.weightKg).toBe(1200)
    expect(carbonHold({ ...c, result: a.result })).toContain('未取得')
    resetTrial()
    expect(useTrial.getState().active).toBeNull()
  })
  it.each([
    { weight: '2800' },
    { volume: '9' },
    { condition: 'alternate' },
    { pickupEnd: '08:39:59' },
    { truck: 'heavy' },
    { energy: 'electric' },
  ] satisfies Partial<Draft>[])('更改 %j 后只能展示未核算状态', (draft) => {
    const r = runTrial(t, { ...t.draft, ...draft })
    expect(carbonHold(r)).toBeTruthy()
    expect(JSON.stringify(r.result)).not.toContain('10.83')
    expect(
      carbonHold({
        ...r,
        result: {
          ...r.result,
          match_status: 'matchable',
          road_permission_status: 'verified',
          independent_review_status: 'verified',
        },
      }),
    ).toContain('尚无')
  })
})
