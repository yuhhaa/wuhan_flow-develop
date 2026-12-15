import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
const out='../docs/screenshots/citywide-traffic/workspace-lifecycle';
await fs.mkdir(out,{recursive:true});
const report={checks:[],errors:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:2,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto('http://127.0.0.1:5196/scenarios');
  await expect(page.getByRole('heading',{name:'环境分析与交通情景',exact:true})).toBeVisible();
  await expect(page.locator('.map-canvas')).toHaveCount(0);
  report.checks.push('直接/scenarios不初始化隐藏地图，不被工作台自动导航抢回');
  await page.goto('http://127.0.0.1:5196/workspace/?dataset=demo_wuhan_daily_v1');
  await page.waitForFunction(()=>{const host=document.querySelector('.map-canvas');return host?.__wuhanMap&&host.__wuhanApp.getState().active?.odSchedule?.daily?.input.fleet===384;},null,{timeout:120000});
  await page.evaluate(()=>{const host=document.querySelector('.map-canvas');window.__lifecycleMap=host.__wuhanMap;host.__wuhanMap.jumpTo({center:[114.30,30.60],zoom:14.5,pitch:35,bearing:25});host.__wuhanClock.seek(28860);host.__wuhanClock.play();});
  const pose=await page.evaluate(()=>{const m=window.__lifecycleMap;return{center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing()};});
  for(const [name,path] of [['数据配置','/datasets'],['对比分析','/compare'],['环境与情景','/scenarios']]){
    await page.getByRole('link',{name,exact:true}).click();
    await page.waitForTimeout(150);
    const hidden=await page.evaluate(()=>{const host=document.querySelector('.map-canvas'),c=host.__wuhanClock;return{path:location.pathname,sameMap:host.__wuhanMap===window.__lifecycleMap,playing:c.playing,raf:Boolean(c.raf),width:host.clientWidth};});
    expect(hidden).toEqual({path,sameMap:true,playing:false,raf:false,width:0});
    report.checks.push(`${path}保留同一隐藏Map且暂停时钟`);
  }
  await page.setViewportSize({width:1366,height:768});
  await page.getByRole('link',{name:'地图工作台',exact:true}).click();
  await page.waitForFunction(()=>{const host=document.querySelector('.map-canvas');return host.__wuhanMap.getCanvas().width/devicePixelRatio===1366&&host.clientWidth===1366;});
  const restored=await page.evaluate(()=>{const host=document.querySelector('.map-canvas'),m=host.__wuhanMap;return{sameMap:m===window.__lifecycleMap,center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing(),width:m.getCanvas().width/devicePixelRatio};});
  expect(restored.sameMap).toBe(true);
  for(const key of ['zoom','pitch','bearing'])expect(restored[key]).toBeCloseTo(pose[key]);
  expect(restored.center[0]).toBeCloseTo(pose.center[0]);expect(restored.center[1]).toBeCloseTo(pose.center[1]);
  report.pose={before:pose,after:restored};
  report.checks.push('工作台尾斜杠直达、三个页面往返、隐藏改尺寸后相机及1366px backing恢复');
  await page.screenshot({path:`${out}/lifecycle.png`});
  report.completed=true;
}catch(error){report.failure=error.stack;process.exitCode=1;}
finally{await fs.writeFile(`${out}/browser-report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
