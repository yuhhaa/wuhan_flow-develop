import assert from 'node:assert/strict';
import {open,setup,jump,views,settle,scene,toggleModel,factory,save} from './browser.mjs';
import {snap} from '../visual-pilot/photograph.mjs';
const points=[[114.180228,30.478908],[114.17979,30.47759],[114.18257,30.47570]];
const uids=['way/615187815','way/615187816','way/615187822'];
async function clickRoof(p,index){
 await jump(p,[...points[index],17.45,45,20]);await settle(p);
 const xy=await p.evaluate(ll=>{const m=window.siteMap,v=m.project(ll),rect=m.getCanvas().getBoundingClientRect();return [rect.x+v.x,rect.y+v.y];},points[index]);
 await p.mouse.click(...xy);const result=p.locator('.city-datum').filter({hasText:uids[index]});await result.waitFor({timeout:8000});return result.innerText();
}
async function check(){
 const run=await open('D1'),{p}=run,record={picks:{},routes:{},exits:[],faults:{}};
 const dim=p.getByLabel('切换二维/三维',{exact:true}), clock=p.getByLabel('回放游标',{exact:true});
 const hasOwner=()=>p.waitForFunction(()=>window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb'));
 const empty=()=>p.waitForFunction(()=>!window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb'));
 try{
 await setup(p);await dim.click();await jump(p,views.oblique);await settle(p,true);
 for(const on of [false,true]){
  await toggleModel(p,on);if(on)await hasOwner();else await empty();
  for(let i=0;i<3;i++){const hit=await clickRoof(p,i);assert.ok(hit.includes([5,6,10][i]+' m'));assert.equal(hit.includes('示意构造')||hit.includes('程序化示意'),on);record.picks[uids[i]+'/'+on]=hit;}
 }
 await jump(p,views.oblique);await settle(p,true);
 const initial=await snap(p);
 for(const [label,val,count] of [['建筑用途','industrial',3],['最低高度','12',0],['最低高度','0',3],['行政区','江岸区',0],['行政区','汉南区',3],['建筑用途','residential',0],['建筑用途','',3],['行政区','',3]]){
   const panel=p.locator('.lod1-controls');if(!await panel.evaluate(n=>n.open))await panel.locator('summary').click();
   await panel.getByLabel(label).selectOption(val);await panel.locator('summary').click();
   if(count)await hasOwner();else await empty();assert.equal((await scene(p)).owners.length,count);
 }
 const panel=p.locator('.nature-controls');await panel.locator('summary').click();const building=panel.getByLabel('建筑',{exact:true});
 await building.uncheck();await empty();await building.check();await hasOwner();await panel.locator('summary').click();
 for(let i=0;i<10;i++){
  await jump(p,[114.29,30.59,14.2,45,5]);await empty();await jump(p,views.oblique);await settle(p,true);
  await dim.click();await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks'));
  const after=await scene(p);assert.equal(after.clock,initial.clock);assert.deepEqual(after.stats,initial.stats);
  await dim.click();await jump(p,views.oblique);await settle(p,true);
  const restored=await snap(p);assert.equal(restored.heads,initial.heads);assert.equal(restored.positions,initial.positions);assert.equal(restored.canvases,1);record.exits.push({cycle:i+1,clock:after.clock,gl:after.gl,restored:restored.resources});
 }
 await toggleModel(p,false);await empty();await p.route('**'+factory,r=>r.fulfill({status:503,body:''}));
 const unavailable=p.waitForResponse(r=>r.url().endsWith(factory)&&r.status()===503);await toggleModel(p,true);record.faults.status=(await unavailable).status();
 await p.waitForTimeout(350);assert.equal((await scene(p)).owners.length,0);record.faults.fallback=await clickRoof(p,0);
 await p.unroute('**'+factory);await toggleModel(p,false);await toggleModel(p,true);await hasOwner();
 // Cancel an unfinished download and confirm that it never takes ownership after exit.
 await toggleModel(p,false);await empty();let caught,unblock;const seen=new Promise(r=>caught=r),hold=new Promise(r=>unblock=r);
 await p.route('**'+factory,async route=>{caught();await hold;await route.abort().catch(()=>{});});
 await toggleModel(p,true);await seen;await jump(p,[114.29,30.59,14.2,45,5]);unblock();await p.unroute('**'+factory);
 await p.waitForTimeout(400);record.faults.cancelled=(await scene(p)).owners.length===0;assert.ok(record.faults.cancelled);
 for(const name of ['S0','S1','S2']){
  await p.getByRole('link',{name:'路径规划',exact:true}).click();await p.getByRole('button',{name:'可行 · 查看 '+name+' 路线',exact:true}).click();
  await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();await p.waitForFunction(()=>window.siteMap.getSource('competition-synthetic-route'));
  const path=()=>p.evaluate(async()=>(await window.siteMap.getSource('competition-synthetic-route').getData()).geometry.coordinates);
  const orig=await path();if(!await p.getByLabel('三地貌联合试点').count())await dim.click();await jump(p,views.oblique);await settle(p,true);
  for(const mode of [false,true]){await toggleModel(p,mode);if(mode)await hasOwner();else await empty();assert.deepEqual(await path(),orig);}
  record.routes[name]=orig.length;
 }
 record.headCount=initial.heads;record.positionHash=initial.positions;record.fleet=initial.stats;record.time=await clock.inputValue();record.errors=run.errors;assert.deepEqual(run.errors,[]);record.pass=true;
 }catch(error){record.failure=error.message;throw error;}finally{save('business.json',record);await run.close();}
}
await check();
