import {open,ready,jump,panel,save,out} from './browser.mjs';
import {frames} from '../industrial/performance.mjs';
import {memory} from '../landform/edge.mjs';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
const city=[114.38679,30.67,8.65,12,0],street=[114.303046,30.605251,16.8,54,41];
const replayRound=process.argv[2]==='clean0';
const file=replayRound?'paired-clean0.json':'production-pairs.json',rows=existsSync(out+file)?JSON.parse(readFileSync(out+file)):[];
const orders=[['M2','D2','D3'],['D3','M2','D2'],['D2','D3','M2'],['D3-off','D3-noSim']];
for(const [i,group] of orders.entries())for(const mode of group){
 if(replayRound&&i!==0)continue;
 if(rows.some(r=>r.i===i&&r.mode===mode))continue;
 const run=await open(mode),{p}=run,dim=p.getByLabel('切换二维/三维',{exact:true}),cur=p.getByLabel('回放游标',{exact:true});
 const sites=i===1?['street','city']:i===2?['street']:['city','street'];
 const row={i,mode,browser:run.version,interactive:run.interactive,early:run.earlyTerrain,samples:[],errors:run.errors};
 try{
  await jump(p,sites[0]==='street'?street:city);
  const shell=p.evaluate(()=>new Promise(resolve=>{
   document.querySelector('[aria-label="切换二维/三维"]').addEventListener('click',()=>{
    const m=window.siteMap,t=performance.now();
    function sample(){
      const layers=m.getStyle().layers.filter(l=>l.type==='fill-extrusion'&&l.id.startsWith('wuhan-lod1-first-')&&m.getPaintProperty(l.id,'fill-extrusion-opacity')!==0).map(l=>l.id);
      if(layers.length&&m.queryRenderedFeatures({layers}).length){m.off('render',sample);resolve(performance.now()-t);}
    }
    m.on('render',sample);setTimeout(()=>{m.off('render',sample);resolve(null);},10000);
   },{once:true,capture:true});
  }));
  const clickStart=performance.now();await dim.click();
  const queried=await shell;row.shellQueryMs=queried;
  if(queried!==null){
   mkdirSync(out+'first-frame',{recursive:true});
   await p.screenshot({path:out+'first-frame/'+i+'-'+mode+'.jpg',quality:80});
   row.capturedShellFrameUpperMs=performance.now()-clickStart;
  }
  if(mode==='D3-off')await panel(p,'全域实体地形',false);
  if(mode==='D3-noSim')await panel(p,'显示示意建筑',false);
  const memEnter=await memory(run.sys);row.enter=memEnter;
  for(const site of sites){
   const c=site==='city'?city:street;await cur.fill('28800');
   const cursorAdvance=p.evaluate(()=>new Promise(resolve=>{
    const input=document.querySelector('[aria-label="回放游标"]'),initial=input.value;
    document.querySelector('[aria-label="播放回放"]').addEventListener('click',()=>{
     const t=performance.now();
     function check(){if(input.value!==initial)resolve(performance.now()-t);else requestAnimationFrame(check);}
     requestAnimationFrame(check);
    },{capture:true,once:true});
   }));
   await p.getByLabel('播放回放',{exact:true}).click();
   const motion=frames(p,2500);
   await p.evaluate(c=>{window.siteMap.easeTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4],duration:2200,essential:true});},c);
   const moveMem=await memory(run.sys),moving=await motion;
   await ready(p,mode==='M2'?'M2':mode==='D3-noSim'?'off':'on');
   const steady=await frames(p,3500),settled=await memory(run.sys),after=await cur.inputValue();
   await p.getByLabel('暂停回放',{exact:true}).click();
   const p95=a=>a.slice().sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1];
   row.samples.push({site,c,after,clickToCursorMs:await cursorAdvance,moving,steady,moving95:p95(moving),steady95:p95(steady),moveMem,settled,state:await p.evaluate(()=>{
     const m=window.siteMap,dem=m.style.tileManagers['terrain-d3-dem'],tiles=m.terrain?.tileManager.getRenderableTiles()??[];
     const slots=tiles.reduce((n,t)=>n+t.rttObjects.filter(Boolean).length,0),rttSize=m.painter.renderToTexture?.rttSize??0;
     const relief=m.style.tileManagers['nature-relief'];
     return {terrain:m.getTerrain(),gl:window.siteGL,demLive:dem?.getIds().length??0,demLRU:dem?._outOfViewCache.order.length??0,
       reliefLive:relief?.getIds().length??0,reliefLRU:relief?._outOfViewCache.order.length??0,terrainPatches:tiles.length,
       rttSize,privateRTTSlots:slots,rttColorBaseLevelBytes:slots*rttSize*rttSize*4,stats:[...document.querySelectorAll('.metrics strong')].map(e=>e.textContent)};
    })});
  }
  await p.getByRole('link',{name:'数据配置',exact:true}).click();await p.waitForFunction(()=>!window.siteMap.getSource('terrain-d3-dem')&&!window.siteMap.getLayer('wuhan-city-landmarks'));
  await p.waitForTimeout(800);row.leave=await memory(run.sys);
  rows.push(row);save(file,rows);console.log(i,mode,sites,row.interactive);
 }finally{await run.close();}
}
