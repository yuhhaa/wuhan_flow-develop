import type { Snapshot } from './providers'
import { close, scenarios, sameSet, readScenario } from './facade'
import { explain, fixed } from './explain'
import { mass, sliceFlow, type Activity } from '../map/carbonFlow/ledger'
import type { Scenario } from './contracts'

export const categories = ['载货行驶', '空驶行驶', '站点等待'] as const
export function breakdown(snapshot: Snapshot, id: Scenario) {
  const s = sliceFlow(snapshot, id)
  if (s.total === null) return null
  const parts = (['loaded', 'empty', 'wait'] as const).map((state, i) => {
    const items = s.activities.filter((a) => a.state === state)
    return { label: categories[i], value: mass(items), items }
  })
  const detours = s.activities.filter((a) => a.isDetour)
  const detour = detours.every((a) => close(a.detourM, a.meters)) ? mass(detours) : null
  return { id, total: s.total, parts, detour, activities: s.activities }
}
export type Composition = NonNullable<ReturnType<typeof breakdown>>

// Check the actual pair, not the scenario labels. Only the wait duration and
// consequent downstream clock shift may differ. No synthetic replacement factors.
function waitContrast(snapshot: Snapshot, b: Composition, p: Composition) {
  const data = snapshot.data!
  const key = (a: Activity) => [
    a.vehicleId,
    a.state,
    a.start,
    a.end,
    a.orderId,
    a.roadId,
    a.loadKg,
    a.meters,
    a.detourM,
    a.energy,
    a.factorId,
    a.unit,
    a.rateUnit,
    a.rate,
  ]
  const ordered = (x: Composition) =>
    [...x.activities].sort((a, b) => a.vehicleId.localeCompare(b.vehicleId) || a.enterS - b.enterS)
  const one = ordered(b),
    two = ordered(p)
  const base = readScenario(data, 'BASE'),
    policy = readScenario(data, 'POLICY')
  if (
    !base ||
    !policy ||
    !sameSet(base.scenario.orderIds, policy.scenario.orderIds) ||
    !sameSet(base.scenario.completedIds, policy.scenario.completedIds) ||
    !sameSet(base.scenario.onTimeIds, policy.scenario.onTimeIds) ||
    base.carbon.methodVersion !== policy.carbon.methodVersion ||
    base.carbon.boundary !== policy.carbon.boundary ||
    one.length !== two.length ||
    !b.parts[2].items.length
  )
    return null
  const offsets = new Map<string, number>()
  for (const [i, a] of one.entries()) {
    const t = two[i],
      offset = offsets.get(a.vehicleId) ?? 0
    if (JSON.stringify(key(a)) !== JSON.stringify(key(t)) || a.enterS + offset !== t.enterS) return null
    if (a.state === 'wait') offsets.set(a.vehicleId, offset + t.durationS - a.durationS)
    else if (a.durationS !== t.durationS || a.usage !== t.usage || !close(a.kgCO2e, t.kgCO2e)) return null
  }
  const delta = p.parts[2].value - b.parts[2].value
  const att = explain(data, policy, base).attr
  return att && close(att.waitDeltaKg, delta) && close(delta, p.total - b.total) ? delta : null
}
export function audit(snapshot: Snapshot) {
  const [base, policy, coop] = scenarios.map((id) => breakdown(snapshot, id))
  if (!base || !policy || !coop || !snapshot.data) return null
  const data = snapshot.data
  const source = readScenario(data, 'BASE'),
    target = readScenario(data, 'COOP')
  if (!source || !target) return null
  const attr = explain(data, target, source).attr
  if (!attr || !sameSet(source.scenario.orderIds, target.scenario.orderIds)) return null
  let cursor = base.total
  const steps = coop.parts.map((p, i) => {
    const from = cursor
    const delta = p.value - base.parts[i].value
    cursor += delta
    return { name: p.label, from, to: cursor, delta }
  })
  if (
    !close(cursor, coop.total) ||
    !steps.every((s, i) => close(s.delta, [attr.loadedDeltaKg, attr.emptyDeltaKg, attr.waitDeltaKg][i]))
  )
    return null
  const policyKg = waitContrast(snapshot, base, policy)
  const measures = [
    {
      label: '返程订单匹配',
      delta: null,
      note: '返程接单同时改变车辆分工与行驶路线，缺少仅改变匹配方式的对照。',
    },
    { label: '路线优化', delta: null, note: '缺少同车、同订单分配、同发车时间且只改变路径的方案。' },
    { label: '错峰发车', delta: null, note: '政策方案改变站点等待，没有只改变发车时刻的试算。' },
    { label: '新能源替换', delta: null, note: '缺少仅切换车辆能源并附带能耗和因子的同路线样本。' },
    {
      label: '政策限行影响',
      delta: policyKg,
      note:
        policyKg === null
          ? '缺少同车、同路、同能源且只改变等待的有效对照。'
          : '模拟政策与传统方案逐段配对，车、货、发车时刻、距离与行驶能耗相同。站点等待由 ' +
            source.carbon.waitS +
            ' 秒变为 ' +
            readScenario(data, 'POLICY')!.carbon.waitS +
            ' 秒。仅比较有能耗记录的等待，不能外推实际限行效果。',
    },
  ]
  return { base, coop, compositions: [base, policy, coop], steps, measures }
}
export function localReason(snapshot: Snapshot, id: Scenario) {
  const data = snapshot.data,
    current = data && readScenario(data, id),
    base = data && readScenario(data, 'BASE')
  if (!data || !base || !current || !breakdown(snapshot, id))
    return '缺少同批活动与对照，暂不能解释。请检查运输记录。'
  const info = explain(data, current, base)
  const removed = current.scenario.savedTask
  const match = snapshot.reports.matching.value?.rows.find(
    (x) => removed && x.replaces === removed && current.scenario.routeIds.includes(x.after ?? ''),
  )
  const parts = [info.text]
  if (removed && match && base.scenario.routeIds.includes(removed))
    parts.push(match.vehicleId + ' 承接 ' + match.orderId + '，省去原独立任务 ' + removed + '。')
  if (current.carbon.detourM > 0)
    parts.push('新增绕行 ' + fixed(current.carbon.detourM / 1000, 1) + ' km，已计入行驶。')
  if (match && (match.access !== 'verified' || match.validation_status !== 'verified'))
    parts.push('道路许可或独立复核尚未确认，仅供模拟。')
  return parts.join('')
}
