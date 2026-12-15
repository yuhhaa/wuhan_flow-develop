import {chromium} from '@playwright/test';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const out=fileURLToPath(new URL('../../docs/competition-upgrade/',import.meta.url));
fs.mkdirSync(out,{recursive:true});
const output=out+(process.argv.includes('--after')?'after-browser.json':'baseline-browser.json');
if(fs.existsSync(output)&&!process.argv.includes('--after'))throw Error('升级前记录已冻结；测量当前版本请加 --after');
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const start=performance.now();
 await page.goto((process.env.CHECK_URL||'http://127.0.0.1:5256')+'/workspace',{waitUntil:'domcontentloaded'});
 await page.getByLabel('回放游标',{exact:true}).waitFor();
 const controlsMs=performance.now()-start;
 await page.getByRole('button',{name:'播放回放',exact:true}).click();
 const read=()=>page.evaluate(()=>{const e=document.querySelector('.map-canvas');return {time:e?.__wuhanClock?.time,heap:performance.memory?.usedJSHeapSize,zoom:e?.__wuhanMap?.getZoom()};});
 const before=await read(); await page.waitForTimeout(2500); const after=await read();
 fs.writeFileSync(output,JSON.stringify({at:new Date().toISOString(),browser:browser.version(),controlsMs,before,after},null,2));
} finally {await browser.close();}
