import { expect, it } from 'vitest'
import { VERSION, type TransportActivity } from '../../src/lowCarbon/contracts'
import { createDemo, mockAccess } from '../../src/lowCarbon/mockAdapter'
import raw from '../../src/lowCarbon/fleet-demo.json'

const d = createDemo()
const { context, activities } = d
const ids = (rows: { id: string }[]) => rows.map((row) => row.id).sort()
function get<T extends { id: string }>(rows: T[], id: string | null): T {
  const row = rows.find((v) => v.id === id)
  if (!row) throw Error('Missing reference: ' + id)
  return row
}
const sum = (rows: TransportActivity[], key: 'meters' | 'detourM' | 'usage' | 'durationS' | 'kgCO2e') =>
  rows.reduce((total, row) => total + (row[key] ?? NaN), 0)

it('preserves the synthetic dataset, unique keys, units and provenance across the adapter', () => {
  const tables = [
    d.orders,
    d.vehicles,
    d.routes,
    d.matches,
    activities,
    d.factors,
    d.carbon,
    d.roads,
    d.scenarios,
    d.candidates,
    d.attributions,
  ]
  expect(tables.map((t) => t.length)).toEqual([12, 4, 5, 11, 16, 2, 3, 14, 3, 8, 2])
  for (const rows of tables) {
    expect(new Set(rows.map((r) => ('id' in r ? r.id : r.candidate_id))).size).toBe(rows.length)
    for (const r of rows) {
      expect(r).toMatchObject({ source_type: 'synthetic', version: VERSION })
      expect(['assumption', 'unknown']).toContain(r.quality)
    }
  }
  expect(context).toMatchObject({
    source_type: 'synthetic',
    version: VERSION,
    date: raw.context.date,
    timezone: 'Asia/Shanghai',
    crs: 'WGS84 longitude,latitude',
    stops: raw.context.stops,
    orderSet: ['O01', 'O02'],
  })
  for (const [lon, lat] of Object.values(context.stops)) {
    expect(lon > 113 && lon < 116 && lat > 29 && lat < 32).toBe(true)
  }
  for (const o of d.orders) {
    expect(context.stops[o.pickup] && context.stops[o.delivery]).toBeDefined()
    expect(o.weightKg > 0 && o.volumeM3 > 0).toBe(true)
    expect(o.earliestPickup <= o.latestPickup && o.earliestDelivery <= o.latestDelivery).toBe(true)
  }
  for (const v of d.vehicles) {
    expect(context.stops[v.origin] && context.stops[v.depot]).toBeDefined()
    expect(v.freeKg >= 0 && v.freeKg <= v.capacityKg && v.freeM3 >= 0 && v.freeM3 <= v.capacityM3).toBe(
      true,
    )
  }
  expect(createDemo().context.stops).not.toBe(context.stops)
})

it('keeps matching decisions separate from permission and real-world verification', () => {
  const statuses = new Map(
    Object.entries({ yes: 'matchable', no: 'rejected', conditional: 'conditional', unknown: 'unknown' }),
  )
  const access = new Map(
    Object.entries({ mock_ok: 'unverified', denied: 'prohibited', unknown: 'unknown' }),
  )
  for (const m of d.matches) {
    const src = get(raw.MatchResult, m.id)
    expect(m).toMatchObject({
      status: statuses.get(src.status),
      access: access.get(src.access),
      simulationEligible: src.access === 'mock_ok',
      orderId: get(d.orders, src.orderId).id,
    })
    expect(get(d.routes, m.before).vehicleId).toBe(get(d.vehicles, m.vehicleId).id)
    if (m.after) {
      expect(get(d.routes, m.after).vehicleId).toBe(m.vehicleId)
      expect(get(d.routes, m.replaces).id).toBe(get(d.scenarios, 'COOP').savedTask)
    }
  }
  expect(mockAccess('unexpected')).toEqual({ access: 'unknown', simulationEligible: false })
  expect(get(d.factors, 'DEMO-E')).toMatchObject({ value: null, quality: 'unknown', unit: 'kgCO2e/kWh' })
})

