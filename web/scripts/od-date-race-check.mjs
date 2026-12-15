import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(web,'../docs/screenshots/od-route');
fs.mkdirSync(out,{recursive:true});
const report={startedAt:new Date().toISOString(),url:process.env.CHECK_URL||'http://127.0.0.1:5220',browser:'',method:'仅对真实安全OD Worker已经返回的onmessage排队延迟；原始消息数据不改写。测试故意保留取消前已排队的回调，以覆盖旧响应晚到。所有候选仍为固定合成测试OD，不访问真实候选明细。',checks:[],errors:[],cases:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();
const pass=name=>{report.checks.push({name,status:'passed'});console.log('PASS',name);};

async function makePage(){
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 await page.routeWebSocket('**/*',socket=>socket.close());
 await page.addInitScript(()=>{
  localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}}));
  const NativeWorker=window.Worker;
  window.__odRaceEvents=[];
  window.Worker=function(url,options){
   const worker=new NativeWorker(url,options);
   if(!String(url).includes('odPreview.worker'))return worker;
   let onmessage=null,date=null,terminated=false,queued=0;
   const post=worker.postMessage.bind(worker),terminate=worker.terminate.bind(worker);
   worker.postMessage=(...args)=>{date=args[0]?.date;window.__odRaceEvents.push({phase:'request',date,at:performance.now()});post(...args);};
   Object.defineProperty(worker,'onmessage',{configurable:true,get:()=>onmessage,set:value=>{onmessage=value;}});
   worker.addEventListener('message',event=>{
    queued++;
    const delay=date==='2025-01-16'?2600:0;
    window.__odRaceEvents.push({phase:'native_message_queued',date,dataDate:event.data?.data?.date,ok:event.data?.ok,groupCount:event.data?.data?.groups?.length,delayMs:delay,at:performance.now()});
    setTimeout(()=>{
     window.__odRaceEvents.push({phase:'delivered',date,dataDate:event.data?.data?.date,afterTerminate:terminated,at:performance.now()});
     onmessage?.call(worker,event);
    },delay);
   });
   worker.terminate=()=>{terminated=true;window.__odRaceEvents.push({phase:'terminate',date,queued,at:performance.now()});terminate();};
   return worker;
  };
  window.Worker.prototype=NativeWorker.prototype;
  Object.setPrototypeOf(window.Worker,NativeWorker);
 });
 page.on('pageerror',error=>report.errors.push(error.message));
 await page.goto(report.url+'/workspace');
 await page.waitForFunction(()=>{const e=document.querySelector('.map-canvas'),a=e?.__wuhanApp?.getState();return a?.active&&['ready','partial','empty'].includes(a.status)&&document.querySelector('.timeline');},null,{timeout:180000});
 await page.getByRole('link',{name:'数据配置',exact:true}).click();
 await page.getByRole('button',{name:'打开道路路径推演（合成测试OD）',exact:true}).click();
 await page.waitForURL('**/workspace?dataset=od_route_synthetic_validation_v1');
 await page.waitForFunction(()=>{const a=document.querySelector('.map-canvas').__wuhanApp.getState();return a.active.sourceType==='od_route_synthetic_validation'&&a.status==='ready';});
 await expect(page.getByLabel('回放日期',{exact:true})).toBeVisible();
 return{page,context};
}
const read=page=>page.evaluate(()=>{
 const e=document.querySelector('.map-canvas'),a=e.__wuhanApp.getState();
 return{date:new Intl.DateTimeFormat('sv-SE',{timeZone:a.manifest.timezone}).format(a.manifest.time_origin_ms),inputDate:document.querySelector('[aria-label="回放日期"]').value,
 origin:a.manifest.time_origin_ms,version:a.manifest.data_version,queryId:a.worldSnapshot.query_id,time:e.__wuhanClock.time,playing:e.__wuhanClock.playing,status:a.status,
 metrics:a.worldSnapshot.odCandidateMetrics,loadingVisible:document.querySelector('.filters')?.textContent.includes('正在加载'),events:[...window.__odRaceEvents]};
});
const activeDate=(page,date)=>page.waitForFunction(date=>{const e=document.querySelector('.map-canvas'),a=e.__wuhanApp.getState();return a.manifest.time_origin_ms===Date.parse(date+'T00:00:00+08:00')&&a.status==='ready'&&document.querySelector('[aria-label="回放日期"]').value===date&&!document.querySelector('.filters').textContent.includes('正在加载');},date,{timeout:30000});
try{
 {
  const{page,context}=await makePage();
  const before=await read(page);
  await page.getByLabel('回放日期',{exact:true}).fill('2025-01-16');
  await page.waitForFunction(()=>window.__odRaceEvents.some(e=>e.phase==='native_message_queued'&&e.date==='2025-01-16'),null,{timeout:30000});
  const pending=await read(page);
  await page.getByLabel('回放日期',{exact:true}).fill('2025-01-15');await activeDate(page,'2025-01-15');
  const latest=await read(page);expect(latest.queryId).not.toBe(before.queryId);
  await page.waitForFunction(()=>window.__odRaceEvents.some(e=>e.phase==='delivered'&&e.date==='2025-01-16'),null,{timeout:10000});
  await page.waitForTimeout(250);const afterLate=await read(page);
  expect(afterLate.date).toBe('2025-01-15');expect(afterLate.inputDate).toBe('2025-01-15');expect(afterLate.queryId).toBe(latest.queryId);expect(afterLate.version).toBe(latest.version);expect(afterLate.metrics).toEqual(latest.metrics);expect(afterLate.playing).toBe(false);expect(afterLate.loadingVisible).toBe(false);
  expect(afterLate.events.some(e=>e.phase==='delivered'&&e.date==='2025-01-16'&&e.afterTerminate)).toBe(true);
  report.cases.push({name:'delayed-old-16-after-latest-15',before,pending,latest,afterLate});
  pass('实际16 Worker响应延迟晚到，快速16→15最终只有最新15生效，旧finally不清除新状态');
  await context.close();
 }
 {
  const{page,context}=await makePage();
  const before=await read(page);
  await page.getByLabel('回放日期',{exact:true}).fill('2025-01-16');
  await page.waitForFunction(()=>window.__odRaceEvents.some(e=>e.phase==='native_message_queued'&&e.date==='2025-01-16'),null,{timeout:30000});
  await page.getByRole('button',{name:'取消推演日期加载',exact:true}).click();
  const cancelled=await read(page);expect(cancelled.date).toBe(before.date);expect(cancelled.inputDate).toBe(before.date);expect(cancelled.queryId).toBe(before.queryId);expect(cancelled.loadingVisible).toBe(false);
  await page.waitForFunction(()=>window.__odRaceEvents.some(e=>e.phase==='delivered'&&e.date==='2025-01-16'),null,{timeout:10000});
  const afterLate=await read(page);expect(afterLate.date).toBe(before.date);expect(afterLate.queryId).toBe(before.queryId);
  await page.getByLabel('回放日期',{exact:true}).fill('2025-01-16');await activeDate(page,'2025-01-16');
  const reselected=await read(page);expect(reselected.origin).toBe(Date.parse('2025-01-16T00:00:00+08:00'));expect(reselected.inputDate).toBe('2025-01-16');expect(reselected.playing).toBe(false);expect(reselected.loadingVisible).toBe(false);
  report.cases.push({name:'cancel-then-reselect',before,cancelled,afterLate,reselected});
  pass('取消保留上一快照且忽略晚到实际Worker回调，之后仍能重新选择16');
  await context.close();
 }
 expect(report.errors).toEqual([]);
}catch(error){report.failure=error.stack;process.exitCode=1;console.error(error.stack);}
finally{report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'date-race-report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({checks:report.checks.length,errors:report.errors,failure:report.failure}));}
