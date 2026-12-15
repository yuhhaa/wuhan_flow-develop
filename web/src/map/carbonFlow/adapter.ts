import { VERSION, type Scenario, type TransportActivity } from '../../lowCarbon/contracts'
import { close, sameSet } from '../../lowCarbon/facade'
import type { Snapshot } from '../../lowCarbon/providers'
import { validateBatch } from '../../lowCarbon/providers/batch'
import type { RoadRow } from '../../lowCarbon/providers/road'
import type { Coord } from '../../platform/engine'
import { localAnchor, segments, type Segment } from './geometry'

export type FlowLine = RoadRow & Segment
export interface Flow {
  lines: FlowLine[]
  legs: TransportActivity[]
  anchors: Record<string, Coord>
  issues: string[]
}

function unavailable(...issues: string[]): Flow {
  return { lines: [], legs: [], anchors: {}, issues }
}

// Only read the validated ledger. Missing geometry never falls back to the host
// road IDs or to the stops of another batch, even if the labels are identical.
export function buildFlow(snapshot: Snapshot, scenario: Scenario): Flow {
  const { data, meta, reports } = snapshot
  if (!data || !meta) return unavailable('运输批次待接入')
  const { context } = data
  if (meta.source_type !== 'synthetic' || context.source_type !== 'synthetic')
    return unavailable('缺少已复核的路网几何，不用站点连线替代实际道路')
  if (context.network !== meta.network_version || context.crs !== 'WGS84 longitude,latitude')
    return unavailable('批次路网或坐标系不一致')
  for (const report of [reports.fleet, reports.carbon, reports.road]) {
    if (!report.value || !report.meta || !['mock', 'partial'].includes(report.status))
      return unavailable(...report.issues, '缺少可用的批次、活动或道路证据')
    const check = validateBatch(meta, report.meta)
    if (!check.comparable) return unavailable(...check.issues)
  }
  const rows = reports.road.value!.rows.filter((row) => row.scenario === scenario)
  if (!rows.length) return unavailable('当前情景没有可展示的道路计量')
  const anchors: Record<string, Coord> = Object.create(null)
  for (const [stop, p] of Object.entries(context.stops)) {
    if (localAnchor(p)) anchors[stop] = [p[0], p[1]]
  }

  const routes = new Map(data.routes.filter((r) => r.scenario === scenario).map((r) => [r.id, r]))
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]))
  const driving = data.activities.filter((a) => a.scenario === scenario && a.state !== 'wait')
  const valid = driving.filter((a) => {
    const r = routes.get(a.routeId),
      v = vehicles.get(a.vehicleId)
    return (
      r &&
      v &&
      r.network === meta.network_version &&
      r.vehicleId === a.vehicleId &&
      r.activities.includes(a.id) &&
      meta.vehicle_ids.includes(a.vehicleId) &&
      [r, v, a].every(
        (x) => x.version === VERSION && x.source_type === 'synthetic' && x.quality !== 'unknown',
      )
    )
  })
  const byId = new Map(valid.map((a) => [a.id, a]))
  const lines = segments(rows, valid, anchors).filter((row) => {
    const legs = row.activityIds.map((id) => byId.get(id)!)
    const fleet = [...new Set(legs.map((a) => a.vehicleId))]
    return (
      row.network === meta.network_version &&
      row.version === VERSION &&
      row.osmWayId === null &&
      row.quality !== 'unknown' &&
      fleet.length === row.vehicleCount &&
      sameSet(fleet, row.vehicles) &&
      legs.every((a) => close(a.meters, row.lengthM))
    )
  })
  const shown = new Set(lines.flatMap((line) => line.activityIds))
  // A vehicle with a missing leg must not jump between disconnected segments.
  const incomplete = new Set(driving.filter((a) => !shown.has(a.id)).map((a) => a.vehicleId))
  const legs = valid
    .filter((a) => shown.has(a.id) && !incomplete.has(a.vehicleId))
    .sort((a, b) => a.enterS - b.enterS)
  const issues =
    rows.length === lines.length && !incomplete.size
      ? []
      : ['路段、活动或模拟站点证据不完整，已隐藏相关道路并停用对应车辆跟拍']
  return { lines, legs, anchors, issues }
}
