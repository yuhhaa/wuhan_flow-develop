import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(web,'../docs/screenshots/od-route');
fs.mkdirSync(out,{recursive:true});
const url=process.env.CHECK_URL||'http://127.0.0.1:5220';
const report={startedAt:new Date().toISOString(),url,browser:'',viewport:{width:1440,height:900},checks:[],shots:[],errors:[],networkFailures:[],motion:[],dates:[],privacyRequests:[],limitations:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();
const page=await browser.newPage({viewport:report.viewport});
await page.routeWebSocket('**/*',socket=>socket.close());
await page.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
page.on('pageerror',error=>report.errors.push(error.message));
page.on('requestfailed',request=>{if(report.networkFailures.length<40)report.networkFailures.push({url:request.url(),error:request.failure()?.errorText});});
const pass=(name,data)=>{report.checks.push({name,status:'passed',data});console.log('PASS',name);};
const shot=async(name,caption)=>{await page.screenshot({path:path.join(out,name+'.png')});report.shots.push({file:name+'.png',caption,at:new Date().toISOString(),url:page.url(),viewport:page.viewportSize()});};
const ready=()=>page.waitForFunction(()=>{const el=document.querySelector('.map-canvas'),a=el?.__wuhanApp?.getState();return a?.active&&['ready','empty','partial'].includes(a.status)&&a.worldSnapshot&&document.querySelector('.timeline');},null,{timeout:180000});
const read=()=>page.evaluate(()=>{
 const el=document.querySelector('.map-canvas'),a=el.__wuhanApp.getState(),c=el.__wuhanClock,m=el.__wuhanMap;
 const layer=el.__wuhanOverlay?._deck?.props.layers.find(l=>l.id==='traffic-heads');
 const heads=(layer?.props.data||[]).map(p=>{const xy=layer.props.getPosition(p),point=m.project(xy);return{id:p.id,edgeId:p.edgeId,pathId:p.pathId,weight:p.weight,progress:(c.time-p.start)/(p.end-p.start),position:xy,screen:[point.x,point.y],speed:p.speed};});
 return{dataset:a.manifest.dataset_id,version:a.manifest.data_version,origin:a.manifest.time_origin_ms,date:new Intl.DateTimeFormat('sv-SE',{timeZone:a.manifest.timezone}).format(a.manifest.time_origin_ms),inputDate:document.querySelector('[aria-label="回放日期"]')?.value,
 time:c.time,playing:c.playing,bucket:Math.floor(c.time/300),lod:JSON.parse(el.dataset.particles||'{}').zoomMode,
 camera:{center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing()},filter:a.filter,
 metrics:a.snapshot.odCandidateMetrics,worldMetrics:a.worldSnapshot.odCandidateMetrics,worldQuery:a.worldSnapshot.query_id,regionalQuery:a.snapshot.query_id,
 sourceType:a.active.sourceType,coverage:a.manifest.coverage,status:a.status,worldGroups:a.worldSnapshot.odAggregateGroups?.length,
 groupWeight:(a.worldSnapshot.odAggregateGroups||[]).reduce((n,g)=>n+g.count,0),snapshotGroups:a.snapshot.odAggregateGroups?.length,
 represented:JSON.parse(el.dataset.particles||'{}').represented,basemap:document.querySelector('.map-status')?.textContent,heads};
});
const nav=async(label)=>{await page.getByRole('link',{name:label,exact:true}).click();await page.waitForTimeout(150);};
const selectRegion=async(code)=>{await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围',{exact:true}).fill(code);await page.locator('.region-menu [role=option]').click();await ready();await page.waitForTimeout(700);};
try{
 await page.goto(url+'/workspace');await ready();
 for(const label of ['地图工作台','对比分析','数据配置','环境与情景'])await expect(page.getByRole('link',{name:label,exact:true})).toBeVisible();
 await nav('数据配置');await expect(page.getByRole('heading',{name:'交通数据模式',exact:true})).toBeVisible();
 const modes=page.locator('.od-data-modes');
 report.auditPanel=await modes.innerText();
 await expect(modes).toContainText('800');await expect(modes).toContainText('219');await expect(modes).toContainText('14');
 await shot('01-data-modes-audit','原始800条预览的安全汇总与合成测试模式明确分开；无原记录上传。');
 const started=performance.now();
 await page.getByRole('button',{name:'打开道路路径推演（合成测试OD）',exact:true}).click();
 await page.waitForURL('**/workspace?dataset=od_route_synthetic_validation_v1');await ready();
 report.firstReadyMs=performance.now()-started;
 report.activation=await read();expect(report.activation.metrics.inputCandidates).toBe(24);expect(report.activation.metrics.routedTrips).toBe(24);
 expect(report.activation.filter.energies).toEqual(['unknown']);expect(report.activation.filter.classes).toEqual(['unknown']);expect(report.activation.filter.operations).toEqual(['unknown']);
 pass('实际界面启用Worker安全合成OD；24候选/24路由，与800真实预览分开',{firstReadyMs:report.firstReadyMs});
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanMap.jumpTo({center:[114.30,30.59],zoom:12.6,pitch:20,bearing:0});});await page.waitForTimeout(900);
 // Choose a camera around actual safe groups rather than invent traffic at a location.
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas'),groups=e.__wuhanApp.getState().worldSnapshot.odAggregateGroups;const points=groups.flatMap(g=>g.path);const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);e.__wuhanMap.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],{padding:{left:300,right:340,top:95,bottom:145},duration:0,maxZoom:14});});
 await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByLabel('播放倍速',{exact:true}).selectOption('10');await page.waitForTimeout(500);
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 for(const [i,t]of [28861,28891,28921].entries()){
  await page.waitForFunction(t=>document.querySelector('.map-canvas').__wuhanClock.time>=t,t);report.motion.push(await read());
  await shot(`02-moving-${i}`,`固定相机10×播放连续时刻${i+1}；方向道路桶的带权移动统计符号，非历史单车。`);
 }
 await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 expect(new Set(report.motion.map(s=>s.bucket)).size).toBe(1);
 const first=report.motion[0],last=report.motion.at(-1);
 report.displacement=first.heads.flatMap(p=>{const q=last.heads.find(x=>x.id===p.id);return q?[{id:p.id,edgeId:p.edgeId,from:p.position,to:q.position,screenFrom:p.screen,screenTo:q.screen,pixels:Math.hypot(q.screen[0]-p.screen[0],q.screen[1]-p.screen[1]),weight:p.weight,progress:[p.progress,q.progress]}]:[];});
 expect(report.displacement.some(p=>p.pixels>0.1)).toBe(true);pass('同桶连续播放三时刻稳定聚合符号发生真实坐标位移',{stableSymbols:report.displacement.length});
 report.pause=await read();await page.waitForTimeout(2200);report.pauseAfter=await read();
 expect(report.pauseAfter.time).toBe(report.pause.time);expect(report.pauseAfter.heads).toEqual(report.pause.heads);pass('暂停等待2.2秒时钟及位置冻结');
 await page.getByLabel('回放游标',{exact:true}).fill('28890');await page.waitForTimeout(300);report.seekA=await read();
 await page.getByLabel('回放游标',{exact:true}).fill('28950');await page.waitForTimeout(200);
 await page.getByLabel('回放游标',{exact:true}).fill('28890');await page.waitForTimeout(300);report.seekB=await read();
 expect(report.seekB.heads).toEqual(report.seekA.heads);pass('拖回同一时刻聚合身份、权重和坐标可复现');
 const stable=await read();
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');const head=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads').props.data[0];const xy=head.position||head.path[0];e.__wuhanMap.jumpTo({center:xy,zoom:16.2,pitch:35,bearing:30});});await page.waitForTimeout(600);
 report.detail=await read();expect(report.detail.time).toBe(stable.time);expect(report.detail.worldMetrics).toEqual(stable.worldMetrics);
 await shot('03-detail-1440','街区细览聚合，沿道路且未知属性不被补造；统计不随LOD改变。');
 await selectRegion('LT-01');report.selected=await read();expect(report.selected.time).toBe(stable.time);expect(report.selected.worldMetrics).toEqual(stable.worldMetrics);expect(report.selected.worldQuery).toBe(stable.worldQuery);
 pass('缩放、旋转和选区不改变世界统计与播放时刻');await shot('04-selected-region','选区只控制相机、边界与右侧统计，世界聚合仍保留。');
 const unknownEnergy=page.locator('.filters .control-section').filter({hasText:'能源类型'}).getByRole('button',{name:'未知',exact:true});
 await unknownEnergy.click();await ready();expect((await read()).worldMetrics.roadPassages).toBe(0);await unknownEnergy.click();await ready();expect((await read()).filter.energies).toEqual(['unknown']);
 await page.getByRole('button',{name:'重置所有筛选',exact:true}).click();await ready();pass('未知能源筛选可返回空结果并恢复，没有补造能源属性');
 for(const date of ['2025-01-16','2025-01-15','2025-01-16','2025-01-15','2025-01-16','2025-01-15']){
  await page.getByLabel('回放日期',{exact:true}).fill(date);
  await page.waitForFunction(date=>{const a=document.querySelector('.map-canvas').__wuhanApp.getState();return a.active?.sourceType==='od_route_synthetic_validation'&&a.manifest.time_origin_ms===Date.parse(date+'T00:00:00+08:00')&&a.status==='ready';},date,{timeout:120000});await page.waitForTimeout(100);
  const state=await read();expect(state.inputDate).toBe(date);expect(state.origin).toBe(Date.parse(date+'T00:00:00+08:00'));report.dates.push({date:state.date,inputDate:state.inputDate,origin:state.origin,version:state.version,query:state.worldQuery,time:state.time});
 }
 const valid=await read();await page.getByLabel('回放日期',{exact:true}).fill('2025-01-17');await expect(page.locator('.filters')).toContainText('候选OD无记录');
 report.invalidDate=await read();expect(report.invalidDate.date).toBe(valid.date);expect(report.invalidDate.version).toBe(valid.version);
 await page.getByLabel('回放日期',{exact:true}).fill('2025-01-16');await page.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanApp.getState().manifest.time_origin_ms===Date.parse('2025-01-16T00:00:00+08:00'));await ready();
 await shot('05-repeated-dates','安全测试日期多次切换；没有源记录的日期不冒充历史轨迹。');pass('六次有效日期切换和无记录日期失败后仍可继续选择',{dates:report.dates.length});
 await nav('对比分析');report.compareText=await page.locator('main.page').innerText();expect(await page.getByRole('button',{name:'查看变化道路与车流',exact:true}).isEnabled()).toBe(false);
 expect(await page.getByRole('heading',{name:'基准与政策 · 当前查询合计',exact:true}).count()).toBe(0);pass('OD无核验政策配对，不显示旧合成比较结果');
 await nav('环境与情景');await page.getByRole('button',{name:'环境分析',exact:true}).click();await page.getByRole('button',{name:'运行计算',exact:true}).click();
 report.environmentText=await page.locator('main.page').innerText();expect(report.environmentText).toContain('不能计算政策减排或沿用全天合成结果');
 await expect(page.getByText('尚未计算',{exact:true})).toBeVisible();await shot('06-environment-blocked','OD未知属性与缺少核验配对/因子，明确阻断排放估算，不沿用旧日结果。');pass('环境计算被具体缺项阻断，未显示旧日碳减排');
 await nav('地图工作台');await ready();
 for(const [width,height]of [[1366,768],[1920,1080]]){await page.setViewportSize({width,height});await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(450);await shot(`07-od-overview-${width}`,`${width}×${height}真实窗口中的安全OD推演模式。`);}
 await page.setViewportSize({width:1440,height:900});
 for(const target of ['/@fs/D:/school/%E5%89%8D%E7%AB%AF2/return_small.zip','/@fs/D:/school/%E5%89%8D%E7%AB%AF2/private/od_candidates/candidates.jsonl']){
  const response=await page.request.get(url+target);report.privacyRequests.push({path:target,status:response.status(),bodyRead:false});expect(response.status()).toBe(403);await response.dispose();
 }pass('Vite拒绝访问原始ZIP与private候选文件；未读取响应正文');
 await nav('数据配置');await page.getByRole('button',{name:'切回全天合成演示',exact:true}).click();await page.waitForURL('**/workspace?dataset=demo_wuhan_daily_v1');await ready();
 const restored=await read();report.restoredDaily={dataset:restored.dataset,date:restored.date,coverage:restored.coverage,sourceType:restored.sourceType,status:restored.status};expect(restored.coverage.end).toBe(86400);
 await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(700);await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 await shot('08-restored-daily','切回原有全天合成演示并实际播放，四个导航保留。');pass('原有全天合成数据可切回并实际播放，四导航保留');
 expect(report.errors).toEqual([]);
 report.limitations.push('浏览器仅用24个固定合成测试OD，未公开原800候选路径；真实14条推演形成的k=5聚合全部被抑制。','未录制视频，采用同桶连续时刻截图和坐标记录。','本轮未验证真实历史轨迹真实性、已核验政策效果、长期帧率或全部浏览器。');
}catch(error){report.failure=error.stack;process.exitCode=1;console.error(error.stack);await shot('failure','本次实际失败状态，未伪造成功。').catch(()=>{});}
finally{report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({checks:report.checks.length,errors:report.errors,failure:report.failure,firstReadyMs:report.firstReadyMs,shots:report.shots.length}));}
