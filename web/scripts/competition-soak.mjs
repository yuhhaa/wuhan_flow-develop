import {chromium} from '@playwright/test';
import fs from 'node:fs';
const dest='../docs/competition-upgrade/soak.json';
const browser=await chromium.launch({channel:'msedge',headless:true});
const report={started:new Date().toISOString(),samples:[],errors:[]};
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.routeWebSocket('**/*',ws=>ws.close());
 await page.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto((process.env.CHECK_URL||'http://127.0.0.1:5256')+'/workspace',{waitUntil:'domcontentloaded'});
 await page.getByLabel('回放游标',{exact:true}).fill('28860');
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 const start=performance.now();
 for(let i=0;i<=10;i++){
  if(i)await page.waitForTimeout(Math.max(0,60000*i-(performance.now()-start)));
  const reading=await page.evaluate(()=>{const m=document.querySelector('.map-canvas');return {maps:document.querySelectorAll('.map-canvas').length,heap:performance.memory.usedJSHeapSize,replay:m.__wuhanClock.time,running:m.__wuhanClock.playing};});
  report.samples.push({seconds:(performance.now()-start)/1000,workers:page.workers().length,...reading});
  fs.writeFileSync(dest,JSON.stringify(report,null,2));
 }
}finally{await browser.close();}
