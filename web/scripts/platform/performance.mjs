import {open,init,save} from './browser.mjs'
import assert from 'node:assert/strict'
const rows=[]
for(const [i,port] of [5256,5257,5257,5256].entries()){
 const browser=await open()
 const ctx=await init(browser,port)
 const {p,markers,ready,errors,foreign,network}=ctx
 const b=port===5257
 const item={i,port,version:browser.version(),errors,foreign,network,views:{}}
 const dim=()=>p.getByLabel('切换二维/三维',{exact:true}).click()
 const time=()=>performance.now()
 const wait=async()=>{
  await p.waitForFunction(b=>!!m.getLayer('wuhan-city-landmarks')&&!m.isMoving()&&(!b||['city-v1-sim','city-v1-real','city-v1-road','nature-vector'].every(id=>m.getSource(id)&&m.isSourceLoaded(id))),b)
  await p.waitForTimeout(400)
 }
 async function view(name,camera,three){
  const start=time()
  await p.evaluate(c=>{cl.pause();cl.seek(32400);m.jumpTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4]})},camera)
  if(three)await wait()
  else await p.waitForTimeout(400)
  const readyMs=time()-start
  const sample=await p.evaluate(async()=>{
   await new Promise(r=>setTimeout(r,800))
   cl.play()
   const t0=performance.now(),ts=[],clock0=cl.time
   await new Promise((resolve,reject)=>{
    const stop=setTimeout(()=>{m.off('render',f);reject(Error('map timeout'))},30000)
    function f(){const t=performance.now();ts.push(t);if(t-t0>=4000){clearTimeout(stop);m.off('render',f);resolve()}}
    m.on('render',f)
   })
   cl.pause()
   const times=ts.slice(1).map((t,j)=>t-ts[j]).sort((x,y)=>x-y)
   return {elapsed:ts.at(-1)-ts[0],frames:times.length,fps:times.length*1000/(ts.at(-1)-ts[0]),p95ms:times[Math.floor(times.length*.95)],clock0,clock1:cl.time}
  })
  assert(sample.clock1>sample.clock0&&sample.frames>1)
  item.views[name]={...sample,...await markers(),readyMs}
  console.log(i,name,sample.fps.toFixed(2))
 }
 try{
  item.interactiveMs=await ready()
  await p.waitForFunction(()=>store.getState().active?.odSchedule?.vehicles.length===2000)
  await p.getByText('演示布局',{exact:true}).click()
  await view('2D',[114.32,30.61,11.4,0,0],false)
  const start=time()
  await dim()
  await wait()
  item.enter3dMs=time()-start
  await view('city',[114.32,30.61,10,32,0],true)
  await view('street',[114.2931,30.5828,17.3,52,30],true)
  if(b)await view('panorama',[114.38679,30.67,8.65,12,0],true)
  const t=time()
  await dim()
  await p.waitForFunction(()=>!m.getLayer('wuhan-city-landmarks')&&!m.getSource('city-v1-sim')&&!m.getTerrain()&&!m.isMoving())
  item.exit3dMs=time()-t
  await p.waitForTimeout(1000);item.after=await markers()
  item.gpu=(await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo')).gpu.devices.map(d=>d.deviceString)
  assert.deepEqual(errors,[])
  rows.push(item);save('performance',rows)
 }finally{await browser.close()}
}
