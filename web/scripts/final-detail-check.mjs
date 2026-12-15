import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/region-geometry-traffic-flow';
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});await page.routeWebSocket('**/*',ws=>ws.close());
await page.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:96,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
const report={fleet:96,browser:browser.version(),errors:[],views:[],corridors:[]};page.on('pageerror',e=>report.errors.push(e.message));
const ready=()=>page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanMap?.loaded()&&['ready','partial','empty'].includes(e.__wuhanApp.getState().status);},null,{timeout:240000});
const read=()=>page.evaluate(()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,l=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads');return {date:s.active.dailyPair.input.date,version:s.manifest.data_version,fleet:s.active.dailyPair.input.fleet,query:s.snapshot.query_id,stats:s.snapshot.stats,time:e.__wuhanClock.time,zoom:m.getZoom(),mode:JSON.parse(e.dataset.particles).zoomMode,heads:l.props.data.length,moving:l.props.data.filter(p=>p.speed>.5).length,radiusMaxPixels:l.props.radiusMaxPixels,layers:m.getStyle().layers.map(l=>l.id)};});
try{
 const start=Date.now();await page.goto('http://127.0.0.1:5194/workspace');await ready();report.loadMs=Date.now()-start;
 for(const [width,height] of [[1920,1080],[1440,900],[1366,768]]){
  await page.setViewportSize({width,height});await page.getByLabel('回放游标',{exact:true}).fill('28860');
  const before=await read();await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(1000);
  const state=await read();expect(state.mode).toBe('街区代表轨迹');expect(state.zoom).toBeCloseTo(16.4,1);expect(state.stats).toEqual(before.stats);
  await page.screenshot({path:`${out}/${width}-final-detail.png`});report.views.push({width,height,...state});
 }
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({particleDisplayScale:3}));await page.waitForTimeout(150);expect((await read()).radiusMaxPixels).toBe(10);report.maxScale=await read();
 for(const code of ['SD-01','SD-02']){
  await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围',{exact:true}).fill(code);await page.locator('.region-menu [role=option]').click();await ready();
  const time=await page.evaluate(code=>{const e=document.querySelector('.map-canvas'),a=e.__wuhanApp.getState(),ids=new Set(a.regions.find(r=>r.properties.code===code).properties.source_way_ids);const s=a.active.segments.filter(s=>s.trip_id&&s.region_ids.includes(code)&&ids.has(s.edge_id.replace(/-(forward|reverse)$/, ''))).sort((a,b)=>(b.end-b.start)-(a.end-a.start))[0];if(!s)throw Error('没有真实源通道记录');return (s.start+s.end)/2;},code);
  await page.getByLabel('回放游标',{exact:true}).fill(String(Math.floor(time)));await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(1100);await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({particleDisplayScale:1,roadLightingMode:'manual'}));
  await page.getByLabel('播放倍速',{exact:true}).selectOption('1');await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(500);const state=await read();expect(state.moving).toBeGreaterThan(0);report.corridors.push({code,...state});await page.screenshot({path:`${out}/${code}-final-corridor-playing.png`});await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 }
 expect(report.errors).toEqual([]);console.log('PASS 最终16.4细览、3×尺寸上限、两种真实桥隧片段播放');
}catch(e){report.failure=e.stack;console.error(e.stack);process.exitCode=1;await page.screenshot({path:`${out}/detail-failure.png`}).catch(()=>{});}
finally{fs.writeFileSync(`${out}/browser-detail-final.json`,JSON.stringify(report,null,2));await browser.close();}
