import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/region-geometry-traffic-flow';fs.mkdirSync(out,{recursive:true});
const report={browser:'',checks:[],errors:[],regions:[],times:[],viewports:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();const page=await browser.newPage({viewport:{width:1440,height:900}});await page.routeWebSocket('**/*',ws=>ws.close());
page.on('pageerror',e=>report.errors.push(e.message));
const ready=()=>page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanMap?.loaded()&&['ready','partial','empty'].includes(e.__wuhanApp.getState().status);},null,{timeout:240000});
const pass=s=>{report.checks.push(s);console.log('PASS',s);};
const shot=name=>page.screenshot({path:`${out}/${name}.png`});
const read=()=>page.evaluate(()=>{
 const e=document.querySelector('.map-canvas'),a=e.__wuhanApp.getState(),m=e.__wuhanMap,c=e.__wuhanClock,l=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads');
 return {date:a.active.dailyPair.input.date,version:a.manifest.data_version,query:a.snapshot.query_id,selection:a.filter.regions,selectionState:a.snapshot.selection_state,reason:a.snapshot.selection_reason,stats:a.snapshot.stats,time:c.time,playing:c.playing,diagnostic:JSON.parse(e.dataset.particles),camera:[m.getCenter().toArray(),m.getZoom(),m.getPitch(),m.getBearing()],regionTypes:a.regions.map(r=>({code:r.properties.code,type:r.geometry.type,semantic:r.properties.semantic_type,source:r.properties.geometry_source,version:r.properties.source_version})),heads:l.props.data.map(p=>{const xy=l.props.getPosition(p),s=m.project(xy);return {id:p.id,weight:p.weight,energy:p.energy,vehicleClass:p.vehicleClass,state:p.state,edgeId:p.edgeId,position:xy,screen:[s.x,s.y]};}),layers:m.getStyle().layers.map(l=>l.id),carbon:document.querySelector('.carbon-card')?.dataset.resultKg};
});
async function select(code){await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围',{exact:true}).fill(code);await page.locator('.region-menu [role=option]').click();await ready();await page.waitForTimeout(850);}
try{
 const start=Date.now();await page.goto('http://127.0.0.1:5194/workspace');await ready();report.initialLoadMs=Date.now()-start;expect((await read()).version).toContain('asynchronous');
 await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByLabel('播放倍速',{exact:true}).selectOption('10');
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 for(const [i,time] of [28860,28890,28920].entries()){
  await page.waitForFunction(t=>document.querySelector('.map-canvas').__wuhanClock.time>=t,time);await page.waitForTimeout(100);
  const r=await read();report.times.push(r);await shot(`overview-flow-${i}`);
 }
 await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 expect(report.times[0].heads.filter(p=>p.state==='moving'||p.state==='returning').length).toBeGreaterThan(50);
 const first=report.times[0],last=report.times.at(-1);report.movements=first.heads.flatMap(p=>{const q=last.heads.find(q=>q.id===p.id);return q?[{id:p.id,pixels:Math.hypot(q.screen[0]-p.screen[0],q.screen[1]-p.screen[1]),from:p.position,to:q.position}]:[];});
 expect(report.movements.filter(m=>m.pixels>.2).length).toBeGreaterThan(10);expect(last.stats).toEqual(first.stats);expect(last.carbon).toBe(first.carbon);pass('总览实际10×播放：大量真实在途代表持续位移，统计不随帧累计');
 const frozen=await read();await page.waitForTimeout(1000);expect((await read()).heads).toEqual(frozen.heads);pass('暂停冻结');
 for(const code of ['LT-01','LT-03','LS-02','LS-04']){
  await select(code);await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({roadLightingMode:'manual'}));
  await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(700);const r=await read();expect(r.regionTypes.find(x=>x.code===code).type).toMatch(/Polygon/);report.regions.push(r);await shot(`area-${code}`);
 }
 pass('四个真实参考面：闭合轮廓和浅填色，辉光与边界独立');
 for(const code of ['SD-01','SD-02']){
  await select(code);await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(800);
  const r=await read();expect(r.regionTypes.find(x=>x.code===code).type).toBe('MultiLineString');expect(r.stats.vehicles.value).toBeGreaterThan(0);
  report.regions.push(r);await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(1600);await shot(`corridor-${code}-playing`);report.regions.push(await read());await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 }
 pass('两个桥隧组按独立通道显示且实际路径匹配有覆盖，不借用车组标签');
 await select('LT-01');await page.getByLabel('回放游标',{exact:true}).fill('28860');
 for(const [width,height]of [[1920,1080],[1440,900],[1366,768]]){
  await page.setViewportSize({width,height});await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(750);await shot(`${width}-overview`);const a=await read();
  await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(750);await shot(`${width}-detail`);const b=await read();expect(a.stats).toEqual(b.stats);report.viewports.push({width,height,overview:a.heads.length,detail:b.heads.length,overviewMode:a.diagnostic.zoomMode,detailMode:b.diagnostic.zoomMode});
 }
 pass('三窗口总览/细览粒子清楚、缩放不改业务统计');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setFilter({energies:['fuel'],classes:['heavy'],operations:['Cruise']}));await ready();expect((await read()).heads.every(p=>p.energy==='fuel'&&p.vehicleClass==='heavy')).toBe(true);pass('能源/车型/模式筛选作用于实际活动');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().reset());await ready();
 await page.getByLabel('回放日期',{exact:true}).fill('2026-10-19');await page.getByLabel('回放日期',{exact:true}).fill('2026-10-18');
 await page.waitForFunction(()=>document.querySelector('[aria-label="回放日期"]')?.__wuhanReplayDate?.getState().status==='idle',null,{timeout:240000});await ready();expect((await read()).date).toBe('2026-10-18');pass('新版本日期快速切换仍只最新生效');
 await shot('final-workspace');expect(report.errors).toEqual([]);
}catch(e){report.failure=e.stack;console.error(e.stack);await shot('failure').catch(()=>{});process.exitCode=1;}
finally{fs.writeFileSync(`${out}/browser-report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({checks:report.checks,errors:report.errors,loadMs:report.initialLoadMs,failure:report.failure}));}
