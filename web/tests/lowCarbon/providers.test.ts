import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Analysis } from '../../src/features/low-carbon-analysis/Analysis'
import {
  initialView,
  review,
  decision,
  noOptions,
  restoreView,
} from '../../src/features/low-carbon-analysis/view'
import {
  assemble,
  demoPackets,
  FleetProvider,
  modules,
  moduleReaders,
  readPackets,
  type Snapshot,
} from '../../src/lowCarbon/providers'
import { demandKey, validateBatch } from '../../src/lowCarbon/providers/batch'

const html = (s: Snapshot) => renderToStaticMarkup(createElement(Analysis, { data: s.data!, snapshot: s }))
function show(s: Snapshot, carbon = '25') {
  const f = s.data!
  return review(f, { ...initialView(f), carbon }, s)
}

describe('end-to-end batch evidence', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('reads five validated mock packets with no duplicate detour or idle assignment', async () => {
    const sample = demoPackets()
    const s = assemble(await readPackets(Object.fromEntries(modules.map((k) => [k, () => sample[k]]))))
    expect(modules.map((k) => s.reports[k].status)).toEqual(modules.map(() => 'mock'))
    expect(s.assessment('COOP')).toEqual({ comparable: true, reasons: [] })
    expect(s.data?.activities).toHaveLength(16)
    expect(s.data?.roads).toHaveLength(14)
    expect(s.reports.matching.value).toMatchObject({ extraM: 3000, extraDriveS: 600 })
    expect(s.reports.matching.value?.rows[0].executable).toBe(false)
    expect(s.reports.carbon.value?.evidence.COOP).toContain('TransportActivity.COOP-V01-3')
    const page = html(s)
    for (const word of [
      '同批可比',
      '36.6%',
      '10.83',
      '空驶少用 3.60 L',
      '等待少用 0.01 L',

      'DEMO-D',
      '18.75',
      'O01',
    ])
      expect(page).toContain(word)
  })
  it.each(['matching', 'carbon', 'road', 'scenario'] as const)(
    'handles missing %s without borrowing values',
    (k) => {
      const s = assemble({ ...demoPackets(), [k]: undefined })
      expect(s.reports[k].status).toBe('pending')
      expect(s.assessment('COOP').comparable).toBe(k === 'road')
      const text = html(s)
      expect(text).not.toMatch(/NaN|undefined|Infinity/)
      if (k !== 'road') expect(text).not.toMatch(/36\.6%|少排放|空驶少用/)
      if (k === 'carbon') expect(s.data?.activities).toEqual([])
      if (k === 'matching') expect(s.data?.matches).toEqual([])
      if (k === 'road') expect(s.data?.roads).toEqual([])
    },
  )
  it('separates a rejected request from invalid HTTP 200, 404 and explicit Mock recovery', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        if (path.endsWith('/matching')) throw Error('offline')
        if (path.endsWith('/carbon')) return new Response('', { status: 404 })
        if (path.endsWith('/scenario'))
          return new Response('{', { headers: { 'Content-Type': 'application/json' } })
        if (path.endsWith('/fleet')) return Response.json({ success: true })
        return new Response('<html>ok</html>')
      }),
    )
    const s = assemble(await readPackets(moduleReaders('A', new AbortController().signal)))
    expect(modules.map((k) => s.reports[k].status)).toEqual([
      'invalid',
      'pending',
      'pending',
      'invalid',
      'invalid',
    ])
    expect(s.data).toBeNull()
    expect(assemble(demoPackets()).reports.fleet.status).toBe('mock')
  })
  it('does not accept the wrong response to a live batch request', () => {
    const s = assemble(demoPackets(), Date.now(), 'OTHER')
    expect(s.data).toBeNull()
    expect(s.reports.fleet.status).toBe('invalid')
  })
  it('only calls a complete validated non-synthetic provider connected', () => {
    // Local test double exercising the estimated branch. No business service is involved.
    const { fleet } = demoPackets()
    const f = fleet.payload
    fleet.meta.source_type = 'estimated'
    for (const record of [f.context, ...f.orders, ...f.vehicles, ...f.routes])
      Object.assign(record, { source_type: 'estimated', quality: 'estimated' })
    const read = () => FleetProvider.parse(fleet, null, null, Date.now())
    expect(read().status).toBe('connected')
    f.orders[0].source_type = 'synthetic'
    expect(read().status).toBe('invalid')
  })
  it.each([
    ['batch_id', 'other', '批次编号'],
    ['order_set_id', 'other', '订单集合'],
    ['order_ids', ['O01'], '订单集合'],
    ['vehicle_set_id', 'other', '车辆集合'],
    ['vehicle_ids', ['V01'], '车辆集合'],
    ['route_version', 'old', '路线版本'],
    ['network_version', 'old', '路网版本'],
    ['policy_version', 'old', '政策版本'],
    ['demand_key', 'other', '运输需求'],
    ['boundary_id', 'other', '核算边界'],
    ['factor_version', '', '因子版本'],
    ['carbon_method_version', 'other', '核算方法'],
    ['units', { distance: 'km' }, '单位'],
    ['source_type', 'observed', '数据来源'],
    ['calculation_timestamp', '2026-12-01T12:00:00', '时区'],
    ['calculation_timestamp', '2026-02-30T00:00:00Z', '时区'],
    ['valid_until', 'not-a-time', '有效期'],
  ] as const)('isolates a mismatched %s in the road response and keeps raw values', (field, value, why) => {
    const packet = demoPackets()
    Object.assign(packet.road!.meta, { [field]: value })
    const s = assemble(packet)
    expect(s.reports.road.status).toBe('invalid')
    expect(s.assessment('COOP').reasons.join()).toContain(why)
    expect(s.raw.road).toBe(packet.road)
    expect(show(s).feasible).toEqual([])
    expect(html(s)).not.toMatch(/少排放|36\.6%|空驶排放减少|NaN/)
    expect(show(s).current?.carbon.kgCO2e).toBe(18.75)
  })
  it('uses set equality, rejects duplicate members, checks expiration at the exact boundary', () => {
    const m = demoPackets().fleet.meta
    const now = Date.parse(m.calculation_timestamp)
    expect(validateBatch(m, { ...m, order_ids: [...m.order_ids].reverse() }, now).comparable).toBe(true)
    expect(validateBatch(m, { ...m, order_ids: ['O01', 'O01'] }, now).checks.orders).toBe(false)
    expect(validateBatch(m, m, now - 1).checks.time).toBe(false)
    expect(validateBatch(m, m, Date.parse(m.valid_until)).stale).toBe(true)
  })
  it('expires a cached snapshot on recheck and never treats a legacy version as connected', () => {
    const d = demoPackets()
    const end = Date.parse(d.fleet.meta.valid_until)
    expect(assemble(d, end - 1).expires).toBe(end)
    const expired = assemble(d, end)
    expect(modules.every((k) => expired.reports[k].status === 'stale')).toBe(true)
    expect(expired.data).toBeNull()
    Object.assign(d.carbon!.meta, { contract_version: 'WF-TEAM-1.0' })
    expect(assemble(d).reports.carbon.status).toBe('stale')
  })
  it.each(['volumeM3', 'weightKg', 'latestPickup', 'dropServiceS'] as const)(
    'recomputes demand when %s changes under identical order IDs',
    (key) => {
      const d = demoPackets()
      d.fleet.payload.orders[0][key]++
      expect(demandKey(d.fleet.payload)).not.toBe(d.fleet.meta.demand_key)
      expect(assemble(d).reports.fleet.status).toBe('invalid')
    },
  )
  it('rejects impossible order timestamps instead of crashing the trace view', () => {
    const d = demoPackets()
    d.fleet.payload.orders[0].latestPickup = 1e30
    d.fleet.meta.demand_key = demandKey(d.fleet.payload)
    expect(assemble(d).data).toBeNull()
  })
  it.each([
    { permission_status: 'unknown' },
    { match_status: 'unknown' },
    { delivery_time: '2026-12-14T08:44:00+08:00' },
  ])('requires a consistent transfer record %j', (patch) => {
    const d = demoPackets()
    Object.assign(d.matching.payload[0], patch)
    const s = assemble(d)
    expect(s.assessment('COOP').comparable).toBe(false)
    expect(show(s).selected?.feasible).toBe(false)
    expect(s.assessment('POLICY').comparable).toBe(true)
    expect(html(s)).not.toContain('36.6%')
  })
  it.each(['invalid', 'unknown'])('blocks %s matching quality', (quality) => {
    const d = demoPackets()
    Object.assign(d.matching.payload[0], { data_quality: quality })
    const s = assemble(d)
    expect(s.assessment('COOP').comparable).toBe(false)
    expect(s.reports.matching.status).toBe(quality === 'invalid' ? 'invalid' : 'partial')
  })
  it('cannot claim on-time deliveries after the delivery window', () => {
    const d = demoPackets()
    d.fleet.payload.orders[0].latestDelivery = 31500
    for (const k of modules) d[k]!.meta.demand_key = demandKey(d.fleet.payload)
    const s = assemble(d)
    expect(s.reasons('POLICY').join()).toContain('准时交付')
    expect(s.assessment('COOP').comparable).toBe(true)
  })
  it('cannot bypass transfer validation by omitting the saved task', () => {
    const d = demoPackets()
    d.scenario!.payload.scenarios.find((x) => x.id === 'COOP')!.savedTask = null
    expect(
      assemble({ ...d, matching: null })
        .reasons('COOP')
        .join(),
    ).toContain('返程承接')
  })
  it.each(['unknown', 'conditional', 'prohibited'] as const)(
    'rejects a %s baseline route in both the summary and ranking',
    (access) => {
      const d = demoPackets()
      d.fleet.payload.routes.find((x) => x.scenario === 'BASE')!.access = access
      const s = assemble(d)
      expect(s.assessment('COOP').comparable).toBe(false)
      expect(show(s).feasible).toHaveLength(0)
    },
  )
  it.each([
    { data_quality: 'invalid' },
    { emission_factor_id: null },
    { energy_unit: 'kWh' },
    { energy_consumption: null },
  ])('quarantines bad POLICY evidence without losing the COOP pair %j', (patch) => {
    const d = demoPackets()
    Object.assign(d.carbon!.payload.activities.find((a) => a.scenario_id === 'POLICY')!, patch)
    const s = assemble(d)
    expect(s.reports.carbon.status).toBe('partial')
    expect(s.reports.road.status).toBe('partial')
    expect(s.data?.roads).toHaveLength(9)
    expect(s.assessment('COOP').comparable).toBe(true)
    expect(s.assessment('POLICY').comparable).toBe(false)
    expect(show(s, '30').points.find((p) => p.candidate_id === 'P2')?.feasible).toBe(false)
  })
  it('blocks a missing used factor and a mismatched factor source', () => {
    for (const patch of [{ factor_value: null }, { source_type: 'observed' }]) {
      const d = demoPackets()
      Object.assign(d.carbon!.payload.factors[0], patch)
      const s = assemble(d)
      expect(s.reasons('COOP').join()).toContain('因子')
      expect(show(s).current).toBeNull()
      expect(html(s)).not.toContain('36.6%')
    }
  })
  it('does not promote unsupported intervention or detour claims', () => {
    const d = demoPackets()
    Object.assign(d.scenario!.payload.attributions[0], { detourIncludedKg: 999, shiftDeltaKg: 555 })
    const s = assemble(d)
    expect(s.data?.attributions[0]).toMatchObject({ detourIncludedKg: null, shiftDeltaKg: null })
    expect(s.reports.scenario.status).toBe('partial')
    expect(s.assessment('COOP').comparable).toBe(true)
    expect(html(s)).not.toContain('999.00 kg')
  })
  it('retains the access-only batch without reusing COOP carbon rows or fabricated zeros', () => {
    const s = assemble(demoPackets(undefined, true))
    expect(s.meta?.order_ids).toEqual(['O02', 'O09'])
    expect(s.reports.matching.value?.counts.unknown).toBe(1)
    expect(s.reports.matching.value?.extraM).toBeNull()
    expect(show(s).current).toBeNull()
    expect(html(s)).not.toMatch(/18\.75|10\.83|36\.6%|NaN/)
  })
})

