import { expect, it } from 'vitest'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { demoMeta } from '../../src/lowCarbon/providers/batch'
import { adaptRoad, roadInput } from '../../src/lowCarbon/providers/road'

function fixture() {
  const fleet = createDemo()
  const meta = demoMeta(fleet)
  const input = roadInput(fleet, meta)
  return { input, fleet, read: () => adaptRoad(input, fleet, meta) }
}

it('reconciles all 14 driving activities, keeping detour inside empty travel and waits off roads', () => {
  const { read, fleet } = fixture()
  const { rows, issues } = read()
  expect(issues).toEqual([])
  expect(rows).toHaveLength(14)
  expect(rows.flatMap((r) => r.activityIds).sort()).toEqual(
    fleet.activities
      .filter((a) => a.state !== 'wait')
      .map((a) => a.id)
      .sort(),
  )
  expect(rows.find((r) => r.id === 'COOP-BC')).toMatchObject({
    osmWayId: null,
    network: 'mock-road-1',
    roadId: 'BC',
    loadedM: 0,
    emptyM: 3000,
    detourM: 3000,
    vehicleCount: 1,
    loadedVehicles: 0,
    emptyVehicles: 1,
    passes: 1,
    energyUsage: { dieselL: 0.6, electricKWh: 0 },
    kgCO2e: 1.8,
    kgPerKm: 0.6,
  })
  const base = rows.filter((r) => r.scenario === 'BASE')
  expect(base.reduce((s, r) => s + (r.kgCO2e ?? NaN), 0)).toBeCloseTo(29.55)
})

it('rejects mixed identities and never joins on a bare road ID', () => {
  for (const change of [
    { network_version: 'old' },
    { batch_id: 'other' },
    { data_source: 'observed' },
    { data_quality: 'invalid' },
    { road_segment_id: 'BA' },
    { osm_way_id: 'sid42' },
    { scenario_id: 'COOP' },
    { vehicle_ids: ['V02'] },
    { time_window: { start_s: 29500, end_s: 36000 } },
  ]) {
    const { input, read } = fixture()
    Object.assign(input[0], change)
    expect(read).toThrow('道路碳流')
  }
})

it('rejects duplicate windows, double counting, waits and inconsistent units or metrics', () => {
  const { input, read } = fixture()
  input.push({ ...input[0], aggregate_id: 'dupe' })
  expect(read).toThrow('重叠')
  for (const change of [
    { activity_ids: ['BASE-V02-2'] },
    { activity_ids: ['BASE-V01-1', 'BASE-V01-1'] },
    { vehicle_count: 2 },
    { loaded_vehicle_count: 0 },
    { pass_count: 10 },
    { additional_distance_m: 5 },
    { loaded_distance_m: 8 },
    { energy_consumption: { MJ: 12 } },
    { energy_consumption: { L: 1, kWh: 0 } },
    { co2e_kg: 12 },
    { intensity_unit: 'kgCO2e/m' },
    { emission_intensity: 30 },
  ]) {
    const data = fixture()
    Object.assign(data.input[0], change)
    expect(data.read).toThrow('道路碳流')
  }
})

it('treats missing energy, emissions or activities as incomplete evidence', () => {
  const { fleet, input, read } = fixture()
  input[0].energy_consumption.L = null
  fleet.activities[0].kgCO2e = null
  const part = read()
  expect(part.issues.length).toBeGreaterThan(0)
  expect(part.rows[0]).toMatchObject({ kgCO2e: null, kgPerKm: null, energyUsage: { dieselL: null } })
  fleet.activities = []
  expect(read().roads).toEqual([])
  expect(read().issues.join('')).toContain('缺少运输活动')
})
