// Run from web with an isolated output root on D: as argv[2].
// This test reads the live UI and MapLibre sources. It never writes application state directly.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const root = path.resolve(process.argv[2])
assert.equal(path.parse(root).root.toUpperCase(), 'D:\\')
const runtime = path.join(root, 'runtime/routing')
const out = path.join(root, 'evidence/routing')
const files = path.join(out, 'downloads')
const shots = path.join(out, 'screenshots')
for (const dir of [runtime, out, files, shots]) fs.mkdirSync(dir, { recursive: true })
Object.assign(process.env, { TEMP: runtime, TMP: runtime, TMPDIR: runtime })
const browser = await chromium.launch({
  channel: 'msedge', headless: true, downloadsPath: runtime,
  args: ['--disable-background-networking','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
})
const origin = process.argv[3] || 'http://127.0.0.1:5257'
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', acceptDownloads: true,
})
await page.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
await page.routeWebSocket('**', () => {})
await page.addInitScript(() => {
  for (const rev of [1,2]) sessionStorage.setItem('wf.freight-intro.v' + rev,'1')
})
const log = { browser: browser.version(), checks: {}, pageErrors: [], downloads: [], requests: [] }
page.on('pageerror', err => log.pageErrors.push(err.message))
const loc = s => page.locator(s)
const button = name => page.getByRole('button', { name, exact: true })
const label = name => page.getByLabel(name, { exact: true })
const click = name => button(name).click()
const panel = text => loc('.wf-desk footer [role=status]').filter({ hasText: text }).waitFor()
const shot = file => page.screenshot({ path: path.join(shots, file + '.png') })
const save = async (name, file) => {
  const [d] = await Promise.all([page.waitForEvent('download'), click(name)])
  await d.saveAs(path.join(files,file))
  log.downloads.push({ file, suggested: d.suggestedFilename() })
}
const read = () => page.evaluate(() => {
  const s = window.journey(), report = s.past ? s.archive : s.live
  return {
    plan:s.plan, rank:s.rank, edge:s.edge, elapsed:s.elapsed, playing:s.running, past:s.past,
    live:s.live?.requestSha256 ?? null, archive:s.archive?.requestSha256 ?? null,
    hash:report?.scenarios[s.plan]?.routes[s.rank]?.witnessSha256 ?? null, error:s.error,
    sameMap:window.plannerMap === s.map, hasRaw:!!s.raw,
  }
})
const getFeatures = name => page.evaluate(async id =>
  (await window.journey().map.getSource('wf-' + id).getData()).features, name)
const camera = async () => {
  await page.waitForFunction(() => !window.journey().map.isMoving())
  return page.evaluate(() => {
    const m = window.journey().map
    return { center: m.getCenter().toArray(), zoom:m.getZoom(), pitch:m.getPitch(), bearing:m.getBearing() }
  })
}
function sameCamera(a,b) {
  for (const key of ['zoom','pitch','bearing']) assert(Math.abs(a[key] - b[key]) < 1e-6,key)
  for (const axis of [0,1]) assert(Math.abs(a.center[axis]-b.center[axis]) < 1e-6,'center')
}
async function endpointState() {
  return loc('.wf-end').evaluateAll(ends => ends.map(end => ({
    point: end.querySelector('input').value, choice: end.querySelector('select').value,
    road: end.querySelector('select').selectedOptions[0]?.textContent,
    confirmed: end.querySelector('.wf-ok')?.textContent.includes('已确认') ?? false,
  })))
}
async function plan() {
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url() === origin + '/api/routing/v24/plan',{ timeout:90000 }),
    click('规划模拟路线'),
  ])
  assert.equal(res.status(),200)
  const data = await res.json()
  assert.deepEqual(data.request,res.request().postDataJSON())
  await page.waitForFunction(id => window.journey().live?.requestSha256 === id, data.requestSha256)
  await loc('.wf-results').waitFor()
  log.requests.push({ request: data.requestSha256, status: data.status, model: data.modelSha256,
    policies:data.request.rules.map(r => [r.id,r.start,r.end,r.margin]),
    origin:data.request.origin, destination:data.request.destination })
  return data
}
async function emptyRoute() {
  await page.waitForFunction(() => !window.journey().live && !window.journey().raw)
  const s = await read()
  assert.equal(s.archive,null)
  assert(!s.playing && s.elapsed === 0 && s.edge === null)
  assert.equal(await loc('.wf-results').count(),0)
  for (const layer of ['current','base','zones','hits','moving'])
    assert.equal((await getFeatures(layer)).length,0,layer)
  return s
}
async function confirmBoth() {
  await click('确认起点方向')
  assert(await button('规划模拟路线').isDisabled())
  await click('确认终点方向')
}
async function check(name,fn) {
  const entry = log.checks[name] = {}
  try {
    await fn(entry)
    entry.passed = true
    console.log(name, 'passed')
  } catch (e) {
    entry.passed = false
    entry.failure = String(e).slice(0,500)
    await shot('failure-' + name)
    throw e
  } finally {
    fs.writeFileSync(path.join(out,'flow.json'),JSON.stringify(log,null,2))
  }
}

