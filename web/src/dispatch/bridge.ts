// 余俊 eedaa5b used yes/no in the view. Keep input records intact, including rejection reasons.
import type { FleetData, Matching, MatchResult, RouteResult } from '../lowCarbon/contracts'
import type { MatchingRow } from '../lowCarbon/providers/matching'
import type { Snapshot } from '../lowCarbon/providers'
import type { Activity, Road } from '../map/carbonFlow/overlay'
import { returnCase } from '../lowCarbon/returnCase'
import { externalStatus } from '../lowCarbon/trial/matcher'

type Match = Pick<MatchResult, 'id' | 'vehicleId' | 'orderId' | 'before' | 'after' | 'reason' | 'replaces'> &
  Partial<
    Pick<MatchingRow, 'access' | 'validation_status' | 'executable' | 'source_type' | 'simulationEligible'>
  > & { status: string }
type Route = Pick<RouteResult, 'id' | 'vehicleId' | 'stops' | 'activities' | 'meters'> & { scenario: string }
export type Tables = {
  Vehicle: FleetData['vehicles']
  Order: FleetData['orders']
  MatchResult: Match[]
  RouteResult: Route[]
  TransportActivity: Activity[]
  RoadCarbonAggregate: Road[]
}
export function matchStatus(input: string): Matching {
  switch (input) {
    case 'yes':
    case 'matchable':
      return 'matchable'
    case 'no':
    case 'rejected':
      return 'rejected'
    case 'conditional':
      return 'conditional'
    default:
      return 'unknown'
  }
}
export function preview(t: Tables, v: string, o: string) {
  const matches = t.MatchResult.filter((x) => x.vehicleId === v && x.orderId === o)
  const m = matches.length === 1 ? matches[0] : undefined
  const base = t.RouteResult.find((x) => x.vehicleId === v && x.scenario === 'BASE')
  // Keep the archived synthetic preview only. A bare legacy yes has no review evidence.
  const archived =
    m?.source_type === 'synthetic' &&
    m.simulationEligible === true &&
    m.access === 'unverified' &&
    m.validation_status === 'unverified' &&
    m.executable === false
  const status =
    m?.status === 'yes' && !archived
      ? externalStatus(m.status, m.access ?? 'unknown', m.validation_status ?? 'unknown', [])
      : matchStatus(m?.status ?? '')
  // Older route-only diagrams can display stop names without an acceptance verdict.
  // Missing both checks never authorizes a match, even if the preview contains an after route.
  const diagramOnly =
    m?.status === 'yes' &&
    m.access === undefined &&
    m.validation_status === undefined &&
    m.source_type === undefined &&
    m.executable === undefined
  const candidate =
    m &&
    (status === 'matchable' || diagramOnly) &&
    base &&
    m.before === base.id &&
    m.access !== 'prohibited' &&
    m.access !== 'unknown' &&
    m.access !== 'conditional' &&
    m.validation_status !== 'failed'
      ? t.RouteResult.find((x) => x.id === m.after && x.vehicleId === v && x.scenario === 'COOP')
      : undefined
  // Even a complete legacy candidate is only a preview. This module has no dispatch action.
  return { base, candidate, m, status, diagramOnly, executable: false as const }
}

export function trial(s: Snapshot, vehicle: string, order: string) {
  if (!s.data || s.meta?.source_type !== 'synthetic') return null
  const { routes, vehicles, orders, activities, roads } = s.data
  const matches = s.reports.matching.value?.rows ?? []
  const { status, candidate, base } = preview(
    {
      Vehicle: vehicles,
      Order: orders,
      MatchResult: matches,
      RouteResult: routes,
      TransportActivity: activities,
      RoadCarbonAggregate: roads,
    },
    vehicle,
    order,
  )
  const row = matches.find((m) => m.vehicleId === vehicle && m.orderId === order)
  const evidence = candidate && returnCase(s, vehicle, order)
  const allowed = !!(
    status === 'matchable' &&
    evidence?.ok &&
    row?.simulationEligible &&
    (row.access === 'unverified' || row.access === 'verified') &&
    row.validation_status !== 'failed'
  )
  const route = routes.find((r) => r.id === base?.id)
  const adjusted = allowed && evidence?.ok ? evidence.after.route : undefined
  return { status, row, original: route, adjusted, executable: false as const }
}

export function trialMessage(status: Matching, row?: MatchingRow, hasRoute = false) {
  if (!row) return '未找到这辆车与订单的匹配记录，暂不能试算。请选择有匹配记录的车辆和订单。'
  if (row.validation_status === 'failed') return '路线核验未通过，无法模拟插单。请检查行驶路线和限行条件。'
  if (row.access === 'prohibited') return '当前路线经过货车禁行道路，不能承接。请更换路线后重新核验。'
  if (status === 'rejected') return row.reason + '，不能承接。请改选符合条件的车辆或订单。'
  if (status === 'conditional' || row.access === 'conditional')
    return row.reason + '，附加条件尚未满足，暂不能承接。请核实取送时段和通行条件。'
  if (row.access === 'unknown' || status === 'unknown')
    return row.reason + '，暂时无法判断能否承接。请补充通行和匹配依据后重新核验。'
  if (!hasRoute) return '匹配结果与路线或车队核算依据未完整对应，暂时不能插单。请核对本批次的订单和行程。'
  return (
    (row.access === 'verified' ? '' : '道路通行条件尚未核实。') +
    (row.validation_status === 'verified' ? '' : '路线尚未通过独立核验。') +
    '仅支持模拟试算，不会实际派车。请在运输前复核路线和货车准入条件。'
  )
}
