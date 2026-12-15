import assert from 'node:assert/strict';
import {open,setup,settle,scene,jump,toggleModel,save,out,views} from './browser.mjs';
const run=await open('D1'),{p}=run,shots=[];
try{
 await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();
 for(const [key,v] of Object.entries({
  block:[114.1808,30.47744,16.08,28,66],wall816:[114.17980,30.47760,18.10,65,-70],wall822:[114.18258,30.47572,18.35,65,112]})){
  await jump(p,v);
  for(const mode of ['LOD1','LOD2']){
    await toggleModel(p,mode==='LOD2');await settle(p,mode==='LOD2');
    const item=await scene(p);assert.equal(item.owners.length,mode==='LOD2'?3:0);
    shots.push({key,mode,...item});await p.screenshot({path:out+'screenshots/'+key+'-'+mode+'.png'});
  }
 }
 assert.deepEqual(run.errors,[]);save('detail-gallery.json',shots);
}finally{await run.close();}
const frozen=await open('landform'),archived=[];
try{
 await setup(frozen.p);await frozen.p.getByLabel('切换二维/三维',{exact:true}).click();
 for(const [key,v] of Object.entries(views)){
  await jump(frozen.p,v);await settle(frozen.p);archived.push({key,mode:'frozen',...await scene(frozen.p)});
  await frozen.p.screenshot({path:out+'screenshots/'+key+'-frozen.png'});
 }
 assert.deepEqual(frozen.errors,[]);save('frozen-gallery.json',archived);
}finally{await frozen.close();}
