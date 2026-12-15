import type { FleetData, EnergyTotals } from './contracts'
import { close, measured, sameSet, type Summary } from './facade'

export const fixed = (n: number | null, d = 2) =>
  n === null || !Number.isFinite(n) ? '待接入' : n.toFixed(d)
export const pct = (n: number | null) => (n === null ? '待接入' : Number((n * 100).toFixed(1)) + '%')
export const signed = (n: number | null) => (n === null ? '待接入' : (n > 0 ? '+' : '') + fixed(n))
export function usage(e: EnergyTotals | null) {
  if (!e || !measured(e.dieselL) || !measured(e.electricKWh)) return '待接入'
  return [
    e.dieselL || !e.electricKWh ? fixed(e.dieselL) + ' L' : '',
    e.electricKWh ? fixed(e.electricKWh) + ' kWh' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
function change(n: number, unit: string, d = 2) {
  return close(n, 0) ? '不变' : (n > 0 ? '增加' : '减少') + Number(Math.abs(n).toFixed(d)) + ' ' + unit
}

export function explain(data: FleetData, current: Summary, base: Summary | null) {
  const { scenario: s, carbon: c, time: t } = current
  const empty = { delta: null, attr: null }
  if (
    !base ||
    !sameSet(s.completedIds, base.scenario.completedIds) ||
    c.boundary !== base.carbon.boundary ||
    c.methodVersion !== base.carbon.methodVersion ||
    c.source_type !== base.carbon.source_type
  )
    return { ...empty, text: '基准缺失、完成订单或核算口径不一致，暂停减排比较。', evidencePath: [] }
  const b = base.carbon
  const evidencePath = [
    'ScenarioResult.' + s.id,
    'CarbonResult.' + b.id,
    'CarbonResult.' + c.id,
    ...s.routeIds.map((id) => 'RouteResult.' + id),
  ]
  if (!measured(c.kgCO2e) || !measured(b.kgCO2e))
    return { ...empty, text: '排放因子或核算数据不足，排放待接入，不能按零计算。', evidencePath }
  if (s.id === 'BASE')
    return {
      ...empty,
      text: '基准按独立任务派车。切换情景可查看同一批订单的排放、时间与成本变化。',
      evidencePath,
    }
  const delta = c.kgCO2e - b.kgCO2e
  const row = data.attributions.find((a) => a.target === s.id && a.baseline === 'BASE')
  const attr =
    row &&
    row.source_type === c.source_type &&
    row.quality !== 'unknown' &&
    close(row.totalDeltaKg, delta) &&
    close(row.emptyDeltaKg + row.loadedDeltaKg + row.waitDeltaKg, delta)
      ? row
      : null
  if (attr) evidencePath.push('AttributionResult.' + attr.id)
  const dt =
    t && base.time
      ? '累计车时' +
        change((t.duration - base.time.duration) / 60, '分钟') +
        '，最晚收车时间' +
        change((t.finish - base.time.finish) / 60, '分钟')
      : '车时待接入'
  const cost =
    measured(s.costCny) && measured(base.scenario.costCny)
      ? '成本' + change(s.costCny - base.scenario.costCny, '元')
      : '成本待接入'
  const reason = attr
    ? ['空驶排放', '载货排放', '等待排放']
        .map((name, i) => {
          const n = [attr.emptyDeltaKg, attr.loadedDeltaKg, attr.waitDeltaKg][i]
          return n ? name + change(n, 'kg CO₂e') : ''
        })
        .filter(Boolean)
        .join('，')
    : '归因数据待接入'
  return { delta, attr, evidencePath, text: [reason, dt + '，' + cost].filter(Boolean).join('。') + '。' }
}
