import { it, expect } from 'vitest'
import { assemble, demoPackets } from '../../src/lowCarbon/providers'
import { matchStatus, preview, trial, trialMessage, type Tables } from '../../src/dispatch/bridge'
import type { Matching } from '../../src/lowCarbon/contracts'

const sample = assemble(demoPackets())
const row = sample.reports.matching.value!.rows[0]
const data = sample.data!
const tables: Tables = {
  Vehicle: data.vehicles,
  Order: data.orders,
  MatchResult: [row],
  RouteResult: data.routes,
  TransportActivity: data.activities,
  RoadCarbonAggregate: data.roads,
}

it.each([
  ['yes', 'matchable'],
  ['no', 'rejected'],
  ['matchable', 'matchable'],
  ['conditional', 'conditional'],
  ['rejected', 'rejected'],
  ['unknown', 'unknown'],
  ['YES', 'unknown'],
  ['', 'unknown'],
])('旧状态 %s 保留原值并映射为 %s', (input, status) => {
  const record = Object.freeze({ ...row, status: input, reason: '载重限制' })
  const r = preview({ ...tables, MatchResult: [record] }, row.vehicleId, row.orderId)
  expect(matchStatus(input)).toBe(status)
  expect(r.status).toBe(status)
  expect(r.m).toBe(record)
  expect(r.m?.reason).toBe('载重限制')
  expect(!!r.candidate).toBe(status === 'matchable')
  expect(r.m?.executable).toBe(false)
})
it('仅在同批核验后提供模拟行程，不会发出实车指令', () => {
  const r = trial(sample, 'V01', 'O01')
  expect(r?.original?.id).toBe('BASE-V01')
  expect(r?.adjusted?.id).toBe('COOP-V01')
  expect(r?.executable).toBe(false)
  expect(trialMessage(r!.status, r?.row, true)).toMatch(/尚未核实.*独立核验.*仅支持模拟/)
})
it('通行待核样本没有可试算路线', () => {
  const r = trial(assemble(demoPackets(undefined, true)), 'V01', 'O09')
  expect(r?.adjusted).toBeUndefined()
  expect(r?.status).toBe('unknown')
  expect(trialMessage(r!.status, r?.row)).toContain('暂时无法判断')
})
it.each(['unknown', 'conditional', 'prohibited'] as const)('通行条件 %s 时有路线编号也不能采用', (access) => {
  expect(
    preview({ ...tables, MatchResult: [{ ...row, access, status: 'yes' }] }, 'V01', 'O01').candidate,
  ).toBeUndefined()
})
it('阻止复核失败、重复记录及跨车引用', () => {
  for (const matches of [
    [{ ...row, validation_status: 'failed' as const }],
    [row, row],
    [{ ...row, after: 'BASE-V02' }],
  ])
    expect(preview({ ...tables, MatchResult: matches }, 'V01', 'O01').candidate).toBeUndefined()
  expect(trialMessage('matchable', { ...row, validation_status: 'failed' })).toMatch(/核验未通过.*请检查/)
})
it.each(['conditional', 'rejected', 'unknown'] as Matching[])('条件不足时提供原因和下一步 %s', (status) => {
  expect(trialMessage(status, { ...row, status, reason: '取货超时' })).toMatch(/取货超时.*请/)
})
it('批次冲突使协同试算失效', () => {
  const packets = demoPackets()
  packets.carbon!.meta.batch_id = 'other'
  expect(trial(assemble(packets), 'V01', 'O01')?.adjusted).toBeUndefined()
})
