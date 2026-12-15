import { chromium, expect } from '@playwright/test'
import { build } from 'esbuild'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = 'D:/school/前端2/docs/development/个人开发记录/袁欣雨/第四轮/'
const images = root + 'screenshots/'
for (const sub of ['runtime', 'screenshots', 'evidence']) mkdirSync(root + sub, { recursive: true })
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = root + 'runtime'
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export {demoPackets,assemble} from './src/lowCarbon/providers/index.ts';export {returnCase} from './src/lowCarbon/returnCase.ts'",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { demoPackets, assemble, returnCase } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const mock = demoPackets()
const snapshot = assemble(mock)
const result = returnCase(snapshot, 'V01', 'O01')
assert.ok(result.ok)
for (const packet of Object.values(mock)) assert.deepEqual(packet.meta, mock.fleet.meta)
const road = snapshot.reports.road.value.rows
const activities = snapshot.data.activities
const driving = activities.filter((a) => a.state !== 'wait')
assert.deepEqual(road.flatMap((a) => a.activityIds).sort(), driving.map((a) => a.id).sort())
const audit = {
  source_type: mock.fleet.meta.source_type,
  meta: mock.fleet.meta,
  modules: Object.fromEntries(
    Object.entries(snapshot.reports).map(([k, v]) => [
      k,
      { status: v.status, issues: v.issues, checks: v.check.checks },
    ]),
  ),
  fleet: snapshot.data.scenarios.map((plan) => ({
    plan,
    assessment: snapshot.assessment(plan.id),
    carbon: snapshot.data.carbon.find((x) => x.scenario === plan.id),
    evidence: snapshot.reports.carbon.value.evidence[plan.id],
  })),
  result,
  roads: road,
  stops: activities.filter((a) => a.state === 'wait'),
}
writeFileSync(root + 'evidence/case-audit.json', JSON.stringify(audit, null, 2))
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
    if (width === 1536 || width === 390) {
      await p.goto('http://127.0.0.1:5257/workspace')
      await expect(p.locator('.maplibregl-canvas').first()).toBeVisible({ timeout: 30000 })
      await expect(byName('播放回放')).toBeVisible({ timeout: 30000 })
      await p.waitForTimeout(1700)
      await p.screenshot({ path: images + width + '-map.png', animations: 'disabled' })
      await p.locator('.topbar nav').getByText('节能减排', { exact: true }).click()
      await byName('低碳运输分析').click()
      test.fromWorkspace = true
    } else await p.goto(url)
    await expect(box).toBeVisible()
    await expect(summary).toContainText('同批可比')
    await expect(p.getByTestId('match-summary')).toContainText('3000 m')
    await expect(p.getByTestId('match-summary')).toContainText('600 s')
    await expect(p.getByTestId('match-summary')).not.toContainText('O09')
    await shot('first')
    await byName('返程接单演示').click()
    const demo = p.getByRole('region', { name: '返程接单演示', exact: true })
    const selectCase = async () => {
      await field('物流园').selectOption('A')
      await field('货运走廊').selectOption({ index: 1 })
      await field('返程车辆').selectOption('V01')
      await field('待配送订单').selectOption('O01')
    }
    await expect(byName('核对匹配条件')).toBeDisabled()
    await selectCase()
    await position(demo)
    await shot('order')
    await byName('核对匹配条件').click()
    await expect(demo).toContainText('M01')
    await expect(demo).toContainText('08:36:40–08:54')
    await expect(demo).toContainText('道路权限 unverified')
    await expect(demo).toContainText('独立路线复核 unverified')
    await expect(demo).toContainText('可执行标记 false')
    await position(demo)
    await shot('match')
    await byName('查看路线调整').click()
    for (const item of [
      'BASE-V01',
      'BASE-V02',
      'COOP-V01',
      '卸货',
      '取货',
      '配送',
      '返程回场',
      '600 s',
      '240 s',
    ])
      await expect(demo).toContainText(item)
    await position(demo)
    await shot('route')
    await byName('对比全车队').click()
    const table = demo.getByRole('table', { name: '三情景车队对账' })
    for (const item of ['29.58', '29.73', '18.75', '99.00', '6.25 L', '37%'])
      await expect(table).toContainText(item)
    const bridge = p.getByTestId('fleet-balance')
    for (const item of ['+2.55', '13.38', '10.83']) await expect(bridge).toContainText(item)
    await position(table)
    await shot('fleet')
    await expect(demo).toContainText('DEMO-WTW-road-v1')
    await expect(demo).toContainText('DEMO-D')
    const ledgerToggle = demo.getByText('核对协同道路与站点', { exact: true })
    await ledgerToggle.click()
    await expect(demo.getByTestId('road-total')).toHaveText('18.75 kg CO₂e')
    await ledgerToggle.click()
    await byName('生成规则摘要').click()
    const narrative = p.getByRole('region', { name: '本批规则摘要' })
    for (const item of ['10.83', 'O01', '成本增加8.4', '100%', '返程承接', '路权'])
      await expect(narrative).toContainText(item)
    await position(bridge)
    await shot('summary')
    test.presentation = {
      matrix: await table.innerText(),
      accounting: await bridge.innerText(),
      narrative: await narrative.innerText(),
    }
    await byName('查看协同分析与核算依据').click()
    await expect(field('选择候选方案')).toHaveValue('P3')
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
    const road = p.getByRole('region', { name: '道路碳流', exact: true })
    test.road = []
    for (const [id, plan, kg, wait] of [
      ['BASE', '传统独立运输', '29.55', '0.03'],
      ['POLICY', '政策约束运输', '29.55', '0.18'],
      ['COOP', '低碳协同运输', '18.75', '无等待活动'],
    ]) {
      await byName(plan).click()
      await expect(road.getByTestId('road-total')).toContainText(kg)
      await expect(road.getByTestId('road-wait')).toContainText(wait)
      await position(road)
      if (id === 'COOP') {
        const bc = road.locator('[data-road-id="BC"]')
        for (const text of ['1.80 kg CO₂e', '0.60 kg CO₂e/km', 'COOP-V01-2', '无 OSM 映射'])
          await expect(bc).toContainText(text)
        if (width < 600) await position(bc)
      }
      if (id !== 'POLICY') await shot('road-' + id)
      test.road.push([id, kg, wait])
    }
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
    const revoked = structuredClone(mock)
    revoked.matching.payload[0].validation_status = 'failed'
    await upload(revoked)
    await expect(summary).toContainText('暂停比较')
    await expect(box).not.toContainText('36.6%')
    await byName('返程接单演示').click()
    await selectCase()
    await expect(byName('核对匹配条件')).toBeDisabled()
    await expect(demo).toContainText('路线复核未通过')
    await position(demo)
    await shot('blocked')
    test.reviewDenied = true
    await byName('退出演示').click()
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
    // Replay the archived input itself and require the exact narrative from the same verified snapshot.
    await byName('返程接单演示').click()
    await selectCase()
    await byName('核对匹配条件').click()
    await byName('查看路线调整').click()
    await byName('对比全车队').click()
    await byName('生成规则摘要').click()
    await expect(narrative).toContainText(result.narrative)
    test.replayedTimestamp = mock.fleet.meta.calculation_timestamp
    await byName('退出演示').click()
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
