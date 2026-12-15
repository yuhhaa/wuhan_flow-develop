import {mkdirSync,writeFileSync} from 'node:fs';
import {open,setup,jump,settle,scene} from '../industrial/browser.mjs';
const out='../docs/3d-city-sandbox/industrial-d2/';
mkdirSync(out+'screenshots',{recursive:true});
const run=await open('D1'),{p}=run;
try{
 await setup(p);await p.getByLabel('切换二维/三维',{exact:true}).click();
 await jump(p,[114.1808,30.47744,16.08,28,66]);await settle(p,true);await p.waitForTimeout(1000);
 const data=await p.evaluate(()=>{
  const m=window.siteMap,style=m.getStyle();
  return {sources:style.sources,light:m.getLight(),layers:style.layers.map((l,i)=>({
    index:i,id:l.id,type:l.type,source:l.source,sourceLayer:l['source-layer'],min:l.minzoom,max:l.maxzoom,layout:l.layout,filter:l.filter,paint:l.paint,
    features:l.type==='custom'?null:m.queryRenderedFeatures({layers:[l.id]}).length
  })),tiles:Object.fromEntries(Object.entries(m.style.tileManagers).map(([id,t])=>[id,t.getIds().map(k=>{const v=t.getTileByID(k);return {state:v.state,id:v.tileID.canonical};})])),
  basemapUI:document.querySelector('.basemap-status')?.textContent,requests:performance.getEntriesByType('resource').filter(e=>e.name.includes('/geo/')||!e.name.startsWith(location.origin)).map(e=>({url:e.name.split('?')[0],size:e.encodedBodySize}))};
 });delete data.sources.regions?.data?.features;
 writeFileSync(out+'d1-offline.json',JSON.stringify({state:await scene(p),...data},(key,val)=>key==='data'&&typeof val==='object'?'inline GeoJSON':val,2));
 await p.screenshot({path:out+'screenshots/d1-frozen-block.png'});
}finally{await run.close();}
