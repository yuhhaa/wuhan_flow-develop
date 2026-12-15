import {chromium} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {mapProbe} from '../hanyang-probe.mjs';
import {yardServer} from './serve.mjs';
import {industrialServer} from '../industrial/serve.mjs';
import {natureServer} from '../nature/server.mjs';
export {setup,jump,settle,scene,views,toggleModel,factory} from '../industrial/browser.mjs';
export const out='../docs/3d-city-sandbox/industrial-d2/';
export function save(name,data){writeFileSync(out+name,JSON.stringify(data,null,2));}
export async function open(version='D2',mode='full'){
 const server=version==='M2'?natureServer('../tmp/nature-p11-context-build'):version==='D1'?industrialServer():yardServer();
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
 const sys=await browser.newBrowserCDPSession();
 p.setDefaultTimeout(45000);await p.addInitScript(mapProbe);
 const errors=[],requests=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(r.url().includes('/industrial-d2/')||r.url().includes('/industrial-d1/'))requests.push(r.url());});
 const start=performance.now();
 await p.goto('http://127.0.0.1:'+server.address().port+'/workspace?d2shell='+mode,{waitUntil:'commit'});
 await p.getByLabel('播放回放',{exact:true}).waitFor();
 await p.waitForFunction(()=>document.querySelector('.maplibregl-canvas')&&!document.querySelector('[aria-label="播放回放"]').disabled);
 const interactive=performance.now()-start;
 assert.equal(requests.length,0);
 return {p,sys,errors,requests,interactive,version:browser.version(),close:async()=>{await browser.close();server.close();}};
}
export async function panel(p,label,on){
 const box=p.locator('.nature-controls');if(!await box.evaluate(e=>e.open))await box.locator('summary').click();
 await box.getByLabel(label,{exact:true}).setChecked(on);await box.locator('summary').click();
}
export async function waitGround(p,on){
 await p.waitForFunction(want=>{const m=window.siteMap;return want?m.getContainer().dataset.yardGround==='on'&&m.isSourceLoaded('yard-ground')&&m.isSourceLoaded('yard-surfaces'):!m.getSource('yard-ground');},on);
 await p.waitForTimeout(350);
}
export async function quietUI(p){
 for(const label of ['隐藏碳减排卡片','关闭手势提示']){
  const b=p.getByLabel(label,{exact:true});if(await b.isVisible())await b.click();
 }
 await p.mouse.move(12,12);
}