it.each(d.routes)('reconciles stops, timing, load, energy and factors for $id', (r) => {
  expect(r).toMatchObject({
    network: context.network,
    access: 'unverified',
    simulationEligible: true,
    proof_scope: 'unknown',
  })
  const v = get(d.vehicles, r.vehicleId)
  const rows = r.activities.map((id) => get(activities, id))
  expect(ids(rows)).toEqual(ids(activities.filter((a) => a.routeId === r.id)))
  const drive = rows.filter((a) => a.state !== 'wait')
  expect([r.stops[0], ...drive.map((a) => a.end)]).toEqual(r.stops)
  expect(r.meters).toBe(sum(drive, 'meters'))
  expect(r.driveS).toBe(sum(drive, 'durationS'))
  expect(r.waitS).toBe(
    sum(
      rows.filter((a) => a.state === 'wait'),
      'durationS',
    ),
  )
  expect(r.arrivalS - r.departureS).toBe(r.driveS + r.waitS + r.serviceS)

  let clock = r.departureS
  let stop = r.stops[0]
  for (const a of rows) {
    const wait = a.state === 'wait'
    const order = a.state === 'loaded' ? get(d.orders, a.orderId) : null
    const road = wait ? null : a.start + a.end
    const lengths: Record<string, number> = raw.context.directedMeters
    expect(a).toMatchObject({
      scenario: r.scenario,
      vehicleId: v.id,
      energy: v.energy,
      start: stop,
      roadId: road,
      meters: road ? lengths[road] : 0,
      loadKg: order?.weightKg ?? 0,
      orderId: order?.id ?? null,
      enterS: clock + (order?.pickupServiceS ?? 0),
      durationS: a.leaveS - a.enterS,
      isDetour: a.detourM > 0,
    })
    expect(a.durationS > 0 && a.detourM >= 0 && a.detourM <= a.meters).toBe(true)
    if (wait) expect(a.end).toBe(stop)
    if (order) {
      expect(order).toMatchObject({
        pickup: stop,
        delivery: a.end,
        requiredClass: v.vehicleClass,
        requiredEnergy: v.energy,
      })
      expect(order.weightKg <= v.capacityKg && order.volumeM3 <= v.capacityM3).toBe(true)
      expect(clock >= order.earliestPickup && clock <= order.latestPickup).toBe(true)
      expect(a.leaveS >= order.earliestDelivery && a.leaveS <= order.latestDelivery).toBe(true)
    }
    const f = get(d.factors, a.factorId)
    expect(f).toMatchObject({ energy: a.energy, unit: 'kgCO2e/' + a.unit, quality: 'assumption' })
    expect(a.rateUnit).toBe(a.unit + (wait ? '/h' : '/km'))
    expect(a.usage).toBeCloseTo((a.rate ?? NaN) * (wait ? a.durationS / 3600 : a.meters / 1000), 8)
    expect(a.kgCO2e).toBeCloseTo((a.usage ?? NaN) * (f.value ?? NaN), 8)
    clock = a.leaveS + (order?.dropServiceS ?? 0)
    stop = a.end
  }
  expect(clock).toBe(r.arrivalS)
})

it('partitions driving activities by directed road and excludes waits from road totals', () => {
  expect(d.roads.flatMap((r) => r.activityIds).sort()).toEqual(
    ids(activities.filter((a) => a.state !== 'wait')),
  )
  for (const r of d.roads) {
    const rows = r.activityIds.map((id) => get(activities, id))
    const vehicles = (subset: TransportActivity[]) => [...new Set(subset.map((a) => a.vehicleId))].sort()
    for (const a of rows) {
      expect(a).toMatchObject({ scenario: r.scenario, roadId: r.roadId, meters: r.lengthM })
      expect(a.enterS >= r.startS && a.leaveS <= r.endS).toBe(true)
    }
    expect(r).toMatchObject({
      network: context.network,
      passes: rows.length,
      vehicles: vehicles(rows),
      loadedVehicles: vehicles(rows.filter((a) => a.state === 'loaded')).length,
      emptyVehicles: vehicles(rows.filter((a) => a.state === 'empty')).length,
      detourM: sum(rows, 'detourM'),
    })
    expect(r.kgCO2e).toBeCloseTo(sum(rows, 'kgCO2e'), 8)
    expect(r.kgPerKm).toBeCloseTo((sum(rows, 'kgCO2e') * 1000) / r.lengthM, 8)
  }
})

