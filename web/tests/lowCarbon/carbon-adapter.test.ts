import { expect, it } from 'vitest'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { demoMeta } from '../../src/lowCarbon/providers/batch'
import { adaptCarbon, carbonInput } from '../../src/lowCarbon/providers/carbon'

function fixture() {
  const demo = createDemo(),
    meta = demoMeta(demo)
  const p = carbonInput(demo, meta)
  const base = {
    ...demo,
    orders: demo.orders.filter((o) => meta.order_ids.includes(o.id)),
    carbon: [],
    activities: [],
    factors: [],
  }
  const read = () => adaptCarbon(p, base, meta)
  return { demo, meta, p, base, read }
}

it('decodes the module alone and preserves the unused unknown factor and local evidence', () => {
  const { demo, p, read } = fixture()
  const input = structuredClone(p)
  const result = read()
  expect(p).toEqual(input)
  expect(result.issues).toEqual({})
  expect(result.carbon).toEqual(demo.carbon)
  expect(result.activities).toEqual(demo.activities)
  expect(result.factors).toEqual(demo.factors)
  expect(result.factors.find((f) => f.id === 'DEMO-E')).toMatchObject({
    value: null,
    quality: 'unknown',
  })
  expect(result.evidence.COOP).toContain('TransportActivity.COOP-V01-2')
  expect(result.evidence.COOP).not.toContain('Factor.DEMO-E')
  expect(result.carbon.find((c) => c.scenario === 'COOP')).toMatchObject({
    totalM: 27000,
    detourM: 3000,
    kgCO2e: 18.75,
  })
})

it('keeps an unknown wait unknown and never infers fuel or emissions from duration', () => {
  const { p, read } = fixture()
  const wait = p.activities.find((a) => a.activity_type === 'wait')!
  wait.energy_rate = null
  wait.energy_consumption = null
  wait.co2e_kg = null
  p.carbon[0].wait_co2e_kg = null
  p.carbon[0].co2e_kg = null
  const result = read()
  expect(Object.keys(result.issues)).toEqual(['BASE'])
  expect(result.issues.BASE?.join()).toContain('等待能耗依据缺失')
  expect(result.activities.find((a) => a.id === wait.activity_id)).toMatchObject({
    usage: null,
    kgCO2e: null,
  })
  expect(result.carbon[0]).toMatchObject({ waitKg: null, kgCO2e: null })
})

it.each([
  { vehicle_set_id: 'foreign' },
  { order_set_id: 'foreign' },
  { batch_id: 'foreign' },
  { factor_version: 'stale' },
  { boundary_id: 'tailpipe' },
  { calculation_method: 'other' },
  { calculation_timestamp: '2026-12-15T08:00:00' },
  { calculation_timestamp: '2020-01-01T00:00:00Z' },
  { data_quality: 'unknown' },
  { source_type: 'observed' },
  { energy_unit: { diesel: 'kWh', electric: 'L' } },
  { energy_consumption: { diesel: 6.25, electric: null } },
  { energy_consumption: null },
  { total_distance_m: 30000 },
  { drive_co2e_kg: 20.55, co2e_kg: 20.55 },
  { emission_factor_id: ['DEMO-E'] },
  { route_ids: ['BASE-V01'] },
  { evidence_refs: ['CarbonResult.C-BASE'] },
])('quarantines a bad COOP summary without invalidating BASE and POLICY (%j)', (patch) => {
  const { p, read } = fixture()
  Object.assign(p.carbon[2], patch)
  expect(Object.keys(read().issues)).toEqual(['COOP'])
})

it.each([
  { energy_unit: 'kWh' },
  { energy_rate: 0 },
  { rate_unit: 'L/h' },
  { energy_consumption: 0.3 },
  { detour_flag: false },
  { detour_distance_m: 3200 },
  { activity_type: 'wait' },
  { loaded_or_empty: 'loaded' },
  { route_id: 'BASE-V01' },
  { vehicle_id: 'V02' },
  { road_segment_id: null },
  { order_id: 'O01' },
  { duration_s: 500 },
  { enter_s: 30000 },
  { emission_factor_id: null },
  { co2e_kg: 0 },
  { co2e_kg: Infinity },
  { distance_m: -1 },
  { distance_m: '3000' },
  { activity_type: 'detour' },
  { data_quality: 'unknown' },
])('validates the detour as an existing empty segment (%j)', (patch) => {
  const { p, read } = fixture()
  Object.assign(p.activities.find((a) => a.detour_flag)!, patch)
  expect(Object.keys(read().issues)).toEqual(['COOP'])
})

it.each([
  { factor_value: null },
  { factor_value: -1 },
  { factor_value: 3.1 },
  { factor_version: 'old' },
  { factor_unit: 'kgCO2e/kWh' },
  { energy_type: 'electric' },
  { boundary_id: 'tailpipe' },
  { source: '' },
  { data_quality: 'unknown' },
])('marks every consumer of an unusable factor (%j)', (patch) => {
  const { p, read } = fixture()
  Object.assign(p.factors[0], patch)
  expect(Object.keys(read().issues)).toEqual(['BASE', 'POLICY', 'COOP'])
})

it('isolates missing and duplicate rows and refuses an unidentifiable payload', () => {
  const { p, read, base, meta } = fixture()
  p.carbon.splice(1, 1)
  expect(Object.keys(read().issues)).toEqual(['POLICY'])
  p.activities.push({ ...p.activities[0] })
  expect(read().issues.BASE?.join()).toContain('重复')
  expect(() => adaptCarbon(null, base, meta)).toThrow('核算记录')
  expect(() => adaptCarbon({ ...p, factors: {} }, base, meta)).toThrow('因子台账')
})

it('requires the same transportation demand even with unchanged order IDs', () => {
  const { base, read } = fixture()
  base.orders[0].weightKg++
  expect(Object.keys(read().issues)).toEqual(['BASE', 'POLICY', 'COOP'])
})
