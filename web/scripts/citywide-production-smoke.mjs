import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/citywide-fix';const report={checks:[],errors:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try{const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto('http://127.0.0.1:4210/workspace?dataset=demo_wuhan_daily_v1');await expect(page.locator('.timeline')).toBeVisible({timeout:120000});
 await expect(page.getByLabel('查询结束',{exact:true})).toHaveValue('86400');await page.getByLabel('回放游标',{exact:true}).fill('28860');await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(1100);expect(await page.getByTestId('replay-time').textContent()).not.toBe('08:01:00');await page.getByRole('button',{name:'暂停回放',exact:true}).click();report.checks.push('生产包默认2000首窗可用、24:00上限、主动回放时间变化');
 for(const name of ['数据配置','对比分析','环境与情景','地图工作台']){await page.getByRole('link',{name,exact:true}).click();await page.waitForTimeout(300);expect(await page.locator('.map-canvas').count()).toBe(1);}report.checks.push('四导航往返保留同一canvas，页面无异常');
 await page.screenshot({path:`${out}/production-smoke.png`});expect(report.errors).toEqual([]);report.passed=true;
}catch(e){report.failure=e.stack;process.exitCode=1;}finally{fs.writeFileSync(`${out}/production-smoke.json`,JSON.stringify(report,null,2));await browser.close();console.log(report);}
