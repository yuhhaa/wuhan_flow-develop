import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialView, review } from '../../src/features/low-carbon-analysis/view'
import type { Scenario } from '../../src/lowCarbon/contracts'
import { readScenario } from '../../src/lowCarbon/facade'
import {
  assemble,
  demoPackets,
  moduleReaders,
  modules,
  readPackets,
  type Packets,
  type Snapshot,
} from '../../src/lowCarbon/providers'
import { demandKey } from '../../src/lowCarbon/providers/batch'
import { returnCase } from '../../src/lowCarbon/returnCase'

// Exercise the same wire format and reader path as a business batch. All responses
// are local synthetic test doubles, never a claim that a service is deployed.
const fixture = () => structuredClone(demoPackets())
async function receive(responses: Packets) {
  const signal = new AbortController().signal
  const prefix = '/api/low-carbon/v1/batches/DEMO-COOP/'
  const get = vi.fn(async (url: string, options: RequestInit) => {
    const key = modules.find((name) => prefix + name === url)
    if (!key || options.signal !== signal) throw Error('Unexpected module or signal')
    return responses[key] == null ? new Response(null, { status: 404 }) : Response.json(responses[key])
  })
  vi.stubGlobal('fetch', get)
  const raw = await readPackets(moduleReaders('DEMO-COOP', signal))
  expect(get.mock.calls.map(([url]) => url).sort()).toEqual(modules.map((name) => prefix + name).sort())
  return assemble(raw, Date.now(), 'DEMO-COOP')
}

function checkBlocked(s: Snapshot, id: Scenario = 'COOP') {
  expect(s.assessment(id).comparable).toBe(false)
  expect(s.reasons(id).length).toBeGreaterThan(0)
  if (id === 'COOP') expect(returnCase(s, 'V01', 'O01').ok).toBe(false)
  if (!s.data) return
  const r = review(s.data, { ...initialView(s.data), active: id, carbon: '100', cost: '200' }, s)
  expect(r.frontier.some((p) => p.scenario === id)).toBe(false)
  for (const p of r.points.filter((p) => p.scenario === id))
    expect(p).toMatchObject({ feasible: false, dominated: null, proof_scope: 'unknown' })
}
afterEach(() => vi.unstubAllGlobals())

