import {chromium,expect} from '@playwright/test';import fs from 'node:fs';import path from 'node:path';
const out=path.resolve('../docs/screenshots/closed-regions-groups'),errors=[];
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:4173/workspace');await expect(page.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 await expect(page.locator('.map-status')).not.toContainText('加载中',{timeout:40000});
 await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围').fill('LT-01');await page.locator('.region-menu [role=option]').click();await expect(page.getByTestId('vehicles')).toHaveText('48');
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.getByRole('button',{name:'道路亮灯',exact:true}).click();await page.getByLabel('快捷道路亮灯方式').selectOption('manual');await page.keyboard.press('Escape');
 await page.getByLabel('回放游标').fill('260');await page.waitForTimeout(800);await page.screenshot({path:path.join(out,'production-overview-1440.png')});
 await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.waitForTimeout(1000);await page.screenshot({path:path.join(out,'production-detail-1440.png')});
 const carbon=await page.locator('.carbon-card').getAttribute('data-result-kg');
 await page.getByRole('button',{name:'显示设置',exact:true}).click();await page.getByLabel('着色方式').selectOption('energy');await page.getByLabel('代表比例',{exact:true}).selectOption('2');await page.getByLabel('代表比例',{exact:true}).selectOption('4');
 await page.getByRole('switch',{name:'显示流动粒子',exact:true}).click();await page.keyboard.press('Escape');await page.waitForTimeout(400);await page.screenshot({path:path.join(out,'production-independent-roads.png')});expect(await page.locator('.carbon-card').getAttribute('data-result-kg')).toBe(carbon);
 await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(350);await page.screenshot({path:path.join(out,'production-1366.png')});expect(errors).toEqual([]);
 fs.writeFileSync(path.join(out,'production-report.json'),JSON.stringify({url:page.url(),errors,carbon,assets:fs.readdirSync('dist/assets').filter(f=>f.startsWith('index-')&&f.endsWith('.js')),checks:['1440/1366 latest production UI','actual selected overview/detail','manual road control and particles off','group ratio and color controls preserve carbon']},null,2));
}catch(e){await page.screenshot({path:path.join(out,'production-failure.png')});throw e;}finally{await browser.close();}
