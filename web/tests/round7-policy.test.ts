import { describe, expect, it } from 'vitest'
import { conflict, interpolate, moment, routePoints, type Edge, type Route } from '../src/platform/engine'

// Deliberate reversal at an allowed turning node. A segment ID alone cannot locate
// the correct occurrence of a timed conflict on this route.
function traversal(direction: 1 | -1, enter: number): Edge {
  return {
    sid: 20,
    way: 81,
    name: '模拟路段',
    direction,
    highway: 'primary',
    roadAccessEvidence: 'truck_positive_missing',
    bridge: 'yes',
    layer: '1',
    tunnel: '',
    coordinates: direction === 1 ? [[114, 30], [114.002, 30]] : [[114.002, 30], [114, 30]],
    enter,
    leave: enter + 20,
    meters: 193,
    kg: 0.12,
    zones: [],
  }
}
const forward = traversal(1, 86380)
const returning = traversal(-1, 86400)
const baseline: Route = {
  edges: [forward, returning],
  drive: 40,
  wait: 0,
  meters: 386,
  kg: 0.24,
  policyConflicts: [],
  pendingMeters: 386,
  hash: 'synthetic-display-test',
  repeatedSegments: 1,
  revisitedNodes: 0,
}
const hit = (enter: number, leave: number) =>
  conflict(baseline, { sid: 20, rule: 'midnight', enter, leave })

describe('第七轮 · 跨日与同段反向重访的冲突定位', () => {
  it('禁止占用在交接时刻开始，定位后一次经过，不能裁成零长度', () => {
    const match = hit(86400, 86410)
    expect(match?.e).toBe(returning)
    expect(match?.segment[0]).toEqual(returning.coordinates[0])
    expect(match?.segment[1][0]).toBeCloseTo(114.001, 8)
  })
  it('瞬时禁止进入指向刚进入的方向', () => {
    expect(hit(86400, 86400)?.e).toBe(returning)
  })
  it('交接前结束的受限片段仍在第一段', () => {
    const match = hit(86385, 86400)
    expect(match?.e).toBe(forward)
    expect(match?.segment[0][0]).toBeCloseTo(114.0005, 8)
    expect(match?.segment[1]).toEqual(forward.coordinates[1])
  })
  it('按实际进入和离开时刻对逆向区间插值，保留原始有向折线', () => {
    const expected = structuredClone(baseline)
    const match = hit(86405, 86415)
    expect(match?.segment[0][0]).toBeCloseTo(114.0015, 8)
    expect(match?.segment[1][0]).toBeCloseTo(114.0005, 8)
    expect(routePoints(baseline)).toEqual([...forward.coordinates, ...returning.coordinates])
    expect(baseline).toEqual(expected)
  })
  it('未落在本路线时段的冲突没有对应路段', () => {
    expect(hit(86000, 86005)).toBeUndefined()
    expect(hit(86500, 86510)).toBeUndefined()
  })
  it('不把起点等待画成反向移动，不把到达后时刻外推到路段外', () => {
    expect(interpolate(returning, 86390)).toEqual(returning.coordinates[0])
    expect(interpolate(returning, 86432)).toEqual(returning.coordinates[1])
  })
  it('政策释放延至次日，时钟区分午夜两侧', () => {
    expect(moment(86399)).toBe('23:59:59')
    expect(moment(86400)).toBe('次日 00:00:00')
    expect(moment(87299)).toBe('次日 00:14:59')
  })
})
