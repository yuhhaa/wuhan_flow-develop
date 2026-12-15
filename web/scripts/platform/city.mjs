import {open,init,save} from './browser.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const sites=JSON.parse(readFileSync('../docs/3d-city-sandbox/city-procedural/sites.json'))
const browser=await open(),ctx=await init(browser)
const {p,shot,nav,ready,markers,errors,network,foreign,consoleLog}=ctx
const r={browser:browser.version(),errors,network,foreign,consoleLog,districts:[],sites:{},resources:{},switches:[]}
p.on('response',response=>{
 const url=new URL(response.url()),name=url.pathname
 if(url.hostname==='127.0.0.1'&&name.startsWith('/geo/')&&response.ok()){
  const k=name.endsWith('glb')?name:name.split('/').slice(2,name.includes('terrain-d3')||name.includes('city-v1')?4:3).join('/')
  r.resources[k]=(r.resources[k]??0)+1
 }
})
const dim=()=>p.getByLabel('切换二维/三维',{exact:true}).click()
const step=async fn=>{
 await p.locator('.nature-controls summary').click();await fn();await p.locator('.nature-controls summary').click()
 await p.waitForTimeout(700)
 await loaded()
}
async function loaded(){
 await p.waitForFunction(()=>!m.isMoving()&&!!m.getLayer('wuhan-city-landmarks')&&['city-v1-sim','city-v1-real','city-v1-road','nature-vector'].every(k=>m.getSource(k)&&m.isSourceLoaded(k)))
 await p.waitForTimeout(450)
}
async function locate(c){
 await p.evaluate(c=>m.jumpTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4]}),c)
 await loaded()
}
async function stats(){
 return {...await markers(),...await p.evaluate(()=>{
  const features=id=>m.getLayer(id)?m.queryRenderedFeatures(undefined,{layers:[id]}):[]
  const sim=features('city-v1-sim-volume'),real=features('city-v1-real-volume')
  return {sim:sim.length,real:real.length,height:m.queryTerrainElevation(m.getCenter()),districtTags:[...new Set(sim.concat(real).map(f=>f.properties.d))].slice(0,10),natureLayers:m.getStyle().layers.filter(f=>f.id.startsWith('nature-')).length}
 })}
}
try{
 r.interactive=await ready()
 await p.evaluate(()=>cl.seek(32400))
 await p.waitForTimeout(1500)
 r.initial=await markers();assert.equal(r.initial.vehicles,2000)
 await shot('traffic-2d')
 await p.getByText('演示布局',{exact:true}).click()
 await dim()
 await locate([114.292,30.586,14.35,54,-25])
 r.sites.Hankou=await stats();await shot('hankou-3d')
 for(const [i,site] of sites.entries()){
  await step(()=>p.getByLabel('武汉十三城区').selectOption(site.name))
  const info=await stats()
  r.districts.push({name:site.name,...info})
  console.log(site.name,info.sim,info.real,info.districtTags)
  await shot('district-'+String(i+1).padStart(2,'0'))
  save('city',r)
 }
 for(const [site,name] of [['东湖磨山','east-lake'],['木兰山外延','mulan'],['两江桥头','rivers']]){
  await step(()=>p.getByLabel('山水取景').selectOption(site))
  await p.waitForFunction(()=>m.getTerrain()?.source==='terrain-d3-dem')
  r.sites[site]=await stats();await shot(name)
 }
 await step(()=>p.getByText('沌口厂区 · 道路与厂房').click())
 r.sites.Dunkou=await stats();await shot('dunkou')
 await locate([114.2931,30.5828,17.7,55,30])
 r.sites.near=await stats();await shot('close-3d')
 await locate([114.32,30.61,8.9,28,-8]);r.sites.overview=await stats();await shot('city-overview')
 await locate([114.4116,30.5531,14.68,58,-30])
 await p.getByLabel('播放回放',{exact:true}).click()
 await p.waitForTimeout(1000)
 r.running=await stats()
 await nav('运输规划')
 await p.locator('.wf-desk').waitFor()
 await loaded()
 r.routeMap=await markers()
 assert(r.routeMap.sameMap&&r.routeMap.three&&r.routeMap.playing)
 assert(Math.abs(r.routeMap.zoom-r.running.zoom)<.001)
 assert(Math.hypot(...r.routeMap.position.map((x,i)=>x-r.running.position[i]))<.00001)
 await nav('地图工作台');await loaded()
 r.back=await markers()
 assert(r.back.playing&&r.back.sameMap&&r.back.clock>r.running.clock)
 await p.evaluate(()=>cl.pause())
 for(let i=0;i<3;i++){
  await dim();await p.waitForFunction(()=>!m.getSource('terrain-d3-dem')&&!m.getLayer('wuhan-city-landmarks')&&!m.getSource('city-v1-sim'))
  await p.waitForTimeout(700);r.switches.push(await markers())
  if(i===2)break
  await dim();await loaded();r.switches.push(await markers())
 }
 assert.equal(r.districts.length,13)
 assert(r.districts.every(d=>d.sim>0&&d.sameMap&&d.districtTags.includes(d.name)))
 assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);assert.deepEqual(network,[])
 r.passed=true
}catch(e){await shot('city-trace');console.log(await markers().catch(()=>{}),network,errors,consoleLog);throw e}
finally{save('city',r);await browser.close()}
