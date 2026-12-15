import {
  VERSION,
  type EnergyTotals,
  type FleetData,
  type RoadCarbonAggregate,
  type TransportActivity,
} from '../contracts'
import { close, measured, sameSet, scenarios } from '../facade'
import { ids, record, text, type BatchMeta } from './batch'

export interface RoadRow extends RoadCarbonAggregate {
  osmWayId: string | null
  vehicleCount: number
  loadedM: number
  emptyM: number
  energyUsage: EnergyTotals
}

function totals(items: TransportActivity[]) {
  const distance = (state: 'loaded' | 'empty') =>
    items.reduce((sum, a) => sum + (a.state === state ? a.meters : 0), 0)
  // A complete list with no activity of a fuel type contributes zero for that fuel.
  // An activity with unreported consumption or emissions must remain unknown.
  const sum = (values: (number | null)[]) =>
    values.every(measured) ? values.reduce((acc, x) => acc + x, 0) : null
  const usage = (unit: TransportActivity['unit']) =>
    sum(items.filter((a) => a.unit === unit).map((a) => a.usage))
  return {
    loaded: distance('loaded'),
    empty: distance('empty'),
    extra: items.reduce((n, a) => n + a.detourM, 0),
    liters: usage('L'),
    kWh: usage('kWh'),
    emissions: sum(items.map((a) => a.kgCO2e)),
  }
}

// Encode the existing public fixture only. The synthetic graph has no OSM identifiers.
export function roadInput(data: FleetData, meta: BatchMeta) {
  const activities = new Map(data.activities.map((a) => [a.id, a]))
  return data.roads.map((r) => {
    const items = r.activityIds.map((id) => activities.get(id))
    const t = items.length && items.every((a) => a !== undefined) ? totals(items) : null
    return {
      batch_id: meta.batch_id,
      aggregate_id: r.id,
      scenario_id: r.scenario,
      road_segment_id: r.roadId,
      osm_way_id: null as string | null,
      network_version: r.network,
      time_window: { start_s: r.startS, end_s: r.endS },
      pass_count: r.passes,
      vehicle_count: r.vehicles.length,
      loaded_vehicle_count: r.loadedVehicles,
      empty_vehicle_count: r.emptyVehicles,
      vehicle_ids: [...r.vehicles],
      activity_ids: [...r.activityIds],
      length_m: r.lengthM,
      loaded_distance_m: t?.loaded ?? null,
      empty_distance_m: t?.empty ?? null,
      additional_distance_m: r.detourM,
      energy_consumption: { L: t?.liters ?? null, kWh: t?.kWh ?? null },
      co2e_kg: r.kgCO2e,
      emission_intensity: r.kgPerKm,
      intensity_unit: 'kgCO2e/km',
      data_source: r.source_type,
      data_quality: r.quality,
    }
  })
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error('道路碳流 · ' + message)
}
const quantity = (x: unknown): x is number => typeof x === 'number' && measured(x)

