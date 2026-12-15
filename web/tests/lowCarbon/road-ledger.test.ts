import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RoadLedger } from '../../src/features/low-carbon-analysis/RoadLedger'
import { initialView, review } from '../../src/features/low-carbon-analysis/view'
import type { Scenario } from '../../src/lowCarbon/contracts'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { assemble, demoPackets, type Snapshot } from '../../src/lowCarbon/providers'
import { demoMeta } from '../../src/lowCarbon/providers/batch'
import { adaptRoad, roadInput } from '../../src/lowCarbon/providers/road'

function render(snap: Snapshot, active: Scenario = 'COOP') {
  const data = snap.data!
  const r = review(data, { ...initialView(data), active }, snap)
  return renderToStaticMarkup(createElement(RoadLedger, { r }))
}

it.each([
  ['BASE', '29.55 kg CO₂e', '0.03 kg CO₂e', 5],
  ['POLICY', '29.55 kg CO₂e', '0.18 kg CO₂e', 5],
  ['COOP', '18.75 kg CO₂e', '无等待活动', 4],
] as const)(
  'separates %s driving from station emissions and isolates road activity IDs',
  (id, drive, wait, n) => {
    const html = render(assemble(demoPackets()), id)
    expect(html).toContain('aria-label="道路碳流"')
    expect(html).toContain('data-testid="road-total">' + drive)
    expect(html).toContain('data-testid="road-wait">' + wait)
    expect(html).toContain(n + ' / ' + n + ' 条')
    expect(html.match(/data-road-id=/g)).toHaveLength(n)
    expect(html).toContain('mock-road-1 / CD')
    expect(html).toContain('无 OSM 映射')
    if (id === 'COOP') {
      expect(html).toContain('COOP-V01-2')
      expect(html).toContain('0.60 kg CO₂e/km')
      expect(html).toContain('其中绕行 3000 m')
      expect(html).not.toContain('BASE-V02')
    } else {
      expect(html).toContain('站点 C')
      expect(html).not.toContain('COOP-V01')
    }
  },
)

it('withholds a partial road total while keeping independently verified waits and other scenarios', () => {
  const p = demoPackets()
  p.road!.payload = p.road!.payload.filter((a) => a.aggregate_id !== 'BASE-CD')
  const snap = assemble(p)
  const html = render(snap, 'BASE')
  expect(html).toContain('4 / 5 条')
  expect(html).toContain('data-testid="road-total">待核验')
  expect(html).toContain('data-testid="road-wait">0.03 kg CO₂e')
  expect(render(snap)).toContain('data-testid="road-total">18.75 kg CO₂e')
})

it('does not publish zero for a missing segment measurement, unknown quality or an absent module', () => {
  for (const change of [{ co2e_kg: null }, { data_quality: 'unknown' }]) {
    const p = demoPackets()
    Object.assign(p.road!.payload.find((a) => a.aggregate_id === 'COOP-BC')!, change)
    expect(render(assemble(p))).toContain('data-testid="road-total">待核验')
  }
  const html = render(assemble({ ...demoPackets(), road: null }))
  expect(html).toContain('道路汇总待接入')
  expect(html).not.toContain('0.00 kg')
})

it('counts two traversals by one vehicle and uses the 3 km physical segment once as intensity denominator', () => {
  // Isolated adapter fixture. A later, separately identified route traverses BC again.
  const d = createDemo()
  const original = d.activities.find((a) => a.id === 'COOP-V01-2')!
  const route = d.routes.find((a) => a.id === original.routeId)!
  const repeated = {
    ...original,
    id: 'BC-again',
    routeId: 'repeat',
    enterS: 34200,
    leaveS: 34560,
    detourM: 0,
    isDetour: false,
  }
  d.activities.push(repeated)
  d.routes.push({
    ...route,
    id: repeated.routeId,
    stops: ['B', 'C'],
    activities: [repeated.id],
    departureS: repeated.enterS,
    arrivalS: repeated.leaveS,
    driveS: 360,
    serviceS: 0,
    waitS: 0,
    meters: 3000,
  })
  const meta = demoMeta(d)
  const input = roadInput(d, meta)
  const bc = input.find((a) => a.aggregate_id === 'COOP-BC')!
  const once = structuredClone(bc)
  const row = () => adaptRoad(input, d, meta).rows.find((a) => a.id === bc.aggregate_id)
  Object.assign(bc, {
    pass_count: 2,
    activity_ids: [original.id, repeated.id],
    empty_distance_m: 6000,
    energy_consumption: { L: 1.2, kWh: 0 },
    co2e_kg: 3.6,
    emission_intensity: 1.2,
  })
  expect(row()).toMatchObject({
    passes: 2,
    vehicleCount: 1,
    emptyVehicles: 1,
    emptyM: 6000,
    detourM: 3000,
    lengthM: 3000,
    kgPerKm: 1.2,
  })
  bc.emission_intensity = 0.6
  expect(row).toThrow('单位长度排放')
  bc.emission_intensity = 1.2
  bc.vehicle_count = 2
  expect(row).toThrow('车辆')
  Object.assign(bc, once, { time_window: { start_s: 28800, end_s: 32400 } })
  const later = {
    ...once,
    aggregate_id: 'COOP-BC-again',
    time_window: { start_s: 32400, end_s: 36000 },
    activity_ids: [repeated.id],
    additional_distance_m: 0,
  }
  input.push(later)
  expect(adaptRoad(input, d, meta).rows.filter((a) => a.roadId === 'BC')).toHaveLength(2)
  later.time_window.start_s = 32399
  expect(row).toThrow('重叠')
})
