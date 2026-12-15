import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/overview-motion-date-region';
fs.mkdirSync(out,{recursive:true});
const report={checks:[],errors:[],samples:[],video:null};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();
let context;
try {context=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir:out+'/recordings',size:{width:1440,height:900}}});}
catch(e){report.videoUnavailable=e.message;context=await browser.newContext({viewport:{width:1440,height:900}});}
let page;
try {page=await context.newPage();} catch(e){report.videoUnavailable=e.message;await context.close();context=await browser.newContext({viewport:{width:1440,height:900}});page=await context.newPage();}
page.on('pageerror',e=>report.errors.push(e.message));
await page.routeWebSocket('**/*',ws=>ws.close());
const ready=()=>page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanMap?.loaded()&&e.__wuhanApp.getState().status==='ready';},null,{timeout:180000});
const pass=name=>{report.checks.push(name);console.log('PASS',name);};
const read=()=>page.evaluate(()=>{
 const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,c=e.__wuhanClock,d=e.__wuhanOverlay._deck;
 const layer=d.props.layers.find(x=>x.id==='traffic-heads');
 const actual=d.layerManager.getLayers().find(x=>x.id==='traffic-heads');
 const pos=actual?.getAttributeManager()?.getAttributes()?.instancePositions?.value;
 return {date:s.active.dailyPair.input.date,dataset:s.manifest.dataset_id,query:s.snapshot.query_id,time:c.time,frameTime:layer.props.updateTriggers.getPosition,bucket:Math.floor(c.time/300),playing:c.playing,lod:JSON.parse(e.dataset.particles).zoomMode,camera:[m.getCenter().toArray(),m.getZoom(),m.getPitch(),m.getBearing()],stats:s.snapshot.stats,carbon:document.querySelector('.carbon-card')?.dataset.resultKg,
 heads:layer.props.data.map((p,i)=>{const xy=layer.props.getPosition(p),px=m.project(xy);return {id:p.id,representativeId:p.representativeId,pathId:p.pathId,state:p.state,weight:p.weight,edgeId:p.edgeId,progress:(c.time-p.start)/(p.end-p.start),position:xy,screen:[px.x,px.y],gpu:pos?Array.from(pos.slice(i*3,i*3+3)):null};})};
});
const seek=async t=>{await page.getByLabel('回放游标',{exact:true}).fill(String(t));await page.waitForTimeout(120);};
try{
 await page.goto('http://127.0.0.1:5192/workspace');await ready();
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(1000);
 await seek(28860);const base=await read();
 expect(base.heads.some(p=>p.state==='moving'||p.state==='returning')).toBe(true);
 await page.getByLabel('播放倍速',{exact:true}).selectOption('10');
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 for(const [i,t]of [28860,28890,28920].entries()){
  await page.waitForFunction(t=>document.querySelector('.map-canvas').__wuhanClock.time>=t,t);
  await page.waitForTimeout(80);report.samples.push(await read());
  await page.screenshot({path:`${out}/overview-playing-${i}.png`});
 }
 await page.waitForTimeout(5500);
 await page.getByRole('button',{name:'暂停回放',exact:true}).click();await page.waitForTimeout(150);
 const paused=await read();await page.waitForTimeout(2000);const frozen=await read();
 expect(frozen.time).toBe(paused.time);expect(frozen.heads).toEqual(paused.heads);pass('主动10×播放同5分钟桶连续3时刻、暂停2秒冻结');
 report.displacement=report.samples[0].heads.filter(p=>p.state==='moving'||p.state==='returning').map(a=>{
  const next=report.samples.map(s=>s.heads.find(p=>p.id===a.id));
  if(next.some(p=>!p))return null;
  return {id:a.id,pathId:a.pathId,frames:next.map((p,i)=>({time:report.samples[i].time,progress:p.progress,position:p.position,screen:p.screen,gpu:p.gpu})),pixels:Math.hypot(next[2].screen[0]-a.screen[0],next[2].screen[1]-a.screen[1])};
 }).filter(Boolean);
 expect(report.displacement.some(p=>p.pixels>.2)).toBe(true);
 for(const s of report.samples){expect(s.stats).toEqual(base.stats);expect(s.carbon).toBe(base.carbon);for(const p of s.heads)expect(Math.hypot(p.position[0]-p.gpu[0],p.position[1]-p.gpu[1])).toBeLessThan(1e-6);}
 pass('稳定代表沿路位移已提交绘制缓冲；统计和碳结果不随帧累计');
 await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(250);await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 expect((await read()).time-paused.time).toBeLessThan(6);pass('继续播放不补跑暂停时长');
 await seek(28860);const repeated=await read();expect(repeated.heads.map(p=>[p.id,p.position])).toEqual(base.heads.map(p=>[p.id,p.position]));pass('拖回相同时刻位置和代表身份可复现');
 const saved=await read();
 await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(900);
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(900);
 expect((await read()).time).toBe(saved.time);expect((await read()).stats).toEqual(saved.stats);pass('总览细览往返保留模拟时刻和业务总量');
 // Also exercise the existing selected-area overview, without forcing a detail camera.
 await page.evaluate(()=>{const a=document.querySelector('.map-canvas').__wuhanApp.getState();a.setFilter({regions:['LT-01']});a.focus('LT-01');});
 await page.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanApp.getState().status==='ready');await page.waitForTimeout(1100);
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(900);await seek(28860);
 await page.getByRole('button',{name:'播放回放',exact:true}).click();report.areaSamples=[await read()];await page.waitForTimeout(3000);report.areaSamples.push(await read());
 await page.screenshot({path:`${out}/area-overview-playing.png`});await page.getByRole('button',{name:'暂停回放',exact:true}).click();pass('选中三阳路片区总览主动播放');
 await seek(29090);await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(1400);await page.getByRole('button',{name:'暂停回放',exact:true}).click();expect((await read()).bucket).toBe(97);pass('跨5分钟桶连续回放');
 await seek(86395);await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(900);expect((await read()).playing).toBe(false);expect((await read()).time).toBeCloseTo(86399.999,2);
 await page.getByRole('button',{name:'重新演示',exact:true}).click();expect((await read()).time).toBe(0);pass('全天结束停止与重演');
 await seek(28860);const beforeNav=await read();await page.getByRole('link',{name:'对比分析',exact:true}).click();await page.getByRole('link',{name:'地图工作台',exact:true}).click();await ready();await page.waitForTimeout(200);expect((await read()).time).toBe(beforeNav.time);expect((await read()).stats).toEqual(beforeNav.stats);
 await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(300);await page.getByRole('button',{name:'暂停回放',exact:true}).click();expect((await read()).time).toBeGreaterThan(beforeNav.time);pass('切页返回单一播放循环仍有效');
 expect(report.errors).toEqual([]);
}catch(e){report.failure=e.stack;console.log(e.stack);await page.screenshot({path:`${out}/motion-check-failure.png`}).catch(()=>{});process.exitCode=1;}
finally{
 const video=page.video();await context.close();if(video)report.video=await video.path();await browser.close();
 fs.writeFileSync(`${out}/motion-check.json`,JSON.stringify(report,null,2));
 console.log(JSON.stringify({checks:report.checks,movingRepresentatives:report.displacement?.length,video:report.video,videoUnavailable:report.videoUnavailable,failure:report.failure}));
}
