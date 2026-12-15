import {chromium} from '@playwright/test';
import {save,out} from './browser.mjs';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge'}),p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
try{
 const url='http://127.0.0.1:5314/workspace#city';
 const checks=[];
 for(let i=0;i<2;i++){
  await p.goto(url,{waitUntil:'commit'});await p.getByRole('heading',{name:'武汉城市沙盘',exact:true}).waitFor({timeout:30000});
  await p.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor();
  await p.waitForFunction(()=>{
   const el=document.querySelector('.map-canvas');let f=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
   while(f){for(let h=f.memoizedState;h;h=h.next){const m=h.memoizedState?.current;
    if(m?.getCanvas&&m.getContainer()===el){window.entryMap=m;return m.getSource('city-v1-sim')&&m.isSourceLoaded('city-v1-sim')&&!m.isMoving();}}f=f.return;}
  });
  await p.waitForTimeout(1200);
  const r=await p.evaluate(()=>{const m=window.entryMap;return {center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing(),ids:[...new Set(m.queryRenderedFeatures({layers:['city-v1-sim-volume']}).map(f=>f.properties.uid))].sort(),canvases:document.querySelectorAll('.maplibregl-canvas').length};});
  checks.push(r);assert.ok(r.ids.length>0&&r.pitch>35);assert.equal(r.canvases,1);
  if(!i)await p.screenshot({path:out+'screenshots/实际入口.png'});
  await p.goto('about:blank');
 }
 assert.deepEqual(checks[0].ids,checks[1].ids);
 const sys=await browser.newBrowserCDPSession();save('entry.json',{url,edge:browser.version(),gpu:(await sys.send('SystemInfo.getInfo')).gpu.devices,checks});
}finally{await browser.close();}
