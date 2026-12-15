import type { FleetData, ParetoCandidate, Scenario, SourceType, Provenance } from '../../lowCarbon/contracts'
import { measured, readScenario, sameSet, scenarios, type Summary } from '../../lowCarbon/facade'
import { evaluate, parseBudget } from '../../lowCarbon/pareto'
import type { Snapshot } from '../../lowCarbon/providers'
import { candidateIssues } from '../../lowCarbon/providers/fleet'
import { fixed } from '../../lowCarbon/explain'

export const names: Record<Scenario, string> = {
  BASE: '传统独立运输',
  POLICY: '政策约束运输',
  COOP: '低碳协同运输',
}
export const source: Record<SourceType, string> = {
  synthetic: '模拟运输批次',
  observed: '实际采集批次',
  public: '公开数据批次',
  estimated: '估算运输批次',
}
export const origin: Record<SourceType, string> = {
  synthetic: '模拟数据',
  observed: '实际采集',
  public: '公开数据',
  estimated: '估算数据',
}
export const quality: Record<Provenance['quality'], string> = {
  assumption: '基于假设',
  verified: '已核验',
  estimated: '估算',
  unknown: '待核验',
}
export function clock(seconds: number) {
  const time = new Date(seconds * 1000)
  if (!Number.isFinite(+time)) return '待核验'
  const days = Math.floor(seconds / 86400)
  return (
    (days > 1 ? '第' + (days + 1) + '天 ' : days === 1 ? '次日 ' : '') +
    time.toISOString().slice(11, seconds % 60 === 0 ? 16 : 19)
  )
}
export const km = (m: number) => fixed(m / 1000, 1) + ' km'
export const amount = (n: number | null, unit: string, digits = 2) =>
  measured(n) ? fixed(n, digits) + ' ' + unit : '待核验'

export function linkedRoutes(data: FleetData, summary: Summary | null) {
  if (!summary?.time) return []
  return data.routes.filter(
    (r) => r.scenario === summary.scenario.id && summary.scenario.routeIds.includes(r.id),
  )
}
export function comparable(base: Summary | null, current: Summary | null) {
  if (!base || !current) return false
  const a = base.carbon,
    b = current.carbon
  return (
    sameSet(base.scenario.completedIds, current.scenario.completedIds) &&
    a.source_type === b.source_type &&
    a.methodVersion === b.methodVersion &&
    a.boundary === b.boundary &&
    !!a.methodVersion &&
    !!a.boundary
  )
}
export type ViewState = { active: Scenario; pick: string; carbon: string; cost: string }
export function initialView(data: FleetData): ViewState {
  return {
    active: 'COOP',
    pick: '',
    carbon: String(data.context.limits.carbonKg),
    cost: String(data.context.limits.costCny),
  }
}
export function restoreView(data: FleetData, raw: string | null): ViewState {
  const defaults = initialView(data)
  if (!raw) return defaults
  try {
    const v = JSON.parse(raw)
    if (!scenarios.includes(v.active) || typeof v.carbon !== 'string' || typeof v.cost !== 'string')
      return defaults
    const chosen = data.candidates.find((p) => p.candidate_id === v.pick)
    return {
      active: chosen?.scenario ?? v.active,
      carbon: v.carbon,
      cost: v.cost,
      pick: chosen?.candidate_id ?? '',
    }
  } catch {
    return defaults
  }
}
export function review(data: FleetData, view: ViewState, snapshot?: Snapshot) {
  const blocked = snapshot?.assessment(view.active).reasons ?? []
  const budget = parseBudget(view.carbon),
    cost = parseBudget(view.cost)
  const current = readScenario(data, view.active),
    base = readScenario(data, 'BASE')
  const scenarioData = scenarios.map((id) => ({ id, result: readScenario(data, id) }))
  // Cost is an input limit. Leave the original snapshot and ranking function untouched.
  // A linked result with a different accounting boundary must not win by comparing incompatible totals.
  const rejected = new Map<string, string[]>()
  const candidates = data.candidates.map((p) => {
    const why = [...candidateIssues(p, data), ...(snapshot?.reasons(p.scenario ?? 'BASE') ?? [])]
    if (why.length) {
      rejected.set(p.candidate_id, why)
      return { ...p, quality: 'unknown' as const }
    }
    if (!p.scenario || p.scenario === 'BASE') return p
    const result = scenarioData.find((s) => s.id === p.scenario)?.result
    return comparable(base, result ?? null) ? p : { ...p, total_co2e: null }
  })
  const limited = {
    ...data,
    candidates,
    context: {
      ...data.context,
      limits: { ...data.context.limits, costCny: cost ?? data.context.limits.costCny },
    },
  }
  const invalid = cost === null || budget === null
  const points = evaluate(limited, invalid ? null : budget).map((p) => {
    const issues = rejected.get(p.candidate_id)
    return issues
      ? {
          ...p,
          reasons: [
            ...new Set([...issues, ...p.reasons.filter((reason) => reason !== '缺少可信的排放数据')]),
          ],
        }
      : p
  })
  const selected =
    points.find((p) => p.candidate_id === view.pick) ?? points.find((p) => p.scenario === view.active)
  const feasible = points.filter((p) => p.feasible)
  const frontier = feasible.filter((p) => p.dominated === false)
  return {
    data,
    view,
    budget,
    cost,
    invalid,
    scenarioData,
    snapshot,
    blocked,
    current,
    base,
    points,
    selected,
    feasible,
    frontier,
  }
}
export type Review = ReturnType<typeof review>
export type Patch = (v: Partial<ViewState>) => void