it.each(d.scenarios)('balances the same order set, routes and fleet totals for $id', (s) => {
  const c = get(d.carbon, s.carbonId)
  const rows = activities.filter((a) => a.scenario === s.id)
  const loaded = rows.filter((a) => a.state === 'loaded')
  const waits = rows.filter((a) => a.state === 'wait')
  expect(s.orderIds).toEqual(context.orderSet)
  expect(loaded.map((a) => a.orderId).sort()).toEqual(s.orderIds)
  expect(s.completedIds).toEqual(s.orderIds)
  expect(s.onTimeIds).toEqual(s.completedIds)
  expect(s.completion).toBe(s.completedIds.length / s.orderIds.length)
  expect(s.punctuality).toBe(s.onTimeIds.length / s.completedIds.length)
  expect(s.routeIds).toEqual(ids(d.routes.filter((r) => r.scenario === s.id)))
  expect(c).toMatchObject({
    scenario: s.id,
    routeIds: s.routeIds,
    factorIds: [...new Set(rows.map((a) => a.factorId))],
    emptyM: sum(
      rows.filter((a) => a.state === 'empty'),
      'meters',
    ),
    loadedM: sum(loaded, 'meters'),
    detourM: sum(rows, 'detourM'),
    totalM: c.loadedM + c.emptyM,
    waitS: sum(waits, 'durationS'),
    kgCO2e: s.kgCO2e,
  })
  for (const a of rows) {
    expect(get(d.factors, a.factorId).boundary).toBe(c.boundary)
    expect(a.methodVersion).toBe(c.methodVersion)
  }
  expect(c.dieselL).toBeCloseTo(
    sum(
      rows.filter((a) => a.unit === 'L'),
      'usage',
    ),
    8,
  )
  expect(c.electricKWh).toBeCloseTo(
    sum(
      rows.filter((a) => a.unit === 'kWh'),
      'usage',
    ),
    8,
  )
  expect(c.driveKg).toBeCloseTo(
    sum(
      rows.filter((a) => a.state !== 'wait'),
      'kgCO2e',
    ),
    8,
  )
  expect(c.waitKg).toBeCloseTo(sum(waits, 'kgCO2e'), 8)
  expect(c.kgCO2e).toBeCloseTo(sum(rows, 'kgCO2e'), 8)
})

it('attaches only evidenced route metrics to candidates', () => {
  for (const p of d.candidates) {
    const src = get(raw.ParetoCandidate, p.candidate_id)
    expect(p.orderIds).toEqual(context.orderSet)
    expect(p.scenario).toBe(src.scenario)
    if (p.scenario === null) {
      expect([p.total_distance, p.total_duration, p.total_energy]).toEqual([null, null, null])
    } else {
      const s = get(d.scenarios, p.scenario)
      const c = get(d.carbon, s.carbonId)
      const seconds = s.routeIds
        .map((id) => get(d.routes, id))
        .reduce((n, r) => n + r.driveS + r.waitS + r.serviceS, 0)
      expect(p).toMatchObject({
        total_duration: seconds,
        total_distance: c.totalM,
        total_cost: s.costCny,
        total_co2e: c.kgCO2e,
        total_energy: { dieselL: c.dieselL, electricKWh: c.electricKWh },
      })
    }
  }
})

it.each(d.attributions)('reconciles $id without adding detours twice or inferring causal effects', (a) => {
  const rows = (scenario: string) => activities.filter((v) => v.scenario === scenario)
  const delta = (state: TransportActivity['state']) =>
    sum(
      rows(a.target).filter((v) => v.state === state),
      'kgCO2e',
    ) -
    sum(
      rows(a.baseline).filter((v) => v.state === state),
      'kgCO2e',
    )
  expect(a.loadedDeltaKg).toBeCloseTo(delta('loaded'), 8)
  expect(a.emptyDeltaKg).toBeCloseTo(delta('empty'), 8)
  expect(a.waitDeltaKg).toBeCloseTo(delta('wait'), 8)
  expect(a.totalDeltaKg).toBeCloseTo(a.loadedDeltaKg + a.emptyDeltaKg + a.waitDeltaKg, 8)
  expect(a.detourIncludedKg).toBeCloseTo(
    sum(
      rows(a.target).filter((v) => v.isDetour),
      'kgCO2e',
    ),
    8,
  )
  expect([a.routeDeltaKg, a.shiftDeltaKg, a.energyDeltaKg]).toEqual([null, null, null])
})
