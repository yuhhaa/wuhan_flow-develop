import { type Scenario, type TransportActivity } from '../../lowCarbon/contracts'
import { close, measured, readScenario, sameSet } from '../../lowCarbon/facade'
import { validateBatch } from '../../lowCarbon/providers/batch'
import type { Snapshot } from '../../lowCarbon/providers'
import demo from '../../lowCarbon/fleet-demo.json'
import { buildFlow, type FlowLine } from './adapter'

export const corridors = demo.context
export const periods = {
  全天: [0, 86400],
  早高峰: [7 * 3600, 9 * 3600],
  平峰: [9 * 3600, 17 * 3600],
  晚高峰: [17 * 3600, 19 * 3600],
} as const
export type Period = readonly [number, number]
export const full = periods.全天
export function parseTime(text: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) return NaN
  const [h, m] = text.split(':').map(Number)
  return h * 3600 + m * 60
}
export function ramp(values: number[]) {
  const low = Math.min(...values),
    high = Math.max(...values)
  const colors = ['#559dff', '#26cbb9', '#f4d263', '#ff9950', '#ff6860']
  const stops = !values.length
    ? []
    : close(low, high)
      ? [low]
      : Array.from({ length: 5 }, (_, i) => low + ((high - low) * i) / 5)
  return {
    stops,
    colors: stops.length === 1 ? [colors[1]] : colors,
    paint: (v: number) =>
      stops.length === 1 ? colors[1] : colors[Math.max(0, stops.filter((t) => v >= t).length - 1)],
  }
}
export type Activity = TransportActivity & { kgCO2e: number }
export type RoadSlice = FlowLine & { items: Activity[]; from: string; to: string }
const distance = (items: Activity[], state: 'loaded' | 'empty') =>
  items.reduce((n, a) => n + (a.state === state ? a.meters : 0), 0)
