import {open,ready,jump,shot,save} from './browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const cams=JSON.parse(readFileSync(new URL('./sites.json',import.meta.url)));
const rows=[];
for(const mode of ['D2','D3']){
 const run=await open(mode),{p}=run;
 try{
  await p.getByRole('button',{name:'演示布局'}).click();await p.getByLabel('切换二维/三维',{exact:true}).click();
  for(const [name,camera] of Object.entries(cams)){
   await jump(p,camera);await ready(p);
   await p.waitForFunction(()=>{const m=window.siteMap;return ['nature-relief','nature-vector',m.getTerrain()?.source].filter(Boolean).every(s=>m.isSourceLoaded(s))&&!m.getLayer('d3-elevation-warmup');});
   const state=await p.evaluate(()=>{const m=window.siteMap,c=m.getCenter();
    const model=window.siteScene?.deref()?.getObjectByName('bridge');
    return {center:c.toArray(),z:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing(),terrain:m.getTerrain(),height:m.queryTerrainElevation(c),bridgeY:model?.position.y,stats:[...document.querySelectorAll('.metrics strong')].map(e=>e.textContent),clock:document.querySelector('[aria-label="回放游标"]').value,gl:window.siteGL,
    terrainTiles:m.terrain?.tileManager.getRenderableTiles().length??0,relief:m.getSource('nature-relief')?.tiles,water:m.queryRenderedFeatures({layers:['nature-water']}).length,woods:m.queryRenderedFeatures({layers:['nature-wood']}).length};
   });
   assert.equal(state.clock,'28800');await shot(p,mode+'-'+name);rows.push({mode,name,camera,...state,errors:[...run.errors]});save('gallery.json',rows);
  }
 }finally{await run.close();}
}
