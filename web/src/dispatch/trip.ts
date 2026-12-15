import type { Scenario } from '../lowCarbon/contracts'
import type { Snapshot } from '../lowCarbon/providers'
import { record } from '../lowCarbon/providers/batch'
import { returnCase } from '../lowCarbon/returnCase'

// The city fleet and the return demonstration have separate identities and dates.
// Only navigation hints cross the router. Rejoin against the current built-in ledger.
export function returnTask(s: Snapshot) {
  if (s.expires <= Date.now() || s.meta?.batch_id !== 'DEMO-COOP' || s.meta.source_type !== 'synthetic')
    return
  const pairs = s.reports.matching.value?.rows.filter((x) => x.status === 'matchable')
  if (pairs?.length !== 1) return
  const c = returnCase(s, pairs[0].vehicleId, pairs[0].orderId)
  if (c.ok) return c
}

export function taskReference(s: Snapshot, scenario: Scenario, selectOrder = true) {
  const m = s.meta
  const c = returnTask(s)
  if (!m || !c || !s.data || !s.assessment(scenario).comparable) return
  const route = s.data.routes.find((x) => x.vehicleId === c.vehicle.id && x.scenario === scenario)
  if (!route || (!selectOrder && scenario !== 'BASE')) return
  const scope = JSON.stringify([
    m.batch_id,
    m.order_set_id,
    m.demand_key,
    m.vehicle_set_id,
    m.network_version,
    m.policy_version,
    m.route_version,
    m.carbon_method_version,
    m.factor_version,
    m.boundary_id,
    s.data.context.date,
  ])
  return {
    scope,
    vehicle: c.vehicle.id,
    order: selectOrder ? c.order.id : '',
    scenario,
    route: route.id,
    at: c.vehicle.availableAt,
  }
}

export function resolveTask(s: Snapshot, value: unknown) {
  if (!record(value) || !record(value.returnTask)) return
  const t = value.returnTask
  if (t.scenario !== 'BASE' && t.scenario !== 'POLICY' && t.scenario !== 'COOP') return
  const known = taskReference(s, t.scenario, t.order !== '')
  if (known && Object.entries(known).every(([k, v]) => t[k] === v)) return known
}

// Browser history entries keep only valid UI selections, never carbon totals or permissions.
type Visit = { vehicle: string; order: string; scenario: Scenario; park: boolean; corridor: boolean }
const visits = new Map<string, Visit>()
export function saveVisit(key: string, visit: Visit) {
  visits.delete(key)
  visits.set(key, visit)
  if (visits.size > 32) visits.delete(visits.keys().next().value!)
}
export function recallVisit(key: string) {
  return visits.get(key)
}

export function playbackStart(start: number, end: number, hint?: number) {
  return hint != null && Number.isInteger(hint) && hint >= start && hint <= end ? hint : start
}
