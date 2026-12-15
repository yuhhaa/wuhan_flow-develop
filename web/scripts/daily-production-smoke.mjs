import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/final-acceptance';
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}}),report={browser:browser.version(),checks:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:4188/workspace');await expect(page.locator('.analysis').getByText('240',{exact:true})).toBeVisible({timeout:180000});
 expect(await page.locator('.map-canvas').evaluate(e=>'__wuhanMap' in e)).toBe(false);
 await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(800);await page.screenshot({path:out+'/production-workspace.png'});
 report.checks.push('新生产包、编译Worker、240辆、开发诊断未暴露');
 for(const format of ['json','geojson']){
   await page.getByRole('link',{name:'数据配置',exact:true}).click();await page.locator('summary').filter({hasText:'CSV / 结构化 JSON'}).click();await page.getByLabel('跨格式文件',{exact:true}).setInputFiles('public/packages/sample-import.'+format);await page.getByLabel('确认坐标时间与速度约定',{exact:true}).check();await page.getByRole('button',{name:'校验跨格式草稿',exact:true}).click();await expect(page.getByRole('heading',{name:/实际校验：40/})).toBeVisible();await page.getByRole('heading',{name:/实际校验：40/}).scrollIntoViewIfNeeded();await page.waitForTimeout(700);await page.screenshot({path:out+'/production-import-preview-'+format+'.png',fullPage:true});await page.getByLabel('确认导入警告',{exact:true}).check();await page.getByRole('button',{name:'确认启用并设为当前数据集',exact:true}).click();await expect(page.getByTestId('vehicles')).toHaveText('40',{timeout:60000});await page.screenshot({path:out+'/production-import-'+format+'.png'});report.checks.push(format+'生产包完整导入与40辆地图联动');
 }
 await page.goto('http://127.0.0.1:4188/scenarios');await expect(page.getByRole('button',{name:'运行计算',exact:true})).toBeEnabled({timeout:180000});await page.getByRole('button',{name:'运行计算',exact:true}).click();await expect(page.locator('.environment-results')).toBeVisible();report.checks.push('生产/scenarios直接刷新、环境真实估算');
 expect(report.errors).toEqual([]);console.log('PASS 生产包冒烟及JSON/GeoJSON实际启用');
}catch(e){report.failure=e.stack;throw e;}finally{fs.writeFileSync(out+'/production-report.json',JSON.stringify(report,null,2));await browser.close();}
