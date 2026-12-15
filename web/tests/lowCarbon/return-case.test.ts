import { describe, expect, it } from 'vitest'
import { assemble, demoPackets, type Snapshot } from '../../src/lowCarbon/providers'
import { returnCase } from '../../src/lowCarbon/returnCase'
import { clock, initialView, review } from '../../src/features/low-carbon-analysis/view'
import { explain } from '../../src/lowCarbon/explain'
import { readScenario } from '../../src/lowCarbon/facade'

type Input = ReturnType<typeof demoPackets>
const project = (s: Snapshot) => returnCase(s, 'V01', 'O01')
function blocked(s: Snapshot) {
  expect(s.assessment('COOP').comparable).toBe(false)
  expect(project(s).ok).toBe(false)
  expect(s.reasons('COOP').length).toBeGreaterThan(0)
  if (s.data) {
    const r = review(s.data, initialView(s.data), s)
    expect(r.frontier.some((x) => x.candidate_id === 'P3')).toBe(false)
    if (r.current) expect(explain(s.data, r.current, r.blocked.length ? null : r.base).delta).toBeNull()
  }
}
describe('return order through fleet accounting', () => {
  it('ties every transport result to the documented batch and conserves the vehicle-to-fleet bridge', () => {
    const d = demoPackets()
    for (const packet of Object.values(d)) expect(packet?.meta).toEqual(d.fleet.meta)
    const s = assemble(d),
      c = project(s)
    if (!c.ok) throw Error(c.reasons.join())
    expect(c.row).toMatchObject({
      id: 'M01',
      orderId: 'O01',
      vehicleId: 'V01',
      access: 'unverified',
      validation_status: 'unverified',
      executable: false,
    })
    expect([c.before.route.id, c.after.route.id, c.saved.route.id]).toEqual([
      'BASE-V01',
      'COOP-V01',
      'BASE-V02',
    ])
    expect([c.pickup, c.delivery, c.extraM, c.extraDriveS]).toEqual([30660, 31380, 3000, 600])
    expect(c.after.rows.map((a) => a.end)).toEqual(['B', 'C', 'D', 'A'])
    expect(c.base.carbon).toMatchObject({ totalM: 45000, emptyM: 28000, dieselL: 9.86, kgCO2e: 29.58 })
    expect(c.coop.carbon).toMatchObject({ totalM: 27000, emptyM: 10000, dieselL: 6.25, kgCO2e: 18.75 })
    expect(c.added).toBeCloseTo(2.55)
    expect(c.saved.kg).toBeCloseTo(13.38)
    expect(c.added - c.saved.kg).toBeCloseTo(-10.83)
    expect(c.attr?.detourIncludedKg).toBeCloseTo(1.8)
    expect(c.narrative).toContain('空驶排放减少10.8')
    expect(c.evidence).toContain('AttributionResult.ATT01')
    expect(s.data?.activities.filter((a) => a.scenario === 'COOP').every((a) => a.vehicleId === 'V01')).toBe(
      true,
    )
    expect(readScenario(s.data!, 'POLICY')?.carbon.waitKg).toBe(0.18)
  })
  it('does not round off a partial minute at a delivery boundary', () => {
    expect(clock(31000)).toBe('08:36:40')
    expect(clock(30660)).toBe('08:31')
  })
  it('reads changed costs from the packet instead of a constant example', () => {
    const d = demoPackets()
    d.scenario!.payload.scenarios.find((x) => x.id === 'COOP')!.costCny = 92
    d.scenario!.payload.candidates.find((x) => x.scenario === 'COOP')!.total_cost = 92
    const c = project(assemble(d))
    expect(c.ok && c.narrative).toContain('成本增加1.4')
  })
  it('uses supplied accounting values when the complete factor ledger changes', () => {
    const d = demoPackets()
    const v = d.carbon!.payload
    v.factors[0].factor_value! *= 2
    for (const p of Object.values(d)) p!.meta.factor_version = 'test-factor-2'
    for (const a of [...v.factors, ...v.activities, ...v.carbon]) a.factor_version = 'test-factor-2'
    for (const a of v.activities) a.co2e_kg! *= 2
    for (const a of v.carbon) {
      a.co2e_kg! *= 2
      a.drive_co2e_kg! *= 2
      a.wait_co2e_kg! *= 2
    }
    for (const a of d.road!.payload) {
      a.co2e_kg! *= 2
      a.emission_intensity! *= 2
    }
    const p = d.scenario!.payload
    for (const a of p.scenarios) a.kgCO2e! *= 2
    for (const a of p.candidates) a.total_co2e! *= 2
    for (const a of p.attributions) {
      a.detourIncludedKg! *= 2
      a.totalDeltaKg *= 2
      a.waitDeltaKg *= 2
      a.emptyDeltaKg *= 2
      a.loadedDeltaKg *= 2
    }
    const c = project(assemble(d))
    if (!c.ok) throw Error(c.reasons.join())
    expect(c.headline).toContain('21.66')
    expect(c.added).toBeCloseTo(5.1)
  })
  it.each(['matching', 'carbon'] as const)('blocks missing %s', (k) =>
    blocked(assemble({ ...demoPackets(), [k]: null })),
  )
  it('keeps audited fleet totals when road mapping is unavailable', () => {
    const s = assemble({ ...demoPackets(), road: null })
    expect(s.reports.road.status).toBe('pending')
    expect(s.data?.roads).toEqual([])
    expect(project(s).ok).toBe(true)
  })
  it.each(['batch_id', 'order_set_id', 'network_version', 'source_type'] as const)(
    'blocks foreign %s',
    (k) => {
      const d = demoPackets()
      Object.assign(d.matching.meta, { [k]: k === 'source_type' ? 'estimated' : 'other' })
      blocked(assemble(d))
    },
  )
  it.each([
    { permission_status: 'unknown' },
    { validation_status: 'failed' },
    { additional_distance_m: 0 },
    { additional_duration_s: 840 },
    { reason_codes: ['EXCESS_KG'] },
    { wait_s: 60 },
    { vehicle_id: 'V03' },
    { order_id: 'O02' },
    { pickup_time: '2026-12-14T08:32:00+08:00' },
    { delivery_time: '2026-12-14T08:45:00+08:00' },
  ])('does not allow invalid match evidence %j', (patch) => {
    const d = demoPackets()
    Object.assign(d.matching.payload[0], patch)
    blocked(assemble(d))
  })
  it.each([
    ['V01', { freeKg: 1100 }],
    ['V01', { freeM3: 5 }],
    ['V02', { capacityM3: 5, freeM3: 5 }],
    ['V01', { availableAt: 30400 }],
  ] as const)('checks actual service and capacity on %s / %j', (id, patch) => {
    const d = demoPackets()
    Object.assign(d.fleet.payload.vehicles.find((v) => v.id === id)!, patch)
    blocked(assemble(d))
  })
  const invalid: [string, (p: Input) => void][] = [
    [
      'missing emission factor',
      (p) => {
        p.carbon!.payload.factors[0].factor_value = null
      },
    ],
    [
      'missing wait energy',
      (p) => {
        p.carbon!.payload.activities.find((a) => a.activity_type === 'wait')!.energy_consumption = null
      },
    ],
    [
      'detour counted twice',
      (p) => {
        p.carbon!.payload.carbon.find((c) => c.scenario_id === 'COOP')!.co2e_kg! += 1.8
      },
    ],
    [
      'incomplete order set',
      (p) => {
        Object.assign(p.scenario!.payload.scenarios.find((c) => c.id === 'COOP')!, {
          completedIds: ['O02'],
          onTimeIds: ['O02'],
          completion: 0.5,
        })
      },
    ],
    [
      'on-time rate fell',
      (p) => {
        Object.assign(p.scenario!.payload.scenarios.find((c) => c.id === 'COOP')!, {
          onTimeIds: ['O02'],
          punctuality: 0.5,
        })
      },
    ],
    [
      'swapping the old route',
      (p) => {
        p.matching.payload[0].route_result.before_route_id = 'BASE-V02'
      },
    ],
    [
      'silent task substitution',
      (p) => {
        p.matching.payload[0].route_result.replaced_route_id = null
      },
    ],
    [
      'bad factor boundary',
      (p) => {
        p.carbon!.payload.factors[0].boundary_id = 'TTW'
      },
    ],
    [
      'wrong fuel unit',
      (p) => {
        p.carbon!.payload.carbon[0].energy_unit.diesel = 'kWh'
      },
    ],
    [
      'concealing detour across otherwise consistent ledgers',
      (p) => {
        const a = p.carbon!.payload.activities.find((a) => a.detour_flag)!
        a.detour_flag = false
        a.detour_distance_m = 0
        p.carbon!.payload.carbon.find((c) => c.scenario_id === 'COOP')!.detour_distance_m = 0
        p.road!.payload.find((r) => r.aggregate_id === 'COOP-BC')!.additional_distance_m = 0
        p.scenario!.payload.attributions.find((t) => t.target === 'COOP')!.detourIncludedKg = 0
      },
    ],
  ]
  it.each(invalid)('quarantines %s', (_, mutate) => {
    const p = demoPackets()
    mutate(p)
    blocked(assemble(p))
  })
  it('does not pair a result to another order or another vehicle', () => {
    const s = assemble(demoPackets())
    expect(returnCase(s, 'V02', 'O01').ok).toBe(false)
    expect(returnCase(s, 'V01', 'O02').ok).toBe(false)
  })
})
