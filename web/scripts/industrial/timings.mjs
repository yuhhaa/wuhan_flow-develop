// Separate synchronous GPU readback from playback measurements.
import assert from 'node:assert/strict';
import {open,setup,jump,save,settle,toggleModel} from './browser.mjs';
import {existsSync,readFileSync} from 'node:fs';
import {out} from './browser.mjs';

async function capture(version){
 const run=await open(version),{p}=run;
 try{
 await setup(p);await jump(p,[114.180228,30.478908,17.5,0,0]);
 if(version==='D1')await p.evaluate(()=>{window.siteMap.getContainer().dataset.factoryMode='lod1';});
 await p.evaluate(()=>{
  const m=window.siteMap,painter=m.painter,gl=painter.context.gl,fn=painter.renderLayer;
  const e=window.factoryTiming={};const pos=()=>m.project([114.180228,30.478908]);
  document.addEventListener('click',event=>{if(event.target.closest('[aria-label="切换二维/三维"]'))e.enter??=performance.now();},true);
  const read=()=>{const pt=pos(),rect=m.getCanvas().getBoundingClientRect();const w=64,h=48,buf=new Uint8Array(w*h*4);gl.readPixels(Math.round(pt.x*gl.drawingBufferWidth/rect.width)-w/2,gl.drawingBufferHeight-Math.round(pt.y*gl.drawingBufferHeight/rect.height)-h/2,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buf);return buf;};
  painter.renderLayer=function(...args){
   const id=args[2]?.id;
   const native=!e.firstShellPixel&&e.enter&&(id==='factory-shell-9ca7a1'||id==='wuhan-lod1-first-near-9ca7a1')&&m.getPaintProperty(id,'fill-extrusion-opacity')>0;
   const model=e.detailStart&&!e.firstDetailPixel&&id==='wuhan-city-landmarks'&&window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb');
   if(!native&&!model)return fn.apply(this,args);
   const a=read(),result=fn.apply(this,args),b=read();
   if(a.some((v,i)=>Math.abs(v-b[i])>3))e[model?'firstDetailPixel':'firstShellPixel']=performance.now();
   return result;
  };
  const render=()=>{if(e.enter&&!e.queryableShell){
   const layers=m.getStyle().layers.filter(l=>l.id.startsWith('factory-shell-')||l.id.startsWith('wuhan-lod1-first-near')).map(l=>l.id);
   if(layers.length&&m.queryRenderedFeatures(pos(),{layers}).some(f=>f.properties.uid==='way/615187815'))e.queryableShell=performance.now();
  }};m.on('render',render);
 });
 await p.getByLabel('切换二维/三维',{exact:true}).click();await settle(p);
 await p.waitForFunction(()=>window.factoryTiming.queryableShell&&window.factoryTiming.firstShellPixel,null,{timeout:15000});
 if(version==='D1'){
  // The control is initially checked; switching off first synchronizes the visible checkbox.
  await toggleModel(p,false);
  await p.evaluate(()=>{window.factoryTiming.detailStart=performance.now();});
  await toggleModel(p,true);await p.waitForFunction(()=>window.factoryTiming.firstDetailPixel);
  await p.evaluate(()=>{
   const m=window.siteMap;const point=m.project([114.180228,30.478908]);m.fire('click',{point,lngLat:m.unproject(point)});
  });await p.locator('.city-datum').filter({hasText:'程序化示意'}).waitFor();
  await p.evaluate(()=>{window.factoryTiming.pickConfirmed=performance.now();});
  await p.evaluate(()=>{window.factoryTiming.exitRequested=undefined;document.addEventListener('click',event=>{if(event.target.closest('.nature-controls')&&event.target.type==='checkbox')window.factoryTiming.exitRequested=performance.now();},{once:true,capture:true});});
  await toggleModel(p,false);await p.waitForFunction(()=>!window.siteScene.deref().getObjectByName('/geo/industrial-d1/factories.glb'));
 }
 return await p.evaluate(()=>({...window.factoryTiming,marks:Object.fromEntries(performance.getEntriesByType('mark').filter(e=>e.name.startsWith('factory:')).map(e=>[e.name.slice(8),e.startTime]))}));
 }finally{await run.close();}
}
const path=out+'timings.json';
const rounds=process.argv.includes('--extended')?20:5;
const runs=existsSync(path)?JSON.parse(readFileSync(path)):[];for(let round=1;round<=rounds;round++)for(const version of round%2?['M2','D1']:['D1','M2']){
 if(runs.some(r=>r.version===version&&r.round===round))continue;
 const row=await capture(version);assert.ok(row.firstShellPixel>row.enter);runs.push({round,version,...row});save('timings.json',runs);
}
