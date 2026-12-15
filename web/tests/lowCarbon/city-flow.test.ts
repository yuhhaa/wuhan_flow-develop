import { it, expect, vi } from 'vitest'
import type { Map as GLMap } from 'maplibre-gl'
import { assemble, demoPackets } from '../../src/lowCarbon/providers'
import { audit, breakdown, localReason } from '../../src/lowCarbon/attribution'
import { evaluate } from '../../src/lowCarbon/pareto'
import { keepRoad, ramp, periods, sliceFlow, parseTime, summarizeRoad } from '../../src/map/carbonFlow/ledger'
import { citySurface, features, flowId } from '../../src/map/carbonFlow/surface'

const sample = () => assemble(demoPackets())
const coop = () => sliceFlow(sample(), 'COOP')
it.each([
  ['BASE', 29.58, 29.55, 2, 5],
  ['POLICY', 29.73, 29.55, 2, 5],
  ['COOP', 18.75, 18.75, 1, 4],
] as const)('%s reconciles across the same demand', (id, total, drive, fleet, lines) => {
  const s = sliceFlow(sample(), id)
  expect(s.total).toBeCloseTo(total)
  expect(s.drive).toBeCloseTo(drive)
  expect(s.vehicles).toHaveLength(fleet)
  expect(s.lines).toHaveLength(lines)
  expect(
    s.lines.every(
      (x) =>
        x.scenario === id &&
        x.networkVersion === 'mock-road-1' &&
        x.osmWayId === null &&
        x.geometryKind === 'synthetic-anchor',
    ),
  ).toBe(true)
})
it('checks directed road identity even if activity and row are both relabelled', () => {
  const s = sample()
  s.data!.activities.find((x) => x.id === 'COOP-V01-2')!.roadId = 'CB'
  s.reports.road.value!.rows.find((l) => l.id === 'COOP-BC')!.roadId = 'CB'
  expect(sliceFlow(s, 'COOP').lines).toEqual([])
})
it('rejects moved anchors', () => {
  const s = sample()
  s.data!.context.stops.C = [114.2, 30.1]
  expect(sliceFlow(s, 'COOP').total).toBeNull()
})
it.each(['network_version', 'batch_id', 'demand_key', 'boundary_id'] as const)('no join across %s', (k) => {
  const q = demoPackets()
  q.road!.meta[k] = 'other'
  expect(sliceFlow(assemble(q), 'COOP').lines).toEqual([])
})
it('prevents scenario source mixing', () => {
  const s = sample()
  s.reports.scenario.meta!.source_type = 'observed'
  expect(sliceFlow(s, 'COOP').lines).toEqual([])
})
it('no synthetic lines with claimed OSM geometry', () => {
  const s = sample()
  s.reports.road.value!.rows.find((l) => l.id === 'COOP-BC')!.osmWayId = '123'
  expect(sliceFlow(s, 'COOP').total).toBeNull()
})
it('rejects duplicate drive references', () => {
  const s = sample()
  s.reports.road.value!.rows.find((l) => l.id === 'COOP-BC')!.activityIds.push('COOP-V01-2')
  expect(sliceFlow(s, 'COOP').lines).toHaveLength(0)
})
it('rejects duplicated activities', () => {
  const s = sample()
  s.data!.activities.push({ ...s.data!.activities[0] })
  expect(sliceFlow(s, 'BASE').lines).toHaveLength(0)
})
it('incomplete route quarantined', () => {
  const s = sample()
  s.data!.activities = s.data!.activities.filter((a) => a.id !== 'COOP-V01-4')
  expect(sliceFlow(s, 'COOP').total).toBeNull()
})
it('missing wait is not zero', () => {
  const s = sample()
  s.data!.activities = s.data!.activities.filter((a) => a.id !== 'BASE-V02-2')
  expect(sliceFlow(s, 'BASE').total).toBeNull()
  expect(audit(s)).toBeNull()
})
it('unknown energy cannot be inferred from dwell', () => {
  const s = sample()
  s.data!.activities.find((a) => a.state === 'wait')!.usage = null
  expect(sliceFlow(s, 'BASE').total).toBeNull()
})
it('activity null never maps to zero', () => {
  const s = sample()
  s.data!.activities.find((a) => a.id === 'COOP-V01-1')!.kgCO2e = null
  expect(sliceFlow(s, 'COOP').lines).toEqual([])
})
it('measured zero and absent roads differ', () => {
  const l = coop().lines[0]
  const zero = summarizeRoad(l, [{ ...l.items[0], kgCO2e: 0 }])
  expect(zero.kgPerKm).toBe(0)
  expect(ramp([0]).stops).toEqual([0])
  expect(ramp([]).stops).toEqual([])
})
it('road length is the denominator even for repeated passes', () => {
  const line = keepRoad(coop().lines, 'BC')!
  const two = summarizeRoad(line, [...line.items, { ...line.items[0], id: 'another', vehicleId: 'V02' }])
  expect(two.kgCO2e).toBeCloseTo(3.6)
  expect(two.kgPerKm).toBeCloseTo(1.2)
  expect(two.vehicleCount).toBe(2)
  expect(two.emptyM).toBe(6000)
})
it('same intensity same ink despite unequal totals', () => {
  const s = coop()
  const ab = keepRoad(s.lines, 'AB')!,
    cd = keepRoad(s.lines, 'CD')!,
    bc = keepRoad(s.lines, 'BC')!
  expect(ab.kgCO2e).not.toBe(cd.kgCO2e)
  expect(ab.color).toBe(cd.color)
  expect(ab.color).not.toBe(bc.color)
  expect(s.scale.stops).toHaveLength(5)
})
it('temporal subset includes starts and excludes ends', () => {
  const s = sliceFlow(sample(), 'BASE', [29700, 30300])
  expect(s.lines.map((x) => x.roadId)).toEqual(['AC'])
  expect(s.total).toBeCloseTo(5.4)
  expect(s.vehicles).toEqual(['V02'])
  expect(s.lines[0].emptyM).toBe(9000)
  expect(s.scale.stops).toHaveLength(1)
})
it('policy delay moves the CD activity, preserving wait as station only', () => {
  const s = sample(),
    a = sliceFlow(s, 'BASE', [30600, 30900]),
    b = sliceFlow(s, 'POLICY', [30600, 30900])
  expect(a.lines.map((x) => x.roadId)).toEqual(['CD'])
  expect(a.total).toBeCloseTo(3.78)
  expect(b.lines).toHaveLength(0)
  expect(b.total).toBeCloseTo(0.18)
  expect(b.drive).toBeNull()
  expect(b.notice).toContain('站点')
})
it.each([periods.晚高峰, periods.平峰, [1, 1], [2, 1], [NaN, 30000]] as const)(
  'unobserved/invalid interval %s–%s',
  (lo, hi) => {
    const s = sliceFlow(sample(), 'COOP', [lo, hi])
    expect(s.total).toBeNull()
    expect(s.notice).toBeTruthy()
  },
)
it('time parser rejects invalid values', () => {
  expect(parseTime('08:33')).toBe(30780)
  expect(parseTime('24:05')).toBeNaN()
})
it('road selection follows directed ID across scenarios', () => {
  const s = sample(),
    lines = coop().lines
  expect(keepRoad(lines, 'CD')?.vehicles).toEqual(['V01'])
  expect(keepRoad(sliceFlow(s, 'POLICY').lines, 'CD')?.vehicles).toEqual(['V02'])
  expect(keepRoad(lines, 'BA')).toBeUndefined()
})
it('detour remains nested in the empty category', () => {
  const s = breakdown(sample(), 'COOP')!
  expect(s.detour).toBeCloseTo(1.8)
  expect(s.parts.map((p) => p.value)).toEqual([12.75, 6, 0])
  expect(s.total).toBe(18.75)
})
it('waterfall closes and controlled wait is not added to the cooperative comparison', () => {
  const m = audit(sample())!
  expect(m.steps[2].to).toBeCloseTo(m.coop.total)
  expect(m.measures.filter((x) => x.delta !== null)).toHaveLength(1)
  expect(m.measures[4].delta).toBeCloseTo(0.15)
})
it('secondary change removes isolation', () => {
  const s = sample()
  s.data!.activities.find((a) => a.id === 'POLICY-V01-1')!.loadKg++
  expect(audit(s)!.measures[4].delta).toBeNull()
})
it('local explanation only cites the active handoff', () => {
  expect(localReason(sample(), 'COOP')).toContain('BASE-V02')
  expect(localReason(sample(), 'POLICY')).not.toContain('BASE-V02')
})
it('Pareto frontier changes on a binding limit, no invalid candidate enters', () => {
  const s = sample().data!
  const front = (budget: number) =>
    evaluate(s, budget)
      .filter((x) => x.dominated === false)
      .map((x) => x.candidate_id)
  expect(front(25)).toContain('P3')
  expect(front(18)).not.toContain('P3')
  s.candidates.find((c) => c.candidate_id === 'P3')!.quality = 'unknown'
  expect(front(25)).not.toContain('P3')
})
it('one source and style recovery, identical features for 2D/3D', () => {
  const lines = coop().lines,
    data = features(lines, 'CD')
  expect(data.features.filter((f) => f.properties.chosen)).toHaveLength(1)
  const sources = new Map(),
    layers = new Map(),
    listeners = new Map()
  const src = { setData: vi.fn() }
  const host = {
    style: {},
    getCanvas: () => ({ style: {} }),
    on: (k: string, f: unknown) => listeners.set(k, f),
    off: (k: string) => listeners.delete(k),
    getSource: (k: string) => sources.get(k),
    getLayer: (k: string) => layers.get(k),
    addSource: (id: string) => sources.set(id, src),
    addLayer: (l: { id: string }) => layers.set(l.id, l),
    removeLayer: (id: string) => layers.delete(id),
    removeSource: (id: string) => sources.delete(id),
  }
  const live = citySurface(host as unknown as GLMap, vi.fn())
  live.update(lines, 'CD')
  listeners.get('style.load')()
  expect(sources.size).toBe(1)
  expect(layers.size).toBe(2)
  expect(src.setData).toHaveBeenCalledWith(data)
  sources.clear()
  layers.clear()
  listeners.get('style.load')()
  expect(sources.has(flowId)).toBe(true)
  live.destroy()
  live.destroy()
  expect(sources.size + layers.size + listeners.size).toBe(0)
})
