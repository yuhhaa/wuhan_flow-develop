import type { FleetData, Scenario, CarbonResult, ScenarioResult } from './contracts'

export const labels: Record<Scenario, string> = {
  BASE: '基准运输',
  POLICY: '政策约束',
  COOP: '低碳协同优化',
}
export const scenarios: Scenario[] = ['BASE', 'POLICY', 'COOP']
export function sameSet(a: string[], b: string[]) {
  const ids = new Set(a)
  return (
    ids.size === a.length &&
    a.length === b.length &&
    new Set(b).size === b.length &&
    b.every((id) => ids.has(id))
  )
}
export const measured = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value >= 0
export const close = (a: number, b: number) => Math.abs(a - b) < 1e-6

// Only join complete route sets. A missing vehicle must not look like time saved.
export function times(data: Pick<FleetData, 'routes'>, scenario: ScenarioResult) {
  const rows = data.routes.filter((r) => r.scenario === scenario.id)
  if (
    !rows.length ||
    !sameSet(
      rows.map((r) => r.id),
      scenario.routeIds,
    ) ||
    rows.some((r) => r.arrivalS - r.departureS !== r.driveS + r.waitS + r.serviceS)
  )
    return null
  return {
    duration: rows.reduce((s, r) => s + r.arrivalS - r.departureS, 0),
    finish: Math.max(...rows.map((r) => r.arrivalS)),
    start: Math.min(...rows.map((r) => r.departureS)),
  }
}

export interface Summary {
  scenario: ScenarioResult
  carbon: CarbonResult
  time: ReturnType<typeof times>
  emptyRate: number | null
}

export function readScenario(data: FleetData, id: Scenario): Summary | null {
  const s = data.scenarios.find((row) => row.id === id)
  if (
    !s ||
    !data.context.orderSet.length ||
    !data.context.orderSet.every((id) => data.orders.some((o) => o.id === id)) ||
    !sameSet(s.orderIds, data.context.orderSet) ||
    !sameSet(
      s.completedIds,
      s.orderIds.filter((v) => s.completedIds.includes(v)),
    ) ||
    !sameSet(
      s.onTimeIds,
      s.completedIds.filter((v) => s.onTimeIds.includes(v)),
    ) ||
    !measured(s.completion) ||
    !close(s.completion, s.completedIds.length / s.orderIds.length) ||
    (s.completedIds.length
      ? !measured(s.punctuality) || !close(s.punctuality, s.onTimeIds.length / s.completedIds.length)
      : s.punctuality !== null)
  )
    return null
  const c = data.carbon.find((row) => row.id === s.carbonId && row.scenario === id)
  if (
    !c ||
    !sameSet(c.routeIds, s.routeIds) ||
    ![c.loadedM, c.emptyM, c.totalM, c.detourM, c.waitS].every(measured) ||
    !close(c.loadedM + c.emptyM, c.totalM) ||
    c.detourM > c.totalM
  )
    return null
  const known =
    s.quality !== 'unknown' &&
    c.quality !== 'unknown' &&
    c.factorIds.length > 0 &&
    c.factorIds.every((f) =>
      data.factors.some(
        (row) =>
          row.id === f && row.boundary === c.boundary && row.quality !== 'unknown' && measured(row.value),
      ),
    ) &&
    measured(s.kgCO2e) &&
    measured(c.kgCO2e) &&
    measured(c.driveKg) &&
    measured(c.waitKg) &&
    close(s.kgCO2e, c.kgCO2e) &&
    close(c.kgCO2e, c.driveKg + c.waitKg)
  return {
    scenario: s,
    carbon: known ? c : { ...c, kgCO2e: null },
    time: times(data, s),
    emptyRate: c.totalM > 0 ? c.emptyM / c.totalM : null,
  }
}
