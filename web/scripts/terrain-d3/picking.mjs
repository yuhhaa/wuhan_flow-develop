import {open,ready,jump,save} from './browser.mjs';
import assert from 'node:assert/strict';

const run=await open(),{p}=run,record={routes:{},picks:[],filters:[]};
const dim=p.getByLabel('切换二维/三维',{exact:true});
const pose=[114.303046,30.605251,16.8,54,41];
try{
 await dim.click();
 await p.getByRole('button',{name:'演示布局'}).click();
 record.overviews=[];
 for(const [name,camera] of [['十三城区全景',[114.38679,30.67,8.65,12,0]],['两江四岸',[114.283,30.561,13.25,55,-28]]]){
  await jump(p,camera);await ready(p);
  record.overviews.push({name,camera,buildings:await p.evaluate(()=>window.siteMap.queryRenderedFeatures({layers:['city-v1-sim-volume','city-v1-real-volume']}).length)});
 }
 await jump(p,pose);await ready(p);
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
 assert.deepEqual(run.errors,[]);record.pass=true;
}finally{save('picking.json',record);await run.close();}
