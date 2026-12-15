import {readFileSync,existsSync} from 'node:fs';
import {open,setup,jump,settle,scene,waitGround,save,out} from './browser.mjs';
import {frames} from '../industrial/performance.mjs';
import {memory} from '../landform/edge.mjs';

async function firstMove(p){
 const time=p.getByLabel('回放游标',{exact:true}),before=await time.inputValue();
 await p.evaluate(initial=>{
  document.addEventListener('click',function start(e){
   if(!e.target.closest('[aria-label="播放回放"]'))return;
   document.removeEventListener('click',start,true);
   const startMs=performance.now();
   function check(){if(document.querySelector('[aria-label="回放游标"]').value!==initial)window.firstMoveMs=performance.now()-startMs;else requestAnimationFrame(check);}
   requestAnimationFrame(check);
  },true);
 },before);
 await p.getByLabel('播放回放',{exact:true}).click();await p.waitForFunction(()=>window.firstMoveMs!==undefined);
 await p.getByLabel('暂停回放',{exact:true}).click();
 return p.evaluate(()=>window.firstMoveMs);
}
async function shell(version,mode){
 const run=await open(version,mode),{p}=run;
 try{
  const move=await firstMove(p);await setup(p);
  await jump(p,[114.180228,30.478908,17.5,0,0]);
  // Sample the same 64x48 roof patch, keeping automatic acquisition enabled in the full variants.
  await p.evaluate(()=>{
   const m=window.siteMap,pt=()=>m.project([114.180228,30.478908]),painter=m.painter,gl=painter.context.gl,draw=painter.renderLayer;
   const t=window.yardBench={};
   document.addEventListener('click',e=>{if(e.target.closest('[aria-label="切换二维/三维"]'))t.start??=performance.now();},true);
   const sample=()=>{const v=pt(),a=new Uint8Array(64*48*4);gl.readPixels(Math.round(v.x)-32,gl.drawingBufferHeight-Math.round(v.y)-24,64,48,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
   painter.renderLayer=function(...args){
    const id=args[2]?.id,base=!t.shell&&['factory-shell-9ca7a1','wuhan-lod1-first-near-9ca7a1'].includes(id)&&m.getPaintProperty(id,'fill-extrusion-opacity')>0;
    const detail=!t.detail&&id==='wuhan-city-landmarks'&&window.siteScene?.deref()?.getObjectByName('/geo/industrial-d1/factories.glb');
    if(!t.start||(!base&&!detail))return draw.apply(this,args);
    const a=sample(),r=draw.apply(this,args),b=sample();
    if(b.some((v,i)=>Math.abs(v-a[i])>3))t[base?'shell':'detail']=performance.now();
    return r;
   };
   m.on('render',()=>{
    if(!t.start||t.query)return;
    const ids=m.getStyle().layers.filter(l=>l.id.startsWith('factory-shell-')||l.id.startsWith('wuhan-lod1-first-near')).map(l=>l.id);
    if(ids.length&&m.queryRenderedFeatures(pt(),{layers:ids}).some(f=>f.properties.uid==='way/615187815'))t.query=performance.now();
   });
  });
  await p.getByLabel('切换二维/三维',{exact:true}).click();await settle(p);
  const models=version!=='M2'&&mode==='full';
  await p.waitForFunction(needed=>window.yardBench.query&&(needed?window.yardBench.detail:window.yardBench.shell),models);
  const point=await p.evaluate(()=>{const m=window.siteMap,v=m.project([114.180228,30.478908]),r=m.getCanvas().getBoundingClientRect();return [v.x+r.x,v.y+r.y];});
  await p.mouse.click(...point);await p.locator('.city-datum').filter({hasText:'way/615187815'}).waitFor();
  const result=await p.evaluate(()=>({...window.yardBench,pick:performance.now(),request:performance.getEntriesByName('factory:request').at(-1)?.startTime,groups:window.siteMap.getStyle().layers.filter(l=>l.id.startsWith('factory-shell-')).length}));
  return {version,mode,interactive:run.interactive,clickToClock:move,...result,hit:await p.locator('.city-datum').innerText(),errors:run.errors};
 }finally{await run.close();}
}
async function workerHeaps(sys){
 const workers=[];
 for(const target of (await sys.send('Target.getTargets')).targetInfos.filter(t=>t.type==='worker')){
  const {sessionId}=await sys.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});
  let listener,timer;
  try{
   const wait=new Promise((resolve,reject)=>{
    listener=e=>{if(e.sessionId!==sessionId)return;const data=JSON.parse(e.message);if(data.id===1)resolve(data.result);};
    sys.on('Target.receivedMessageFromTarget',listener);timer=setTimeout(()=>reject(Error('Worker timeout')),4000);
   });
   await sys.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:1,method:'Runtime.getHeapUsage'})});
   workers.push({name:target.url.split('/').at(-1),...await wait});
  }finally{clearTimeout(timer);sys.off('Target.receivedMessageFromTarget',listener);await sys.send('Target.detachFromTarget',{sessionId});}
 }
 return workers;
}
async function route(version,history){
 const run=await open(version),{p}=run,rows=[];
 const han=[114.075,30.318,14.4,45,15],mount=[114.4116,30.5531,14.55,45,-26],factory=[114.1808,30.47744,16.08,28,66];
 try{
  await setup(p);await jump(p,history==='direct'?han:mount);await p.getByLabel('切换二维/三维',{exact:true}).click();
  for(const [key,v] of [['warm',history==='direct'?han:mount],['hannan',han],['factory',factory]]){
   await jump(p,v);await settle(p,version!=='M2'&&key==='factory');
   if(version==='D2'&&key==='factory')await waitGround(p,true);
   await p.getByLabel('回放游标',{exact:true}).fill('28800');await p.getByLabel('播放回放',{exact:true}).click();
   const intervals=await frames(p,5500),mem=await memory(run.sys);
   await p.getByLabel('暂停回放',{exact:true}).click();const state=await scene(p);
   rows.push({key,v,intervals,mem,workers:await workerHeaps(run.sys),state,resources:await p.evaluate(()=>({yard:!!window.siteMap.getSource('yard-ground'),terrain:!!window.siteMap.getTerrain(),tiles:Object.fromEntries(Object.entries(window.siteMap.style.tileManagers).map(([k,t])=>[k,t.getIds().length]))}))});
  }
  return {version,history,interactive:run.interactive,rows,errors:run.errors};
 }finally{await run.close();}
}
const runShell=process.argv.includes('--shell'),file=runShell?'shell-tests.json':'route-tests.json';
const rows=existsSync(out+file)?JSON.parse(readFileSync(out+file)): [];
for(let round=1;round<=(runShell?3:2);round++){
 const variants=runShell?[['M2','full'],['D2','none'],['D2','group'],['D2','full'],['D1','full']]:
  ['direct','moshan'].flatMap(h=>['M2','D1','D2'].map(v=>[v,h]));
 if(round%2===0)variants.reverse();
 for(const [v,k] of variants){
  if(rows.some(r=>r.round===round&&r.version===v&&(r.mode??r.history)===k))continue;
  console.log(round,v,k);rows.push({round,...await (runShell?shell(v,k):route(v,k))});save(file,rows);
 }
}
