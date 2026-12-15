import assert from 'node:assert/strict';
import {open,setup,jump,views,settle,save,scene} from './browser.mjs';
import {memory} from '../landform/edge.mjs';
async function workerMemory(sys){
 const workers=[];
 for(const target of (await sys.send('Target.getTargets')).targetInfos.filter(t=>t.type==='worker')){
  const {sessionId}=await sys.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});
  let listener,timer;
  try{
   const reply=new Promise((resolve,reject)=>{
    timer=setTimeout(()=>reject(Error('Worker heap timeout')),2500);
    listener=evt=>{if(evt.sessionId!==sessionId)return;const m=JSON.parse(evt.message);if(m.id===1)resolve(m.result);};
    sys.on('Target.receivedMessageFromTarget',listener);
   });
   await sys.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:1,method:'Runtime.getHeapUsage'})});
   workers.push({id:target.targetId,...await reply});
  }catch(error){workers.push({id:target.targetId,error:String(error)});}
  finally{clearTimeout(timer);sys.off('Target.receivedMessageFromTarget',listener);await sys.send('Target.detachFromTarget',{sessionId}).catch(()=>{});}
 }
 return workers;
}
const run=await open('D1'),{p}=run;
try{
 await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();await jump(p,views.close);await settle(p,true);
 const gpu=(await run.sys.send('SystemInfo.getInfo')).gpu.devices;
 await p.getByLabel('播放回放',{exact:true}).click();
 await p.evaluate(()=>{const m=window.siteMap;let last;window.factoryFrames=[];window.factoryPlayStart=performance.now();m.on('render',()=>{const n=performance.now();if(last)window.factoryFrames.push(n-last);last=n;});});
 const samples=[];
 for(let i=1;i<=10;i++){
  await p.waitForFunction(min=>performance.now()-window.factoryPlayStart>=min*60000,i,{timeout:72000});
  samples.push({minute:i,workers:await workerMemory(run.sys),...await scene(p),memory:await memory(run.sys)});
  save('endurance.json',{samples,gpu});console.log('minute',i);
 }
 const intervals=await p.evaluate(()=>window.factoryFrames);await p.getByLabel('暂停回放',{exact:true}).click();
 await p.getByRole('link',{name:'数据配置',exact:true}).click();await p.waitForFunction(()=>!window.siteMap.getLayer('wuhan-city-landmarks')&&!window.siteMap.getTerrain());
 await p.waitForTimeout(1200);const leave={gl:await p.evaluate(()=>window.siteGL),memory:await memory(run.sys)};
 assert.deepEqual(run.errors,[]);assert.ok(samples.every(s=>s.owners.length===3&&s.stats[0]==='2,000'));assert.ok(Number(samples.at(-1).clock)>Number(samples[0].clock));
 save('endurance.json',{samples,gpu,intervals,leave,pass:true});
}finally{await run.close();}
