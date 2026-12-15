import { chromium } from '@playwright/test';
import fs from 'node:fs';
if(process.argv.includes('--production')){await import('./daily-production-smoke.mjs');process.exit(0);}
if(process.argv.includes('--full')){await import('./daily-acceptance-core.mjs');process.exit(0);}
fs.mkdirSync('../docs/screenshots/final-acceptance',{recursive:true});
console.log('LAUNCH');
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
console.log('BROWSER',browser.version());
page.on('pageerror',e=>console.log('PAGEERROR',e.message));
page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,200));});
const begin=Date.now();
try{
await page.goto('http://127.0.0.1:5188/workspace');
await page.waitForSelector('.map-canvas',{timeout:180000});
await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp?.getState().snapshot?.odSchedule?.daily,{timeout:180000});
console.log('READY',Date.now()-begin,await page.evaluate(()=>{const s=document.querySelector('.map-canvas').__wuhanApp.getState();return {vehicles:s.snapshot.stats.vehicles,trips:s.snapshot.stats.trips,segments:s.active.segments.length,diagnostics:s.active.odSchedule.diagnostics,daily:s.active.odSchedule.daily.trips.length};}));
await page.waitForTimeout(6000);
await page.screenshot({path:'../docs/screenshots/final-acceptance/first-workspace.png'});
await page.getByRole('button',{name:'街区细览',exact:true}).click();
await page.waitForTimeout(2000);
await page.screenshot({path:'../docs/screenshots/final-acceptance/first-detail.png'});
await page.getByRole('link',{name:'对比分析',exact:true}).click();
await page.waitForTimeout(2000);
await page.screenshot({path:'../docs/screenshots/final-acceptance/first-compare.png'});
console.log('BODY', (await page.locator('body').innerText()).slice(-2000));
}finally{await browser.close();}
