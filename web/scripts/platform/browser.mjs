import {chromium} from '@playwright/test'
import {mkdirSync,writeFileSync} from 'node:fs'
import {mapProbe} from '../hanyang-probe.mjs'
export const out='../docs/development/platform-integration/evidence/'
mkdirSync(out,{recursive:true})
export function save(name,v){writeFileSync(out+name+'.json',JSON.stringify(v,null,2))}
export const open=()=>chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']})
export async function init(browser,port=5257,webgl=true){
 const p=await browser.newPage({viewport:{width:1600,height:960},deviceScaleFactor:1,serviceWorkers:'block'})
 p.setDefaultTimeout(45000)
 const errors=[],network=[],foreign=[],consoleLog=[]
 p.on('pageerror',e=>{errors.push(String(e));console.log('pageerror',String(e).slice(0,120))})
 p.on('response',r=>{
   const url=new URL(r.url())
   if(url.hostname==='127.0.0.1'&&Number(url.port)!==port)foreign.push(url.port)
   if(url.hostname==='127.0.0.1'&&r.status()>=400&&network.length<20)network.push([url.pathname,r.status()])
 })
 p.on('console',m=>{if(m.type()==='error'&&consoleLog.length<12)consoleLog.push(m.text().slice(0,150))})
 await p.addInitScript(mapProbe)
 if(!webgl)await p.addInitScript(()=>{
  const orig=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(name,...args){return name.startsWith('webgl')?null:orig.call(this,name,...args)}
 })
 const start=performance.now()
 await p.goto('http://127.0.0.1:'+port+'/workspace',{waitUntil:'commit'})
 const skip=p.getByRole('button',{name:'跳过',exact:true})
 try{await skip.click({timeout:3500})}catch{/* intro may already have completed */}
 const shot=async name=>{await p.waitForTimeout(350);await p.screenshot({path:out+name+'.png'})}
 const nav=async name=>p.locator('.topbar nav').getByText(name,{exact:true}).click()
 const ready=async()=>{
  await p.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap&&document.querySelector('[aria-label="播放回放"]')?.disabled===false)
  const elapsed=performance.now()-start
  await p.evaluate(()=>{
    const el=document.querySelector('.map-canvas')
    window.m=el.__wuhanMap;window.cl=el.__wuhanClock;window.store=el.__wuhanApp
  })
  return elapsed
 }
 const markers=()=>p.evaluate(()=>{
  const el=document.querySelector('.map-canvas')
  const app=window.store.getState()
  const ps=JSON.parse(el.dataset.particles||'{}')
  return {sameMap:el.__wuhanMap===m,canvases:document.querySelectorAll('.maplibregl-canvas').length,
    position:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),playing:cl.playing,clock:cl.time,region:app.filter.regions,
    vehicles:app.active?.odSchedule?.vehicles.length,particles:ps.active,represented:ps.represented,
    terrain:m.getTerrain()?.source,three:!!m.getLayer('wuhan-city-landmarks'),gl:{...window.siteGL},renderer:window.siteRenderer?.deref()?.info.memory,heap:performance.memory?.usedJSHeapSize,
    mounted:Object.keys(m.getStyle().sources).filter(s=>/terrain-d3|nature|city-v1|industrial|wuhan-lod/.test(s))}
 })
 return {p,errors,consoleLog,network,foreign,ready,markers,shot,nav}
}
