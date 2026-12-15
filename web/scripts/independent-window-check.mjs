import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
const fleet = Number(process.argv.find(v => v.startsWith('--fleet='))?.split('=')[1] || 384);
const out = `../docs/screenshots/citywide-traffic/independent-window-${fleet}`;
await fs.mkdir(out, { recursive: true });
const report = { fleet, checks: [], requests: [], errors: [], frames: [] };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.addInitScript(fleet => localStorage.setItem('wuhan-flow-replay-date-v1', JSON.stringify({ schema: 2, source_kind: 'synthetic', input: { date: '2026-10-18', fleet, seed: 20261018, policyStart: 7, policyEnd: 19, restriction: 'occupancy' } })), fleet);
  const held = [];
  let release = false;
  await page.route('**/*policy-index.json.gz', async route => {
    report.requests.push({ kind: 'held-index', at: Date.now(), url: route.request().url() });
    if (!release) await new Promise(resolve => held.push(resolve));
    await route.continue();
  });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('request', request => { if (request.url().includes('/demo/')) report.requests.push({ kind: 'resource', at: Date.now(), url: request.url() }); });
  await page.goto(process.env.CHECK_URL || 'http://127.0.0.1:5196/workspace');
  await page.waitForFunction(() => {
    const h = document.querySelector('.map-canvas'), a = h?.__wuhanApp?.getState(), w = h?.__wuhanWindow?.getState();
    return a?.active?.activityIndexReady === false && w?.status === 'ready' && document.querySelector('.timeline');
  }, null, { timeout: 120000 });
  const read = () => page.evaluate(() => {
    const h = document.querySelector('.map-canvas'), a = h.__wuhanApp.getState(), c = h.__wuhanClock, w = h.__wuhanWindow.getState(), m = h.__wuhanMap;
    const layer = h.__wuhanOverlay._deck.props.layers.find(l => l.id === 'traffic-heads');
    return { date: a.active.odSchedule.daily.input.date, origin: a.manifest.time_origin_ms, indexReady: a.active.activityIndexReady, fullSegments: a.active.segments.length, status: a.status, selectionState: a.snapshot.selection_state, reason: a.snapshot.selection_reason, metrics: a.snapshot.stats, worldMetrics: a.worldSnapshot.stats, time: c.time, playing: c.playing, query: a.worldSnapshot.query_id, focusVersion: a.focusVersion, window: [w.start, w.end], windowSegments: w.schedule?.segments.length, heads: (layer?.props.data || []).map(p => { const position = layer.props.getPosition(p), q = m.project(position); return { id: p.id, representativeId: p.representativeId, position, screen: [q.x, q.y], weight: p.weight, speed: p.speed }; }) };
  });
  report.initial = await read();
  expect(report.initial.status).toBe('partial');
  expect(report.initial.selectionState).toBe('index_loading');
  expect(report.initial.fullSegments).toBe(0);
  for (const key of ['vehicles', 'trips', 'segments', 'passages', 'meanSpeed']) expect(report.initial.metrics[key]).toMatchObject({ value: null, status: 'loading' });
  report.checks.push('日index请求被真实阻断时，独立首窗已激活、时间轴可用，业务指标保持null/loading');
  await page.evaluate(() => {
    const h = document.querySelector('.map-canvas');
    window.__independentConfig = h.__wuhanApp.getState().active;
    window.__independentMap = h.__wuhanMap;
    h.__wuhanMap.jumpTo({ center: [114.30, 30.59], zoom: 12.5, pitch: 20 });
    h.__wuhanClock.seek(28860);
  });
  await page.waitForFunction(() => { const w = document.querySelector('.map-canvas').__wuhanWindow.getState(); return w.start === 28800 && w.status === 'ready'; }, null, { timeout: 120000 });
  await page.getByLabel('播放倍速', { exact: true }).selectOption('10');
  await page.getByRole('button', { name: '播放回放', exact: true }).click();
  for (const [i, time] of [28860, 28890, 28920].entries()) {
    await page.waitForFunction(time => document.querySelector('.map-canvas').__wuhanClock.time >= time, time);
    report.frames.push(await read());
    await page.screenshot({ path: `${out}/index-blocked-play-${i}.png` });
  }
  await page.getByRole('button', { name: '暂停回放', exact: true }).click();
  const first = report.frames[0], last = report.frames.at(-1);
  report.movements = first.heads.flatMap(a => { const b = last.heads.find(b => b.id === a.id); return b ? [{ id: a.id, representativeId: a.representativeId, from: a.position, to: b.position, pixels: Math.hypot(b.screen[0] - a.screen[0], b.screen[1] - a.screen[1]) }] : []; });
  expect(report.movements.some(m => m.pixels > .1)).toBe(true);
  expect(last.indexReady).toBe(false);
  expect(last.worldMetrics.vehicles.value).toBeNull();
  report.checks.push('完整index仍被阻断，08:01窗口可主动10×连续播放，稳定代表产生实际地理/屏幕位移');
  const paused = await read();
  release = true; held.splice(0).forEach(resolve => resolve());
  await page.waitForFunction(() => { const a = document.querySelector('.map-canvas').__wuhanApp.getState(); return a.active.activityIndexReady === true && a.snapshot.activity_index_status === 'ready' && a.worldSnapshot.activity_index_status === 'ready'; }, null, { timeout: 120000 });
  report.afterIndex = await read();
  expect(report.afterIndex.time).toBeCloseTo(paused.time, 4);
  expect(report.afterIndex.focusVersion).toBe(paused.focusVersion);
  expect(report.afterIndex.playing).toBe(false);
  expect(report.afterIndex.metrics.vehicles.value).toBe(fleet);
  expect(await page.evaluate(() => { const h = document.querySelector('.map-canvas'); return h.__wuhanMap === window.__independentMap && h.__wuhanApp.getState().active === window.__independentConfig; })).toBe(true);
  await page.screenshot({ path: `${out}/full-index-ready.png` });
  report.checks.push('解除阻断后完整统计原位生效：同一可信config/Map、时刻和相机版本不变');
  for (const date of ['2026-10-19', '2026-10-24', '2026-10-18']) {
    await page.getByLabel('回放日期', { exact: true }).fill(date);
    await page.waitForFunction(date => {
      const h = document.querySelector('.map-canvas'), a = h.__wuhanApp.getState(), w = h.__wuhanWindow.getState();
      return a.active.odSchedule.daily.input.date === date && a.active.activityIndexReady && a.snapshot.activity_index_status === 'ready' && w.configId === a.active.id && w.status === 'ready';
    }, date, { timeout: 120000 });
    const result = await read();
    expect(result.origin).toBe(Date.parse(`${date}T00:00:00+08:00`));
    report.dates ||= []; report.dates.push({ date: result.date, origin: result.origin, metrics: result.metrics, time: result.time });
  }
  report.checks.push('三个日期切换及切回后独立窗口、fullindex统计与Shanghai日期原点一致');
  expect(report.requests.filter(r => r.url?.includes('/baseline-'))).toEqual([]);
  expect(report.errors).toEqual([]);
  report.completed = true;
} catch (error) { report.failure = error.stack; process.exitCode = 1; }
finally { await fs.writeFile(`${out}/browser-report.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ checks: report.checks, errors: report.errors, failure: report.failure })); }
