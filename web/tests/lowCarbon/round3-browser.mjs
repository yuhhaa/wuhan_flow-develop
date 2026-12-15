import { chromium, expect } from '@playwright/test'
import { build } from 'esbuild'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = 'D:/school/前端2/docs/development/个人开发记录/袁欣雨/第三轮/'
const images = root + 'screenshots/'
for (const sub of ['runtime', 'screenshots', 'evidence']) mkdirSync(root + sub, { recursive: true })
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = root + 'runtime'
const bundle = await build({
  entryPoints: ['src/lowCarbon/providers/index.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { demoPackets } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const mock = demoPackets()
writeFileSync(root + 'evidence/example-batch.json', JSON.stringify(mock, null, 2))
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--disable-background-networking',
  ],
})
const report = { browser: browser.version(), checks: [], errors: [], passed: false }
const url = 'http://127.0.0.1:5257/assessment?view=low-carbon'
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
      hasTouch: width < 900,
      serviceWorkers: 'block',
    })
    p.setDefaultTimeout(12000)
    const test = { width, height, scenarios: [], limits: [], points: [], maxOverflow: 0 }
    report.checks.push(test)
    p.on('pageerror', (err) => report.errors.push(err.message.slice(0, 240)))
    p.on('response', (r) => {
      if (r.url().startsWith('http://127.0.0.1:5257/') && r.status() >= 400)
        report.errors.push(new URL(r.url()).pathname)
    })
    const box = p.getByTestId('fleet-analysis')
    const byName = (name) => p.getByRole('button', { name, exact: true })
    const field = (name) => p.getByLabel(name, { exact: true })
    const summary = p.getByTestId('batch-summary')
    const status = p.locator('[aria-label="碳预算与方案选择"] [role="status"]')
    const position = (loc) => loc.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }))
    async function checkWidth() {
      const overflow = await p
        .locator('main.page')
        .evaluate((e) =>
          Math.max(e.scrollWidth - e.clientWidth, document.documentElement.scrollWidth - innerWidth),
        )
      test.maxOverflow = Math.max(test.maxOverflow, overflow)
      assert.ok(overflow <= 1, 'overflow ' + overflow + ' on ' + width)
    }
    async function shot(id) {
      await p.waitForTimeout(180)
      await checkWidth()
      await p.screenshot({ path: images + width + '-' + id + '.png', animations: 'disabled' })
    }
    await p.addInitScript(() => {
      for (const v of ['v1', 'v2']) sessionStorage.setItem('wf.freight-intro.' + v, '1')
    })
    await p.goto(url)
    await expect(box).toBeVisible()
    await expect(summary).toContainText('同批可比')
    await expect(p.getByTestId('match-summary')).toContainText('3000 m')
    await expect(p.getByTestId('match-summary')).toContainText('600 s')
    await expect(p.getByTestId('match-summary')).not.toContainText('O09')
    await shot('first')
    for (const [name, id, kg] of [
      ['传统独立运输', 'P1', '29.58'],
      ['政策约束运输', 'P2', '29.73'],
      ['低碳协同运输', 'P3', '18.75'],
    ]) {
      await byName(name).click()
      await expect(p.getByTestId('overview')).toContainText(kg)
      await expect(field('选择候选方案')).toHaveValue(id)
      await expect(summary).toContainText('完成率 100%')
      await expect(summary).toContainText('返程匹配 ' + (id === 'P3' ? '模拟' : '不适用'))
      await expect(p.getByRole('region', { name: '方案分析' })).toContainText(name)
      test.scenarios.push({ name, id, kg })
    }
    const trace = p.getByRole('region', { name: '批次联动' })
    const open = p.getByText('数据核验与业务明细', { exact: true })
    await open.click()
    await position(trace)
    await expect(trace).toContainText('COOP-V01-3')
    await expect(trace).toContainText('mock-road-1 / CD')
    await expect(trace.locator('[data-status=mock]')).toHaveCount(5)
    await shot('trace')
    await open.click()
    const basis = p.getByText('核算依据', { exact: true })
    await basis.click()
    await expect(box.getByText('计算公式', { exact: true })).toBeVisible()
    await basis.click()
    for (const [kg, label] of [
      ['18', '至少需要 18.75'],
      ['25', '优选 P3、P4'],
      ['30', '优选 P1、P3、P4'],
      ['25', '优选 P3、P4'],
    ]) {
      await field('碳预算').fill(kg)
      await expect(status).toContainText(label)
      test.limits.push([kg, await status.innerText()])
    }
    for (const [point, state] of [
      ['P4', 'front'],
      ['P5', 'dominated'],
      ['P7', 'pending'],
      ['P3', 'front'],
    ]) {
      const dot = box.locator('[data-candidate="' + point + '"]')
      if (width <= 820) await dot.tap()
      else await dot.click()
      await expect(p.getByTestId('candidate')).toHaveAttribute('data-state', state)
      test.points.push([point, state])
    }
    await field('成本上限').fill('94')
    await expect(status).toContainText('优选 P4')
    await field('碳预算').fill('30')
    await field('选择候选方案').selectOption('P2')
    await byName('已有实验结果').click()
    await expect(p.getByText('政策影响与优化结果', { exact: true })).toBeVisible()
    await p.goBack()
    await expect(field('成本上限')).toHaveValue('94')
    await expect(field('选择候选方案')).toHaveValue('P2')
    await p.locator('.topbar nav').getByText('对比分析', { exact: true }).click()
    await expect(p.locator('.compare-studio h1')).toHaveText('对比分析')
    await p.goBack()
    await expect(field('碳预算')).toHaveValue('30')
    test.history = true
    await field('当前批次').selectOption('access')
    await expect(summary).toContainText('暂停比较')
    await expect(box).toContainText('O09')
    await expect(box).toContainText('暂无法判断 1 单')
    await expect(box).not.toContainText('10.83')
    await expect(box).not.toContainText('18.75')
    await shot('pending')
    await p.reload()
    await expect(field('当前批次')).toHaveValue('access')
    await byName('切回模拟批次').click()
    await expect(field('成本上限')).toHaveValue('94')
    await expect(field('选择候选方案')).toHaveValue('P2')
    await byName('低碳协同运输').click()
    await byName('恢复默认值').click()
    test.separateBatches = true
    await field('当前批次').selectOption('file')
    const upload = async (value) =>
      field('本地批次文件').setInputFiles({
        name: 'batch.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(value)),
      })
    const other = structuredClone(mock)
    other.carbon.meta.network_version = 'different'
    await upload(other)
    await expect(summary).toContainText('暂停比较')
    await expect(box).toContainText('路网版本不一致')
    await expect(box).not.toContainText('36.6%')
    await open.click()
    await p.getByText('分模块查看原始数据', { exact: true }).click()
    await field('数据模块').selectOption('carbon')
    await expect(box.locator('pre')).toContainText('different')
    await expect(box.locator('pre')).toContainText('18.75')
    await position(trace)
    await shot('mismatch')
    await upload(mock)
    await expect(summary).toContainText('同批可比')
    test.file = true
    // Synthetic same-origin endpoint fixtures exercise transport separately from the real platform.
    let packet = mock
    await p.route('**/api/low-carbon/v1/batches/**', (route) => {
      const k = route.request().url().split('/').pop()
      return route.fulfill({ json: packet[k] })
    })
    await field('当前批次').selectOption('live')
    await field('业务批次编号').fill('DEMO-COOP')
    await byName('读取批次').click()
    await expect(summary).toContainText('碳核算 模拟')
    await expect(summary).toContainText('同批可比')
    packet = { ...mock, fleet: { message: 'HTTP 200' } }
    await byName('读取批次').click()
    await expect(p.getByTestId('batch-unavailable')).toContainText('校验失败')
    await expect(box).toHaveCount(0)
    await byName('切回模拟批次').click()
    await expect(summary).toContainText('同批可比')
    await expect(box).toContainText('10.83')
    test.mockedHTTP = true
    await checkWidth()
    await p.close()
    console.log(width, 'passed')
  }
  assert.deepEqual(report.errors, [])
  report.passed = true
} finally {
  writeFileSync(root + 'evidence/edge.json', JSON.stringify(report, null, 2))
  await browser.close()
}
