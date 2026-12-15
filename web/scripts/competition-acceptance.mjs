import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const dir=path.resolve(import.meta.dirname,'../../docs/competition-upgrade/round2');
fs.mkdirSync(path.join(dir,'screenshots'),{recursive:true});
const url=process.env.CHECK_URL||'http://127.0.0.1:5256';
const report={at:new Date().toISOString(),url,checks:[],errors:[],screens:[],routeTimings:[],privateRequests:[]};
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.routeWebSocket('**/*',ws=>ws.close());
await page.addInitScript(()=>localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:1,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}})));
page.on('pageerror',e=>report.errors.push(e.message));
page.on('request',r=>{if(/\/private\/|\.parquet|return_small\.zip/.test(r.url()))report.privateRequests.push(new URL(r.url()).pathname);});
const shot=async name=>{await page.screenshot({path:path.join(dir,'screenshots',name+'.png')});report.screens.push(name);};
const check=text=>report.checks.push(text);
const run=async()=>{const start=performance.now();await page.getByRole('button',{name:'计算三种情景'}).click();await expect(page.getByRole('heading',{name:'同一运输需求的方案对照'})).toBeVisible({timeout:120000});report.routeTimings.push(performance.now()-start);};
try{
 report.browser=browser.version();
 await page.goto(url+'/datasets',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'打开 GPS 处理'}).click();await expect(page.getByText('固定合成 GPS 实验',{exact:true})).toBeVisible({timeout:30000});
 await page.getByLabel('候选类别').selectOption('region');await page.getByLabel('样例开始后').selectOption('1');await page.getByRole('button',{name:'回放合成观测'}).click();await page.waitForTimeout(600);const gps=page.getByLabel('观测序号');await expect.poll(async()=>+await gps.inputValue(),{timeout:15000}).toBeGreaterThan(0);
 await page.getByRole('button',{name:'暂停观测回放'}).click();await gps.fill('65');await page.locator('.wf-lab figure').scrollIntoViewIfNeeded();await shot('01-gps-query-recovery');check('合成恢复曲线回放、拖动与候选窗口选择');
 await page.getByRole('button',{name:'重新运行合成实验'}).click();await expect(page.getByText('本机正在编码、恢复并重查候选…')).toBeVisible();
 await expect(page.getByRole('button',{name:'重新运行合成实验'})).toBeEnabled({timeout:180000});expect((await (await page.request.get(url+'/api/competition/gps/')).json()).status).toBe('ready');check('浏览器实际启动本机原型，任务返回完成');await page.getByRole('button',{name:'查询本机合成索引'}).click();await expect(page.getByText(/本机索引返回/)).toBeVisible({timeout:45000});check('独立进程直接查询合成 B4 索引');
 if(process.env.WF_VERIFY_CONFIGURED==="1"){
  await page.getByRole('button',{name:'导入本机授权 GPS'}).click();
  await expect(page.getByText(/本机导入完成：输入 12291/)).toBeVisible({timeout:180000});
  const status=await (await page.request.get(url+'/api/competition/gps/')).json();expect(Object.keys(status.quality).sort()).toEqual(['accepted','input','rejected']);expect(status.report).toBeUndefined();check('从登记路径导入合成 CSV.GZ，控制面仅收到三项质量计数');
 }
 await page.getByRole('link',{name:'路径规划',exact:true}).click();
 await page.getByRole('button',{name:'计算三种情景'}).click();
 await page.getByRole('button',{name:'取消计算'}).click();
 await expect(page.getByRole('button',{name:'计算三种情景'})).toBeEnabled();await run();check('取消首次 Worker 求解后可重试');
 await page.getByText('多任务实验与参数敏感性',{exact:true}).click();await expect(page.getByText('192/192',{exact:true}).first()).toBeVisible();
 await page.getByText('等待用量 2 L/h 或 4 kWh/h',{exact:true}).scrollIntoViewIfNeeded();await shot('04-cohort-sensitivity');check('全矩阵可行率及两组配对排放差值');
 await page.getByText('多任务实验与参数敏感性',{exact:true}).click();

 for(const [w,h] of [[1440,900],[1366,768],[1920,1080]]){
  await page.setViewportSize({width:w,height:h});await page.getByRole('button',{name:'查看 S2'}).click();await page.getByRole('button',{name:'播放路线'}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button',{name:'播放路线'})).toBeEnabled({timeout:30000});
  await page.getByRole('button',{name:'播放路线'}).click();
  const progress=page.getByLabel('路线回放进度');const a=+await progress.inputValue();await page.waitForTimeout(800);const b=+await progress.inputValue();expect(b).toBeGreaterThan(a);
  await page.getByRole('button',{name:'暂停路线'}).click();await shot('02-route-'+w);check(w+'×'+h+' 方案 S2 道路回放推进 '+(b-a).toFixed(1)+' 模拟秒');
 }
 await page.getByRole('button',{name:'查看 S1'}).click();await page.locator('.lab-results h2').scrollIntoViewIfNeeded();await shot('03-policy-detour');
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'导出本次实验 JSON'}).click();const download=await downloading;expect(download.suggestedFilename()).toContain('合成');check('三方案切换及结果导出');
 await page.getByLabel('路由算法').selectOption('dijkstra');await page.getByLabel('基准与政策目标').selectOption('time');await run();check('Dijkstra 最短时间重新计算');
 await page.getByLabel('能源',{exact:true}).selectOption('unknown');await page.getByRole('button',{name:'计算三种情景'}).click();await expect(page.getByRole('status').filter({hasText:'缺少车型或能源'})).toBeVisible({timeout:45000});check('未知能源阻断准入与排放计算');
 await page.getByLabel('能源',{exact:true}).selectOption('fuel');await run();
 await page.getByRole('link',{name:'在工作台叠加此路线'}).click();await page.getByRole('button',{name:'定位路线'}).click({timeout:90000});
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap?.getLayer('competition-synthetic-route'));
 await page.getByRole('button',{name:'清除路线'}).click();
 await page.waitForFunction(()=>!document.querySelector('.map-canvas').__wuhanMap.getLayer('competition-synthetic-route'));
 check('工作台复用现有地图显示合成方案，可定位、单独清除');
 await page.goto(url+'/compare');await expect(page.getByRole('heading',{name:'对比分析',exact:true})).toBeVisible();
 await page.goto(url+'/scenarios');await expect(page.getByRole('heading',{name:'环境分析与交通情景'})).toBeVisible();await page.goto(url+'/workspace');await page.getByLabel('回放游标',{exact:true}).fill('86300');await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(550);await page.getByRole('button',{name:'暂停回放',exact:true}).click();check('原对比、情景、工作台末五分钟回放可用');
 expect(report.errors).toEqual([]);expect(report.privateRequests).toEqual([]);report.pass=true;
}catch(e){report.failure=String(e);process.exitCode=1;}
finally{fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
