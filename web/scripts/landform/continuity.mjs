import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {start,camera,sites,out} from './edge.mjs';
import {snap} from '../visual-pilot/photograph.mjs';
const run=await start(true),{p}=run,report={routes:{},sites:[]};
const dimension=p.getByLabel('切换二维/三维',{exact:true}),cursor=p.getByLabel('回放游标',{exact:true});
const values=()=>p.evaluate(()=>[...document.querySelectorAll('.metrics strong')].map(n=>n.textContent));
const path=()=>p.evaluate(async()=>(await window.siteMap.getSource('competition-synthetic-route').getData()).geometry.coordinates);
const wait3=()=>p.waitForFunction(()=>window.siteMap.getLayer('wuhan-city-landmarks')&&window.siteScene?.deref());
try{
 await cursor.fill('28800');
 const summary=p.locator('.nature-controls summary');
 for(const s of sites){
  await summary.click();await p.getByLabel('三地貌联合试点').selectOption(s.key);await summary.click();
  await p.waitForTimeout(600);await camera(p,s.cameras[1]);const shot=await snap(p);
  assert.equal(shot.light.anchor,'map');assert.equal(shot.clock,'28800');assert.equal(shot.canvases,1);report.sites.push({key:s.key,stats:shot.stats,clock:shot.clock,light:shot.light});
 }
 await camera(p,sites[1].cameras[1]);await p.waitForFunction(()=>window.siteMap.queryTerrainElevation([114.41157,30.55305])>1);
 const business=await values(),time=await cursor.inputValue();await dimension.click();
 await p.waitForFunction(()=>!window.siteMap.getTerrain()&&!window.siteMap.getSource('nature-dem')&&!window.siteMap.getLayer('wuhan-city-landmarks'));
 assert.deepEqual(await values(),business);assert.equal(await cursor.inputValue(),time);
 await dimension.click();await wait3();await camera(p,sites[1].cameras[1]);
 assert.deepEqual(await values(),business);assert.equal(await cursor.inputValue(),time);
 report.restoredElevation=await p.evaluate(()=>window.siteMap.queryTerrainElevation([114.41157,30.55305]));
 for(const id of ['S0','S1','S2']){
  await p.getByRole('link',{name:'路径规划',exact:true}).click();await p.getByRole('button',{name:'可行 · 查看 '+id+' 路线',exact:true}).click();
  await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();await p.waitForFunction(()=>!!window.siteMap.getSource('competition-synthetic-route'));
  const original=await path();assert.ok(original.length>=2);
  if(!await p.getByLabel('三地貌联合试点').count())await dimension.click();
  for(const s of sites){await camera(p,s.cameras[1]);assert.deepEqual(await path(),original);}
  report.routes[id]=original.length;
 }
 // Rebuild the DEM source while fault injection is active and use the real retry UI.
 await camera(p,sites[0].cameras[1]);await p.route('**/geo/landform-r1/dem/**',r=>r.fulfill({status:503,body:''}));
 await p.evaluate(c=>window.siteMap.jumpTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4]}),sites[1].cameras[1]);
 await p.waitForFunction(()=>!window.siteMap.getTerrain()&&document.querySelector('.nature-controls')?.textContent.includes('山地高程暂不可用'));
 assert.deepEqual(await values(),business);report.demFallback=true;
 await p.unroute('**/geo/landform-r1/dem/**');await summary.click();await p.getByRole('button',{name:'重试环境图层'}).click();await summary.click();
 await p.waitForFunction(()=>window.siteMap.getTerrain()&&window.siteMap.queryTerrainElevation([114.41157,30.55305])>1);report.demRetry=true;
 await dimension.click();await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks'));
 await p.route('**/geo/city-sandbox/tower.glb',r=>r.fulfill({status:503,body:''}));await dimension.click();
 await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks')&&document.body.textContent.includes('已返回二维地图'));
 report.landmarkFailure2D=true;assert.equal(await cursor.inputValue(),time);assert.deepEqual(await values(),business);
 assert.deepEqual(run.errors,[]);report.pass=true;
}finally{writeFileSync(out+'continuity.json',JSON.stringify(report,null,2));await run.close();}
