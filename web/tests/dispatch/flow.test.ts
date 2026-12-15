import { expect, it, vi } from 'vitest'
import { assemble, demoPackets } from '../../src/lowCarbon/providers'
import { buildFlow } from '../../src/map/carbonFlow/adapter'
import { projectRoads } from '../../src/dispatch/roadProjection'
import { along, follow } from '../../src/map/carbonFlow/follow'
import { createCarbonController, layer, segments } from '../../src/map/carbonFlow/overlay'
import { PlaybackClock } from '../../src/timeline/clock'

const snapshot = () => assemble(demoPackets())
it.each([
  ['BASE', 5, 29.55],
  ['POLICY', 5, 29.55],
  ['COOP', 4, 18.75],
] as const)('projects the %s ledger without station waits', (scenario, count, drivingKg) => {
  const flow = buildFlow(snapshot(), scenario)
  expect(flow.issues).toEqual([])
  expect(flow.lines).toHaveLength(count)
  expect(flow.lines.reduce((n, l) => n + l.kgCO2e, 0)).toBeCloseTo(drivingKg)
  expect(flow.legs.every((a) => a.state !== 'wait' && a.scenario === scenario)).toBe(true)
  expect(flow.lines.every((l) => l.dash && l.geometryKind === 'synthetic-anchor')).toBe(true)
  expect(flow.lines.find((l) => l.roadId === 'CD')).toMatchObject({
    scenario,
    networkVersion: 'mock-road-1',
    roadId: 'CD',
    timeWindow: { startS: 28800, endS: 36000 },
    points: [flow.anchors.C, flow.anchors.D],
    lengthM: 5000,
    kgCO2e: 3.75,
    kgPerKm: 0.75,
    vehicles: [scenario === 'COOP' ? 'V01' : 'V02'],
  })
})

it.each([
  { network: 'other' },
  { vehicles: ['V02'] },
  { roadId: 'BA' },
  { startS: 30500 },
  { activityIds: ['BASE-V01-2'] },
  { kgCO2e: null },
  { kgCO2e: 5 },
  { kgPerKm: 0.4 },
  { quality: 'unknown' },
  { osmWayId: '99' },
  { source_type: 'observed' },
])('quarantines corrupted BC evidence %j and blocks jumps across gaps', (mutation) => {
  const s = snapshot()
  Object.assign(s.reports.road.value!.rows.find((r) => r.id === 'COOP-BC')!, mutation)
  const f = buildFlow(s, 'COOP')
  expect(f.lines.map((l) => l.roadId)).not.toContain('BC')
  expect(f.legs).toHaveLength(0)
  expect(f.issues.length).toBeGreaterThan(0)
  expect(buildFlow(s, 'BASE').lines).toHaveLength(5)
})

it.each(['BASE', 'POLICY', 'COOP'] as const)(
  'keeps every %s display path on the same directed road as the cursor',
  (scenario) => {
    const original = buildFlow(snapshot(), scenario)
    const f = projectRoads(original, 'V01')
    expect(f.lines).toEqual(original.lines)
    expect(f.issues).toEqual([])
    for (const leg of f.legs) {
      const line = f.lines.find((l) => l.activityIds.includes(leg.id))!
      const path = f.paths.get(leg.id)!
      expect(f.display.get(line.id)?.points).toBe(path.points)
      expect(path.points.length).toBeGreaterThan(2)
      expect(along(path, 0)).toEqual(f.anchors[leg.start])
      expect(along(path, 1)).toEqual(f.anchors[leg.end])
      expect(path.cumulative.every((d, i) => !i || d > path.cumulative[i - 1])).toBe(true)
      const middle = Math.floor(path.points.length / 2)
      const point = along(path, path.cumulative[middle] / path.cumulative.at(-1)!)
      expect(point[0]).toBeCloseTo(path.points[middle][0], 9)
      expect(point[1]).toBeCloseTo(path.points[middle][1], 9)
    }
    const route = f.legs.filter((l) => l.vehicleId === 'V01')
    const clock = new PlaybackClock(),
      cursor = vi.fn()
    clock.range(0, 86400)
    const stop = follow({ cursor, restore: vi.fn() }, clock, route, f.anchors, f.paths)
    for (const a of route.slice().reverse()) {
      clock.seek((a.enterS + a.leaveS) / 2)
      expect(cursor).toHaveBeenLastCalledWith(along(f.paths.get(a.id)!, 0.5))
      clock.seek(a.leaveS)
      expect(cursor).toHaveBeenLastCalledWith(f.anchors[a.end])
    }
    stop()
  },
)
it('will not substitute a straight line when the station or path is missing', () => {
  const flow = buildFlow(snapshot(), 'BASE')
  const f = projectRoads(flow, 'V01')
  const cursor = vi.fn()
  follow({ cursor, restore: vi.fn() }, new PlaybackClock(), [f.legs[0]], f.anchors, new Map())
  expect(cursor).not.toHaveBeenCalled()
  flow.anchors.A = [114.1, 30.56]
  expect(projectRoads(flow, 'V01').lines).toHaveLength(0)
})
it('never resolves unknown geography or real data through demo anchors', () => {
  const s = snapshot()
  s.data!.context.stops.C = [0, 0]
  expect(
    buildFlow(s, 'COOP')
      .lines.map((l) => l.roadId)
      .sort(),
  ).toEqual(['AB', 'DA'])
  s.meta!.source_type = 'observed'
  expect(buildFlow(s, 'COOP').lines).toHaveLength(0)
  const stale = snapshot()
  stale.reports.road.meta!.network_version = 'stale'
  expect(buildFlow(stale, 'COOP').lines).toHaveLength(0)
  expect(buildFlow(assemble({ ...demoPackets(), road: null }), 'BASE').lines).toHaveLength(0)
})

