// Verify the built application and its single service without the Vite development hooks.
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {init,open,save} from './browser.mjs'

const port=5258
const url='http://127.0.0.1:'+port
const service=spawn(process.execPath,['scripts/platform/index.mjs','preview'],{
  env:{...process.env,WF_PLATFORM_PORT:String(port)},windowsHide:true,stdio:'inherit'
})
let browser
try{
  let state
  for(let i=0;i<100&&!state;i++){
    await sleep(150)
    if(service.exitCode!==null)throw Error('Preview failed to start')
    state=await fetch(url+'/api/platform/status').then(r=>r.json()).catch(()=>null)
  }
  assert(state?.city)
  browser=await open()
  const {p,errors,network,foreign,nav}=await init(browser,port)
  await p.waitForFunction(()=>document.querySelector('[aria-label="播放回放"]')?.disabled===false)
  const ready=p.waitForResponse(r=>r.url().includes('/geo/city-v1/sim/')&&r.ok())
  await p.getByLabel('切换二维/三维',{exact:true}).click()
  await ready
  await p.locator('.nature-controls').waitFor()
  await nav('运输规划')
  await p.waitForFunction(()=>document.querySelector('.wf-desk footer')?.innerText.includes('核对'))
  const status=await p.evaluate(async()=>(await fetch('/api/ai/status')).status)
  const picks=p.waitForResponse(r=>r.url().endsWith('/v24/pick'))
  await p.getByRole('button',{name:'研究模拟',exact:true}).click()
  assert((await picks).ok())
  await p.getByLabel('确认起点方向').click()
  await p.getByLabel('确认终点方向').click()
  const reply=p.waitForResponse(r=>r.url().endsWith('/v24/plan'))
  await p.getByRole('button',{name:'计算并独立复核'}).click()
  const result=await (await reply).json()
  await p.locator('.wf-results tbody tr').nth(2).waitFor()
  const s1=result.scenarios.S1.routes[0]
  assert(s1.audit.edges>0&&!s1.policyConflicts.length)
  assert.equal(await p.locator('.maplibregl-canvas').count(),1)
  assert.deepEqual([errors,foreign,network],[[],[],[]])
  assert.equal(status,200)
  save('preview',{status,state,version:browser.version(),s1:s1.hash,edges:s1.audit.edges,errors,network,foreign,passed:true})
  console.log('Built application, 3D, same-origin engine and AI status passed')
}finally{
  await browser?.close()
  service.kill()
}
