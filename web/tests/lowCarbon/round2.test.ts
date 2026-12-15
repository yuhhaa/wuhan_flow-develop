import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { Analysis } from '../../src/features/low-carbon-analysis/Analysis'
import {
  comparable,
  decision,
  initialView,
  noOptions,
  restoreView,
  review,
} from '../../src/features/low-carbon-analysis/view'
import type { FleetData } from '../../src/lowCarbon/contracts'

const render = (data: FleetData) => renderToStaticMarkup(createElement(Analysis, { data }))
const inspect = (data: FleetData, carbon = '25', cost = '100') =>
  review(data, { ...initialView(data), carbon, cost })
it('uses only active vehicles in the two-order batch and orders nodes by route', () => {
  const html = render(createDemo())
  expect(html).toContain('模拟运输批次')
  expect(html).toContain('2 笔订单')
  expect(html).toContain('1 辆车')
  expect(html).toContain('08:31')
  expect(html).toContain('36.6%')
  expect(html).toContain('25.2 个百分点')
  expect(html).toContain('10.83')
  expect(html).toContain('返程车辆接手配送')
  expect(html).not.toContain('4 辆车')
})
it('uses the batch source instead of assuming everything is measured', () => {
  for (const [key, label] of [
    ['public', '公开数据批次'],
    ['observed', '实际采集批次'],
    ['estimated', '估算运输批次'],
  ] as const) {
    const data = createDemo()
    data.context.source_type = key
    expect(render(data)).toContain(label)
    expect(inspect(data).feasible).toHaveLength(0)
  }
})
it('does not silently substitute a budget for blank, negative or zero cost', () => {
  const data = createDemo()
  for (const value of ['', '-1', '?']) {
    const r = inspect(data, '25', value)
    expect(noOptions(r)).toContain('非负数')
    expect(r.feasible).toHaveLength(0)
  }
  const zero = inspect(data, '25', '0')
  expect(zero.invalid).toBe(false)
  expect(zero.feasible).toHaveLength(0)
  expect(noOptions(zero)).toContain('94 元')
})
it('changes costs without mutating the shared ceiling or Pareto flags', () => {
  const d = createDemo()
  const r = inspect(d, '25', '94')
  expect(r.frontier.map((p) => p.candidate_id)).toEqual(['P4'])
  expect(d.context.limits.costCny).toBe(100)
  expect(inspect(d).frontier.map((p) => p.candidate_id)).toEqual(['P3', 'P4'])
  expect(noOptions(inspect(d, '18'))).toContain('18.75 kg CO₂e')
  expect(noOptions(inspect(d, '18', '90'))).toContain('排除原因')
})
it('distinguishes dominated, excluded, pending and unknown records without changing proof scope', () => {
  const d = createDemo()
  d.candidates[7].total_co2e = null
  const r = inspect(d)
  expect(r.points.map(decision)).toEqual([
    'infeasible',
    'infeasible',
    'front',
    'front',
    'dominated',
    'infeasible',
    'pending',
    'unknown',
  ])
  expect(r.points[6]).toMatchObject({
    feasible: false,
    carbon_budget_feasible: true,
    dominated: null,
    proof_scope: 'unknown',
  })
  expect(r.points[3]).toMatchObject({
    proof_scope: 'candidate_set_only',
    total_distance: null,
    total_duration: null,
    total_energy: null,
  })
})
it('prevents incompatible totals from claiming savings or competing across boundaries', () => {
  const d = createDemo()
  d.carbon[2].boundary = 'different'
  d.factors.push({ ...d.factors[0], boundary: 'different' })
  const r = inspect(d)
  expect(comparable(r.base, r.current)).toBe(false)
  expect(r.points[2].feasible).toBe(false)
  const html = render(d)
  expect(html).toContain('暂停对比')
  expect(html).not.toContain('少排放')
  expect(html).not.toContain('36.6%')
})
it('handles absent denominators and factors without invented zeroes', () => {
  const d = createDemo()
  d.carbon[2].totalM = d.carbon[2].loadedM = d.carbon[2].emptyM = d.carbon[2].detourM = 0
  d.scenarios[2].completedIds = []
  d.scenarios[2].onTimeIds = []
  d.scenarios[2].completion = 0
  d.scenarios[2].punctuality = null
  d.factors[0].value = null
  const html = render(d)
  expect(html).toContain('待接入')
  expect(html).not.toMatch(/Infinity|NaN|少排放/)
  expect(inspect(d).current?.emptyRate).toBeNull()
})
it('restores a linked scenario, separates unlinked points and fails safely on stale storage', () => {
  const d = createDemo()
  const initial = initialView(d)
  const custom = { ...initial, carbon: '30', cost: '96', pick: 'P2' }
  expect(restoreView(d, JSON.stringify(custom))).toEqual({ ...custom, active: 'POLICY' })
  expect(restoreView(d, JSON.stringify({ ...custom, pick: 'P4' })).active).toBe('COOP')
  expect(restoreView(d, JSON.stringify({ ...custom, pick: 'removed' })).pick).toBe('')
  expect(restoreView(d, '{broken')).toEqual(initial)
})
