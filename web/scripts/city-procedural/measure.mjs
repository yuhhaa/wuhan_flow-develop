import {open,ready,jump,panel,save,out} from './browser.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {memory} from '../landform/edge.mjs';
import {frames} from '../industrial/performance.mjs';
import assert from 'node:assert/strict';
const file='paired-performance.json',rows=existsSync(out+file)?JSON.parse(readFileSync(out+file)):[];
const quantile=(a,q)=>a.slice().sort((a,b)=>a-b)[Math.ceil(q*a.length)-1];
for(let round=1;round<=3;round++){
 const order=[['M2','off','on'],['off','on','M2'],['on','M2','off']][round-1];
 for(const mode of order){
  if(rows.some(r=>r.mode===mode&&r.round===round))continue;
  const run=await open(mode),{p}=run,btn=p.getByLabel('切换二维/三维',{exact:true});
  try{
   if(mode==='off')await panel(p,'显示示意建筑',false);
   await jump(p,[114.303046,30.605251,15.05,52,-24]);
   const first=p.evaluate(()=>new Promise(resolve=>{
    const m=window.siteMap;
    document.addEventListener('click',function click(e){
     if(!e.target.closest('[aria-label="切换二维/三维"]'))return;
     document.removeEventListener('click',click,true);const start=performance.now();
     function inspect(){const layers=m.getStyle().layers.filter(l=>l.type==='fill-extrusion'&&(l.id.startsWith('wuhan-lod1-first-')||l.id==='city-v1-sim-volume')&&m.getPaintProperty(l.id,'fill-extrusion-opacity')!==0).map(l=>l.id);
      if(layers.length&&m.queryRenderedFeatures(undefined,{layers}).length){m.off('render',inspect);resolve(performance.now()-start);}}
     m.on('render',inspect);
    },true);
   }));
   await btn.click();await ready(p,mode);const shellMs=await first;
   await p.getByLabel('播放回放',{exact:true}).click();
   const stationary=await frames(p,3500);
   const moving=frames(p,3200);await p.evaluate(()=>{window.siteMap.easeTo({center:[114.293,30.593],bearing:14,zoom:14.55,duration:3000,essential:true});});
   const intervals=await moving;await ready(p,mode);const mem=await memory(run.sys);
   await p.getByLabel('暂停回放',{exact:true}).click();
   const end=await p.getByLabel('回放游标',{exact:true}).inputValue();assert.ok(+end>28800);
   const toggles=[];
   if(round===1&&mode==='on'){
    for(let i=0;i<10;i++){
     await btn.click();await p.waitForFunction(()=>!window.siteMap.getSource('city-v1-sim')&&!window.siteMap.getSource('city-v1-real'));
     await btn.click();await ready(p,mode);
     toggles.push(await p.evaluate(()=>({...window.siteGL,clock:document.querySelector('[aria-label="回放游标"]').value})));
    }
   }
   await p.getByRole('link',{name:'数据配置',exact:true}).click();await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks')&&!window.siteMap.getSource('city-v1-land'));
   await p.waitForTimeout(700);const leave=await memory(run.sys);
   const row={round,mode,version:run.version,viewport:[1440,900],dpr:1,fleet:2000,interactive:run.interactive,shellMs,mem,leave,
    stationaryP95:quantile(stationary,.95),movingP95:quantile(intervals,.95),stationary,intervals,toggles,clockEnd:end,errors:run.errors,styleErrors:run.styleErrors};
   rows.push(row);save(file,rows);console.log(round,mode,row.movingP95);
  }finally{await run.close();}
 }
}
