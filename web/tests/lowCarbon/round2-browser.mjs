import { chromium, expect } from '@playwright/test'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const phase = process.argv[2]
assert.ok(['before', 'after'].includes(phase))
const out = '../docs/development/个人开发记录/袁欣雨/第二轮/'
const screens = out + 'screenshots/' + phase + '/'
mkdirSync(screens, { recursive: true })
mkdirSync(out + 'evidence/', { recursive: true })
const base = 'http://127.0.0.1:5257'
const url = base + '/assessment?view=low-carbon'
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
})
const result = { browser: browser.version(), url, phase, checks: [] }
try {
  for (const [width, height] of [
    [1536, 1024],
    [1440, 900],
    [820, 1024],
    [390, 844],
    [360, 780],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      hasTouch: width < 900,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.url().startsWith(base) && r.status() >= 400)
        errors.push(r.status() + ' ' + new URL(r.url()).pathname)
    })
    p.setDefaultTimeout(12000)
    await p.addInitScript(() => {
      for (const v of ['v1', 'v2']) sessionStorage.setItem('wf.freight-intro.' + v, '1')
    })
    const root = p.getByTestId('fleet-analysis'),
      main = p.locator('main.page')
    await p.goto(url)
    await expect(root).toBeVisible()
    await p.evaluate(() => document.fonts.ready)
    const shot = async (name, fullPage = false) => {
      const path = screens + width + '-' + name + '.png'
      if (phase === 'before') assert.ok(!existsSync(path))
      await p.waitForTimeout(120)
      await p.screenshot({ path, fullPage, animations: 'disabled' })
    }
    const measure = () =>
      main.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
        doc: document.documentElement.scrollWidth,
        height: el.clientHeight,
        full: el.scrollHeight,
        top: el.scrollTop,
      }))
    const layout = await measure()
    const log = { width, height, layout, scroll: [], errors }
    result.checks.push(log)
    await shot('first')
    if (phase === 'before')
      await expect(p.getByRole('button', { name: '低碳协同优化', exact: true })).toBeVisible()
    for (const step of [0.33, 0.66, 1, 0]) {
      await main.evaluate(
        (el, step) => el.scrollTo({ top: (el.scrollHeight - el.clientHeight) * step, behavior: 'instant' }),
        step,
      )
      await p.waitForTimeout(90)
      log.scroll.push((await measure()).top)
      if ((width === 1536 || width === 390) && step > 0) await shot('scroll-' + Math.round(step * 100))
    }
    // The page scrolls inside main. Only expand this scrollport for a continuous screenshot.
    const rule = await p.addStyleTag({
      content: 'main.page {height:auto!important; overflow:visible!important; max-height:none!important}',
    })
    await shot('full', true)
    await rule.evaluate((el) => el.remove())
    assert.ok(log.scroll[2] > 0 && layout.doc <= width + 1 && layout.content <= layout.width + 1)
    console.log(width, layout, log.scroll)
    if (phase === 'after') await verify({ p, root, main, shot, log, width, measure })
    assert.deepEqual(errors, [])
    await p.close()
  }
  writeFileSync(out + 'evidence/' + phase + '-edge.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser.close()
}
async function verify({ p, root, main, shot, log, width, measure }) {
  const byName = (name) => root.getByRole('button', { name, exact: true })
  const overview = root.getByTestId('overview'),
    details = root.getByTestId('candidate')
  const number = (name) => root.getByRole('spinbutton', { name, exact: true })
  const budget = number('碳预算'),
    cost = number('成本上限')
  const status = root.getByRole('status')
  const combo = root.getByLabel('选择候选方案')
  const point = (id) => root.locator('[data-candidate="' + id + '"]')
  const analysis = root.getByRole('region', { name: '方案分析' })
  const attr = root.getByRole('region', { name: '减排来源与核算依据' })
  const table = overview.getByRole('table')
  const jump = async (selector) =>
    selector.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  const header = root.getByRole('heading', { level: 1 })
  const onScreen = async (loc) => {
    const box = await loc.boundingBox()
    assert.ok(box && box.y >= 0 && box.y + box.height <= log.height)
  }
  await expect(header).toContainText('园区')
  await expect(root.getByText('模拟运输批次', { exact: true })).toBeVisible()
  await onScreen(byName('低碳协同运输'))
  await onScreen(table.getByText('准时率'))
  const summary = root.locator('summary')
  await expect(root.locator('details[open]')).toHaveCount(0)
  const cases = [
    ['传统独立运输', 'P1', '2 辆车', '29.58', '45.0 km', '28.0 km', '62.2%', '9.86 L', '基准'],
    ['政策约束运输', 'P2', '2 辆车', '29.73', '45.0 km', '28.0 km', '62.2%', '9.91 L', '+0.15'],
    ['低碳协同运输', 'P3', '1 辆车', '18.75', '27.0 km', '10.0 km', '37%', '6.25 L', '-10.80'],
  ]
  log.scenarios = []
  for (const [name, id, vehicles, kg, total, empty, rate, fuel, source] of cases) {
    await byName(name).click()
    await expect(byName(name)).toHaveAttribute('aria-pressed', 'true')
    await expect(root.locator('header')).toContainText(vehicles)
    await expect(overview).toContainText(kg)
    await expect(overview).toContainText('kg CO₂e')
    const rows = await table.locator('tbody tr td:nth-child(3)').allTextContents()
    assert.deepEqual(rows.slice(0, 6), [total, empty, rate, fuel, '2 / 2 单', '100%'])
    await expect(attr).toContainText(source)
    await expect(analysis).toContainText(name)
    await expect(combo).toHaveValue(id)
    await expect(point(id)).toHaveAttribute('aria-pressed', 'true')
    log.scenarios.push({ id, kg, vehicles, rows, source })
  }
  await expect(overview).toContainText('36.6%')
  await expect(analysis).toContainText('最晚收车时间不变')
  await summary.click()
  const ledger = root.locator('details[open]')
  for (const token of [
    '计算公式',
    '核算边界',
    '运输活动',
    'DEMO-D',
    '订单来源',
    '车辆来源',
    '数据质量',
    '方法版本',
    'AttributionResult.ATT01',
  ])
    await expect(ledger).toContainText(token)
  if (width === 1536 || width === 390) {
    await jump(attr)
    await shot('evidence')
  }
  assert.ok((await measure()).content <= width + 1)
  await summary.click()
  await expect(ledger).toHaveCount(0)
  const section = root.getByRole('region', { name: '碳预算与方案选择' })
  await jump(section)
  await expect(status).toContainText('优选 P3、P4')
  await expect(budget).toHaveValue('25')
  await expect(cost).toHaveValue('100')
  const inputStyle = await budget.evaluate((el) => getComputedStyle(el).backgroundColor)
  assert.ok(inputStyle === 'rgba(0, 0, 0, 0)' || inputStyle === 'rgb(255, 255, 255)', inputStyle)
  await expect(root.getByTestId('budget-line')).toContainText('25')
  await point('P4').hover()
  const tip = root.getByRole('tooltip')
  await expect(tip).toContainText('94.00 元')
  await expect(tip).toContainText('24.00 kg CO₂e')
  if (width >= 1400) await shot('pareto-hover')
  await p.mouse.move(1, 2)
  await point('P3').focus()
  await p.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  log.points = []
  const checks = {
    P1: 'infeasible',
    P2: 'infeasible',
    P3: 'front',
    P5: 'dominated',
    P7: 'pending',
    P6: 'infeasible',
    P8: 'infeasible',
    P4: 'front',
  }
  for (const [id, state] of Object.entries(checks)) {
    const target = point(id)
    if (width <= 820) await target.tap()
    else await target.click()
    await expect(combo).toHaveValue(id)
    await expect(target).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toHaveAttribute('data-state', state)
    await expect(details).toHaveAttribute(
      'data-proof',
      ['front', 'dominated'].includes(state) ? 'candidate_set_only' : 'unknown',
    )
    if (id === 'P7') {
      await expect(details).toContainText('道路权限待核')
      await expect(analysis).toContainText('暂不采用')
    }
    if (id === 'P4') {
      await expect(details.locator('dd').filter({ hasText: '待接入' })).toHaveCount(3)
      await expect(analysis).toContainText('暂不能判断减排来源')
      await expect(byName('低碳协同运输')).toHaveAttribute('aria-pressed', 'true')
    }
    if (id === 'P1' || id === 'P2')
      await expect(byName(cases[Number(id.slice(1)) - 1][0])).toHaveAttribute('aria-pressed', 'true')
    log.points.push({ id, state })
    if ((width === 1536 || width === 390) && ['P3', 'P4', 'P5', 'P7'].includes(id)) {
      await jump(width === 390 ? details : section)
      await shot('pareto-' + id)
    }
  }
  await combo.selectOption('P3')
  await expect(details).toContainText('6.25 L')
  await jump(section)
  log.limits = []
  for (const [kg, yuan, phrase] of [
    ['18', '100', '至少需要 18.75'],
    ['25', '100', '优选 P3、P4'],
    ['30', '100', '优选 P1、P3、P4'],
    ['25', '94', '1 个方案符合要求，优选 P4'],
    ['25', '90', '没有可行方案'],
    ['25', '-1', '非负数'],
    ['-1', '100', '非负数'],
    ['', '100', '非负数'],
  ]) {
    await cost.fill(yuan)
    await budget.fill(kg)
    await expect(status).toContainText(phrase)
    log.limits.push({ kg, yuan, outcome: await status.innerText() })
    if (['18', '25', '30'].includes(kg) && yuan === '100')
      await expect(root.getByTestId('budget-line')).toContainText(kg)
    if (kg === '18' && (width === 1440 || width === 390)) await shot('no-results')
    assert.ok((await measure()).content <= width + 1)
  }
  await byName('恢复默认值').click()
  await expect(budget).toHaveValue('25')
  await expect(cost).toHaveValue('100')
  await budget.fill('30')
  await cost.fill('99')
  await combo.selectOption('P2')
  await main.evaluate((el) => (el.scrollTop = 0))
  await p.getByRole('button', { name: '已有实验结果', exact: true }).click()
  await expect(p.getByText('政策影响与优化结果', { exact: true })).toBeVisible()
  await p.goBack()
  await expect(combo).toHaveValue('P2')
  await expect(byName('政策约束运输')).toHaveAttribute('aria-pressed', 'true')
  await expect(cost).toHaveValue('99')
  await expect(budget).toHaveValue('30')
  await p.locator('.topbar nav').getByText('对比分析', { exact: true }).click()
  await expect(p.locator('.compare-studio h1')).toHaveText('对比分析')
  await p.goBack()
  await expect(combo).toHaveValue('P2')
  await expect(budget).toHaveValue('30')
  await expect(cost).toHaveValue('99')
  assert.equal(p.url(), url)
  log.history = true
  log.hover = true
  log.evidence = true
}