try {
  await page.goto(origin + '/routing', { waitUntil:'domcontentloaded' })
  await panel('核对')
  await page.waitForFunction(() => !!document.querySelector('.map-canvas')?.__wuhanMap)
  await page.evaluate(async () => {
    const module = performance.getEntriesByType('resource').find(e => e.name.includes('/src/platform/engine.ts'))
    window.journey = (await import(module.name)).useJourney.getState
    window.plannerMap = window.journey().map
  })
  await loc('.wf-cases summary').click()
  await click('载入起终点')
  await panel('核对车型')
  await click('模拟试算')
  await panel('核对')
  await check('place-and-map',async result => {
    const input = label('起点坐标'), candidate = label('起点候选道路')
    await loc('#wf-places option[value="香港路"]').waitFor({ state:'attached' })
    assert.equal(await input.getAttribute('list'),'wf-places')
    result.places = await loc('#wf-places option').count()
    const dest = (await endpointState())[1]
    await input.fill('香港路')
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/v24/pick')), input.press('Enter'),
    ])
    const picked = await res.json(), coord = res.request().postDataJSON().point
    await panel('请选择道路和行驶方向')
    assert.equal(await input.getAttribute('title'),coord.join(','))
    assert.equal(await candidate.inputValue(),'-1')
    assert.deepEqual((await getFeatures('stops'))[0].geometry.coordinates,coord)
    const ix = picked.options.findIndex(v => v.selectable)
    assert(ix >= 0)
    await candidate.selectOption(String(ix))
    await click('确认起点方向')
    assert.deepEqual((await getFeatures('stops'))[0].geometry.coordinates,picked.options[ix].snapped)
    const saved = await endpointState()
    const point = loc('.wf-end.origin').getByRole('button',{name:'地图取点',exact:true})
    await point.click()
    await click('取消取点')
    assert.deepEqual(await endpointState(),saved)
    const cameraBefore = await camera()
    assert(Math.abs(cameraBefore.center[0]-coord[0])<1e-6 && Math.abs(cameraBefore.center[1]-coord[1])<1e-6)
    await point.click()
    const canvas = loc('.maplibregl-canvas').first()
    const bounds = await canvas.boundingBox()
    const [mapRes] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/v24/pick')),
      canvas.click({ position: { x:Math.floor(bounds.width/2)-24, y:Math.floor(bounds.height/2)-10 } }),
    ])
    const next = await mapRes.json(), clicked = mapRes.request().postDataJSON().point
    await panel('请选择道路和行驶方向')
    assert.notDeepEqual(clicked,coord)
    assert.equal(await input.getAttribute('title'),clicked.join(','))
    assert.equal(await candidate.inputValue(),'-1')
    assert.equal(await candidate.locator('option').count(), next.options.length+1)
    assert.deepEqual((await getFeatures('stops'))[0].geometry.coordinates,clicked)
    assert.deepEqual((await endpointState())[1],dest)
    const cameraAfter = await camera()
    sameCamera(cameraBefore,cameraAfter)
    const selected = next.options.findIndex(v=>v.selectable)
    assert(selected >= 0)
    await candidate.selectOption(String(selected))
    await click('确认起点方向')
    assert.deepEqual((await getFeatures('stops'))[0].geometry.coordinates,next.options[selected].snapped)
    Object.assign(result,{coord,clicked,cameraBefore,cameraAfter,before:saved,after:await endpointState()})
    await shot('map-repick')
    await input.fill('未收录的本地地点')
    await input.press('Enter')
    await panel('没有这个地点')
    assert.equal((await getFeatures('stops')).length,1)
    assert.equal(await candidate.locator('option').count(),1)
    assert(await button('规划模拟路线').isDisabled())
    result.unlisted = await loc('.wf-desk footer').innerText()
  })

  await label('原始 OD 编号').fill('OD1154')
  await click('载入起终点')
  await panel('核对')
  await confirmBoth()
  const baseline = await plan()
  await check('swap', async result => {
    const initial = await endpointState()
    await click('互换起终点')
    await emptyRoute()
    const swapped = await endpointState()
    assert.deepEqual(swapped, [...initial].reverse().map(e=>({...e,confirmed:false})))
    await confirmBoth()
    const reversed = await plan()
    assert.deepEqual(reversed.request.origin, baseline.request.destination)
    assert.deepEqual(reversed.request.destination, baseline.request.origin)
    Object.assign(result,{initial,swapped,outcome:reversed.status})
    await click('互换起终点')
    await confirmBoth()
    const again = await plan()
    assert.equal(again.requestSha256,baseline.requestSha256)
    assert.equal(again.scenarios.S2.routes[0].hash,baseline.scenarios.S2.routes[0].hash)
    result.original = again.requestSha256
  })
  await check('all-ranks',async result=>{
    await save('导出核验记录','OD1154.json')
    const downloaded = JSON.parse(fs.readFileSync(path.join(files,'OD1154.json')))
    assert.equal(downloaded.requestSha256,baseline.requestSha256)
    result.selections=[]
    for (const [n,planId] of ['S0','S1','S2'].entries()) {
      const section = downloaded.scenarios[planId]
      await loc('.wf-results tbody tr').nth(n).getByRole('button').click()
      for (const [rank,route] of section.routes.entries()) {
        const options = label('方案备选')
        await options.selectOption(String(rank))
        const s = await read()
        assert.equal(s.hash,route.witnessSha256)
        assert(s.plan===planId && s.rank===rank && s.edge===null && s.elapsed===0 && !s.playing)
        const table = await loc('.wf-results tr[aria-selected=true]').innerText()
        assert(table.includes((route.meters/1000).toFixed(3)) && table.includes(route.kg.toFixed(3)))
        if (rank>0) assert(table.includes('尚未证明'))
        const drawn = await getFeatures('current')
        assert.equal(drawn.length,route.edges.filter(e=>e.meters>0).length)
        for (const f of drawn) assert.deepEqual(f.geometry.coordinates,route.edges[f.properties.i].coordinates)
        const edge = route.edges.findIndex(e=>e.zones.length>0)
        const i = edge>=0 ? edge : Math.floor(route.edges.length/2)
        await label('逐段证据').selectOption(String(i))
        const detail = await loc('.wf-segment').innerText()
        assert(detail.includes('way/'+route.edges[i].way) && detail.includes('段 '+route.edges[i].sid))
        assert.deepEqual((await getFeatures('picked'))[0].geometry.coordinates,route.edges[i].coordinates)
        await save('导出当前逐段 CSV',planId+'-'+rank+'.csv')
        result.selections.push({planId,rank,table,hash:s.hash,drawn:drawn.length,checkedEdge:i,detail})
      }
    }
    await shot('last-alternate')
    await click('查看历史对照')
    await button('返回当前规划').waitFor()
    await save('导出历史记录','history.json')
    await save('导出当前逐段 CSV','history-S2-0.csv')
    result.history = await read()
    assert(result.history.past && result.history.rank === 0 && result.history.hash)
    await click('返回当前规划')
    await button('查看历史对照').waitFor()
  })

  await check('return-via-business-page', async result=>{
    await label('方案备选').selectOption('2')
    await label('逐段证据').selectOption('9')
    await click('路线回放')
    await page.waitForFunction(()=>window.journey().elapsed>10)
    result.before = await read()
    result.camera = await camera()
    await loc('.topbar nav').getByText('节能减排',{exact:true}).click()
    await page.waitForURL('**/assessment**',{waitUntil:'commit'})
    await page.waitForFunction(()=>!window.journey().running)
    result.hidden = await read()
    await page.goBack({waitUntil:'commit'})
    await loc('.wf-results tbody').waitFor()
    await page.waitForFunction(()=>window.journey().map.getCanvas().clientWidth>0)
    result.returned = await read()
    result.restoredCamera = await camera()
    assert(result.returned.sameMap && !result.returned.playing)
    for (const key of ['plan','rank','edge','hash','live']) assert.equal(result.before[key],result.returned[key])
    assert.equal(result.returned.elapsed,result.hidden.elapsed)
    assert.equal(await label('方案备选').inputValue(),'2')
    assert.equal(await label('逐段证据').inputValue(),'9')
    const r = baseline.scenarios.S2.routes[2]
    assert.deepEqual((await getFeatures('picked'))[0].geometry.coordinates,r.edges[9].coordinates)
    await shot('after-return')
    sameCamera(result.camera,result.restoredCamera)
    await click('全线')
    await page.waitForFunction(()=>!window.journey().map.isMoving())
    result.allInside = await page.evaluate(()=>{
      const j=window.journey(), m=j.map
      const {clientWidth,clientHeight}=m.getContainer()
      return j.live.scenarios[j.plan].routes[j.rank].edges.every(e=>e.coordinates.every(c=>{
        const pt=m.project(c)
        return pt.x>=0&&pt.x<=clientWidth&&pt.y>=0&&pt.y<=clientHeight
      }))
    })
    assert(result.allInside)
  })

  await check('policy-and-delayed-history',async result=>{
    // Evict the earlier archive before reproducing a response arriving after a policy edit.
    await click('清除路线')
    await plan()
    let release
    const pause = new Promise(resolve => {release=resolve})
    await page.route('**/v24/comparison',async route=>{
      const original = await route.fetch()
      await pause
      await route.fulfill({response:original})
    },{times:1})
    await Promise.all([page.waitForRequest(r=>r.url().endsWith('/v24/comparison')),click('查看历史对照')])
    await loc('.wf-settings summary').click()
    await click('编辑多区规则（高级）')
    const editor=label('政策 JSON')
    const initial=await editor.inputValue()
    const rules=JSON.parse(initial)
    assert(rules[0].margin===0)
    rules[0].margin=30
    await editor.fill(JSON.stringify(rules))
    await click('应用政策')
    result.afterEdit=await emptyRoute()
    await loc('.wf-settings summary').click()
    const revised=await plan()
    assert.notEqual(revised.requestSha256,baseline.requestSha256)
    assert.deepEqual(revised.request,{...baseline.request,rules})
    const delayed=page.waitForResponse(r=>r.url().endsWith('/v24/comparison'))
    release()
    await delayed
    await button('查看历史对照').waitFor({state:'visible'})
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.wf-results button')).find(b=>b.textContent==='查看历史对照')?.disabled)
    result.afterLateReply = await read()
    assert(!result.afterLateReply.past && !result.afterLateReply.archive)
    assert.equal(result.afterLateReply.live,revised.requestSha256)
    result.revised = revised.scenarios.S2.routes.map(r=>({hash:r.hash,wait:r.wait,conflicts:r.policyConflicts.length}))
    assert(result.revised.length && result.revised.every(r=>!r.conflicts))
    await shot('margin-30')
    await loc('.wf-settings summary').click()
    await click('编辑多区规则（高级）')
    await editor.fill(initial)
    await click('应用政策')
    await emptyRoute()
    await loc('.wf-settings summary').click()
    const restored=await plan()
    assert.equal(restored.requestSha256,baseline.requestSha256)
    result.restored=restored.scenarios.S2.routes.map(r=>r.hash)
    assert.deepEqual(result.restored,baseline.scenarios.S2.routes.map(r=>r.hash))
  })

  await check('failed-and-retried',async result=>{
    // Only the browser sees this simulated HTTP failure.
    await page.route('**/v24/plan',r=>r.fulfill({status:503,json:{error:'failure-fixture-only'}}),{times:1})
    await click('规划模拟路线')
    await panel('重试')
    result.message = await loc('.wf-desk footer').innerText()
    assert(!result.message.includes('failure-fixture-only'))
    result.failed = await emptyRoute()
    assert(await button('规划模拟路线').isEnabled())
    await shot('error-503')
    const retry = await plan()
    assert.equal(retry.requestSha256,baseline.requestSha256)
    result.retry = await read()
    assert.equal(result.retry.hash,baseline.scenarios.S1.routes[0].hash)
    await shot('retried')
  })
  assert.deepEqual(log.pageErrors,[])
  log.passed=true
} finally {
  fs.writeFileSync(path.join(out,'flow.json'), JSON.stringify(log,null,2))
  await browser.close()
}
