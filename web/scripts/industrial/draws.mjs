import {traceFirstUpload} from './upload-probe.mjs';
import {snap} from '../visual-pilot/photograph.mjs';
import assert from 'node:assert/strict';
import {open,setup,jump,views,settle,toggleModel,save} from './browser.mjs';

// Count actual WebGL calls on the existing context, including native extrusion passes.
async function samples(p){
 return p.evaluate(async()=>{
  const map=window.siteMap,painter=map.painter,gl=painter.context.gl;
  const native=painter.renderLayer,render=painter.render;
  const originals=new Map();
  const frames=[];let frame,layer='outside-layer';
  for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
   originals.set(key,gl[key]);
   gl[key]=function(...args){
    if(frame){frame.total++;frame.layers[layer]=(frame.layers[layer]??0)+1;}
    return originals.get(key).apply(this,args);
   };
  }
  painter.renderLayer=function(...args){
   const before=layer;layer=args[2]?.id??'outside-layer';
   try{return native.apply(this,args);}finally{layer=before;}
  };
  try{
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Insufficient rendered frames')),10000);
    painter.render=function(...args){
     frame={total:0,layers:{}};const result=render.apply(this,args);frames.push(frame);frame=null;
     if(frames.length>=5){clearTimeout(timer);resolve();}else map.triggerRepaint();
     return result;
    };
    map.triggerRepaint();
   });
  }finally{painter.renderLayer=native;painter.render=render;for(const [key,fn] of originals)gl[key]=fn;}
  return frames;
 });
}
const result=[],traffic=[];
for(const version of ['M2','landform','D1']){
 const run=await open(version),{p}=run;
 try{
  await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();await jump(p,views.oblique);
  for(const mode of version==='D1'?['LOD1','LOD2']:['historical']){
   if(version==='D1')await toggleModel(p,mode==='LOD2');await settle(p,mode==='LOD2');
   const frames=await samples(p);assert.ok(frames.every(f=>f.total>0));result.push({version,mode,frames});
   const state=await snap(p);traffic.push({view:'factory',version,mode,clock:state.clock,heads:state.heads,positions:state.positions,stats:state.stats});
  }
  if(version==='D1'){
   const releases=[];
   for(let i=1;i<=5;i++){
    await p.evaluate(()=>{
     const m=window.siteMap,data=window.releaseTrace={before:{...window.siteGL}};
     const click=e=>{if(e.target.matches('.nature-controls input[type=checkbox]')){data.click=performance.now();document.removeEventListener('click',click,true);}};
     document.addEventListener('click',click,true);
     m.getContainer().addEventListener('factory-mode',()=>{
      data.finished=performance.now();data.after={...window.siteGL};
      data.owner=!!window.siteScene.deref().getObjectByName('/geo/industrial-d1/factories.glb');
      data.opacity=m.getPaintProperty('factory-shell-9ca7a1','fill-extrusion-opacity');
     },{once:true});
    });
    await toggleModel(p,false);
    const item=await p.evaluate(()=>window.releaseTrace);
    releases.push({round:i,...item});assert.ok(!item.owner&&item.opacity>0&&item.finished>=item.click);
    await p.evaluate(traceFirstUpload);await toggleModel(p,true);await settle(p,true);
    await p.waitForFunction(()=>window.factoryUpload.gpuCompletionUpperBound||window.factoryUpload.error);
    releases.at(-1).upload=await p.evaluate(()=>window.factoryUpload);
   }
   save('release-timing.json',releases);
  }
  await jump(p,[114.30,30.55,11.4,45,0]);await settle(p);
  const regional=await snap(p);traffic.push({view:'regional',version,clock:regional.clock,heads:regional.heads,positions:regional.positions,stats:regional.stats});
  assert.deepEqual(run.errors,[]);
 }finally{await run.close();}
}
save('draws.json',result);save('traffic.json',traffic);
for(const v of ['factory','regional']){
 const series=traffic.filter(s=>s.view===v);assert.ok(series[0].heads>0);for(const key of ['heads','positions','stats','clock'])for(const r of series)assert.deepEqual(r[key],series[0][key]);
}