it('refuses wait legs, unmarked activities, duplicate references and mixed tracking', () => {
  const f = buildFlow(snapshot(), 'BASE')
  const first = f.lines[0]
  const legs = f.legs.filter((a) => first.activityIds.includes(a.id))
  expect(segments([first], [{ ...legs[0], state: 'wait' }], f.anchors)).toHaveLength(0)
  expect(segments([first], [{ ...legs[0], source_type: undefined }], f.anchors)).toHaveLength(0)
  expect(segments([first, first], legs, f.anchors)).toHaveLength(0)
  const clock = { time: 30000, subscribe: vi.fn() }
  const target = { cursor: vi.fn(), restore: vi.fn() }
  follow(target, clock, f.legs, f.anchors)()
  expect(target.cursor).not.toHaveBeenCalled()
  expect(clock.subscribe).not.toHaveBeenCalled()
})

function host() {
  type Event = { features?: { properties: { id: string } }[] }
  type Fn = (event: Event) => void
  const events = new Map<string, Set<Fn>>()
  const sources = new Map<string, { setData: () => void }>()
  const layers = new Set<string>()
  const saved = { center: [114.3, 30.5], bearing: 5, pitch: 30, zoom: 10 }
  const map = {
    style: {},
    on(k: string, a: Fn | string, b?: Fn) {
      if (!events.has(k)) events.set(k, new Set())
      events.get(k)!.add(typeof a === 'string' ? b! : a)
    },
    off(k: string, a: Fn | string, b?: Fn) {
      events.get(k)?.delete(typeof a === 'string' ? b! : a)
    },
    getSource: (name: string) => sources.get(name),
    addSource: vi.fn((name: string) => sources.set(name, { setData: vi.fn() })),
    removeSource: (name: string) => sources.delete(name),
    getLayer: (id: string) => layers.has(id),
    addLayer: ({ id }: { id: string }) => layers.add(id),
    removeLayer: (id: string) => layers.delete(id),
    getCenter: () => ({ toArray: () => saved.center }),
    getZoom: () => saved.zoom,
    getPitch: () => saved.pitch,
    getBearing: () => saved.bearing,
    jumpTo: vi.fn(),
  }
  const emit = (k: string, event: Event = {}) => events.get(k)?.forEach((fn) => fn(event))
  const ctrl = createCarbonController(map as unknown as Parameters<typeof createCarbonController>[0])
  return { ctrl, emit, events, layers, sources, saved, map }
}

it('isolates clicks, remounts after style replacement and restores the pre-follow view just once', () => {
  const { ctrl, emit, events, saved, layers, sources, map } = host()
  const f = buildFlow(snapshot(), 'COOP')
  const pick = vi.fn()
  const old = ctrl.mount(layer, f.lines, pick)
  const detach = ctrl.mount(layer, f.lines, pick, 'COOP-BC')
  old()
  for (const id of ['BASE-AB', 'COOP-BC']) emit('click', { features: [{ properties: { id } }] })
  expect(pick.mock.calls).toEqual([['COOP-BC']])
  const clock = new PlaybackClock()
  clock.range(28800, 36000)
  clock.seek(30010)
  const stop = follow(ctrl, clock, f.legs, f.anchors)
  expect(map.jumpTo).toHaveBeenLastCalledWith({ center: f.anchors.B, zoom: 13 })
  clock.seek(30020)
  expect(map.jumpTo).toHaveBeenCalledTimes(1)
  sources.clear()
  layers.clear()
  map.style = {}
  emit('style.load')
  expect(layers).toEqual(new Set([layer, layer + '-cursor']))
  clock.seek(30350)
  stop()
  stop()
  expect(map.jumpTo).toHaveBeenLastCalledWith(saved)
  clock.seek(30500)
  expect(map.jumpTo).toHaveBeenCalledTimes(3)
  expect(clock.time).toBe(30500)
  detach()
  ctrl.destroy()
  expect(sources.size + layers.size).toBe(0)
  expect([...events.values()].every((s) => !s.size)).toBe(true)
})

it('releases the clock on host removal without a stale camera jump or deleting a foreign source', () => {
  const { ctrl, emit, sources, map } = host()
  const f = buildFlow(snapshot(), 'COOP')
  const foreign = { setData: vi.fn() }
  sources.set(layer, foreign)
  ctrl.mount(layer, f.lines, vi.fn())()
  expect(sources.get(layer)).toBe(foreign)
  const off = vi.fn()
  const stop = follow(ctrl, { time: 30200, subscribe: () => off }, f.legs, f.anchors)
  emit('remove')
  stop()
  ctrl.destroy()
  expect(off).toHaveBeenCalledTimes(1)
  expect(map.jumpTo).toHaveBeenCalledTimes(1)
})

it('defers source creation while the host replaces its style and does not move outside Wuhan', () => {
  const { ctrl, emit, layers, map } = host()
  const { lines } = buildFlow(snapshot(), 'BASE')
  map.style = {}
  ctrl.mount(layer, lines, vi.fn())
  ctrl.cursor([0, 0])
  expect(map.jumpTo).not.toHaveBeenCalled()
  ctrl.cursor([114.2, 30.5])
  expect(layers.size).toBe(0)
  emit('style.load')
  expect(layers).toEqual(new Set([layer, layer + '-cursor']))
  ctrl.destroy()
  expect(layers.size).toBe(0)
})
