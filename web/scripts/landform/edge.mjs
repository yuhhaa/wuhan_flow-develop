import {chromium} from '@playwright/test';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mapProbe,locateSite} from '../hanyang-probe.mjs';
import {natureServer} from '../nature/server.mjs';
import {snap} from '../visual-pilot/photograph.mjs';

export const sites=JSON.parse(readFileSync('src/map/nature/landformSites.json'));
export const out='../docs/3d-city-sandbox/landform-pilot/';
export async function start(candidate){
 const server=candidate?(await import('./serve.mjs')).candidateServer():natureServer('../tmp/nature-p11-context-build');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.addInitScript(mapProbe);
 const sys=await browser.newBrowserCDPSession();
 const t=performance.now();await p.goto('http://127.0.0.1:'+server.address().port+'/workspace',{waitUntil:'commit'});
 await p.getByLabel('播放回放',{exact:true}).waitFor();
 await p.waitForFunction(()=>document.querySelector('.map-canvas .maplibregl-canvas')&&!document.querySelector('[aria-label="播放回放"]').disabled);
 const interactive=performance.now()-t;
 await p.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor({timeout:100000});await p.evaluate(locateSite,[]);
 await p.getByLabel('切换二维/三维',{exact:true}).click();
 return {p,sys,browser,errors,interactive,close:async()=>{await browser.close();server.close();}};
}
export async function camera(p,[lng,lat,zoom,pitch,bearing]){
 await p.evaluate(c=>window.siteMap.jumpTo(c),{center:[lng,lat],zoom,pitch,bearing});
 await p.waitForFunction(()=>{const m=window.siteMap;return window.siteScene?.deref()&&m.getLayer('nature-water')&&!m.isMoving()&&['wuhan-lod1-first','nature-vector','nature-relief','roads','nature-dem'].every(id=>!m.getSource(id)||m.isSourceLoaded(id));},null,{timeout:60000});
 await p.waitForTimeout(1100);
}
export async function memory(sys){
 const {processInfo}=await sys.send('SystemInfo.getProcessInfo');
 const sum=type=>{const ids=processInfo.filter(p=>p.type.toLowerCase()===type).map(p=>Number(p.id));assert.ok(ids.length);return '(Get-Process -ErrorAction Stop -Id '+ids.join(',')+' | Measure-Object PrivateMemorySize64 -Sum).Sum';};
 return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command','@{renderer='+sum('renderer')+';gpu='+sum('gpu')+'}|ConvertTo-Json -Compress'],{encoding:'utf8',windowsHide:true}));
}
async function run(){
 const candidate=process.argv[2]==='trial',gallery=process.argv[3]==='gallery';
 const run=await start(candidate),{p}=run;
 const {gpu}=await run.sys.send('SystemInfo.getInfo');
 const record={version:run.browser.version(),interactive:run.interactive,gpuDevices:gpu.devices,scenes:[],errors:run.errors};
 const cursor=p.getByLabel('回放游标',{exact:true});
 try{
 for(const site of sites){
   for(const i of gallery?[0,1,2]:[1]){
    await cursor.fill('28800');await camera(p,site.cameras[i]);
    const state=await snap(p);assert.equal(state.canvases,1);assert.equal(state.stats[0],'2,000');
    const extras=await p.evaluate(()=>{const m=window.siteMap,scene=window.siteScene.deref(),details=[];let crowns=0;scene.traverse(n=>{if(n.name?.startsWith('/geo/landform-r1/'))details.push(n.name);if(n.name?.startsWith('nature-trees/'))crowns+=n.count;});
      return {details,crowns,dem:m.getTerrain()?m.queryTerrainElevation([114.4115762,30.5530565]):null};
    });
    const sample={site:site.key,i,state,...extras};record.scenes.push(sample);
    if(gallery){
     await p.screenshot({path:out+'screenshots/'+process.argv[2]+'-'+site.key+'-'+i+'.png'});
    }else{
     await p.getByLabel('播放回放',{exact:true}).click();
     sample.intervals=await p.evaluate(()=>new Promise((resolve,reject)=>{
       const m=window.siteMap,arr=[],start=performance.now();let last;
       const timer=setTimeout(()=>{m.off('render',tick);reject(Error('Render timeout'));},18000);
       function tick(){const now=performance.now();if(last)arr.push(now-last); last=now;if(now-start>=5500){m.off('render',tick);clearTimeout(timer);resolve(arr);}}
       m.on('render',tick);
     }));
     sample.memory=await memory(run.sys);sample.clockEnd=Number(await cursor.inputValue());assert.ok(sample.clockEnd>28800);
     await p.getByLabel('暂停回放',{exact:true}).click();
    }
   }
 }
 if(!gallery){
  await p.getByRole('link',{name:'数据配置',exact:true}).click();
  await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks')&&!window.siteMap.getSource('nature-vector')&&!window.siteMap.getTerrain());
  await p.waitForTimeout(1200);record.afterLeave={memory:await memory(run.sys),gl:await p.evaluate(()=>window.siteGL)};
 }
 assert.deepEqual(run.errors,[]);
 }finally{
  const dest=process.argv.includes('--release')?out+'release-pairs/':process.argv.includes('--final')?out+'paired-final/':out;
  mkdirSync(dest,{recursive:true});writeFileSync(dest+process.argv[2]+'-'+process.argv[3]+'.json',JSON.stringify(record));await run.close();
 }
}
if(['baseline','trial'].includes(process.argv[2]))await run();