describe('第六轮 · 同一批次的五个原始响应', () => {
  it('从原始字段关联订单、车辆、匹配、行程、核算、道路和方案，保留模拟边界', async () => {
    const packet = fixture()
    const s = await receive(packet)
    expect(s.raw).toEqual(packet)
    expect(s.raw).not.toBe(packet)
    expect(modules.map((k) => s.reports[k].status)).toEqual(modules.map(() => 'mock'))
    expect(s.reports.matching.value?.rows[0]).toMatchObject({
      id: 'M01',
      orderId: 'O01',
      vehicleId: 'V01',
      access: 'unverified',
      status: 'matchable',
      executable: false,
      before: 'BASE-V01',
      after: 'COOP-V01',
      replaces: 'BASE-V02',
      arrivalC: 30660,
      arrivalD: 31380,
      extraM: 3000,
      extraDriveS: 600,
      validation_status: 'unverified',
    })
    const data = s.data!
    for (const id of ['BASE', 'POLICY', 'COOP'] as const) {
      expect(s.assessment(id)).toEqual({ comparable: true, reasons: [] })
      const plan = readScenario(data, id)!
      const traversals = data.activities.filter((a) => a.scenario === id && a.state !== 'wait')
      const roads = data.roads.filter((r) => r.scenario === id)
      expect(roads.flatMap((r) => r.activityIds).sort()).toEqual(traversals.map((a) => a.id).sort())
      expect(roads.reduce((n, r) => n + r.kgCO2e!, 0)).toBeCloseTo(plan.carbon.driveKg!, 6)
      expect(plan.carbon.driveKg! + plan.carbon.waitKg!).toBeCloseTo(plan.carbon.kgCO2e!, 6)
      expect(plan.scenario.completedIds.slice().sort()).toEqual(['O01', 'O02'])
      expect(s.reports.carbon.value?.evidence[id]).toContain('Factor.DEMO-D')
    }
    const result = returnCase(s, 'V01', 'O01')
    expect(result).toMatchObject({
      ok: true,
      extraM: 3000,
      extraDriveS: 600,
      base: { carbon: { kgCO2e: 29.58 } },
      coop: { carbon: { kgCO2e: 18.75, detourM: 3000 } },
      attr: { detourIncludedKg: 1.8 },
    })
    expect(s.reports.road.value?.rows.find((row) => row.roadId === 'BC')).toMatchObject({
      scenario: 'COOP',
      activityIds: ['COOP-V01-2'],
      osmWayId: null,
      detourM: 3000,
      kgCO2e: 1.8,
      kgPerKm: 0.6,
    })
    const r = review(data, initialView(data), s)
    expect(r.frontier.map((p) => p.candidate_id)).toEqual(['P3', 'P4'])
    expect(r.frontier.every((p) => p.proof_scope === 'candidate_set_only')).toBe(true)
  })
  it('同一编号的服务从可读变为五路 404，不能沿用上一批的方案和核算', async () => {
    const first = await receive(fixture())
    expect(first.assessment('COOP').comparable).toBe(true)
    const next = await receive({})
    expect(next.meta).toBeNull()
    expect(next.data).toBeNull()
    expect(modules.map((k) => next.reports[k].status)).toEqual(modules.map(() => 'pending'))
    checkBlocked(next)
    expect(first.reports.matching.value?.rows[0].status).toBe('matchable')
  })
  it('接口有响应但缺少模块封装，不能把单独的匹配数组当作成功', async () => {
    const p = fixture()
    const s = await receive({ ...p, matching: p.matching.payload })
    expect(s.reports.matching.status).toBe('invalid')
    expect(s.raw.matching).toEqual(p.matching.payload)
    expect(s.data?.matches).toEqual([])
    checkBlocked(s)
  })
})

describe('第六轮 · 返程匹配的有效状态与方案资格', () => {
  it.each([
    ['上游拒绝', { match_status: 'rejected', reason_codes: ['EXCESS_KG'] }, 'rejected'],
    ['需等待确认', { match_status: 'conditional', reason_codes: ['WAIT_300'] }, 'conditional'],
    ['原因缺失', { reason_codes: [] }, 'unknown'],
    ['无法识别的承接原因', { reason_codes: ['FUTURE_CODE'] }, 'unknown'],
    ['可承接依据与未知原因并存', { reason_codes: ['FIT', 'FUTURE_CODE'] }, 'unknown'],
    ['声称等待 300 秒但活动未等待', { reason_codes: ['WAIT_300'] }, 'unknown'],
    ['通行许可缺失', { permission_status: null }, 'unknown'],
    ['条件准入', { permission_status: 'conditional' }, 'conditional'],
    ['明确禁止', { permission_status: 'prohibited' }, 'rejected'],
    ['独立复核失败', { validation_status: 'failed' }, 'rejected'],
    ['上游可承接但附带超载原因', { reason_codes: ['FIT', 'EXCESS_KG'] }, 'unknown'],
    ['取货时刻缺失', { pickup_time: null }, 'unknown'],
  ] as const)('%s，不能进入可执行或减排比较', async (_, patch, status) => {
    const p = fixture()
    Object.assign(p.matching.payload[0], patch)
    const s = await receive(p)
    const match = s.reports.matching.value!
    expect(match.rows[0]).toMatchObject({ status, simulationEligible: false, executable: false })
    expect(match.counts[status]).toBe(1)
    expect(match.extraM).toBeNull()
    expect(match.extraDriveS).toBeNull()
    expect(s.assessment('POLICY').comparable).toBe(true)
    checkBlocked(s)
  })
  it('模拟数据即使自行声明已核验，也不能直接转成实际可派车', async () => {
    const p = fixture()
    const row = p.matching.payload[0]
    row.validation_status = 'verified'
    row.route_result.review_id = 'not-a-verified-source'
    const s = await receive(p)
    expect(s.reports.matching.value?.rows[0]).toMatchObject({
      validation_status: 'unverified',
      executable: false,
    })
  })
})

