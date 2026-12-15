import { expect, it } from 'vitest'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { demoMeta } from '../../src/lowCarbon/providers/batch'
import { adaptMatching, matchingInput } from '../../src/lowCarbon/providers/matching'

function sample() {
  const data = createDemo()
  const meta = demoMeta(data)
  const input = matchingInput(data, meta)
  const read = (payload: unknown = input) => adaptMatching(payload, data, meta)
  return { data, meta, input, read }
}

it('projects the single return order, not the outbound job or ten independent substitutions', () => {
  const { input, data, read } = sample()
  expect(input.map((r) => r.order_id)).toEqual(['O01'])
  expect(input[0]).toMatchObject({
    match_id: 'M01',
    vehicle_id: 'V01',
    reason_codes: ['FIT'],
    additional_distance_m: 3000,
    additional_duration_s: 600,
    data_source: 'synthetic',
  })
  data.scenarios = []
  data.activities = []
  data.carbon = []
  const result = read()
  expect(result).toMatchObject({
    issues: [],
    extraM: 3000,
    extraDriveS: 600,
    counts: { matchable: 1, conditional: 0, rejected: 0, unknown: 0 },
    rows: [
      { executable: false, validation_status: 'unverified', simulationEligible: true, access: 'unverified' },
    ],
  })
  expect(result.matches).toEqual([data.matches[0]])
  expect(result.rows[0].reason).toContain('返程')
  expect(data.matches).toHaveLength(11)
})

it('checks batch, demand, record identity, referenced vehicle and route provenance', () => {
  const {
    data,
    input: [row],
    read,
  } = sample()
  for (const patch of [
    { order_id: 'O03' },
    { batch_id: 'elsewhere' },
    { data_source: 'observed' },
    { vehicle_id: 'V04' },
    { route_result: { ...row.route_result, network_version: 'v9' } },
    { additional_duration_s: 840 },
    { additional_distance_m: 999 },
    { match_status: 'yes' },
    { pickup_time: '2026-12-14T08:31:00' },
    { delivery_time: '2026-12-14T08:30:00+08:00' },
  ])
    expect(() => read([{ ...row, ...patch }])).toThrow()
  expect(() => read([row, { ...row, match_id: 'second' }])).toThrow('重复')
  expect(() => read([row, { ...row, order_id: 'O02' }])).toThrow('重复')
  data.routes[0].source_type = 'estimated'
  expect(() => read()).toThrow('来源')
  data.orders[0].volumeM3 = 100
  expect(() => read()).toThrow('批次')
})

it('separates unknown, conditional and prohibited permission from simulation eligibility', () => {
  const {
    input: [row],
    read,
    data,
  } = sample()
  for (const [permission, expected] of [
    ['unknown', 'unknown'],
    ['conditional', 'conditional'],
    ['prohibited', 'rejected'],
  ] as const) {
    const result = read([{ ...row, permission_status: permission, simulation_eligible: true }])
    expect(result.rows[0]).toMatchObject({ status: expected, simulationEligible: false, executable: false })
    expect(result.counts[expected]).toBe(1)
    expect(result.extraM).toBeNull()
  }
  data.routes.find((r) => r.scenario === 'COOP')!.access = 'unknown'
  expect(read().rows[0].status).toBe('unknown')
})

it('never elevates a claimed audit, and does not count blocked results', () => {
  const {
    input: [row],
    read,
  } = sample()
  expect(
    read([
      { ...row, validation_status: 'verified', route_result: { ...row.route_result, review_id: 'fake' } },
    ]).rows[0],
  ).toMatchObject({ validation_status: 'unverified', executable: false })
  expect(read([{ ...row, validation_status: 'failed' }]).counts.rejected).toBe(1)
  for (const status of ['unknown', 'conditional', 'rejected'] as const) {
    const result = read([{ ...row, match_status: status }])
    expect(result.counts[status]).toBe(1)
    expect(result.extraDriveS).toBeNull()
  }
})

it('keeps a missing measurement, missing review or empty feed distinct from zero', () => {
  const {
    input: [row],
    read,
  } = sample()
  expect(read([])).toMatchObject({ rows: [], matches: [], extraM: null, extraDriveS: null })
  expect(read([{ ...row, additional_distance_m: null }])).toMatchObject({
    matches: [],
    rows: [{ status: 'unknown', extraM: null }],
    extraM: null,
    extraDriveS: null,
  })
  expect(read([{ ...row, route_result: null }]).rows[0]).toMatchObject({
    status: 'unknown',
    executable: false,
  })
  expect(read([{ ...row, pickup_time: '2026-12-14T08:31:00+08:00' }]).rows[0].arrivalC).toBe(30660)
  expect(read([{ ...row, wait_s: null }]).rows[0].arrivalC).toBeNull()
})
