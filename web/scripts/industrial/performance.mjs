import assert from 'node:assert/strict';
import {existsSync,mkdirSync} from 'node:fs';
import {open,setup,scene,settle,jump,views,out,save} from './browser.mjs';
import {memory} from '../landform/edge.mjs';
const cameras={hankou:[114.292,30.589,14.6,45,-24],moshan:[114.4116,30.5531,14.55,45,-26],hannnan:[114.075,30.318,14.4,45,15],factory:views.close};

export async function frames(p,ms){
 return p.evaluate(ms=>new Promise((resolve,reject)=>{
  const m=window.siteMap,begin=performance.now(),arr=[];let last;
  const timeout=setTimeout(()=>{m.off('render',sample);reject(Error('render timeout'));},ms+30000);
  function sample(){const now=performance.now();if(last!==undefined)arr.push(now-last);last=now;
   if(now-begin>=ms){clearTimeout(timeout);m.off('render',sample);resolve(arr);}}
  m.on('render',sample);
 }),ms);
}
async function measure(version,round,full){
 const run=await open(version),{p}=run;
 const record={version,round,browser:run.version,viewport:[1440,900],dpr:1,load:2000,interactive:run.interactive,earlyRequests:run.requests.length,errors:run.errors,scenes:[]};
 try{
 if(full){
  await setup(p);await jump(p,views.oblique);await p.getByLabel('切换二维/三维',{exact:true}).click();
  await settle(p,version==='D1');
  for(const [site,v] of Object.entries(cameras)){
   await jump(p,v);await settle(p,version==='D1'&&site==='factory');await p.getByLabel('回放游标',{exact:true}).fill('28800');
   const before=await scene(p);assert.equal(before.stats[0],'2,000');
   await p.getByLabel('播放回放',{exact:true}).click();
   const intervals=await frames(p,5500),mem=await memory(run.sys);
   await p.getByLabel('暂停回放',{exact:true}).click();
   const clock=Number(await p.getByLabel('回放游标',{exact:true}).inputValue());assert.ok(clock>28800);
   record.scenes.push({site,clock,intervals,mem,before});
  }
  await p.getByRole('link',{name:'数据配置',exact:true}).click();
  await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks')&&!window.siteMap.getTerrain());
  await p.waitForTimeout(1200);record.leave={mem:await memory(run.sys),gl:await p.evaluate(()=>window.siteGL)};
 }
 assert.deepEqual(run.errors,[]);save('pairs/'+version+'-'+round+'.json',record);
 }finally{await run.close();}
}
if(process.argv[2]==='pairs'){
 mkdirSync(out+'pairs',{recursive:true});
 for(let round=1;round<=20;round++){
  const sequence=round<=5?[['M2','landform','D1'],['D1','M2','landform'],['landform','D1','M2'],['D1','landform','M2'],['M2','D1','landform']][round-1]:round%2?['M2','D1']:['D1','M2'];
  for(const version of sequence){
   if(existsSync(out+'pairs/'+version+'-'+round+'.json'))continue;
   console.log('Round',round,version);await measure(version,round,round<=5);
  }
 }
}
