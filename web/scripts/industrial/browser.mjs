import {chromium} from '@playwright/test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {natureServer} from '../nature/server.mjs';
import {candidateServer} from '../landform/serve.mjs';
import {industrialServer} from './serve.mjs';
import {mapProbe,locateSite} from '../hanyang-probe.mjs';
import assert from 'node:assert/strict';
export const out='../docs/3d-city-sandbox/industrial-lod2/';
export const views={top:[114.1807,30.47747,16.95,0,14],oblique:[114.1807,30.47747,17.05,45,-65],reverse:[114.1807,30.47747,17.05,45,115],close:[114.18022,30.47891,18.35,65,-150]};
export const factory='/geo/industrial-d1/factories.glb';
export const save=(name,obj)=>writeFileSync(out+name,JSON.stringify(obj,null,2));
export async function open(version){
 const server=(version==='M2'?natureServer('../tmp/nature-p11-context-build'):version==='landform'?candidateServer():industrialServer());
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});const sys=await browser.newBrowserCDPSession();
 p.setDefaultTimeout(65000);await p.addInitScript(mapProbe);
 const errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',req=>{if(new URL(req.url()).pathname===factory)requests.push(req.url());});
 const url='http://127.0.0.1:'+server.address().port+'/workspace';const start=performance.now();
 await p.goto(url,{waitUntil:'commit'});
 await p.getByLabel('播放回放',{exact:true}).waitFor();
 await p.waitForFunction(()=>document.querySelector('.map-canvas .maplibregl-canvas')&&!document.querySelector('[aria-label="播放回放"]').disabled);
 const interactive=performance.now()-start;assert.equal(requests.length,0);
 return {p,sys,interactive,requests,errors,version:browser.version(),close:async()=>{await browser.close();server.close();}};
}
export async function setup(p){
 await p.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor();await p.evaluate(locateSite,[]);
 await p.getByLabel('回放游标',{exact:true}).fill('28800');
}
export async function jump(p,v){
 await p.evaluate(c=>window.siteMap.jumpTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4]}),v);
}
export async function scene(p){
 return p.evaluate(()=>{
  const map=window.siteMap,group=window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb');
  return {center:map.getCenter().toArray(),zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing(),stats:[...document.querySelectorAll('.metrics strong')].map(e=>e.textContent),clock:document.querySelector('[aria-label="回放游标"]').value,
   owners:group?.children.filter(n=>n.visible).map(n=>n.userData.uid)??[],shell:[...['9ca7a1','879999']].map(k=>map.getLayer('factory-shell-'+k)?map.getPaintProperty('factory-shell-'+k,'fill-extrusion-opacity'):null),gl:window.siteGL,marks:Object.fromEntries(performance.getEntriesByType('mark').filter(e=>e.name.startsWith('factory:')).map(e=>[e.name.slice(8),e.startTime])),requests:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/industrial-d1/factories.glb')).map(e=>({start:e.startTime,response:e.responseEnd,transfer:e.transferSize,encoded:e.encodedBodySize})),canvases:document.querySelectorAll('.maplibregl-canvas').length};
 });
}
export async function settle(p,owned=false){
 await p.waitForFunction(()=>window.siteScene?.deref()&&window.siteMap.getSource('wuhan-lod1-first')&&window.siteMap.isSourceLoaded('wuhan-lod1-first')&&!window.siteMap.isMoving());
 if(owned)await p.waitForFunction(()=>performance.getEntriesByName('factory:drawSubmitted').length&&window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb'));
 await p.waitForTimeout(450);
}
export async function toggleModel(p,on){
 const panel=p.locator('.nature-controls');if(!await panel.evaluate(n=>n.open))await panel.locator('summary').click();
 await p.getByLabel('工业 LOD2 示意构造',{exact:true}).setChecked(on);
 await panel.locator('summary').click();
}
async function gallery(){
 const run=await open('D1'),{p}=run;const shots=[];mkdirSync(out+'screenshots',{recursive:true});
 try{
 await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();
 for(const [key,v] of Object.entries(views)){
  await jump(p,v);
  for(const mode of ['LOD1','LOD2']){
   await toggleModel(p,mode==='LOD2');await settle(p,mode==='LOD2');const state=await scene(p);
   assert.equal(state.owners.length,mode==='LOD2'?3:0);shots.push({key,mode,...state});
   await p.screenshot({path:out+'screenshots/'+key+'-'+mode+'.png'});
  }
 }
 save('gallery.json',shots);assert.deepEqual(run.errors,[]);
 }catch(e){console.error(await scene(p).catch(()=>null),run.errors);throw e;}finally{await run.close();}
}
if(process.argv[2]==='gallery')await gallery();
