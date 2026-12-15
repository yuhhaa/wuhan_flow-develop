import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const base=process.env.CHECK_URL||'http://127.0.0.1:5256';
const out=path.resolve(import.meta.dirname,'../../docs/competition-upgrade/round2');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-precise-memory-info']});
const soak=process.argv.includes('--soak');
const verifyDisk=process.argv.includes('--check-disk');
const report={base,browser:browser.version(),viewport:[1440,900],fleet:2000,started:new Date().toISOString(),runs:[],errors:[]};
const write=()=>fs.writeFileSync(path.join(out,(soak?'soak':'startup')+(verifyDisk?'-verified-cache':'-2000')+'.json'),JSON.stringify(report,null,2));
try{
 for(let i=0;i<(soak?1:3);i++){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  await ctx.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:2000,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
  const page=await ctx.newPage();await page.routeWebSocket('**/*',ws=>ws.close());
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('crash',()=>report.errors.push('renderer crashed'));
  for(const cache of soak?['cold']:['cold','warm']){
   const run={repeat:i+1,cache,samples:[]};report.runs.push(run);const t=performance.now();
   await page.goto(base+'/workspace',{waitUntil:'commit'});
   await page.locator('.topbar').waitFor();run.shellMs=performance.now()-t;
   await page.getByLabel('回放游标',{exact:true}).waitFor({timeout:120000});run.windowMs=performance.now()-t;
   await page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanApp?.getState().snapshot?.activity_index_status==='ready';},null,{timeout:180000});run.indexMs=performance.now()-t;
   if(verifyDisk){
    const stored=await page.evaluate(async()=> (await (await caches.open('wuhan-flow-demo-index-v1')).keys()).map(r=>new URL(r.url).pathname));
    run.storedIndices=stored;
    if(!stored.some(url=>url.endsWith('/policy-index.json.gz'))||stored.length>2)throw Error('经校验的索引没有进入限容缓存');
   }
   await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByRole('button',{name:'播放回放',exact:true}).click();
   const start=performance.now();
   for(let j=0;j<=(soak?10:1);j++){
    if(j)await page.waitForTimeout(Math.max(0,j*(soak?60000:2200)-(performance.now()-start)));
    const sample=await page.evaluate(()=>{
     const e=document.querySelector('.map-canvas'),c=e.__wuhanClock, state=e.__wuhanApp.getState();
     return {heap:performance.memory.usedJSHeapSize,time:c.time,playing:c.playing,maps:document.querySelectorAll('.map-canvas').length,dataset:state.active?.id,diagnostics:e.__wuhanReplayDiagnostics(),
      resources:performance.getEntriesByType('resource').filter(r=>r.name.includes('/demo/')&&r.name.includes('.gz')).map(r=>({path:new URL(r.name).pathname,transfer:r.transferSize}))};
    });
    run.samples.push({...sample,workers:page.workers().length,elapsed:(performance.now()-start)/1000});write();
   }
   if(run.samples.at(-1).time===run.samples[0].time)throw Error('时钟未推进');
   if(verifyDisk && cache==='warm' && run.samples.at(-1).resources.some(r=>r.path.endsWith('/policy-index.json.gz')&&r.transfer>0))throw Error('热启动重新传输了全天索引');
   if(run.samples.some(s=>!s.playing || s.maps!==1 || s.workers!==1 || s.diagnostics.decodedWindows>s.diagnostics.decodedWindowLimit))throw Error('回放状态或对象数量异常');
   if(soak)await page.screenshot({path:path.join(out,'large-fleet.png')});
   await page.getByRole('button',{name:'暂停回放',exact:true}).click();
  }
  await ctx.close();
 }
 report.pass=report.errors.length===0;
 if(!report.pass)process.exitCode=1;
}catch(e){report.failure=String(e);process.exitCode=1;}
finally{write();await browser.close();}
