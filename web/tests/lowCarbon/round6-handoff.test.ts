import { describe, afterEach, expect, it } from 'vitest'
import { assemble, demoPackets, readPackets } from '../../src/lowCarbon/providers'
import { demandKey } from '../../src/lowCarbon/providers/batch'
import { canInspect, clearTransfer, entryToken, recallBatch, shareBatch } from '../../src/lowCarbon/handoff'
import { matchStatus } from '../../src/dispatch/bridge'

afterEach(clearTransfer)
describe('第六轮 · 同批核对只读交接', () => {
  it('只传令牌，保留原始快照与查看方案，调用方无法改写下一次读取', () => {
    const p = demoPackets()
    const s = assemble(p)
    const token = shareBatch(s, 'file', 'first', 'POLICY')
    expect(token).toBeTruthy()
    expect(token).not.toContain(p.fleet.meta.batch_id)
    expect(entryToken('first')).toBe(token)
    expect(entryToken('other')).toBeUndefined()
    p.fleet.payload.orders[0].weightKg = 1
    const result = recallBatch(token)!
    expect(result.mode).toBe('file')
    expect(result.scenario).toBe('POLICY')
    expect(result.snapshot.assessment('COOP').comparable).toBe(true)
    result.snapshot.data!.orders[0].weightKg = 2
    expect(recallBatch(token)?.snapshot.data?.orders[0].weightKg).toBe(1200)
  })
  it('相同编号的新响应作废旧引用，禁止回填上一批模块', () => {
    const token = shareBatch(assemble(demoPackets()), 'live', 'key1', 'BASE')
    const next = shareBatch(assemble({ ...demoPackets(), matching: null }), 'live', 'key2', 'COOP')
    expect(recallBatch(token)).toBeNull()
    expect(entryToken('key1')).toBeUndefined()
    const s = recallBatch(next)!.snapshot
    expect(s.reports.matching.status).toBe('pending')
    expect(s.assessment('COOP').comparable).toBe(false)
    expect(s.assessment('BASE').comparable).toBe(true)
    clearTransfer()
    expect(recallBatch(next)).toBeNull()
  })
  it('路段读取失败保持缺失，不能拿模拟路段补齐', async () => {
    const p = demoPackets()
    const raw = await readPackets({
      fleet: () => p.fleet,
      matching: () => p.matching,
      carbon: () => p.carbon,
      scenario: () => p.scenario,
      road: () => {
        throw Error('offline')
      },
    })
    const token = shareBatch(assemble(raw), 'live', 'k', 'COOP')
    const s = recallBatch(token)!.snapshot
    expect(s.reports.road.status).toBe('pending')
    expect(s.data?.roads).toHaveLength(0)
  })
  it('按最早到期模块停止交接，不接受批次编号冒充令牌', () => {
    const p = demoPackets()
    const expiry = Date.now() + 60000
    p.road!.meta.valid_until = new Date(expiry).toISOString()
    const token = shareBatch(assemble(p), 'live', 'origin', 'BASE')
    expect(recallBatch(p.fleet.meta.batch_id)).toBeNull()
    expect(recallBatch(token, expiry - 1)).not.toBeNull()
    expect(recallBatch(token, expiry)).toBeNull()
    expect(canInspect(assemble(p, expiry))).toBe(false)
  })
  it.each(['source_type', 'network_version', 'boundary_id', 'demand_key', 'batch_id'] as const)(
    '拒绝跨批 %s',
    (key) => {
      const p = demoPackets()
      Object.assign(p.matching.meta, { [key]: key === 'source_type' ? 'public' : 'other' })
      const s = assemble(p)
      expect(canInspect(s)).toBe(false)
      expect(shareBatch(s, 'file', 'k', 'COOP')).toBeNull()
    },
  )
  it('历史状态只转换为候选、冲突、条件或未知，不能作为已核验凭据', () => {
    expect(['yes', 'no', 'conditional', 'unknown', 'verified'].map(matchStatus)).toEqual([
      'matchable',
      'rejected',
      'conditional',
      'unknown',
      'unknown',
    ])
    const p = demoPackets()
    Object.assign(p.matching.payload[0], { match_status: 'yes', permission_status: 'verified' })
    expect(assemble(p).reports.matching.status).toBe('invalid')
  })
  it('等待记录有依据仍需确认附加条件，不允许上游跳过确认', () => {
    const p = demoPackets()
    Object.assign(p.matching.payload[0], { wait_s: 300, reason_codes: ['WAIT_300'] })
    const s = assemble(p)
    expect(s.reports.matching.value?.rows[0]).toMatchObject({
      status: 'conditional',
      executable: false,
      simulationEligible: false,
    })
    expect(s.assessment('COOP').comparable).toBe(false)
  })
  it.each(['weight', 'volume', 'class', 'energy', 'pickup', 'delivery', 'distance'] as const)(
    '上游称可接单但 %s 超限时禁止比较',
    (issue) => {
      const p = demoPackets()
      const o = p.fleet.payload.orders.find((x) => x.id === 'O01')!
      const v = p.fleet.payload.vehicles.find((x) => x.id === 'V01')!
      if (issue === 'weight') o.weightKg = v.freeKg + 1
      if (issue === 'volume') o.volumeM3 = v.freeM3 + 1
      if (issue === 'class') o.requiredClass = 'heavy'
      if (issue === 'energy') o.requiredEnergy = 'electric'
      if (issue === 'pickup') o.latestPickup = o.earliestPickup = 30659
      if (issue === 'delivery') o.latestDelivery = 31379
      if (issue === 'distance') v.maxExtraM = 2999
      for (const packet of Object.values(p)) if (packet) packet.meta.demand_key = demandKey(p.fleet.payload)
      const s = assemble(p)
      expect(s.reports.matching.value?.rows[0]).toMatchObject({
        status: 'unknown',
        executable: false,
        simulationEligible: false,
      })
      expect(s.assessment('COOP').comparable).toBe(false)
    },
  )
})
