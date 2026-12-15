import assert from 'node:assert/strict';
import {open,setup,jump,views,scene,settle,waitGround,panel,quietUI,out,save,toggleModel} from './browser.mjs';
import {snap} from '../visual-pilot/photograph.mjs';
const pass=process.argv.includes('--review');
const run=await open(),{p}=run,records=[];
export const positions={
 block:[114.1808,30.47744,16.08,28,66],
 oblique:views.oblique,reverse:views.reverse,
 road:[114.17918,30.4807,16.15,62,118],
 middle:[114.1808,30.47744,15.08,42,50],
 wall816:[114.17962,30.47690,18.0,70,13],
};
try{
 await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();await quietUI(p);
 for(const [key,camera] of Object.entries(positions)){
  if(pass&&!['block','wall816','road','middle'].includes(key))continue;
  await jump(p,camera);
  const modes=pass?[[true,true]]:key==='block'?[[false,false],[true,false],[false,true],[true,true]]:[[false,true],[true,true]];
  for(const [yard,model] of modes){
   await panel(p,'D2 厂区地面与投影',yard);await toggleModel(p,model);
   await settle(p,model&&camera[2]>=16);await waitGround(p,yard);
   const state=await scene(p),business=await snap(p);
   const rendered=await p.evaluate(()=>{const m=window.siteMap;return Object.fromEntries(m.getStyle().layers.filter(l=>l.id.startsWith('yard-')&&l.type!=='raster').map(l=>[l.id,m.queryRenderedFeatures({layers:[l.id]}).length]));});
   const file=(pass?'review-':'')+key+'-'+(yard?'D2':'before')+'-'+(model?'near':'shell')+'.png';
   await p.screenshot({path:out+'screenshots/'+file});records.push({key,file,yard,model,rendered,state,headHash:business.positions,heads:business.heads});
   assert.equal(state.clock,'28800');assert.equal(state.stats[0],'2,000');assert.equal(state.canvases,1);
  }
 }
 assert.deepEqual(run.errors,[]);save(pass?'review.json':'gallery.json',records);
}finally{await run.close();}

if(!pass){
 const frozen=await open('D1');
 try{
  await setup(frozen.p);await frozen.p.getByLabel('切换二维/三维',{exact:true}).click();await quietUI(frozen.p);
  await jump(frozen.p,positions.block);await settle(frozen.p,true);
  await frozen.p.screenshot({path:out+'screenshots/frozen-same-ui.png'});save('frozen-state.json',await scene(frozen.p));
 }finally{await frozen.close();}
}