export const mass = (items: Activity[]) => items.reduce((n, a) => n + a.kgCO2e, 0)
// Count a whole activity once, by its start in local seconds. Never prorate a factor or infer an emission from time.
export function summarizeRoad(line: FlowLine, items: Activity[]): RoadSlice {
  const vehicles = [...new Set(items.map((a) => a.vehicleId))]
  const kgCO2e = mass(items)
  const startS = Math.min(...items.map((a) => a.enterS)),
    endS = Math.max(...items.map((a) => a.leaveS))
  const count = (state: string) =>
    new Set(items.filter((a) => a.state === state).map((a) => a.vehicleId)).size
  const energy = (unit: string) => items.filter((a) => a.unit === unit).reduce((n, a) => n + a.usage!, 0)
  return {
    ...line,
    items,
    from: items[0].start,
    to: items[0].end,
    passes: items.length,
    vehicles,
    vehicleCount: vehicles.length,
    activityIds: items.map((a) => a.id),
    loadedM: distance(items, 'loaded'),
    emptyM: distance(items, 'empty'),
    detourM: items.reduce((n, a) => n + a.detourM, 0),
    loadedVehicles: count('loaded'),
    emptyVehicles: count('empty'),
    energyUsage: { dieselL: energy('L'), electricKWh: energy('kWh') },
    startS,
    endS,
    timeWindow: { startS, endS },
    kgCO2e,
    kgPerKm: (kgCO2e * 1000) / line.lengthM,
  }
}
export function sliceFlow(snapshot: Snapshot, scenario: Scenario, period: Period = full) {
  const [lo, hi] = period
  const stop = (notice: string) => ({
    notice,
    lines: [] as RoadSlice[],
    activities: [] as Activity[],
    total: null,
    drive: null,
    wait: null,
    scale: ramp([]),
    vehicles: [] as string[],
  })
  if (!(lo >= 0 && lo < hi && hi <= 86400))
    return stop('起止时间无效，已暂停绘制。请选择同日内较晚的结束时间。')
  const { data, meta, reports } = snapshot
  if (
    !data ||
    !meta ||
    meta.batch_id !== 'DEMO-COOP' ||
    meta.source_type !== 'synthetic' ||
    meta.network_version !== corridors.network ||
    !snapshot.assessment(scenario).comparable ||
    !reports.scenario.meta ||
    !validateBatch(meta, reports.scenario.meta).comparable
  )
    return stop('本批方案或核算依据不完整，无法比较。请核对订单、路网与批次版本。')
  const summary = readScenario(data, scenario)
  const flow = buildFlow(snapshot, scenario)
  const all = data.activities.filter((a) => a.scenario === scenario)
  const ids = all.map((a) => a.id)
  const invalid = () => stop('运输活动、道路或能耗依据不一致，已停止绘制。请核对路段编号、版本与活动明细。')
  if (
    !summary ||
    !flow.lines.length ||
    flow.issues.length ||
    !sameSet(
      ids,
      data.routes.filter((r) => r.scenario === scenario).flatMap((r) => r.activities),
    ) ||
    new Set(data.activities.map((a) => a.id)).size !== data.activities.length
  )
    return invalid()
  if (
    !all.every(
      (a): a is Activity =>
        a.source_type === 'synthetic' &&
        a.quality !== 'unknown' &&
        measured(a.kgCO2e) &&
        measured(a.usage) &&
        a.enterS < a.leaveS &&
        a.detourM >= 0 &&
        a.detourM <= a.meters &&
        a.isDetour === a.detourM > 0 &&
        data.factors.some(
          (f) =>
            f.id === a.factorId &&
            f.boundary === meta.boundary_id &&
            measured(f.value) &&
            f.source_type === 'synthetic',
        ) &&
        (a.state !== 'wait' || (a.start === a.end && a.roadId === null && a.meters === 0)),
    )
  )
    return invalid()
  const waits = all.filter((a) => a.state === 'wait'),
    drives = all.filter((a) => a.state !== 'wait')
  const c = summary.carbon
  if (
    !measured(c.kgCO2e) ||
    !measured(c.waitKg) ||
    !measured(c.driveKg) ||
    !close(mass(all), c.kgCO2e) ||
    !close(mass(waits), c.waitKg) ||
    !close(mass(drives), c.driveKg) ||
    !close(
      waits.reduce((n, a) => n + a.leaveS - a.enterS, 0),
      c.waitS,
    ) ||
    !sameSet(
      drives.map((a) => a.id),
      flow.lines.flatMap((l) => l.activityIds),
    )
  )
    return invalid()
  const visible = (a: Activity) => a.enterS >= lo && a.enterS < hi
  const activities = all.filter(visible)
  const lines: RoadSlice[] = []
  const used = new Set<string>()
  const lengths: Record<string, number> = corridors.directedMeters
  const coords: Record<string, number[]> = corridors.stops
  for (const line of flow.lines) {
    const items = drives.filter((a) => line.activityIds.includes(a.id))
    // The only supported geometry registry is this versioned, directed demo corridor.
    if (
      !items.length ||
      used.has(line.roadId) ||
      line.networkVersion !== corridors.network ||
      lengths[line.roadId] !== line.lengthM ||
      items.some(
        (a) =>
          a.start + a.end !== line.roadId ||
          [a.start, a.end].some((s, i) => !coords[s] || !coords[s].every((v, k) => line.points[i][k] === v)),
      )
    )
      return invalid()
    used.add(line.roadId)
    const subset = items.filter(visible)
    if (subset.length) lines.push(summarizeRoad(line, subset))
  }
  if (!activities.length) return stop('该时段没有活动记录，数据不足。请改选全天或覆盖本批行程的时段。')
  const scale = ramp(lines.map((l) => l.kgPerKm))
  for (const line of lines) {
    line.color = scale.paint(line.kgPerKm)
    line.width = 6
  }
  return {
    notice: lines.length ? '' : '该时段仅有站点活动，不绘制道路。请扩大时间范围。',
    lines,
    activities,
    total: mass(activities),
    drive: lines.length ? mass(drives.filter(visible)) : null,
    wait: mass(waits.filter(visible)),
    scale,
    vehicles: [...new Set(activities.map((a) => a.vehicleId))],
  }
}
export type Slice = ReturnType<typeof sliceFlow>
export function keepRoad(lines: RoadSlice[], id: string) {
  return lines.find((x) => x.roadId === id)
}