export function decision(p: ParetoCandidate) {
  if (p.feasible) return p.dominated === false ? 'front' : 'dominated'
  if (p.access === 'prohibited') return 'infeasible'
  if (
    !measured(p.total_cost) ||
    !measured(p.total_co2e) ||
    !measured(p.on_time_rate) ||
    !measured(p.completion_rate) ||
    p.quality === 'unknown'
  )
    return 'unknown'
  if (p.reasons.some((r) => r.includes('权限') || r.includes('待核'))) return 'pending'
  return 'infeasible'
}
export const outcome = {
  front: '优选',
  dominated: '可行，有更优方案',
  infeasible: '不满足约束',
  pending: '待核验',
  unknown: '数据不完整',
}
export function reasons(p: ParetoCandidate) {
  return [
    ...new Set(
      p.reasons.map((r) => {
        if (r === '成本超限或缺失') return measured(p.total_cost) ? '超过成本上限' : '缺少成本数据'
        if (r === '完成率不足或缺失') return measured(p.completion_rate) ? '完成率不符合要求' : '缺少完成率'
        if (r === '准时率不足或缺失') return measured(p.on_time_rate) ? '准时率不符合要求' : '缺少准时率'
        if (r === '超过碳预算' || r === '道路禁止通行') return r
        if (/权限|通行/.test(r)) return '需核实道路通行条件'
        if (/批次|订单集合|运输需求/.test(r)) return '订单或批次不一致'
        if (/返程承接|绕行|省去任务/.test(r)) return '需核实返程接单记录'
        if (/排放|因子|能耗|核算/.test(r)) return '排放因子或核算数据不足'
        if (/准时|时窗/.test(r)) return '需核对取送时间'
        if (/路线|路网/.test(r)) return '需核对路线记录'
        if (/预算/.test(r)) return '请填入有效预算'
        return '需核实本批运输记录'
      }),
    ),
  ]
}
export function noOptions(r: Review) {
  if (r.invalid) return '碳预算与成本上限都需填写非负数。'
  if (!r.points.length) return '候选方案待接入'
  if (r.feasible.length) return ''
  // Only suggest a threshold that actually admits an otherwise eligible point.
  const carbon = r.points
    .filter((p) => p.reasons.length === 1 && p.reasons[0] === '超过碳预算')
    .map((p) => p.total_co2e)
    .filter(measured)
  const cost = r.points
    .filter((p) => p.reasons.length === 1 && p.reasons[0] === '成本超限或缺失')
    .map((p) => p.total_cost)
    .filter(measured)
  const tips = []
  if (carbon.length) tips.push('碳预算至少需要 ' + Math.min(...carbon) + ' kg CO₂e')
  if (cost.length) tips.push('成本上限至少需要 ' + Math.min(...cost) + ' 元')
  return (
    '当前约束下没有可行方案。' +
    (tips.length
      ? tips.join('，或')
      : '排除原因包括' + Array.from(new Set(r.points.flatMap(reasons))).join('、')) +
    '。'
  )
}
