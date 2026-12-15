import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('../../docs/screenshots/road-glow/',import.meta.url));fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try { const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.goto('http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1');
await expect(page.locator('.map-status')).toContainText('在线地理底图',{timeout:30000});
await page.waitForTimeout(1000);await page.screenshot({path:dir+'/before-overview.png'});
await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(1800);
await page.screenshot({path:dir+'/before-detail.png'});
fs.writeFileSync(dir+'/before.json',JSON.stringify({camera:JSON.parse(await page.locator('.map-canvas').getAttribute('data-camera')),time:await page.getByTestId('replay-time').innerText(),browser:browser.version()},null,2));
} finally {await browser.close();}
