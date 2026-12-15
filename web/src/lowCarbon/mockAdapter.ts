import raw from './fleet-demo.json'
import { VERSION, type Access, type FleetData, type Provenance, type Matching } from './contracts'
import { times } from './facade'

// WF-TEAM-1.0 is a read-only source, never a dependency on a developer's local folder.
function choice<const T extends string>(v: string, values: readonly T[]): T {
  const result = values.find((x) => x === v)
  if (!result) throw new Error('不支持的样本字段 ' + v)
  return result
}
const scenario = (v: string) => choice(v, ['BASE', 'POLICY', 'COOP'])
const energy = (v: string) => choice(v, ['diesel', 'electric'])
const vehicleClass = (v: string) => choice(v, ['light', 'medium', 'heavy'])
const matched: Record<string, Matching> = {
  yes: 'matchable',
  no: 'rejected',
  conditional: 'conditional',
  unknown: 'unknown',
}
function meta(row: { source_type: string; quality?: string }): Provenance {
  return {
    source_type: choice(row.source_type, ['synthetic']),
    version: VERSION,
    quality: choice(row.quality ?? 'assumption', ['assumption', 'unknown']),
  }
}
export function mockAccess(v: string): Access {
  if (v === 'mock_ok') return { access: 'unverified', simulationEligible: true }
  return { access: v === 'denied' ? 'prohibited' : 'unknown', simulationEligible: false }
}
const methodVersion = 'demo-activity-v1'

export function createDemo(): FleetData {
  const t = structuredClone(raw)
  const ctx = t.context
  if (ctx.version !== 'WF-TEAM-1.0') throw new Error('公共样本版本不匹配')
  const { carbonKg, costCny, completion, punctuality } = ctx.limits
  const stops: FleetData['context']['stops'] = {}
  for (const [id, [x, y]] of Object.entries(ctx.stops)) {
    if (!(Math.abs(x) <= 180 && Math.abs(y) <= 90)) throw new Error('坐标越界')
    stops[id] = [x, y]
  }
  const routes: FleetData['routes'] = t.RouteResult.map(({ verifiedReal, ...r }) => {
    if (verifiedReal) throw new Error('模拟路线不得包含真实核验声明')
    return {
      ...r,
      ...meta(r),
      ...mockAccess(r.access),
      scenario: scenario(r.scenario),
      proof_scope: 'unknown',
    }
  })
  const scenarios = t.ScenarioResult.map((s) => ({ ...s, ...meta(s), id: scenario(s.id) }))
  const carbon = t.CarbonResult.map((c) => ({
    ...c,
    ...meta(c),
    scenario: scenario(c.scenario),
    methodVersion,
  }))
  return {
    context: {
      ...meta(ctx),
      stops,
      timezone: choice(ctx.timezone, ['Asia/Shanghai']),
      crs: choice(ctx.crs, ['WGS84 longitude,latitude']),
      orderSet: ctx.orderSet,
      date: ctx.date,
      network: ctx.network,
      corridor: ctx.corridor,
      limits: { carbonKg, costCny, completion, punctuality },
    },
    orders: t.Order.map((o) => ({
      ...o,
      ...meta(o),
      requiredClass: vehicleClass(o.requiredClass),
      requiredEnergy: energy(o.requiredEnergy),
    })),
    vehicles: t.Vehicle.map((v) => ({
      ...v,
      ...meta(v),
      vehicleClass: vehicleClass(v.vehicleClass),
      energy: energy(v.energy),
    })),
    routes,
    scenarios,
    carbon,
    matches: t.MatchResult.map((m) => ({
      ...m,
      ...meta(m),
      ...mockAccess(m.access),
      status: matched[m.status] ?? 'unknown',
    })),
    factors: t.Factor.map((f) => ({
      ...f,
      ...meta(f),
      energy: energy(f.energy),
      unit: choice(f.unit, ['kgCO2e/L', 'kgCO2e/kWh']),
    })),
    activities: t.TransportActivity.map((a) => ({
      ...a,
      ...meta(a),
      scenario: scenario(a.scenario),
      energy: energy(a.energy),
      unit: choice(a.unit, ['L', 'kWh']),
      rateUnit: choice(a.rateUnit, ['L/h', 'L/km', 'kWh/h', 'kWh/km']),
      state: choice(a.state, ['empty', 'loaded', 'wait']),
      durationS: a.leaveS - a.enterS,
      isDetour: a.detourM > 0,
      methodVersion,
    })),
    roads: t.RoadCarbonAggregate.map((r) => ({ ...r, ...meta(r), scenario: scenario(r.scenario) })),
    attributions: t.AttributionResult.map((a) => ({
      ...a,
      ...meta(a),
      baseline: scenario(a.baseline),
      target: scenario(a.target),
      routeDeltaKg: null,
      shiftDeltaKg: null,
      energyDeltaKg: null,
    })),
    // Never import precomputed budgetFeasible/frontier. Only three points have route evidence.
    candidates: t.ParetoCandidate.map((p) => {
      const s = scenarios.find((v) => v.id === p.scenario)
      const c = carbon.find((v) => v.id === s?.carbonId)
      return {
        ...meta(p),
        ...mockAccess(p.access),
        candidate_id: p.id,
        scenario: p.scenario === null ? null : scenario(p.scenario),
        orderIds: p.orderIds,
        total_cost: p.costCny,
        total_co2e: p.kgCO2e,
        completion_rate: p.completion,
        on_time_rate: p.punctuality,
        total_distance: c?.totalM ?? null,
        total_duration: s ? (times({ routes }, s)?.duration ?? null) : null,
        total_energy: c ? { dieselL: c.dieselL, electricKWh: c.electricKWh } : null,
      }
    }),
  }
}