describe('candidate quality before Pareto ranking', () => {
  it.each([
    'orderIds',
    'total_cost',
    'total_co2e',
    'completion_rate',
    'on_time_rate',
    'source_type',
    'access',
    'simulationEligible',
  ])('excludes missing %s without changing other points', (field) => {
    const d = demoPackets()
    Object.assign(d.scenario!.payload.candidates[3], { [field]: undefined })
    const r = show(assemble(d))
    expect(r.points[3]).toMatchObject({ feasible: false, dominated: null, proof_scope: 'unknown' })
    expect(r.frontier.map((p) => p.candidate_id)).toEqual(['P3'])
  })
  it('does not reward partial delivery after a completion threshold is relaxed', () => {
    const d = demoPackets()
    d.fleet.payload.context.limits.completion = 0.5
    expect(show(assemble(d)).points[5].feasible).toBe(false)
  })
  it('keeps a finite frontier, a pending road and an unlinked synthetic point distinct', () => {
    const s = assemble(demoPackets())
    const r = show(s)
    expect(r.points.map(decision)).toEqual([
      'infeasible',
      'infeasible',
      'front',
      'front',
      'dominated',
      'infeasible',
      'pending',
      'infeasible',
    ])
    expect(r.frontier.every((p) => p.proof_scope === 'candidate_set_only')).toBe(true)
    expect(r.points[3]).toMatchObject({ total_duration: null, total_distance: null, total_energy: null })
    expect(noOptions(show(s, '18'))).toContain('18.75')
    expect(show(s, '30').frontier.map((p) => p.candidate_id)).toEqual(['P1', 'P3', 'P4'])
  })
  it('restores controls and derives the active scenario from the linked candidate', () => {
    const s = assemble(demoPackets())
    const data = s.data!
    const v = restoreView(data, JSON.stringify({ active: 'COOP', pick: 'P2', carbon: '30', cost: '94' }))
    expect(v.active).toBe('POLICY')
    expect(review(data, v, s).current?.carbon.kgCO2e).toBe(29.73)
    for (const [active, kg] of [
      ['BASE', 29.58],
      ['POLICY', 29.73],
      ['COOP', 18.75],
    ] as const)
      expect(review(data, { ...v, pick: '', active }, s).current?.carbon.kgCO2e).toBe(kg)
  })
  it('keeps analysis when there are no candidates', () => {
    const d = demoPackets()
    d.scenario!.payload.candidates = []
    const s = assemble(d)
    expect(noOptions(show(s))).toContain('待接入')
    expect(html(s)).toContain('少排放')
    expect(html(s)).toContain('空驶少用')
  })
})
