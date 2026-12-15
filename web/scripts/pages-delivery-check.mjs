import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';

const out = process.argv.includes('--final')
  ? '../docs/screenshots/region-traffic-pages-final'
  : '../docs/screenshots/region-traffic-pages';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.routeWebSocket('**/*', ws => ws.close());
const report = { browser: browser.version(), checks: [], errors: [], shots: [], startedAt: new Date().toISOString() };
page.on('pageerror', e => report.errors.push(e.message));
const click = name => page.getByRole('button', { name, exact: true }).click();
const nav = name => page.getByRole('link', { name, exact: true }).click();
const shot = async name => { const file = out + '/' + name + '.png'; await page.screenshot({ path: file, fullPage: true }); report.shots.push(file); };
const pass = name => { report.checks.push(name); console.log('PASS ' + name); };
const ready = () => page.waitForFunction(() => { const el = document.querySelector('.map-canvas'); const app = el?.__wuhanApp; if (app) window.__acceptanceStore = app; return app?.getState().active?.dailyPair && app.getState().status !== 'loading'; }, null, { timeout: 180000 });
try {
  await page.goto('http://127.0.0.1:5194/workspace?dataset=demo_wuhan_daily_v1');
  await ready();
  report.initial = await page.evaluate(() => {
    const state = window.__acceptanceStore.getState();
    return { dataset:state.manifest.dataset_id,version:state.manifest.data_version,regionVersion:state.active.regionVersion,
      vehicles:state.snapshot.stats.vehicles.value,filter:state.filter,
      regions:state.regions.map(r=>({code:r.properties.code,type:r.geometry.type,semantic:r.properties.semantic_type})) };
  });
  await nav('对比分析');
  await expect(page.locator('.result-table')).toBeVisible();
  const original = await page.locator('.result-table').innerText();
  await page.getByLabel('分析车型', { exact: true }).selectOption('heavy');
  await expect.poll(() => page.locator('.result-table').innerText()).not.toBe(original);
  await page.getByLabel('分析车型', { exact: true }).selectOption('');
  await expect.poll(() => page.locator('.result-table').innerText()).toBe(original);
  await shot('compare-initial-current');
  pass('compare computes reproducible filtered paired results');
  await nav('环境与情景');
  await click('环境分析');
  await click('运行计算');
  await expect(page.locator('.environment-results')).toBeVisible();
  report.emissions = await page.locator('.environment-results').innerText();
  await shot('environment-initial-current');
  await page.getByLabel('污染物', { exact: true }).selectOption('NOx');
  await click('运行计算');
  await expect(page.getByRole('alert')).toContainText('缺少');
  await expect(page.locator('.environment-results')).toHaveCount(0);
  await page.getByLabel('污染物', { exact: true }).selectOption('CO2');
  await click('运行计算');
  await page.getByLabel('分析车型', { exact: true }).selectOption('heavy');
  await page.waitForFunction(() => window.__acceptanceStore.getState().status !== 'loading');
  await page.getByLabel('分析车型', { exact: true }).selectOption('');
  await page.waitForFunction(() => window.__acceptanceStore.getState().status !== 'loading');
  await expect(page.locator('.environment-results')).toHaveCount(0);
  await click('运行计算');
  await expect(page.locator('.environment-results')).toBeVisible();
  pass('environment runs CO2 calculation and blocks unsupported pollutant');
  pass('returning to an earlier filter requires a result tied to the newly committed query');
  await click('交通情景');
  await page.getByLabel('交通活动规模', { exact: true }).fill('1');
  await click('运行交通情景');
  await expect(page.getByRole('alert')).toContainText('24—960');
  await page.getByLabel('交通活动规模', { exact: true }).fill('48');
  await click('运行交通情景');
  await expect(page.getByRole('status')).toContainText('completed', { timeout: 180000 });
  const result = await page.locator('.result-table').innerText();
  await click('运行交通情景');
  await expect(page.getByRole('status')).toContainText('completed', { timeout: 180000 });
  expect(await page.locator('.result-table').innerText()).toBe(result);
  expect(await page.getByLabel('历史运行', { exact: true }).locator('option').count()).toBe(2);
  pass('scenario validates invalid input, executes local routing, retains reproducible history');
  for (const [w, h] of [[1920,1080], [1440,900], [1366,768]]) {
    await page.setViewportSize({ width: w, height: h });
    await nav('对比分析'); await shot('compare-' + w);
    await nav('环境与情景'); await click('交通情景'); await shot('scenario-' + w);
    await click('环境分析'); await click('运行计算'); await shot('environment-' + w);
    await nav('数据配置'); await shot('datasets-' + w);
    const overflow = await page.locator('main.page').evaluate(el => ({client:el.clientWidth,scroll:el.scrollWidth}));
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
  }
  pass('three desktop viewports keep four non-map flows accessible');
  await nav('环境与情景'); await click('交通情景');
  await page.locator('main.page').evaluate(el => el.scrollTop = el.scrollHeight);
  await shot('scenario-result-and-history');
  await nav('数据配置');
  await page.locator('summary').filter({hasText:'CSV / 结构化 JSON'}).click();
  await page.getByLabel('跨格式文件', { exact: true }).setInputFiles('public/packages/sample-import.csv');
  await page.getByLabel('确认坐标时间与速度约定', { exact: true }).check();
  await click('校验跨格式草稿');
  await expect(page.getByRole('heading', {name:/实际校验：40/})).toBeVisible();
  await shot('datasets-actual-import');
  await expect(page.getByText('正在加载二维预览…', {exact:true})).toHaveCount(0, { timeout: 30000 });
  await page.locator('.preview-map-wrap').scrollIntoViewIfNeeded();
  await shot('datasets-actual-preview');
  await page.getByLabel('确认导入警告', { exact: true }).check();
  await click('确认启用并设为当前数据集');
  await page.waitForFunction(() => document.querySelector('.map-canvas')?.__wuhanApp.getState().active?.manifest.dataset_id.startsWith('demo_import_'));
  await nav('对比分析');
  await expect(page.getByRole('heading', { name:'当前数据没有配对政策行程',exact:true })).toBeVisible();
  await nav('环境与情景'); await click('环境分析'); await click('运行计算');
  await expect(page.getByRole('alert')).toContainText('没有可比');
  await expect(page.locator('.environment-results')).toHaveCount(0);
  pass('actual CSV validation and activation switches all analysis pages without fabricated imported policy results');
  expect(report.errors).toEqual([]);
} catch (e) {
  report.failure = String(e.stack); await shot('failure'); process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(out + '/browser-report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}