describe('第六轮 · 跨模块不一致与证据隔离', () => {
  it.each([
    ['matching', 'batch_id', '批次编号'],
    ['carbon', 'demand_key', '运输需求'],
    ['carbon', 'boundary_id', '核算边界'],
    ['road', 'network_version', '路网版本'],
    ['scenario', 'vehicle_set_id', '车辆集合'],
  ] as const)('%s 的 %s 不一致时保留原始响应且阻断比较', async (module, field, why) => {
    const p = fixture()
    p[module]!.meta[field] = 'different'
    const s = await receive(p)
    expect(s.reports[module].status).toBe('invalid')
    expect(s.reasons('COOP').join()).toContain(why)
    expect(s.raw[module]).toEqual(p[module])
    checkBlocked(s)
  })
  it('相同订单编号但收货点坐标不同，重算需求后识别旧结果', async () => {
    const p = fixture()
    p.fleet.payload.context.stops.D[0] += 0.01
    const revised = demandKey(p.fleet.payload)
    expect(revised).not.toBe(p.fleet.meta.demand_key)
    p.fleet.meta.demand_key = revised
    const s = await receive(p)
    expect(s.reports.fleet.status).toBe('mock')
    for (const key of ['matching', 'scenario', 'carbon', 'road'] as const)
      expect(s.reports[key].check?.checks.demand).toBe(false)
    checkBlocked(s)
  })
  it.each([
    ['matching', 'data_source'],
    ['road', 'data_source'],
    ['carbon', 'source_type'],
  ] as const)('批次来源相同但 %s 明细混入实际来源，不能跨来源合并', async (module, field) => {
    const p = fixture()
    const row =
      module === 'matching'
        ? p.matching.payload[0]
        : module === 'road'
          ? p.road!.payload[0]
          : p.carbon!.payload.activities.find((a) => a.scenario_id === 'COOP')!
    Object.assign(row, { [field]: 'observed' })
    const s = await receive(p)
    expect(s.reports[module].status).toBe(module === 'carbon' ? 'partial' : 'invalid')
    checkBlocked(s)
  })
  it('匹配明细中的路网版本与批次不一致时不复用旧版对应关系', async () => {
    const p = fixture()
    p.matching.payload[0].route_result.network_version = 'previous-network'
    const s = await receive(p)
    expect(s.reports.matching.issues.join()).toContain('路网版本')
    checkBlocked(s)
  })
  it('不同路段汇总复用同一活动编号时隔离道路响应', async () => {
    const p = fixture()
    const [first, second] = p.road!.payload.filter((r) => r.scenario_id === 'COOP')
    second.activity_ids = [...first.activity_ids]
    const s = await receive(p)
    expect(s.reports.road.issues.join()).toContain('重复计入')
    expect(s.data?.roads).toHaveLength(0)
    expect(s.data?.activities.length).toBeGreaterThan(0)
    checkBlocked(s)
  })
  it.each(['核算边界', '行驶能耗', '活动因子'] as const)(
    '协同方案缺少有效的%s，保留独立派车和政策结果',
    async (reason) => {
      const p = fixture()
      const carbon = p.carbon!.payload
      const row = carbon.activities.find((a) => a.scenario_id === 'COOP')!
      if (reason === '核算边界') carbon.carbon.find((c) => c.scenario_id === 'COOP')!.boundary_id = 'other'
      if (reason === '行驶能耗') row.energy_consumption = null
      if (reason === '活动因子') row.emission_factor_id = null
      const s = await receive(p)
      expect(s.reports.carbon.status).toBe('partial')
      expect(s.data?.carbon.map((c) => c.scenario).sort()).toEqual(['BASE', 'POLICY'])
      expect(s.data?.activities.some((a) => a.scenario === 'COOP')).toBe(false)
      expect(s.data?.roads.some((r) => r.scenario === 'COOP')).toBe(false)
      expect(s.assessment('POLICY').comparable).toBe(true)
      checkBlocked(s)
    },
  )
  it.each(['等待能耗', '排放因子'])('基准缺失%s时不能把未知量视为零，也不能提供对比', async (reason) => {
    const p = fixture()
    const carbon = p.carbon!.payload
    if (reason === '等待能耗')
      carbon.activities.find(
        (a) => a.scenario_id === 'BASE' && a.activity_type === 'wait',
      )!.energy_consumption = null
    else carbon.factors = carbon.factors.filter((f) => f.emission_factor_id !== 'DEMO-D')
    const s = await receive(p)
    expect(s.reasons('BASE').join()).toContain(reason)
    expect(readScenario(s.data!, 'BASE')).toBeNull()
    checkBlocked(s, 'POLICY')
    checkBlocked(s)
  })
})

