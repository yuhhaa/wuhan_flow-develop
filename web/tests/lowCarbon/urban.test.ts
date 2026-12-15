import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import {
  createNetwork,
  version,
  batch,
  boundary,
  checkPlan,
  aggregate,
  activityKey,
  attribution,
  trace,
  compare,
  routeDelta,
  verifySegment,
  interval,
  recentMinutes,
  included,
  intensity,
  palette,
  sources,
  value,
  type Pack,
} from '../../src/map/carbonFlow/network'
import { studyZones } from '../../src/map/carbonFlow/studyLayers'
import { mapData, detailData } from '../../src/map/carbonFlow/networkSurface'
import { selectRoad, useCarbon, patch } from '../../src/map/carbonFlow/useNetwork'
import { full } from '../../src/map/carbonFlow/ledger'
function fixture(): Pack {
  const legs = [
    { profile: 0, start: 300 },
    { profile: 1, start: 950 },
  ]
  const second = [
    { profile: 0, start: 450 },
    { profile: 1, start: 1050 },
  ]
  return {
    metadata: {
      network: version,
      sourceType: 'synthetic',
      scope: boundary,
      batch,
      input: { date: '2026-10-18' },
      totalDemand: 2,
      policy: 'demo-policy-v1-2026-10-18-7-19-occupancy',
    },
    zone: { type: 'Polygon', coordinates: [] },
    arc: [
      {
        id: 'osm-10:0:f',
        way: 'osm-10',
        name: 'A',
        from: '21',
        to: '22',
        a: [114.2, 30.5],
        b: [114.21, 30.5],
      },
      {
        id: 'osm-10:0:r',
        way: 'osm-10',
        name: 'A',
        from: '22',
        to: '21',
        b: [114.2, 30.5],
        a: [114.21, 30.5],
      },
    ],
    profiles: [
      { route: 0, times: [0, 150] },
      { route: 1, times: [0, 160] },
    ],
    paths: [[0], [1]],
    orders: [
      { id: 'T1-D1', vehicle: 'T1', category: 'light', energy: 'fuel', baseline: legs, policy: legs },
      { id: 'T2-D1', vehicle: 'T2', category: 'light', energy: 'fuel', baseline: second, policy: second },
    ],
  }
}
describe('城市路段映射和逐段对账', () => {
  it('checks the actual dated OSM index and independent aggregate', () => {
    const bytes = readFileSync('src/map/carbonFlow/wuhan-20261018.bin')
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      'f730ad67f09e9f0154d3d5a237dabee3218d3b6558f0588a23b3c69f185921b9',
    )
    const n = createNetwork(JSON.parse(gunzipSync(bytes).toString()))
    expect(n.index.size).toBe(20501)
    expect(n.p.orders.length).toBe(5045)
    const c = compare(n, full)
    expect(c.comparable).toBe(true)
    expect(c.all.BASE.count).toBe(1241998)
    expect(c.all.BASE.total).toBeCloseTo(47324.61, 2)
    expect(c.all.POLICY.segments).toBe(20501)
    expect(c.all.COOP.total!).toBeLessThan(c.all.POLICY.total!)
    for (const s of Object.values(c.all)) {
      expect(s.demand).toBe(5045)
      expect(s.kg.reduce((a, b) => a + b, 0)).toBeCloseTo(s.total!, 5)
      const i = s.counts.indexOf(Math.max(...s.counts))
      expect(trace(n, s, i).length).toBe(s.counts[i])
    }
  }, 20000)
  it('uses completed replay minutes, clips midnight and never admits a future entry', () => {
    const n = createNetwork(fixture())
    expect(recentMinutes(0)).toEqual([0, 0])
    expect(recentMinutes(145)).toEqual([0, 120])
    expect(recentMinutes(30645)).toEqual([30300, 30600])
    expect(recentMinutes(86399)).toEqual([86040, 86340])
    const at = (time: number) => aggregate(n, 'BASE', recentMinutes(time))
    expect(at(359).count).toBe(0)
    expect(at(360).count).toBe(1)
    expect(at(600).vehicles).toBe(2)
    expect(at(660).vehicles).toBe(1)
    expect(at(359).total).toBeNull()
  })
  it('draws no sample polyline, trail, or parked vehicle when toggling points', () => {
    const n = createNetwork(fixture())
    const s = aggregate(n, 'BASE', [300, 600])
    const features = detailData(n, s, undefined).features
    expect(
      features.filter((f) => ['track', 'sample', 'vehicle', 'route'].includes(f.properties?.kind)),
    ).toEqual([])
    const sparse = mapData(n, s, { paint: () => '#000000', stops: [0], inks: ['#000000'] }, 'total', true)
    expect(sparse.features.map((f) => f.id)).toEqual([0])
    expect(sparse.features[0].properties?.count).toBe(2)
  })
  it('preserves the model polygon and every reference geometry without turning locations into areas', () => {
    const n = createNetwork(fixture())
    const regions = JSON.parse(readFileSync('public/geo/regions.geojson', 'utf8')).features
    const zones = studyZones(n, regions.concat(regions))
    expect(zones).toHaveLength(14)
    expect(zones[0].geometry).toBe(n.p.zone)
    expect(zones.filter((f) => f.geometry.type === 'Point')).toHaveLength(2)
    expect(zones.filter((f) => f.geometry.type === 'MultiLineString')).toHaveLength(4)
  })
  it('retains distinct directions of one way', () => expect(createNetwork(fixture()).index.size).toBe(2))
  it('requires road_segment_id', () => {
    const p = fixture()
    p.arc[0].id = ''
    expect(() => createNetwork(p)).toThrow()
  })
  it('requires matching OSM way', () => {
    const p = fixture()
    p.arc[0].way = 'osm-14'
    expect(() => createNetwork(p)).toThrow()
  })
  it('requires the exact network version', () =>
    expect(() => verifySegment(fixture().arc[0], 'old')).toThrow())
  it('cannot relabel a packet as observed', () => {
    const p = fixture()
    p.metadata.sourceType = 'observed'
    expect(() => createNetwork(p)).toThrow()
  })
  it('rejects missing demand leg', () => {
    const p = fixture()
    p.orders[1].policy = []
    expect(() => createNetwork(p)).toThrow()
  })
  it('rejects duplicate segment identities', () => {
    const p = fixture()
    p.arc.push(p.arc[0])
    expect(() => createNetwork(p)).toThrow()
  })
  it('rejects duplicate activities in a plan', () => {
    const n = createNetwork(fixture())
    expect(() => checkPlan(n.p, [...n.plans.BASE, n.plans.BASE[0]], 'BASE')).toThrow()
  })
  it('rejects reusing the same activity under another segment', () => {
    const p = fixture()
    p.orders.push({
      ...p.orders[0],
      policy: [
        { profile: 1, start: 300 },
        { profile: 0, start: 900 },
      ],
    })
    expect(() => createNetwork(p)).toThrow()
  })
  it('keys passes by route position, independent of relabelled road', () => {
    expect(activityKey('BASE', 'T1', 0, 0)).not.toBe(activityKey('BASE', 'T1', 0, 1))
  })
  it('checks vehicle identity', () => {
    const p = fixture()
    p.orders[1].vehicle = 'T1'
    expect(() => createNetwork(p)).toThrow()
  })
  it('rejects cross-scenario assignments', () => {
    const p = fixture()
    p.orders[0].policy = [...p.orders[0].baseline]
    const n = createNetwork(p)
    expect(() => checkPlan(p, n.plans.BASE, 'POLICY')).toThrow()
  })
  it('rejects cross batch', () => {
    const p = fixture()
    p.metadata.batch = 'else'
    expect(() => createNetwork(p)).toThrow()
  })
  it('checks method boundary', () => {
    const p = fixture()
    p.metadata.scope = 'tailpipe'
    expect(() => createNetwork(p)).toThrow()
  })
  it('rejects disconnected path', () => {
    const p = fixture()
    p.paths[0] = [0, 0]
    expect(() => createNetwork(p)).toThrow()
  })
  it('requires ordered timestamps', () => {
    const p = fixture()
    p.profiles[1].times = [0, -1]
    expect(() => createNetwork(p)).toThrow()
  })
  it('half open activity filter', () => {
    const n = createNetwork(fixture())
    expect(aggregate(n, 'BASE', [300, 450]).count).toBe(1)
  })
  it('crosses midnight without reusing this morning', () => {
    const r = interval('自定义', '23:58', '00:02')!
    expect(included(86460, r)).toBe(true)
    expect(included(60, r)).toBe(false)
    expect(included(86520, r)).toBe(false)
  })
  it('does not infer missing data from equality', () =>
    expect(interval('自定义', '07:00', '07:00')).toBeNull())
  it('unknown time has no mass', () => {
    const n = createNetwork(fixture())
    expect(aggregate(n, 'POLICY', [600, 610]).total).toBeNull()
  })
  it('can separate zero emissions and no coverage', () => {
    expect(intensity(0, 1)).toBe(0)
    expect(intensity(null, 1)).toBeNull()
    expect(intensity(2, 0)).toBeNull()
  })
  it('uses the segment km denominator for all passes', () => {
    const n = createNetwork(fixture())
    const s = aggregate(n, 'BASE', full)
    expect(value(n, s, 0, 'intensity')).toBeCloseTo(0.64)
    expect(value(n, s, 0, 'total')).toBeCloseTo(0.64 * n.distances[0])
  })
  it('two vehicles on one segment', () => {
    const n = createNetwork(fixture())
    expect(new Set(trace(n, aggregate(n, 'BASE', full), 0).map((t) => t.vehicleId)).size).toBe(2)
  })
  it.each(['载重附加', '怠速等待', '低速损失'])('does not invent missing %s', (name) => {
    expect(attribution(1).find((x) => x.label === name)).toMatchObject({ share: null, kg: null })
  })
  it('no double charging a detour', () => {
    const n = createNetwork(fixture()),
      s = aggregate(n, 'POLICY', full),
      before = s.total
    expect(routeDelta(n, trace(n, s, 0)[0]).kg).toBe(0)
    expect(s.total).toBe(before)
  })
  it('selected activity has vehicle, batch, order, sample method and route', () => {
    const n = createNetwork(fixture())
    expect(trace(n, aggregate(n, 'COOP', full), 0)[0]).toMatchObject({
      vehicleId: 'T2',
      orders: ['T2-D1', 'T1-D1'],
      batch,
      network: version,
      methodVersion: 'directed-entry-co2-v1',
      roadId: 'osm-10:0:f',
    })
  })
  it('shared scene state persists across analysis and scenario changes', () => {
    selectRoad('osm-10:0:f')
    patch({ period: '平峰' })
    patch({ scenario: 'COOP' })
    expect(useCarbon.getState()).toMatchObject({ road: 'osm-10:0:f', period: '平峰', scenario: 'COOP' })
  })
  it('same demand for COOP and BASE but driving changes', () => {
    const c = compare(createNetwork(fixture()), full)
    expect(c.comparable).toBe(true)
    expect(c.all.COOP.demand).toBe(2)
    expect(c.all.COOP.count).toBe(2)
    expect(c.all.BASE.count).toBe(4)
  })
  it('does not merge incompatible vehicle types', () => {
    const p = fixture()
    p.orders[1].category = 'heavy'
    expect(createNetwork(p).plans.COOP).toHaveLength(2)
  })
  it('partial windows have no reduction claim', () =>
    expect(compare(createNetwork(fixture()), [0, 600]).comparable).toBe(false))
  it('one 2D/3D feature set and joint scale', () => {
    const n = createNetwork(fixture())
    const c = compare(n, full),
      scale = palette(n, c.all, 'intensity')
    const get = () => mapData(n, c.all.BASE, scale, 'intensity')
    expect(get()).toEqual(get())
    expect(get().features[0].properties?.color).toBe(scale.paint(0.64))
  })
  it('route and vehicle marker for selected trace only', () => {
    const n = createNetwork(fixture()),
      s = aggregate(n, 'COOP', full)
    expect(
      detailData(n, s, trace(n, s, 0)[0]).features.find((x) => x.properties?.kind === 'vehicle')?.properties
        ?.id,
    ).toBe('T2')
  })
  it('covers observed/public/simulation/estimate/unknown provenance', () =>
    expect(Object.values(sources)).toEqual(['观测', '公共数据', '模拟数据', '模型估算', '待核验']))
})
