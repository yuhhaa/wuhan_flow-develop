// Run from web/ with the integrated development server already listening on 5257.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const docs = '../docs/'
const baseline = docs + 'development/platform-integration/evidence/'
const output = docs + 'development/个人开发记录/袁欣雨/第一轮/evidence/platform-smoke.json'
const od = 'OD1167'
const origin = 'http://127.0.0.1:5257'
const report = { origin, od, passed: false }

// The frozen evidence CSVs below contain only identifiers, hashes and numbers.
function references(path) {
  const [head, ...rows] = readFileSync(path, 'utf8').trim().split(/\r?\n/)
  const keys = head.split(',')
  return rows
    .filter((row) => row.startsWith(od + ','))
    .map((row) => {
      const values = row.split(',')
      return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
    })
}
const expected = references(baseline + 'route-replay.csv')
const audits = references(docs + 'optimization/universal-od-research/phase2-4/evidence/route-audits.csv')
assert.equal(expected.length, 2)
assert.equal(audits.length, 4)

function checkPlan(mode, data) {
  const ref = expected.find((row) => row.mode === mode)
  assert.equal(data.mode, mode)
  assert.equal(data.requestSha256, ref.requestHash)
  assert.equal(data.modelSha256, ref.model)
  const results = []
  for (const key of ['S0', 'S1', 'S2']) {
    const scenario = data.scenarios[key]
    assert.equal(scenario?.status ?? data.status, ref[key])
    for (const [i, route] of (scenario?.routes ?? []).entries()) {
      const old = audits.find(
        (row) => row.mode === mode && row.scenario === key && Number(row.rank) === i + 1,
      )
      assert.equal(route.hash, old.hash)
      assert.equal(route.audit.edges, Number(old.edges))
      assert.equal(route.edges.length, route.audit.edges)
      const conflicts = route.policyConflicts.length
      if (key !== 'S0') assert.equal(conflicts, 0)
      else assert.ok(conflicts > 0)
      results.push({ scenario: key, rank: i + 1, hash: route.hash, edges: route.audit.edges, conflicts })
    }
  }
  assert.equal(results.length, Number(ref.verified))
  const edges = results.reduce((n, route) => n + route.edges, 0)
  assert.equal(edges, Number(ref.edges))
  return { status: data.status, requestHash: data.requestSha256, model: data.modelSha256, edges, results }
}

// Load after checking the archived input paths. Do not use the old save/shot writers.
const { open, init } = await import('../../scripts/platform/browser.mjs')
const browser = await open()
try {
  const { p, errors, network, foreign, ready, markers, nav } = await init(browser, 5257)
  const button = (name) => p.getByRole('button', { name, exact: true })
  Object.assign(report, { browser: browser.version(), errors, network, foreign })
  await ready()
  const before = await markers()
  await button('播放回放').click()
  await p.waitForFunction(
    (start) =>
      window.cl.playing &&
      window.cl.time > start &&
      JSON.parse(document.querySelector('.map-canvas').dataset.particles || '{}').represented > 0,
    before.clock,
  )
  const moving = await markers()
  assert.ok(moving.sameMap && moving.playing && moving.vehicles > 0)
  await button('暂停回放').click()
  report.playback = {
    from: before.clock,
    to: moving.clock,
    vehicles: moving.vehicles,
    represented: moving.represented,
  }

  const toggle = p.getByLabel('切换二维/三维', { exact: true })
  assert.equal(before.three, false)
  const tile = p.waitForResponse((r) => r.url().startsWith(origin + '/geo/city-v1/sim/') && r.ok())
  await toggle.click()
  await tile
  await p.locator('.nature-controls').waitFor()
  await p.waitForFunction(() => !window.m.isMoving() && !!window.m.getLayer('wuhan-city-landmarks'))
  const city = await markers()
  await toggle.click()
  await p.waitForFunction(() => !window.m.isMoving() && !window.m.getLayer('wuhan-city-landmarks'))
  const back = await markers()
  const states = [before, city, back]
  assert.ok(states.every((s) => s.sameMap && s.canvases === 1))
  report.map = {
    sameMap: true,
    three: states.map((s) => s.three),
    sources: city.mounted,
    tile: (await tile).status(),
  }

  await nav('运输规划')
  await p.locator('.wf-desk footer').filter({ hasText: '核对' }).waitFor()
  await p.locator('.wf-cases summary').click()
  await button('载入起终点').click()
  await p.locator('.wf-desk footer').filter({ hasText: '核对车型' }).waitFor()
  assert.equal(await p.getByLabel('原始 OD 编号').inputValue(), od)
  assert.equal(await button('检查货车通行').getAttribute('aria-pressed'), 'true')
  assert.ok(await button('规划路线').isDisabled())
  assert.ok((await p.locator('.wf-end .wf-ok:disabled').count()) > 0)
  // The UI blocks unverified endpoints. Also check that the server rejects the same request.
  const strict = await p.evaluate(async (id) => {
    async function post(operation, body) {
      const response = await fetch('/api/routing/v24/' + operation, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw Error(operation + ' ' + response.status)
      return response.json()
    }
    return post('plan', await post('case', { id, mode: 'strict' }))
  }, od)
  report.strict = { blockedByUI: true, ...checkPlan('strict', strict) }
  assert.equal(strict.status, 'truck_positive_missing')
  await button('模拟试算').click()
  await p.getByLabel('确认起点方向').click()
  await p.getByLabel('确认终点方向').click()
  const reply = p.waitForResponse(origin + '/api/routing/v24/plan', { timeout: 180000 })
  await button('规划模拟路线').click()
  const response = await reply
  assert.equal(response.status(), 200)
  report.simulation = checkPlan('simulation', await response.json())
  await p.locator('.wf-results tbody tr').nth(2).waitFor()

  await nav('节能减排')
  await p.locator('h2:visible').filter({ hasText: '政策影响与优化结果' }).waitFor()
  assert.equal(p.url(), origin + '/assessment')
  report.assessment = await p.locator('h1:visible').first().innerText()
  assert.equal(report.assessment, '节能减排评估')
  await nav('对比分析')
  const selector = p.getByLabel('地图查看情景', { exact: true })
  await selector.selectOption('baseline')
  assert.equal(await selector.inputValue(), 'baseline')
  await selector.selectOption('policy')
  assert.equal(await selector.inputValue(), 'policy')
  assert.equal(p.url(), origin + '/compare')
  report.compare = await p.locator('.compare-studio h1').innerText()
  assert.equal(report.compare, '对比分析')
  assert.deepEqual([errors, network, foreign], [[], [], []])
  report.passed = true
  console.log('Playback, 2D/3D, OD1167, assessment and comparison passed')
} catch (e) {
  report.failure = String(e).slice(0, 600)
  throw e
} finally {
  await browser.close()
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
}