export function adaptRoad(
  payload: unknown,
  data: FleetData,
  meta: BatchMeta,
): { roads: RoadCarbonAggregate[]; rows: RoadRow[]; issues: string[] } {
  const rows: RoadRow[] = []
  const issues = new Set<string>()
  check(Array.isArray(payload), '应提供道路汇总数组')
  check(meta.network_version === data.context.network, '路网版本与车队不符')
  check(meta.contract_version === VERSION && meta.source_type === data.context.source_type, '版本或来源不符')
  check(
    meta.units.distance === 'm' && meta.units.duration === 's' && meta.units.carbon === 'kgCO2e',
    '批次单位不符',
  )
  const activities = new Map(data.activities.map((a) => [a.id, a]))
  const covered = new Set(data.activities.map((a) => a.scenario))
  const routes = new Map(data.routes.map((a) => [a.id, a]))
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]))
  check(activities.size === data.activities.length, '重复的活动编号')
  const seen = new Set<string>()
  const keys = new Set<string>()
  const segments = new Map<string, { length: number; way: string | null }>()
  const windows = new Map<string, [number, number][]>()
  if (!payload.length) issues.add('道路汇总待接入')
  if (!activities.size) issues.add('缺少运输活动，无法复核道路汇总')

  for (const r of payload) {
    check(record(r) && text(r.aggregate_id) && !keys.has(r.aggregate_id), '汇总编号缺失或重复')
    keys.add(r.aggregate_id)
    check(r.batch_id === meta.batch_id && r.data_source === meta.source_type, '批次或来源不一致')
    check(r.network_version === meta.network_version && text(r.road_segment_id), '路网版本或路段编号不符')
    const quality = r.data_quality
    check(
      quality === 'verified' || quality === 'assumption' || quality === 'estimated' || quality === 'unknown',
      '数据质量无效',
    )
    const scenario = scenarios.find((id) => id === r.scenario_id)
    check(scenario, '无法识别运输情景')
    // Carbon quarantine is per scenario. Never lose a healthy pair due to a third scenario.
    if (!covered.has(scenario)) {
      issues.add(scenario + ' 缺少运输活动，暂不合并该情景道路')
      continue
    }
    const way = r.osm_way_id
    check(way === null || (text(way) && /^[1-9]\d*$/.test(way)), 'OSM way ID 应为十进制正整数字符串或 null')
    if (way === null && meta.source_type !== 'synthetic') issues.add('部分路段缺少 OSM 对应关系')
    const segment = r.road_segment_id
    const length = r.length_m
    check(quantity(length) && length > 0, '道路长度无效')
    const previous = segments.get(segment)
    check(
      !previous || (close(previous.length, length) && previous.way === way),
      '同一路段的长度或 OSM 对应关系矛盾',
    )
    segments.set(segment, { length, way })
    check(record(r.time_window), '缺少时间窗')
    const { start_s: start, end_s: end } = r.time_window
    check(quantity(start) && quantity(end) && end > start, '时间窗无效')
    const key = scenario + '/' + segment
    const intervals = windows.get(key) ?? []
    check(
      intervals.every(([lo, hi]) => start >= hi || end <= lo),
      '同一路段统计时间窗重叠',
    )
    intervals.push([start, end])
    windows.set(key, intervals)
    check(
      ids(r.activity_ids) && r.activity_ids.length && ids(r.vehicle_ids) && r.vehicle_ids.length,
      '缺少或重复的活动、车辆引用',
    )
    check(record(r.energy_consumption) && r.intensity_unit === 'kgCO2e/km', '能耗或排放强度单位不符')
    const energy = r.energy_consumption
    check(
      Object.keys(energy).every((k) => k === 'L' || k === 'kWh'),
      '存在未知能源单位',
    )
    const items = r.activity_ids.map((id) => {
      const a = activities.get(id)
      check(a && !seen.has(id), '活动不存在或被重复计入')
      seen.add(id)
      check(a.state === 'loaded' || a.state === 'empty', '等待活动不能计入道路行驶')
      const route = routes.get(a.routeId)
      const vehicle = vehicles.get(a.vehicleId)
      check(
        route &&
          vehicle &&
          meta.vehicle_ids.includes(a.vehicleId) &&
          route.vehicleId === a.vehicleId &&
          route.activities.includes(id) &&
          route.network === meta.network_version,
        '路线、路网或车辆关联不符',
      )
      check(
        [a, route, vehicle].every((v) => v.version === VERSION && v.source_type === meta.source_type),
        '证据版本或来源不一致',
      )
      check(
        a.roadId === segment && a.scenario === scenario && route.scenario === scenario,
        '活动路段或情景不一致',
      )
      check(a.methodVersion === meta.carbon_method_version, '活动核算方法不一致')
      check(
        a.enterS >= Math.max(start, route.departureS) &&
          a.leaveS <= Math.min(end, route.arrivalS) &&
          a.leaveS > a.enterS &&
          close(a.durationS, a.leaveS - a.enterS),
        '活动未落在统计时间窗内',
      )
      check(
        close(a.meters, length) &&
          measured(a.detourM) &&
          a.detourM <= a.meters &&
          a.isDetour === a.detourM > 0,
        '路段长度或绕行距离不符',
      )
      check(
        a.energy === vehicle.energy &&
          ((a.energy === 'diesel' && a.unit === 'L') || (a.energy === 'electric' && a.unit === 'kWh')),
        '车辆能源与活动单位不一致',
      )
      if (a.state === 'loaded')
        check(
          a.orderId &&
            meta.order_ids.includes(a.orderId) &&
            data.orders.some((o) => o.id === a.orderId && o.source_type === meta.source_type),
          '载货订单不在本批次',
        )
      if (a.quality === 'unknown' || vehicle.quality === 'unknown' || route.quality === 'unknown')
        issues.add('部分行驶活动质量待核验')
      return a
    })
    const fleet = new Set(items.map((a) => a.vehicleId))
    const count = (state: 'loaded' | 'empty') =>
      new Set(items.filter((a) => a.state === state).map((a) => a.vehicleId)).size
    const loaded = count('loaded')
    const empty = count('empty')
    check(
      sameSet([...fleet], r.vehicle_ids) &&
        fleet.size === r.vehicle_count &&
        items.length === r.pass_count &&
        loaded === r.loaded_vehicle_count &&
        empty === r.empty_vehicle_count,
      '通过次数、车辆或载货空驶数量不符',
    )
    const t = totals(items)
    const metric = (raw: unknown, expected: number | null, name: string) => {
      if (raw != null) check(quantity(raw), name + '无效')
      if (raw == null || expected === null) {
        issues.add(name + '待核验')
        return null
      }
      check(close(raw, expected), name + '与行驶活动不一致')
      return raw
    }
    const loadedM = metric(r.loaded_distance_m, t.loaded, '载货距离')
    const emptyM = metric(r.empty_distance_m, t.empty, '空驶距离')
    const detourM = metric(r.additional_distance_m, t.extra, '绕行距离')
    const kgCO2e = metric(r.co2e_kg, t.emissions, '道路总排放')
    const kgPerKm = metric(
      r.emission_intensity,
      kgCO2e === null ? null : (kgCO2e * 1000) / length,
      '单位长度排放',
    )
    const dieselL = metric(energy.L, t.liters, '柴油消耗')
    const electricKWh = metric(energy.kWh, t.kWh, '用电量')
    if (quality === 'unknown') issues.add('部分道路数据质量未知')
    if (loadedM === null || emptyM === null || detourM === null) continue
    rows.push({
      id: r.aggregate_id,
      version: VERSION,
      source_type: meta.source_type,
      quality,
      scenario,
      network: meta.network_version,
      roadId: segment,
      osmWayId: way,
      startS: start,
      endS: end,
      passes: items.length,
      loadedVehicles: loaded,
      emptyVehicles: empty,
      vehicles: [...r.vehicle_ids],
      activityIds: [...r.activity_ids],
      lengthM: length,
      kgCO2e,
      kgPerKm,
      detourM,
      vehicleCount: fleet.size,
      loadedM,
      emptyM,
      energyUsage: { dieselL, electricKWh },
    })
  }
  if (data.activities.some((a) => a.state !== 'wait' && !seen.has(a.id)))
    issues.add('部分行驶活动尚未关联道路')
  return { roads: rows, rows, issues: [...issues] }
}
