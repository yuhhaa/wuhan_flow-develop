import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import DecisionPanel from '../../src/lowCarbon/DecisionPanel'
import type { FleetData } from '../../src/lowCarbon/contracts'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { evaluate, parseBudget } from '../../src/lowCarbon/pareto'
import { readScenario } from '../../src/lowCarbon/facade'
import { explain, usage } from '../../src/lowCarbon/explain'

const render = (load: () => FleetData) => renderToStaticMarkup(createElement(DecisionPanel, { load }))
const front = (data: FleetData, limit: number) =>
  evaluate(data, limit)
    .filter((p) => p.dominated === false)
    .map((p) => p.candidate_id)
describe('finite-set ranking', () => {
  it.each([
    { budget: 18, expected: [] },
    { budget: 18.75, expected: ['P3'] },
    { budget: 24, expected: ['P3', 'P4'] },
    { budget: 25, expected: ['P3', 'P4'] },
    { budget: 30, expected: ['P1', 'P3', 'P4'] },
  ])('recomputes at $budget kg CO₂e', ({ budget, expected }) =>
    expect(front(createDemo(), budget)).toEqual(expected),
  )
  it('filters before ranking and keeps the budget flag separate from the other constraints', () => {
    const d = createDemo(),
      rows = evaluate(d, 25)
    expect(rows.filter((x) => x.feasible).map((x) => x.candidate_id)).toEqual(['P3', 'P4', 'P5'])
    expect(rows[4]).toMatchObject({ dominated: true, proof_scope: 'candidate_set_only' })
    for (const i of [5, 6, 7])
      expect(rows[i]).toMatchObject({
        carbon_budget_feasible: true,
        feasible: false,
        dominated: null,
        proof_scope: 'unknown',
      })
    expect(rows[6].reasons).toContain('道路权限待核')
    expect(rows.some((p) => p.proof_scope === 'proven')).toBe(false)
  })
  it('keeps equal points, excludes more costly ties and rejects mismatched orders', () => {
    const d = createDemo(),
      q = d.candidates[3]
    d.candidates.push(
      { ...q, candidate_id: 'tie' },
      { ...q, candidate_id: 'more', total_cost: q.total_cost! + 1 },
      { ...q, candidate_id: 'other', total_cost: 1, orderIds: ['O01', 'O01'] },
    )
    expect(front(d, 25)).toEqual(['P3', 'P4', 'tie'])
  })
  it('rejects invalid, negative and empty budgets; zero remains a real constraint', () => {
    for (const x of ['', '-1', ' ', '1e999', 'Infinity', '10 kg', 'NaN']) expect(parseBudget(x)).toBeNull()
    expect(parseBudget('0')).toBe(0)
    expect(parseBudget('18.75')).toBe(18.75)
    expect(
      evaluate(createDemo(), null).every((p) => !p.feasible && p.carbon_budget_feasible === null),
    ).toBe(true)
  })
  it('does not elevate a simulation flag to real or unknown road permission', () => {
    const d = createDemo()
    d.routes.find((r) => r.scenario === 'COOP')!.access = 'unknown'
    d.candidates[3].source_type = 'observed'
    d.candidates[4].access = 'conditional'
    d.candidates[6].simulationEligible = true
    expect(front(d, 25)).toEqual([])
    expect(d.candidates[6].access).toBe('unknown')
  })
  it('excludes missing metrics, missing evidence and over-budget costs', () => {
    const d = createDemo()
    d.candidates[2].total_cost = null
    d.candidates[3].total_co2e = null
    d.candidates[4].total_cost = 101
    expect(front(d, 25)).toEqual([])
    expect(evaluate(d, 25)[3].carbon_budget_feasible).toBeNull()
  })
})
describe('comparable fleet summaries', () => {
  it('distinguishes cumulative vehicle minutes, last arrival and wait changes', () => {
    const d = createDemo(),
      b = readScenario(d, 'BASE')!,
      p = readScenario(d, 'POLICY')!,
      c = readScenario(d, 'COOP')!
    expect([b.time?.duration, p.time?.duration, c.time?.duration]).toEqual([5340, 5640, 3540])
    expect([b.time?.finish, p.time?.finish, c.time?.finish]).toEqual([32340, 32640, 32340])
    const analysis = explain(d, c, b)
    expect(analysis.delta).toBeCloseTo(-10.83)
    expect(analysis.text).toContain('最晚收车时间不变')
    expect(analysis.text).toContain('成本增加8.4 元')
    expect(analysis.evidencePath).toContain('AttributionResult.ATT01')
    expect(explain(d, p, b).delta).toBeCloseTo(0.15)
    expect(c.emptyRate).toBeCloseTo(10 / 27)
  })
  it('separates missing rates, costs and different completed orders', () => {
    const d = createDemo(),
      s = d.scenarios[2]
    s.completedIds = []
    s.onTimeIds = []
    s.completion = 0
    s.punctuality = null
    const c = readScenario(d, 'COOP')!
    expect(c.scenario.punctuality).toBeNull()
    expect(explain(d, c, readScenario(d, 'BASE')).delta).toBeNull()
    s.orderIds = ['O01', 'O09']
    expect(readScenario(d, 'COOP')).toBeNull()
  })
  it('requires a positive distance denominator and complete paired attribution', () => {
    const d = createDemo(),
      c = d.carbon[2]
    c.emptyM = c.totalM = c.detourM = c.loadedM = 0
    expect(readScenario(d, 'COOP')!.emptyRate).toBeNull()
    d.attributions[0].totalDeltaKg = 0
    expect(explain(d, readScenario(d, 'COOP')!, readScenario(d, 'BASE')).attr).toBeNull()
  })
  it('does not mix litres and kWh or fill missing energy with zero', () => {
    expect(usage({ dieselL: 4, electricKWh: 8 })).toBe('4.00 L · 8.00 kWh')
    expect(usage({ dieselL: 0, electricKWh: null })).toBe('待接入')
  })
})
describe('assessment panel', () => {
  it('renders labelled synthetic results with units, evidence, and the limits of the frontier', () => {
    const html = render(createDemo)
    for (const phrase of [
      '基准运输',
      '政策约束',
      '低碳协同优化',
      '18.75',
      'kg CO₂e',
      '模拟数据',
      'P3、P4',
      '1.80 kg CO₂e',
      '未证明全局最优',
      '新能源替换的独立贡献待接入',
    ])
      expect(html).toContain(phrase)
  })
  it('shows missing inputs and no candidates, with no fictitious totals', () => {
    const d = createDemo()
    d.carbon = []
    d.candidates = []
    const html = render(() => d)
    expect(html).toContain('该情景核算待接入')
    expect(html).toContain('候选方案待接入')
    expect(html).not.toContain('NaN')
    expect(html).not.toContain('18.75')
    expect(
      render(() => {
        throw new Error('bad source')
      }),
    ).toContain('数据未能加载')
  })
  it('never treats a missing factor as zero or recycles the linked candidate total', () => {
    const d = createDemo()
    d.factors[0].value = null
    const html = render(() => d)
    expect(html).toContain('排放因子或核算数据不足')
    expect(readScenario(d, 'COOP')!.carbon.kgCO2e).toBeNull()
    expect(evaluate(d, 25)[2]).toMatchObject({ total_co2e: null, feasible: false })
  })
})
