import {cityServer} from '../city-procedural/serve.mjs';
import {chromium} from '@playwright/test';
import {writeFileSync,mkdirSync} from 'node:fs';
import {mapProbe} from '../hanyang-probe.mjs';
import {natureServer} from '../nature/server.mjs';
import {setup} from '../industrial/browser.mjs';
import {quietUI,panel} from '../industrial-d2/browser.mjs';
export {setup,quietUI,panel};
export async function jump(p,camera){
 await p.evaluate(c=>{window.siteMap.jumpTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4]});},camera);
}
export const out='../docs/3d-city-sandbox/terrain-d3/';

export const save=(name,value)=>writeFileSync(out+name,JSON.stringify(value,null,2));
export async function open(mode='on',hash=''){
 let server,port=5315;
 if(mode==='D2'){server=cityServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;}else if(mode==='M2'){
  server=natureServer('../tmp/nature-p11-context-build');await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
 }
 const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
 p.setDefaultTimeout(60000);await p.addInitScript(mapProbe);
 const errors=[],styleErrors=[];
 p.on('pageerror',e=>errors.push(String(e)));p.on('console',msg=>{if(msg.type()==='error'&&msg.text().includes('city-v1'))styleErrors.push(msg.text());});
 const sys=await browser.newBrowserCDPSession();const t=performance.now();
 try{
 await p.goto('http://127.0.0.1:'+port+'/workspace'+hash,{waitUntil:'commit'});
 await p.waitForFunction(()=>document.querySelector('.maplibregl-canvas')&&document.querySelector('[aria-label="播放回放"]')?.disabled===false);
 const interactive=performance.now()-t;
 const earlyTerrain=await p.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/geo/terrain-d3/')).map(e=>e.name));
 await setup(p);await quietUI(p);
 return {p,sys,browser,earlyTerrain,version:browser.version(),interactive,errors,styleErrors,close:async()=>{await browser.close();server?.close();}};
 }catch(error){await browser.close();server?.close();throw error;}
}
export async function ready(p,mode='on'){
 await p.waitForFunction(mode=>{const m=window.siteMap;return !!m.getLayer('wuhan-city-landmarks')&&!m.isMoving()&&['wuhan-lod1-first','nature-vector',...(mode==='M2'?[]:['city-v1-land','city-v1-real','city-v1-road']),...(mode==='on'?['city-v1-sim']:[])].every(id=>m.getSource(id)&&m.isSourceLoaded(id));},mode);
 await p.waitForTimeout(450);
}
export async function shot(p,name){
 mkdirSync(out+'screenshots',{recursive:true});await p.screenshot({path:out+'screenshots/'+name+'.png'});
}
