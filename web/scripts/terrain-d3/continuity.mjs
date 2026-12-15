import {open,ready,jump,panel,save} from './browser.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const mode=process.argv[2]??'D3',run=await open(mode),{p}=run;
const name='continuity-'+mode+'.json',report={browser:run.version,early:run.earlyTerrain,routes:{},toggles:[],errors:run.errors};
const b=n=>p.getByLabel(n,{exact:true}),cursor=b('回放游标'),dim=b('切换二维/三维');
const water=[114.4116,30.5531,14.68,58,-30];
const surf=()=>p.waitForFunction(()=>window.siteMap.getTerrain()?.source==='terrain-d3-dem'&&window.siteMap.queryTerrainElevation([114.4116,30.5531])>5);
const stats=()=>p.evaluate(()=>[...document.querySelectorAll('.metrics strong')].map(n=>n.textContent));
try{
 const initial=await stats();assert.ok(initial.includes('2,000'));assert.equal(run.earlyTerrain.length,0);
 if(mode==='D3'){
  await dim.click();await jump(p,water);await surf();
  for(let i=0;i<10;i++){
   await dim.click();await p.waitForFunction(()=>!window.siteMap.getTerrain()&&!window.siteMap.getSource('terrain-d3-dem'));
   const flat=await cursor.inputValue();await dim.click();await jump(p,water);await surf();await ready(p);
   assert.equal(await cursor.inputValue(),flat);assert.deepEqual(await stats(),initial);
   report.toggles.push(await p.evaluate(()=>({gl:window.siteGL,clock:document.querySelector('[aria-label="回放游标"]').value,terrain:window.siteMap.getTerrain()})));save(name,report);
  }
  await panel(p,'全域实体地形',false);
  await p.route('**/geo/terrain-d3/dem/**',r=>r.fulfill({status:503,body:''}));
  await b('播放回放').click();const before=Number(await cursor.inputValue());
  const failure=p.waitForResponse(r=>r.url().includes('/geo/terrain-d3/dem/')&&r.status()===503);
  await panel(p,'全域实体地形',true);await failure;
  await p.waitForFunction(()=>!window.siteMap.getSource('terrain-d3-dem')&&document.querySelector('.nature-controls')?.textContent.includes('暂不可用'));
  await p.waitForFunction(t=>Number(document.querySelector('[aria-label="回放游标"]').value)>t,before);
  report.fallback={clockBefore:before,clockAfter:await cursor.inputValue(),source:await p.evaluate(()=>window.siteMap.getTerrain()?.source)};
  await p.unroute('**/geo/terrain-d3/dem/**');await p.locator('.nature-controls summary').click();await p.getByRole('button',{name:'重试环境图层'}).click();await p.locator('.nature-controls summary').click();await surf();
  await b('暂停回放').click();await cursor.fill('28800');report.recovered=true;save(name,report);
 }
 for(const id of ['S0','S1','S2']){
  await p.getByRole('link',{name:'路径规划',exact:true}).click();
  await p.getByRole('button',{name:'可行 · 查看 '+id+' 路线',exact:true}).click();
  const plan=await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).evaluate((el,id)=>{
   let f=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
   for(;f;f=f.return)for(let h=f.memoizedState;h;h=h.next){
    const plan=h.memoizedState?.outcomes?.find(o=>o.name===id)?.plan;
    if(plan)return {path:plan.path,edges:plan.edgeIds,km:plan.distanceKm,drive:plan.driveS,kg:plan.kg,energy:plan.energy};
   }
   throw Error('Cannot inspect selected planner result');
  },id);
  await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();
  await p.waitForFunction(()=>!!window.siteMap.getSource('competition-synthetic-route'));
  const original=await p.evaluate(async()=>(await window.siteMap.getSource('competition-synthetic-route').getData()).geometry.coordinates);
  assert.deepEqual(original,plan.path);assert.equal(plan.edges.length,plan.path.length-1);
  report.routes[id]={...plan,pathHash:digest(plan.path),edgeHash:digest(plan.edges)};save(name,report);
 }
 assert.deepEqual(run.errors,[]);report.pass=true;
}catch(e){report.failure=String(e);throw e;}finally{save(name,report);await run.close();}
