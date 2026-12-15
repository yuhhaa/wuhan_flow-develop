import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {save} from './browser.mjs';
const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
const requests=[],errors=[];
p.on('request',r=>{const u=new URL(r.url());if(u.hostname==='127.0.0.1')requests.push([u.port,u.pathname]);});
p.on('pageerror',err=>errors.push(String(err)));
try{
 let d2Reachable=true;try{await fetch('http://127.0.0.1:5314/workspace',{signal:AbortSignal.timeout(2500)});}catch{d2Reachable=false;}
 await p.goto('http://127.0.0.1:5315/workspace#city',{waitUntil:'commit'});
 await p.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor();
 await p.getByRole('heading',{name:'武汉城市沙盘',exact:true}).waitFor();
 await p.waitForFunction(()=>{
   const el=document.querySelector('.map-canvas');if(!el)return false;
   let f=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
   for(;f;f=f.return)for(let h=f.memoizedState;h;h=h.next){
     const m=h.memoizedState?.current;
     if(m?.getCanvas&&m.getContainer()===el){window.entryMap=m;return m.getSource('city-v1-sim')&&m.isSourceLoaded('city-v1-sim')&&!m.isMoving();}
   }
 });
 await p.locator('.nature-controls summary').click();await p.getByLabel('山水取景').selectOption({label:'东北山脊'});await p.locator('.nature-controls summary').click();
 await p.waitForFunction(()=>{const m=window.entryMap;return !m.isMoving()&&m.getTerrain()?.source==='terrain-d3-dem'&&m.queryTerrainElevation(m.getCenter())>100;});
 const actual=await p.evaluate(()=>({center:window.entryMap.getCenter().toArray(),terrain:window.entryMap.getTerrain(),height:window.entryMap.queryTerrainElevation(window.entryMap.getCenter()),canvas:document.querySelectorAll('.maplibregl-canvas').length}));
 await p.getByLabel('播放回放',{exact:true}).click();const t=await p.getByLabel('回放游标',{exact:true}).inputValue();await p.waitForFunction(before=>Number(document.querySelector('[aria-label="回放游标"]').value)>+before,t);
 const after=await p.getByLabel('回放游标',{exact:true}).inputValue();
 await p.goto('http://127.0.0.1:5315/d3-review/');
 await p.waitForFunction(()=>document.querySelector('img')?.naturalWidth===1440);
 const v=p.locator('video');await v.evaluate(async el=>{el.muted=true;await el.play();});await p.waitForFunction(()=>document.querySelector('video').currentTime>.3);
 const decoded=await v.evaluate(el=>[el.videoWidth,el.videoHeight,el.duration]);
 const gpu=(await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo')).gpu;
 const hardware={devices:gpu.devices,glRenderer:gpu.auxAttributes?.glRenderer,glVendor:gpu.auxAttributes?.glVendor};
 assert.ok(!requests.some(([port])=>port==='5314'));assert.deepEqual(errors,[]);
 save('entry.json',{actual,hardware,d2Reachable,browser:browser.version(),requestsByPort:[...new Set(requests.map(r=>r[0]))],before:t,after,decoded,errors});
}catch(error){save('entry-diagnostic.json',{error:String(error),pageErrors:errors,counts:requests.reduce((a,[,path])=>{const prefix=path.split('/').slice(0,4).join('/');a[prefix]=(a[prefix]??0)+1;return a;},{}),body:(await p.locator('main').innerText().catch(()=>'' )).slice(0,1200)});throw error;}finally{await browser.close();}
