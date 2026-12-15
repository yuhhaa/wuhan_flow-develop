import { chromium } from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/overview-motion-date-region';
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const report={browser:browser.version(),errors:[],samples:[]};
page.on('pageerror',e=>report.errors.push(e.stack));
const read=()=>page.evaluate(()=>{
 const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,c=e.__wuhanClock,d=e.__wuhanOverlay._deck;
 const l=d.props.layers.find(x=>x.id==='traffic-heads');
 const actual=d.layerManager.getLayers().find(x=>x.id==='traffic-heads');
 const attrs=actual?.getAttributeManager()?.getAttributes(),pos=attrs?.instancePositions;
 const heads=l.props.data.map((p,i)=>{const xy=l.props.getPosition(p),px=m.project(xy);return {id:p.id,pathId:p.pathId,weight:p.weight,state:p.state,edgeId:p.edgeId,progress:(c.time-p.start)/(p.end-p.start),path:p.path,timestamps:p.timestamps,position:xy,screen:[px.x,px.y],gpu:pos?.value?Array.from(pos.value.slice(i*3,i*3+3)):null};});
 return {date:new Intl.DateTimeFormat('sv-SE',{timeZone:s.manifest.timezone}).format(s.manifest.time_origin_ms),dataset:s.manifest.dataset_id,query:s.snapshot.query_id,time:c.time,bucket:Math.floor(c.time/300),playing:c.playing,lod:JSON.parse(e.dataset.particles).zoomMode,camera:[m.getCenter().toArray(),m.getZoom(),m.getPitch(),m.getBearing()],stats:s.snapshot.stats,heads,attributes:Object.keys(attrs||{})};
});
try{
 await page.goto('http://127.0.0.1:5192/workspace');
 await page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanMap?.loaded()&&e.__wuhanApp.getState().status==='ready'&&e.__wuhanApp.getState().active.dailyPair;},null,{timeout:180000});
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(1200);
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.seek(28860);e.__wuhanClock.speed=10;});
 report.samples.push(await read());
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 for(let i=0;i<3;i++){
  await page.waitForTimeout(i===0?200:3000);report.samples.push(await read());
  await page.screenshot({path:`${out}/motion-before-${i}.png`});
 }
 await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 report.paused=await read();await page.waitForTimeout(2000);report.pausedAfter=await read();
 console.log(JSON.stringify({errors:report.errors,samples:report.samples.map(s=>({time:s.time,playing:s.playing,lod:s.lod,heads:s.heads.length,moving:s.heads.filter(p=>['moving','returning'].includes(p.state)).length}))},null,2));
}catch(e){report.failure=e.stack;console.log(e.stack);}
finally{fs.writeFileSync(`${out}/motion-before.json`,JSON.stringify(report,null,2));await browser.close();}
