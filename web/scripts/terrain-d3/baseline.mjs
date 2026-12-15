import {open,ready,jump,save,out} from './browser.mjs';
import {frames} from '../industrial/performance.mjs';
import {memory} from '../landform/edge.mjs';
import {existsSync,readFileSync} from 'node:fs';
const name='baseline-reproduction.json',rows=existsSync(out+name)?JSON.parse(readFileSync(out+name)):[];
for(let round=1;round<=1;round++){
 for(const mode of round===1?['M2','D2']:['on','M2']){
  if(rows.some(r=>r.round===round&&r.mode===mode))continue;
  const run=await open(mode),{p}=run,samples=[];
  try{
   await p.getByLabel('切换二维/三维',{exact:true}).click();
   for(const [site,camera] of [['city',[114.38679,30.67,8.65,12,0]],['street',[114.303046,30.605251,16.8,54,41]]]){
    await jump(p,camera);await ready(p,mode==='D2'?'on':mode);await p.getByLabel('回放游标',{exact:true}).fill('28800');
    await p.getByLabel('播放回放',{exact:true}).click();const intervals=await frames(p,3500),mem=await memory(run.sys);
    await p.getByLabel('暂停回放',{exact:true}).click();samples.push({site,camera,intervals,p95:intervals.slice().sort((a,b)=>a-b)[Math.ceil(intervals.length*.95)-1],mem});
   }
   rows.push({round,mode,samples,errors:run.errors});save(name,rows);
  }finally{await run.close();}
 }
}
