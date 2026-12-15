import type { FleetData, ParetoCandidate, Access, Provenance } from './contracts'
import { measured, readScenario, sameSet } from './facade'

export function parseBudget(input: string): number | null {
  return /^\d+(\.\d*)?$/.test(input.trim()) && measured(Number(input)) ? Number(input) : null
}

export function evaluate(data: FleetData, budget: number | null): ParetoCandidate[] {
  const { limits, orderSet } = data.context
  const passesAccess = (r: Access & Provenance) =>
    r.access === 'verified' ||
    (r.source_type === 'synthetic' &&
      data.context.source_type === 'synthetic' &&
      r.simulationEligible &&
      r.access === 'unverified')
  const points = data.candidates.map((input): ParetoCandidate => {
    const p = { ...input }
    const reasons: string[] = []
    if (!orderSet.length || !sameSet(orderSet, p.orderIds)) reasons.push('订单批次不一致')
    if (p.scenario !== null) {
      const s = readScenario(data, p.scenario)
      if (!s?.time || data.routes.some((r) => r.scenario === p.scenario && !passesAccess(r)))
        reasons.push('关联路线缺失或权限待核')
      if (
        !s ||
        s.carbon.kgCO2e !== p.total_co2e ||
        s.scenario.costCny !== p.total_cost ||
        s.scenario.completion !== p.completion_rate ||
        s.scenario.punctuality !== p.on_time_rate
      ) {
        reasons.push('情景证据缺失或不一致')
        p.total_co2e = null
      }
      p.total_duration = s?.time?.duration ?? null
      p.total_distance = s?.carbon.totalM ?? null
      p.total_energy = s ? { dieselL: s.carbon.dieselL, electricKWh: s.carbon.electricKWh } : null
    }
    const within = measured(budget) && measured(p.total_co2e) ? p.total_co2e <= budget : null
    if (!passesAccess(p)) reasons.push(p.access === 'prohibited' ? '道路禁止通行' : '道路权限待核')
    if (!measured(p.completion_rate) || p.completion_rate > 1 || p.completion_rate < limits.completion)
      reasons.push('完成率不足或缺失')
    if (!measured(p.on_time_rate) || p.on_time_rate > 1 || p.on_time_rate < limits.punctuality)
      reasons.push('准时率不足或缺失')
    if (!measured(p.total_cost) || p.total_cost > limits.costCny) reasons.push('成本超限或缺失')
    if (!measured(p.total_co2e) || p.quality === 'unknown') reasons.push('缺少可信的排放数据')
    if (!measured(budget)) reasons.push('预算无效')
    if (within === false) reasons.push('超过碳预算')
    return {
      ...p,
      carbon_budget_feasible: within,
      feasible: !reasons.length,
      dominated: null,
      proof_scope: 'unknown',
      reasons,
    }
  })
  type Complete = ParetoCandidate & { total_cost: number; total_co2e: number }
  const eligible = points.filter(
    (p): p is Complete => p.feasible && measured(p.total_cost) && measured(p.total_co2e),
  )
  for (const p of eligible) {
    p.proof_scope = 'candidate_set_only'
    p.dominated = eligible.some(
      (q) =>
        q.total_cost <= p.total_cost &&
        q.total_co2e <= p.total_co2e &&
        (q.total_cost < p.total_cost || q.total_co2e < p.total_co2e),
    )
  }
  return points
}
