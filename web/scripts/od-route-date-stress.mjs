import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const out=path.resolve(import.meta.dirname,'../../docs/screenshots/od-route');
const report={startedAt:new Date().toISOString(),method:'Delay delivery of actual synthetic-validation Worker messages; no data/DOM/state replacement',checks:[],errors:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();
const prepare=async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.routeWebSocket('**/*',socket=>socket.close());
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.addInitScript(()=>{
  localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}}));
  const NativeWorker=window.Worker;
  window.__odMessages=[];window.__odMessageDelay=0;
  window.Worker=function(url,options){
   const actual=new NativeWorker(url,options),od=String(url).includes('odPreview.worker');
   return new Proxy(actual,{
    get(target,key){const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},
    set(target,key,value){
     if(od&&key==='onmessage'&&typeof value==='function')target.onmessage=event=>{
      const delay=window.__odMessageDelay,date=event.data?.data?.date;
      window.__odMessages.push({event:'arrived',date,delay});
      setTimeout(()=>{window.__odMessages.push({event:'delivered',date,delay});value(event);},delay);
     };else Reflect.set(target,key,value,target);
     return true;
    },
   });
  };
  window.Worker.prototype=NativeWorker.prototype;
 });
 await page.goto('http://127.0.0.1:5220/datasets');
 await page.getByRole('button',{name:'打开道路路径推演（合成测试OD）',exact:true}).click();
 await page.waitForFunction(()=>{const a=document.querySelector('.map-canvas')?.__wuhanApp?.getState();return a?.active?.sourceType==='od_route_synthetic_validation'&&a.status==='ready';},null,{timeout:120000});
 return page;
};
const state=page=>page.evaluate(()=>{const a=document.querySelector('.map-canvas').__wuhanApp.getState();return{origin:a.manifest.time_origin_ms,version:a.manifest.data_version,query:a.worldSnapshot?.query_id,date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(a.manifest.time_origin_ms),input:document.querySelector('[aria-label="回放日期"]').value,status:a.status};});
try{
 const page=await prepare();
 await page.evaluate(()=>window.__odMessageDelay=1200);
 await page.getByLabel('回放日期',{exact:true}).fill('2025-01-16');
 await page.waitForFunction(()=>window.__odMessages.some(m=>m.event==='arrived'&&m.date==='2025-01-16'));
 await page.getByLabel('回放日期',{exact:true}).fill('2025-01-15');
 await page.waitForTimeout(150);const latest=await state(page);
 await page.waitForTimeout(1300);const after=await state(page);
 expect(after.date).toBe('2025-01-15');expect(after.input).toBe('2025-01-15');expect(after.query).toBe(latest.query);
 report.checks.push({name:'旧16日真实Worker消息延迟1200ms，最新15日已激活后不被覆盖',status:'passed',latest,after,messages:await page.evaluate(()=>window.__odMessages)});
 await page.close();
 const cancelled=await prepare();
 await cancelled.evaluate(()=>window.__odMessageDelay=1200);
 await cancelled.getByLabel('回放日期',{exact:true}).fill('2025-01-16');
 await cancelled.waitForFunction(()=>window.__odMessages.some(m=>m.event==='arrived'&&m.date==='2025-01-16'));
 await cancelled.getByRole('button',{name:'取消推演日期加载',exact:true}).click();
 await cancelled.waitForTimeout(1400);const kept=await state(cancelled);
 expect(kept.date).toBe('2025-01-15');expect(kept.input).toBe('2025-01-15');
 await cancelled.getByLabel('回放日期',{exact:true}).fill('2025-01-16');
 await cancelled.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanApp.getState().manifest.time_origin_ms===Date.parse('2025-01-16T00:00:00+08:00'));
 const retry=await state(cancelled);expect(retry.date).toBe('2025-01-16');expect(retry.input).toBe('2025-01-16');
 report.checks.push({name:'取消待激活任务后保留15日，继续选择16日成功',status:'passed',kept,retry,messages:await cancelled.evaluate(()=>window.__odMessages)});
 await cancelled.close();expect(report.errors).toEqual([]);
}catch(error){report.failure=error.stack;process.exitCode=1;console.error(error.stack);}
finally{report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'date-stress-report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.checks.length,failure:report.failure,errors:report.errors}));}
