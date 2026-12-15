import { type FleetData, type RouteResult, type TransportActivity } from './contracts'
import { readScenario, sameSet, close } from './facade'
import { explain, fixed, pct, usage } from './explain'
import type { Snapshot } from './providers'

// Read the upstream ledger, never infer emissions from distance, duration or factor assumptions.
function routeEvidence(fleet: FleetData, route: RouteResult) {
  const byId = new Map(fleet.activities.filter((a) => a.routeId === route.id).map((a) => [a.id, a]))
  const rows = route.activities.map((id) => byId.get(id))
  const complete = rows.filter((a): a is TransportActivity => a != null && a.kgCO2e !== null)
  if (!rows.length || rows.length !== complete.length || byId.size !== rows.length) return null
  return { route, rows: complete, kg: complete.reduce((s, a) => s + a.kgCO2e!, 0) }
}

export function returnCase(s: Snapshot, vehicleId: string, orderId: string) {
  const data = s.data
  const row = s.reports.matching.value?.rows.find((m) => m.vehicleId === vehicleId && m.orderId === orderId)
  const vehicle = data?.vehicles.find((v) => v.id === vehicleId)
  const order = data?.orders.find((o) => o.id === orderId)
  const fail = (reason: string) => ({
    ok: false as const,
    reasons: [...new Set([reason, ...s.reasons('COOP')])],
  })
  if (!data || !s.meta || !row || !vehicle || !order) return fail('缺少同批车辆、订单或匹配记录')
  if (row.status !== 'matchable') return fail(row.id + ' · ' + row.reason)
  if (!s.assessment('COOP').comparable) return fail('返程协同证据未通过，不能展示本单减排结论')
  const base = readScenario(data, 'BASE'),
    coop = readScenario(data, 'COOP')
  const route = (id: string | null) => data.routes.find((r) => r.id === id)
  const original = route(row.before),
    changed = route(row.after),
    independent = route(row.replaces)
  if (
    !base ||
    !coop ||
    !original ||
    !changed ||
    !independent ||
    !coop.scenario.completedIds.includes(orderId) ||
    !sameSet(base.scenario.routeIds, [original.id, independent.id]) ||
    !sameSet(coop.scenario.routeIds, [changed.id]) ||
    coop.scenario.savedTask !== independent.id ||
    row.arrivalC === null ||
    row.waitS === null ||
    row.arrivalD === null ||
    row.extraM === null ||
    row.extraDriveS === null
  )
    return fail('本演示需要两项独立任务与一条插单路线完整对应')
  const before = routeEvidence(data, original),
    after = routeEvidence(data, changed),
    saved = routeEvidence(data, independent)
  if (
    !before ||
    !after ||
    !saved ||
    !saved.rows.some((a) => a.orderId === orderId && a.state === 'loaded') ||
    !after.rows.some((a) => a.orderId === orderId && a.state === 'loaded') ||
    !close(before.kg + saved.kg, base.carbon.kgCO2e ?? NaN) ||
    !close(after.kg, coop.carbon.kgCO2e ?? NaN)
  )
    return fail('活动明细与订单或车队排放汇总不符')
  const facts = explain(data, coop, base)
  const added = after.kg - before.kg
  if (facts.delta === null || !close(added - saved.kg, facts.delta))
    return fail('两项独立任务与协同方案的排放无法对账')
  const money = coop.scenario.costCny,
    oldCost = base.scenario.costCny
  const unitCost =
    money != null && oldCost != null && facts.delta < 0 ? (money - oldCost) / -facts.delta : null
  const kg = facts.delta
  const headline =
    kg === 0 ? '车队排放不变' : '车队' + (kg < 0 ? '少排放 ' : '多排放 ') + fixed(Math.abs(kg)) + ' kg CO₂e'
  const narrative = [
    orderId + ' 由 ' + vehicleId + ' 返程承接，省去 ' + saved.route.id + '。' + headline + '。',
    '车队空驶从 ' +
      fixed(base.carbon.emptyM / 1000, 1) +
      ' km 变为 ' +
      fixed(coop.carbon.emptyM / 1000, 1) +
      ' km，能耗从 ' +
      usage(base.carbon) +
      ' 变为 ' +
      usage(coop.carbon) +
      '。',
    facts.text,
    '完成订单 ' +
      base.scenario.completedIds.length +
      ' → ' +
      coop.scenario.completedIds.length +
      '，准时率 ' +
      pct(base.scenario.punctuality) +
      ' → ' +
      pct(coop.scenario.punctuality) +
      '。',
  ].join('')
  return {
    ok: true as const,
    row,
    vehicle,
    order,
    base,
    coop,
    before,
    after,
    saved,
    added,
    headline,
    narrative,
    unitCost,
    pickup: row.arrivalC + row.waitS,
    delivery: row.arrivalD,
    extraM: row.extraM,
    extraDriveS: row.extraDriveS,
    attr: facts.attr,
    evidence: facts.evidencePath,
  }
}
export type ReturnCase = Extract<ReturnType<typeof returnCase>, { ok: true }>
