import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const out=path.resolve('../docs/screenshots/policy-regional');fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}}),report={regions:[],errors:[],checks:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
const ready=()=>page.waitForFunction(()=>['ready','empty','partial'].includes(document.querySelector('.map-canvas')?.__wuhanApp.getState().status));
const read=()=>page.evaluate(()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),h=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads');return {stats:s.snapshot.stats,version:s.snapshot.data_version,
  heads:h.props.data.map(p=>({id:p.id,state:p.state,speed:p.speed,position:h.props.getPosition(p)})),options:s.options,diagnostics:s.active.odSchedule.diagnostics,segments:s.active.segments.length};});
try {
 await page.goto('http://127.0.0.1:5180/workspace');await expect(page.getByTestId('vehicles')).toHaveText('168',{timeout:60000});await ready();
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap.getLayer('query-road-core'));
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(160);e.__wuhanApp.getState().setStyle({roadLightingMode:'manual',regions:true,particles:true});});
 report.all=await read();
 // Exercise the actual search + region chooser, not only provider calls.
 for(const code of ['LT-01','LT-02','LT-03','LS-01','LS-02','LS-03','LS-04','LS-05','LS-06','LS-07','LS-08','LS-09','SD-01','SD-02']) {
   await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围').fill(code);
   await page.locator('.region-menu [role=option]').click();await ready();await page.waitForTimeout(800);
   const r=await read(),expected=['LT-01','LS-01'].includes(code)?48:code.startsWith('SD')?0:12;
   expect(r.stats.vehicles.value).toBe(expected);expect(r.options.classes.length).toBe(4);expect(r.options.operations.length).toBe(5);
   if(expected) expect(r.heads.length).toBe(expected);report.regions.push({code,vehicles:r.stats.vehicles.value,heads:r.heads.length,passages:r.stats.passages.value});
   if(['LT-03','LS-03','LS-05','LS-06','LS-07','LS-08'].includes(code)) await shot('region-'+code);
 }
 await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围').fill('LS-03');await page.locator('.region-menu [role=option]').click();await ready();
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({center:[114.423,30.609],zoom:15.1}));
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.seek(100));await page.waitForTimeout(700);await shot('regional-motion-100');const a=await read();
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.seek(130));await page.waitForTimeout(250);await shot('regional-motion-130');const b=await read();
 expect(a.heads.map(p=>p.id)).toEqual(b.heads.map(p=>p.id));expect(a.heads.some((p,i)=>JSON.stringify(p.position)!==JSON.stringify(b.heads[i].position))).toBe(true);
 report.motion={a:a.heads,b:b.heads};
 const card=page.locator('.carbon-card');const old=await card.boundingBox();
 await page.locator('.carbon-card header').hover();await page.mouse.down();await page.mouse.move(old.x+100,old.y-65,{steps:8});await page.mouse.up();await page.waitForTimeout(250);
 const changed=await card.boundingBox();expect(Math.hypot(changed.x-old.x,changed.y-old.y)).toBeGreaterThan(10);
 await page.getByRole('button',{name:'隐藏碳减排卡片',exact:true}).click();await expect(card).toHaveCount(0);
 await page.getByRole('button',{name:'碳减排卡片',exact:true}).click();await expect(card).toBeVisible();
 // Ctrl gesture and timeline input share the existing camera/clock.
 const before=await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.getBearing());
 await page.keyboard.down('Control');await page.mouse.move(720,350);await page.mouse.down();await page.mouse.move(820,350,{steps:10});await page.mouse.up();await page.keyboard.up('Control');await page.waitForTimeout(350);
 const after=await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.getBearing());expect(Math.abs(after-before)).toBeGreaterThan(5);
 await page.getByLabel('回放游标').fill('210');expect(await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.time)).toBe(210);
 await page.getByRole('link',{name:'数据配置',exact:true}).click();await expect(page.getByRole('heading',{name:'数据接入与配置',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'环境与情景',exact:true}).click();await expect(page.getByRole('button',{name:'环境分析',exact:true})).toBeVisible();await page.getByRole('button',{name:'交通情景',exact:true}).click();await expect(page.getByRole('heading',{name:'情景参数',exact:true})).toBeVisible();
 report.checks.push('all 12 area selections have fixed demo fleets; SD bridge groups remain empty rather than fabricated','regional seek preserves IDs; actual Ctrl drag and slider input work','carbon drag/hide/restore; data configuration and both scenario tabs accessible');
 expect(report.errors).toEqual([]);
} catch(e){report.failure=e.stack;await shot('regional-failure').catch(()=>{});throw e;}
finally{fs.writeFileSync(path.join(out,'regional-report.json'),JSON.stringify(report,null,2));await browser.close();}
// Native browser 125%, independent temporary profile; everyday preferences unchanged.
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wuhan-policy-125-'));fs.mkdirSync(path.join(profile,'Default'));
fs.writeFileSync(path.join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(1.25)/Math.log(1.2)}}}));
const ctx=await chromium.launchPersistentContext(profile,{channel:'msedge',headless:true,viewport:null,args:['--window-size=1366,768','--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try{
 const p=ctx.pages()[0];await p.goto('http://127.0.0.1:5180/workspace');await expect(p.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 const layout=await p.evaluate(()=>({dpr:devicePixelRatio,w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth}));expect(layout.dpr).toBeCloseTo(1.25);expect(layout.scroll).toBeLessThanOrEqual(layout.w);
 await p.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap.getLayer('query-road-core'));
 await p.waitForTimeout(2500);
 for(const label of ['轻型','中型','重型','停留','匀速行驶','加速','减速','未分类']) {
   const button=p.locator('.filters').getByRole('button',{name:label,exact:true});await button.scrollIntoViewIfNeeded();
   const box=await button.boundingBox(),scroll=await p.locator('.filter-scroll').boundingBox();expect(box.y).toBeGreaterThanOrEqual(scroll.y);expect(box.y+box.height).toBeLessThanOrEqual(scroll.y+scroll.height+1);
 }
 await p.locator('.filters').getByRole('button',{name:'全部车型',exact:true}).scrollIntoViewIfNeeded();
 const cdp=await ctx.newCDPSession(p),data=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(out,'filters-125.png'),Buffer.from(data.data,'base64'));
 await p.locator('.filters').getByRole('button',{name:'全部模式',exact:true}).scrollIntoViewIfNeeded();
 const modeData=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(out,'modes-125.png'),Buffer.from(modeData.data,'base64'));
 await p.getByRole('button',{name:'分析范围',exact:true}).click();const menu=await p.locator('.region-menu').boundingBox();expect(menu.x+menu.width).toBeLessThanOrEqual(layout.w);expect(menu.y+menu.height).toBeLessThanOrEqual(layout.h);
 await p.getByLabel('搜索分析范围').fill('江夏');await expect(p.locator('.region-menu [role=option]')).toHaveCount(1);
 const data2=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(out,'region-search-125.png'),Buffer.from(data2.data,'base64'));
 fs.writeFileSync(path.join(out,'native-125.json'),JSON.stringify({layout,menu}));
}finally{await ctx.close();}
