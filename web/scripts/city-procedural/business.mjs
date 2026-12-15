import {open,ready,jump,panel,save,shot} from './browser.mjs';
import assert from 'node:assert/strict';
import {snap} from '../visual-pilot/photograph.mjs';
const run=await open(),{p}=run,record={routes:{},picks:[],filters:[]};
const dim=p.getByLabel('切换二维/三维',{exact:true});
const pose=[114.303046,30.605251,16.8,54,41];
try{
 await dim.click();
 await p.getByRole('button',{name:'演示布局'}).click();
 record.overviews=[];
 for(const [name,camera] of [['十三城区全景',[114.38679,30.67,8.65,12,0]],['两江四岸',[114.283,30.561,13.25,55,-28]]]){
  await jump(p,camera);await ready(p);await shot(p,name);
  record.overviews.push({name,camera,buildings:await p.evaluate(()=>window.siteMap.queryRenderedFeatures({layers:['city-v1-sim-volume','city-v1-real-volume']}).length)});
 }
 await jump(p,pose);await ready(p);await shot(p,'近景立面');
 await p.getByRole('button',{name:'退出演示'}).click();
 // Select an actual visible, unobstructed point using rendered geometry, then click through the normal UI.
 for(const [src,c] of [['sim',pose],['real',[114.035079,30.578402,16.55,48,-24]]]){
  await jump(p,c);await ready(p);
  const hit=await p.evaluate(src=>{
   const m=window.siteMap,r=m.getCanvas().getBoundingClientRect(),layers=(src==='sim'?['cap','facade','roof']:['volume']).map(k=>'city-v1-'+src+'-'+k);
   for(let y=150;y<r.height-120;y+=7)for(let x=320;x<r.width-320;x+=7){
    if(document.elementFromPoint(x+r.x,y+r.y)!==m.getCanvas())continue;
    const f=m.queryRenderedFeatures([x,y],{layers})[0];if(f)return [x+r.x,y+r.y,f.properties.uid];
   }
  },src);
  assert.ok(hit);await p.mouse.click(hit[0],hit[1]);const id=p.locator('.city-datum').filter({hasText:hit[2]});await id.waitFor({timeout:5000});record.picks.push(await id.innerText());
 }
 await jump(p,pose);await ready(p);
 const buildings=p.locator('.lod1-controls');await buildings.locator('summary').click();
 for(const [label,value] of [['行政区','汉南区'],['行政区',''],['建筑用途','industrial'],['建筑用途','']]){
  await buildings.getByLabel(label).selectOption(value);
  await p.waitForTimeout(250);
  const fs=await p.evaluate(()=>window.siteMap.queryRenderedFeatures({layers:['city-v1-sim-roof']}).map(f=>[f.properties.d,f.properties.k]));
  if(value)assert.ok(fs.every(([d,k])=>label==='行政区'?d===value:k==='works'));else assert.ok(fs.length);
  record.filters.push([label,value,fs.length]);
 }
 await buildings.locator('summary').click();
 const state=await snap(p);
 for(const id of ['S0','S1','S2']){
  await p.getByRole('link',{name:'路径规划',exact:true}).click();
  await p.getByRole('button',{name:'可行 · 查看 '+id+' 路线',exact:true}).click();
  await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();
  await p.waitForFunction(()=>!!window.siteMap.getSource('competition-synthetic-route'));
  if(!await p.getByLabel('三地貌联合试点').count())await dim.click();
  const path=()=>p.evaluate(async()=>(await window.siteMap.getSource('competition-synthetic-route').getData()).geometry.coordinates);
  const coords=await path();assert.ok(coords.length>=2);
  for(const enabled of [false,true]){await panel(p,'显示示意建筑',enabled);await ready(p,enabled?'on':'off');assert.deepEqual(await path(),coords);}
  record.routes[id]=coords.length;
 }
 await panel(p,'显示示意建筑',false);
 await p.route('**/geo/city-v1/sim/**',r=>r.fulfill({status:503,body:''}));
 const failure=p.waitForResponse(r=>r.url().includes('/geo/city-v1/sim/')&&r.status()===503);
 await panel(p,'显示示意建筑',true);await failure;await p.waitForTimeout(500);
 const fault=await snap(p);assert.deepEqual(fault.stats,state.stats);assert.equal(fault.clock,state.clock);assert.equal(fault.canvases,1);
 record.fallback={status:503,stats:fault.stats,clock:fault.clock,baseLayers:fault.buildings.count};
 await p.unroute('**/geo/city-v1/sim/**');await panel(p,'显示示意建筑',false);await panel(p,'显示示意建筑',true);await jump(p,pose);await ready(p);
 assert.ok(await p.evaluate(()=>window.siteMap.queryRenderedFeatures({layers:['city-v1-sim-facade']}).length>0));
 record.recovered=true;record.errors=run.errors;assert.deepEqual(run.errors,[]);record.pass=true;
}finally{save('business.json',record);await run.close();}
