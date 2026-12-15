// Run with node from web/, with the unified server running on loopback.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
const out = '../docs/development/个人开发记录/袁欣雨/第一轮/evidence/'
mkdirSync(out, { recursive: true })
const base = 'http://127.0.0.1:5257'
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
})
const result = { browser: browser.version(), base, checks: [] }
try {
  for (const [name, width, height] of [
    ['desktop', 1536, 1024],
    ['mobile', 390, 844],
    ['compact', 360, 780],
    ['tablet', 820, 1024],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      serviceWorkers: 'block',
      hasTouch: width < 900,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.url().startsWith(base) && r.status() >= 400)
        errors.push([new URL(r.url()).pathname, r.status()])
    })
    p.setDefaultTimeout(12000)
    await p.addInitScript(() => {
      for (const v of ['v1', 'v2']) sessionStorage.setItem('wf.freight-intro.' + v, '1')
    })
    await p.goto(base + '/assessment')
    const btn = (name) => p.getByRole('button', { name, exact: true })
    await expect(p.getByText('政策影响与优化结果', { exact: true })).toBeVisible({ timeout: 20000 })
    await btn('低碳运输分析').click()
    const panel = p.getByTestId('fleet-analysis')
    await expect(panel).toBeVisible()
    assert.equal(p.url(), base + '/assessment?view=low-carbon')
    const overview = p.getByTestId('overview')
    const shot = async (suffix) => {
      await p.waitForTimeout(200)
      await p.screenshot({ path: out + name + suffix + '.png' })
    }
    const main = p.locator('main.page')
    await expect(overview).toContainText('18.75')
    await expect(overview).toContainText('kg CO₂e')
    await expect(panel).toContainText('模拟数据')
    if (['desktop', 'mobile'].includes(name)) await shot('')
    for (const [mode, kg, km] of [
      ['基准运输', '29.58', '45.0'],
      ['政策约束', '29.73', '45.0'],
      ['低碳协同优化', '18.75', '27.0'],
    ]) {
      await btn(mode).click()
      await expect(overview).toContainText(kg)
      await expect(overview).toContainText(km)
    }
    await expect(panel).toContainText('累计车时减少30 分钟')
    await panel.getByText('核算依据', { exact: true }).click()
    await expect(panel.getByText(/AttributionResult.ATT01/)).toBeVisible()
    await panel.getByText('核算依据', { exact: true }).click()
    const budget = p.getByRole('spinbutton', { name: '碳预算' })
    const status = panel.getByRole('status')
    await expect(status).toContainText('3 / 8 可行 · 非支配 P3、P4')
    const detail = p.getByTestId('candidate')
    for (const id of ['P1', 'P2', 'P3', 'P6', 'P7', 'P8', 'P5', 'P4']) {
      const target = p.getByRole('button', { name: new RegExp('^候选 ' + id + ' ') })
      if (width < 900) await target.tap()
      else await target.click()
      await expect(detail.locator('p')).toContainText(id + ' ·')
      if (id === 'P7') await expect(detail).toContainText('道路权限待核')
      if (id === 'P4') await expect(detail).toContainText('待接入')
    }
    await main.evaluate((el) => (el.scrollTop = el.scrollHeight))
    if (['desktop', 'mobile'].includes(name)) await shot('-budget')
    for (const [v, msg] of [
      ['18', '没有可行'],
      ['18.75', '1 / 8 可行'],
      ['30', '非支配 P1、P3、P4'],
      ['-1', '非负'],
      ['', '非负'],
    ]) {
      await budget.fill(v)
      await expect(status).toContainText(msg)
    }
    await btn('重置碳预算').click()
    await expect(budget).toHaveValue('25')
    await p.getByLabel('选择候选方案').selectOption('P3')
    await expect(detail).toContainText('6.25 L')
    await btn('政策约束').click()
    await expect(detail.locator('p')).toContainText('P2 ·')
    await expect(budget).toHaveValue('25')
    const layout = await main.evaluate((el) => ({
      view: el.clientWidth,
      content: el.scrollWidth,
      documentWidth: document.documentElement.scrollWidth,
    }))
    console.log(name, layout, errors)
    if (layout.documentWidth > width + 1)
      console.log(
        await p.evaluate(() =>
          Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
            .slice(0, 12)
            .map((el) => [el.tagName, el.className, el.getBoundingClientRect().right]),
        ),
      )
    assert.ok(layout.content <= layout.view + 1 && layout.documentWidth <= width + 1)
    await btn('已有实验结果').click()
    await expect(p.getByText('政策影响与优化结果', { exact: true })).toBeVisible()
    await p.goBack()
    await expect(panel).toBeVisible()
    assert.deepEqual(errors, [])
    result.checks.push({
      name,
      width,
      height,
      layout,
      scenarios: 3,
      points: 8,
      budgets: [25, 18, 18.75, 30, -1, null],
      evidence: true,
      history: true,
      errors,
    })
    await p.close()
  }
  writeFileSync(out + 'analysis-browser.json', JSON.stringify(result, null, 2))
} finally {
  await browser.close()
}