describe('第六轮 · 服务水平下降时不得宣传减排', () => {
  it('少完成一单，哪怕核算守恒且达到了放宽后的完成率门槛，也不能比较', async () => {
    const p = fixture()
    const fleet = p.fleet.payload
    const plan = p.scenario!.payload
    const carbon = p.carbon!.payload
    fleet.context.limits.completion = 0.5
    // Remove POLICY-V02 throughout the fixture, leaving only O02 with a complete ledger.
    fleet.routes = fleet.routes.filter((t) => t.id !== 'POLICY-V02')
    Object.assign(plan.scenarios.find((s) => s.id === 'POLICY')!, {
      completedIds: ['O02'],
      onTimeIds: ['O02'],
      completion: 0.5,
      routeIds: ['POLICY-V01'],
      kgCO2e: 16.2,
    })
    Object.assign(plan.candidates.find((c) => c.scenario === 'POLICY')!, {
      completion_rate: 0.5,
      total_co2e: 16.2,
    })
    carbon.activities = carbon.activities.filter((a) => a.route_id !== 'POLICY-V02')
    const c = carbon.carbon.find((r) => r.scenario_id === 'POLICY')!
    Object.assign(c, {
      route_ids: ['POLICY-V01'],
      total_distance_m: 24000,
      loaded_distance_m: 12000,
      empty_distance_m: 12000,
      wait_s: 0,
      energy_consumption: { diesel: 5.4, electric: 0 },
      co2e_kg: 16.2,
      drive_co2e_kg: 16.2,
      wait_co2e_kg: 0,
      evidence_refs: c.evidence_refs.filter((ref) => !ref.includes('POLICY-V02')),
    })
    p.road!.payload = p.road!.payload.filter(
      (r) => r.scenario_id !== 'POLICY' || r.vehicle_ids.includes('V01'),
    )
    const s = await receive(p)
    expect(s.reports.carbon.status).toBe('mock')
    expect(readScenario(s.data!, 'POLICY')?.carbon.kgCO2e).toBe(16.2)
    expect(s.reasons('POLICY')).toContain('完成订单集合不一致')
    expect(s.assessment('COOP').comparable).toBe(true)
    checkBlocked(s, 'POLICY')
  })
  it('两单均送达但政策方案迟到一单，不能与全准时基准等同', async () => {
    const p = fixture()
    p.fleet.payload.context.limits.punctuality = 0.5
    // BASE and COOP deliver at 08:43. POLICY delivers at 08:48, after the revised 08:45 deadline.
    p.fleet.payload.orders.find((o) => o.id === 'O01')!.latestDelivery = 31500
    for (const key of modules) p[key]!.meta.demand_key = demandKey(p.fleet.payload)
    const plan = p.scenario!.payload
    Object.assign(plan.scenarios.find((s) => s.id === 'POLICY')!, { onTimeIds: ['O02'], punctuality: 0.5 })
    plan.candidates.find((c) => c.scenario === 'POLICY')!.on_time_rate = 0.5
    const s = await receive(p)
    expect(s.reports.carbon.status).toBe('mock')
    expect(s.reasons('POLICY')).toEqual(['准时率下降，暂停同等履约减排比较'])
    expect(s.assessment('COOP').comparable).toBe(true)
    checkBlocked(s, 'POLICY')
  })
})
