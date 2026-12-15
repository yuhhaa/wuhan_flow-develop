import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Analysis } from '../../src/features/low-carbon-analysis/Analysis'
import {
  batchAdvice,
  comparisonAdvice,
  fuel,
  matchAdvice,
  truckClass,
} from '../../src/features/low-carbon-analysis/language'
import { ReturnDemo } from '../../src/features/low-carbon-analysis/ReturnDemo'
import { initialView, review } from '../../src/features/low-carbon-analysis/view'
import DecisionPanel from '../../src/lowCarbon/DecisionPanel'
import { createDemo } from '../../src/lowCarbon/mockAdapter'
import { assemble, demoPackets, type Snapshot } from '../../src/lowCarbon/providers'

function visible(s: Snapshot) {
  const html = renderToStaticMarkup(createElement(Analysis, { data: s.data!, snapshot: s }))
  return html.replace(/<details\b[\s\S]*?<\/details>/g, '').replace(/<[^>]*>/g, '')
}
const technical =
  /unverified|conditional|false|medium|diesel|mock-road|DEMO-|COOP-V|BASE-V|TransportActivity\.|Pareto|CNY/
describe('低碳分析的业务提示', () => {
  it('模拟可接单与实车通行分开表述，保留原始校验值', () => {
    const s = assemble(demoPackets())
    const row = s.reports.matching.value!.rows[0]
    expect(matchAdvice(row, true)).toContain('道路通行条件尚未核实，当前仅支持模拟试算')
    expect(row).toMatchObject({
      status: 'matchable',
      executable: false,
      access: 'unverified',
      validation_status: 'unverified',
    })
    expect(visible(s)).not.toMatch(technical)
    expect(visible(s)).toContain('不能据此派车')
    expect(truckClass.medium).toBe('中型货车')
    expect(fuel.diesel).toBe('柴油')
  })
  it('七步演示按顺序启用，未选择订单不允许跳转或继续', () => {
    const s = assemble(demoPackets())
    const r = review(s.data!, initialView(s.data!), s)
    const html = renderToStaticMarkup(createElement(ReturnDemo, { r, builtInDemo: true, finish: () => {} }))
    expect(html.match(/<li\b/g)).toHaveLength(7)
    expect(html.match(/<select\b[^>]*disabled/g)).toHaveLength(3)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>核对车辆能否承接/)
    expect(html).not.toContain('/dispatch')
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(technical)
  })
  it('路线校验失败时提示先检查限行，不展示减排结论', () => {
    const raw = demoPackets()
    raw.matching.payload[0].validation_status = 'failed'
    const s = assemble(raw)
    expect(s.assessment('COOP').comparable).toBe(false)
    expect(visible(s)).toContain('路线核验未通过，请检查路线和限行条件')
    expect(visible(s)).not.toMatch(/少排放|36\.6%|failed|COOP-V/)
  })
  it('通行依据不足时保留未知，不提供可派车提示', () => {
    const s = assemble(demoPackets(undefined, true))
    const row = s.reports.matching.value!.rows.find((x) => x.orderId === 'O09')!
    expect(row.status).toBe('unknown')
    expect(matchAdvice(row, false)).toContain('暂时无法判断')
    expect(visible(s)).not.toMatch(/ACCESS_UNKNOWN|unknown|少排放/)
  })
  it('批次错配、过期与核算缺失分别给出恢复方法', () => {
    const raw = demoPackets()
    raw.matching.meta.batch_id = 'OTHER'
    const s = assemble(raw)
    expect(batchAdvice(s)).toContain('不属于同一批次')
    expect(visible(s)).not.toMatch(/OTHER|少排放|36\.6%/)
    const expired = assemble(demoPackets(), Date.now() + 2 * 86400000)
    expect(batchAdvice(expired)).toContain('已过期')
    const missing = assemble({ ...demoPackets(), carbon: null })
    expect(comparisonAdvice(missing, missing.reasons('COOP'))).toContain('部分排放计算依据缺失')
    expect(visible(missing)).not.toMatch(/少排放|36\.6%/)
  })
})

describe('协同调度返回模拟分析页', () => {
  afterEach(() => vi.unstubAllGlobals())
  function render(code: unknown, load?: () => ReturnType<typeof createDemo>) {
    const initialEntries = [
      { pathname: '/assessment', search: '?dispatchDemo=BASE', state: { dispatchDemo: code } },
    ]
    return renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries }, createElement(DecisionPanel, { load })),
    )
  }
  it.each([
    ['BASE', 'P1'],
    ['POLICY', 'P2'],
    ['COOP', 'P3'],
  ])('只切换指定的 %s 情景，清除旧候选并保留预算', (code, pick) => {
    const saved = JSON.stringify({ active: 'COOP', pick: 'P4', carbon: '22.5', cost: '107' })
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => (key.startsWith('wf.fleet.ui/') ? saved : null),
    })
    const page = render(code)
    expect(page).toMatch(new RegExp('data-candidate="' + pick + '"[^>]*aria-pressed="true"'))
    expect(page).toContain('value="22.5"')
    expect(page).toContain('value="107"')
  })
  it('不接受 URL、近似枚举或其他来源覆盖数据', () => {
    for (const code of ['base', null, {}, ['POLICY']])
      expect(render(code)).toMatch(/data-candidate="P3"[^>]*aria-pressed="true"/)
    expect(render('BASE', createDemo)).toMatch(/data-candidate="P3"[^>]*aria-pressed="true"/)
  })
})
