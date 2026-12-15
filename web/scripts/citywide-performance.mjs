import {chromium} from '@playwright/test';
import fs from 'node:fs';
const arg=(name,fallback)=>process.argv.find(v=>v.startsWith(`--${name}=`))?.split('=').slice(1).join('=')||fallback;
const base=arg('url',process.env.CHECK_URL||'http://127.0.0.1:4200');
const label=arg('label',process.env.PERF_LABEL||'before-384');
const out='../docs/screenshots/citywide-fix';fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const report={label,url:base,browser:browser.version(),viewport:[1440,900],fleet:384,runs:[],network:[],errors:[]};
const fleets=Number(arg('fleet',process.env.PERF_FLEET||384));report.fleet=fleets;
try{
 for(let i=0;i<3;i++){
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.addInitScript(fleet=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:fleet,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})),fleets);
  const page=await context.newPage();await page.routeWebSocket('**/*',ws=>ws.close());
  if(process.argv.includes('--worker'))await page.route('**/src/simulation/prebuiltCatalog.json*',r=>r.fulfill({contentType:'text/javascript',body:'export default {schema:1,manifests:[]};'}));
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('requestfailed',r=>report.network.push({url:r.url(),error:r.failure()?.errorText}));
  page.on('response',r=>{if(r.status()>=400)report.network.push({url:r.url(),status:r.status()});});
  for(const cache of ['cold','warm']){
   const start=Date.now();await page.goto(base+'/workspace',{waitUntil:'commit'});
   await page.waitForSelector('.topbar',{timeout:30000});const shellMs=Date.now()-start;
   let mapMs;await page.waitForSelector('.map-canvas',{timeout:300000});mapMs=Date.now()-start;
   await page.waitForSelector('.timeline',{timeout:300000});const firstSliceMs=Date.now()-start;
   await page.waitForFunction(()=>{const el=document.querySelector('[data-testid="vehicles"]');return el&&el.textContent.trim()&&el.textContent!=='—';},null,{timeout:300000});
   const statsMs=Date.now()-start;
   await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByLabel('播放倍速',{exact:true}).selectOption('10');await page.getByRole('button',{name:'播放回放',exact:true}).click();
   await page.waitForTimeout(2000);
   const playback=await page.evaluate(()=>new Promise(resolve=>{const samples=[];let last=performance.now();const start=last;const frame=t=>{samples.push(t-last);last=t;if(t-start<5000)requestAnimationFrame(frame);else resolve({fps:1000/(samples.reduce((a,b)=>a+b,0)/samples.length),p95:samples.sort((a,b)=>a-b)[Math.floor(samples.length*.95)],frames:samples.length});};requestAnimationFrame(frame);}));
   const values=await page.evaluate(()=>({vehicles:document.querySelector('[data-testid="vehicles"]')?.textContent,basemap:document.querySelector('.map-status')?.textContent,heap:performance.memory?.usedJSHeapSize,date:document.querySelector('[aria-label="回放日期"]')?.value,mapStyleReadyMs:performance.getEntriesByName('flow:map-style-ready')[0]?.startTime,external:performance.getEntriesByType('resource').filter(r=>r.name.includes('openfreemap')).map(r=>({url:r.name,durationMs:r.duration,bytes:r.transferSize}))}));
   const rendering=await page.evaluate(()=>new Promise(resolve=>{const e=document.querySelector('.map-canvas'),m=e?.__wuhanMap;if(!m){resolve(null);return;}let count=0;const start=performance.now(),render=()=>count++;m.on('render',render);setTimeout(()=>{m.off('render',render);resolve({mapRenderEvents:count,seconds:(performance.now()-start)/1000,submittedFramesPerSecond:count/((performance.now()-start)/1000)});},5000);}));
   await page.getByRole('button',{name:'暂停回放',exact:true}).click();
   report.runs.push({cache,run:i+1,shellMs,mapMs,firstSliceMs,statsMs,playback,rendering,...values});
   fs.writeFileSync(`${out}/${label}.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report.runs.at(-1)));
   if(i===0&&cache==='cold')await page.screenshot({path:`${out}/${label}.png`});
  }
  await context.close();
 }
}catch(e){report.failure=e.stack;console.error(e);process.exitCode=1;}
finally{fs.writeFileSync(`${out}/${label}.json`,JSON.stringify(report,null,2));await browser.close();}


