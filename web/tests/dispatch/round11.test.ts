import { it, expect } from 'vitest'
import { assemble, demoPackets } from '../../src/lowCarbon/providers'
import {
  playbackStart,
  recallVisit,
  resolveTask,
  returnTask,
  saveVisit,
  taskReference,
} from '../../src/dispatch/trip'
const s = assemble(demoPackets())
const ref = taskReference(s, 'COOP')!
it.each(['BASE', 'POLICY', 'COOP'] as const)('仅恢复本情景对应的 V01 行程 %s', (code) => {
  const hint = taskReference(s, code)!
  const known = resolveTask(assemble(demoPackets()), { returnTask: hint })
  expect(known).toMatchObject({ vehicle: 'V01', order: 'O01', scenario: code, at: 30300 })
  expect(known?.route).toBe(s.data!.routes.find((x) => x.scenario === code && x.vehicleId === 'V01')?.id)
  expect(known).not.toHaveProperty('executable')
})
it('地图任务先展示原路线，进入调度不默认接单', () => {
  const t = taskReference(s, 'BASE', false)
  expect(resolveTask(s, { returnTask: t })).toMatchObject({ order: '', route: 'BASE-V01' })
  expect(taskReference(s, 'COOP', false)).toBeUndefined()
})
it.each([
  { vehicle: 'SYN-DAY-0001' },
  { vehicle: 'V02' },
  { order: 'O02' },
  { order: '' },
  { scenario: 'unknown' },
  { route: 'BASE-V01' },
  { scope: 'foreign' },
  { at: 30301 },
])('拒绝错误的任务指向 %j', (delta) => {
  expect(resolveTask(s, { returnTask: { ...ref, ...delta } })).toBeUndefined()
})
it.each([
  'network_version',
  'policy_version',
  'route_version',
  'order_set_id',
  'demand_key',
  'boundary_id',
  'factor_version',
  'vehicle_set_id',
] as const)('隔离变更版本 %s', (k) => {
  const other = assemble(demoPackets())
  other.meta![k] += '-changed'
  expect(resolveTask(other, { returnTask: ref })).toBeUndefined()
})
it('无效引用、待核批次和过期快照不能显示协同定位', () => {
  expect(resolveTask(s, null)).toBeUndefined()
  expect(returnTask(assemble(demoPackets(undefined, true)))).toBeUndefined()
  expect(resolveTask({ ...s, expires: Date.now() - 1 }, { returnTask: ref })).toBeUndefined()
})
it('缺失核算快照不能定位为有效比较', () => {
  expect(taskReference(assemble({ ...demoPackets(), carbon: null }), 'COOP')).toBeUndefined()
})
it.each([undefined, 30299, 30300.9, NaN, 31301, Infinity])('拒绝无效游标 %s', (n) =>
  expect(playbackStart(30300, 31300, n)).toBe(30300),
)
it('保留可用游标及终点', () => {
  expect(playbackStart(30300, 31300, 30600)).toBe(30600)
  expect(playbackStart(30300, 31300, 31300)).toBe(31300)
})
it('返回记录按页面隔离并限制容量', () => {
  const v = { vehicle: 'V01', order: 'O01', scenario: 'COOP' as const, park: true, corridor: true }
  for (let i = 0; i < 33; i++) saveVisit(String(i), v)
  expect(recallVisit('0')).toBeUndefined()
  expect(recallVisit('32')).toEqual(v)
  expect(recallVisit('33')).toBeUndefined()
})
