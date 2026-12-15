import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const out='../docs/screenshots/final-acceptance',profile=fs.mkdtempSync(path.join(os.tmpdir(),'wuhan-daily-125-'));
fs.mkdirSync(path.join(profile,'Default'));
fs.writeFileSync(path.join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(1.25)/Math.log(1.2)}}}));
const context=await chromium.launchPersistentContext(profile,{channel:'msedge',headless:true,viewport:null,args:['--window-size=1366,768','--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=context.pages()[0],cdp=await context.newCDPSession(page),report={browser:context.browser()?.version(),checks:[]};
const shot=async(name)=>{const{data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(out+'/'+name+'.png',Buffer.from(data,'base64'));};
try{
 await page.goto('http://127.0.0.1:5188/workspace');await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap?.loaded(),null,{timeout:180000});
 await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(1000);
 report.layout=await page.evaluate(()=>({dpr:devicePixelRatio,width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth}));expect(report.layout.dpr).toBeCloseTo(1.25,2);await shot('workspace-native-125');
 await page.getByRole('button',{name:'分析范围',exact:true}).click();await shot('regions-native-125');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'显示设置',exact:true}).click();await shot('settings-native-125');await page.keyboard.press('Escape');
 for(const [name,file]of [['对比分析','compare'],['数据配置','datasets'],['环境与情景','environment']]){await page.getByRole('link',{name,exact:true}).click();await page.waitForTimeout(500);await shot(file+'-native-125');}
 report.checks.push('原生125%缩放，工作台/区域下拉/设置/对比/数据配置/环境均可操作');
 console.log('PASS 原生125%浏览器缩放');
}catch(e){report.failure=e.stack;throw e;}finally{fs.writeFileSync(out+'/native-125-report.json',JSON.stringify(report,null,2));await context.close();}
