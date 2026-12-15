import {chromium} from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/continuous-cleanup';fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try {
const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.goto('http://127.0.0.1:5180/workspace');
await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp?.getState().snapshot?.odSchedule,{},{timeout:60000});
await page.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanMap.getLayer('query-road-core'));
await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(200);e.__wuhanApp.getState().setStyle({roadLightingMode:'manual',particles:false});e.__wuhanMap.jumpTo({center:[114.2945,30.5865],zoom:15.8,pitch:0,bearing:0});});
await page.waitForTimeout(16000);
const data=await page.evaluate(async()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),g=await e.__wuhanMap.getSource('query-road-glow').getData();return {camera:e.__wuhanMap.getCenter().toArray(),geometry:g,roads:s.roads,filter:s.filter,version:s.snapshot.data_version};});
fs.writeFileSync(out+'/before.json',JSON.stringify(data));
await page.screenshot({path:out+'/before-roads.png'});
console.log(JSON.stringify({features:data.geometry.features.length,version:data.version}));
}finally{await browser.close();}
