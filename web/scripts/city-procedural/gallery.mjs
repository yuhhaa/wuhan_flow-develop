import {open,sites,jump,ready,panel,shot,save} from './browser.mjs';
import {snap} from '../visual-pilot/photograph.mjs';
import assert from 'node:assert/strict';
const run=await open('on','#city'),{p}=run,rows=[];
try{
 await p.waitForFunction(()=>window.siteMap.getLayer('city-v1-sim-volume'),null,{timeout:12000});
 await p.getByRole('button',{name:'演示布局'}).click();
 await jump(p,[114.292,30.586,14.35,54,-25]);await ready(p);await shot(p,'opening');
 const extra=[{name:'沌口工业',center:[114.17,30.478]},{name:'纸坊城镇',center:sites.find(s=>s.name==='江夏区').center}];
 for(const site of [...sites,...extra]){
  const compare=['江岸区','洪山区','沌口工业','纸坊城镇'].includes(site.name);
  const view=[...site.center,15.05,52,-24];await jump(p,view);
  for(const show of compare?[false,true]:[true]){
   if(compare)await panel(p,'显示示意建筑',show);
   await ready(p,show?'on':'off');const m=await snap(p);
   const groups=await p.evaluate(()=>{const m=window.siteMap;return Object.fromEntries(['land-surface','road-surface','sim-volume','real-volume'].map(s=>{const id='city-v1-'+s;return [s,m.getLayer(id)?new Set(m.queryRenderedFeatures({layers:[id]}).map(f=>f.properties.uid??f.geometry.coordinates[0].toString())).size:0];}));});
   const file=site.name+(show?'-on':'-off');await shot(p,file);
   rows.push({file,view,groups,clock:m.clock,stats:m.stats,positions:m.positions,waterGreen:m.waterGreen,route:m.route,canvases:m.canvases});
   save('gallery.json',{rows,entryInteractiveMs:run.interactive,edge:run.version,errors:run.errors,styleErrors:run.styleErrors});
   if(compare&&show){const prev=rows.at(-2);assert.deepEqual([prev.clock,prev.stats,prev.positions,prev.waterGreen],[m.clock,m.stats,m.positions,m.waterGreen]);}
   assert.equal(m.stats[0],'2,000');assert.equal(m.canvases,1);console.log(file,groups['sim-volume']);
  }
 }
 assert.deepEqual(run.errors,[]);assert.deepEqual(run.styleErrors,[]);
}finally{await run.close();}
