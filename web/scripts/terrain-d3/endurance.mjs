import {open,jump,save} from './browser.mjs';
import {memory} from '../landform/edge.mjs';
import {frames} from '../industrial/performance.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const cams=Object.entries(JSON.parse(readFileSync(new URL('./sites.json',import.meta.url))));
const run=await open(),{p}=run,rows=[];
try{
 const b=name=>p.getByLabel(name,{exact:true});
 await b('切换二维/三维').click();await jump(p,cams[1][1]);
 await p.waitForFunction(()=>window.siteMap.getTerrain()?.source==='terrain-d3-dem');
 await b('播放回放').click();
 for(let i=0;i<10;i++){
  const [site,c]=cams[[1,2,3,0,4][i%5]];const before=await b('回放游标').inputValue();
  const collecting=frames(p,60000);
  await p.evaluate(c=>{window.siteMap.easeTo({center:c.slice(0,2),zoom:c[2],pitch:c[3],bearing:c[4],duration:7000,essential:true});},c);
  const intervals=await collecting,after=await b('回放游标').inputValue();
  assert.ok(+after>+before&&intervals.length>=2);
  rows.push({site,c,before,after,intervals,p95:intervals.slice().sort((a,b)=>a-b)[Math.ceil(intervals.length*.95)-1],memory:await memory(run.sys),scene:await p.evaluate(()=>({terrain:window.siteMap.getTerrain(),z:window.siteMap.queryTerrainElevation(window.siteMap.getCenter()),gl:window.siteGL,patches:window.siteMap.terrain?.tileManager.getRenderableTiles().length??0,slots:window.siteMap.terrain?.tileManager.getRenderableTiles().reduce((n,t)=>n+t.rttObjects.filter(Boolean).length,0)??0,stats:[...document.querySelectorAll('.metrics strong')].map(e=>e.textContent)}))});
  save(process.argv[2]??'endurance.json',{browser:run.version,rows,errors:run.errors});console.log(i+1,site,after);
 }
 await b('暂停回放').click();await p.getByRole('link',{name:'数据配置',exact:true}).click();
 await p.waitForFunction(()=>!window.siteMap.getTerrain()&&!window.siteMap.getSource('terrain-d3-dem')&&!window.siteMap.getLayer('wuhan-city-landmarks'));
 await p.waitForTimeout(1000);
 save(process.argv[2]??'endurance.json',{browser:run.version,rows,afterLeave:await memory(run.sys),errors:run.errors});
 assert.deepEqual(run.errors,[]);
}finally{await run.close();}
