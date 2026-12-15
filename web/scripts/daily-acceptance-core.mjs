import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
const out='../docs/screenshots/final-acceptance';
fs.mkdirSync(out,{recursive:true});
const report={browser:'',checks:[],errors:[],scales:[],times:[],performance:[],startedAt:new Date().toISOString()};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
report.browser=browser.version();
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.on('pageerror',e=>report.errors.push(e.message));
const pass=name=>{report.checks.push(name);console.log('PASS',name);};
const shot=name=>page.screenshot({path:out+'/'+name+'.png',fullPage:/^(import|scenario|environment|compare)/.test(name)});
const click=name=>page.getByRole('button',{name,exact:true}).click();
const nav=name=>page.getByRole('link',{name,exact:true}).click();
const ready=()=>page.waitForFunction(()=>{const e=document.querySelector('.map-canvas');return e?.__wuhanMap?.loaded()&&e.__wuhanApp.getState().status==='ready';},null,{timeout:180000});
const queryReady=()=>page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp.getState().status!=='loading');
const read=()=>page.evaluate(()=>{
 const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,c=e.__wuhanClock,l=e.__wuhanOverlay._deck.props.layers,h=l.find(l=>l.id==='traffic-heads');
 return {dataset:s.active.manifest.dataset_id,version:s.active.manifest.data_version,filter:s.filter,stats:s.snapshot.stats,time:c.time,playing:c.playing,heads:h.props.data.map(p=>({id:p.id,weight:p.weight,position:h.props.getPosition(p),radius:h.props.getRadius(p)})),diagnostic:JSON.parse(e.dataset.particles),camera:[m.getCenter().toArray(),m.getZoom(),m.getPitch(),m.getBearing()],buildingVisibility:m.getLayoutProperty('buildings','visibility'),buildingOpacity:m.getPaintProperty('buildings','fill-extrusion-opacity'),layers:m.getStyle().layers.map(l=>l.id),carbon:Number(document.querySelector('.carbon-card')?.dataset.resultKg)};
});
try{
 const start=Date.now();await page.goto('http://127.0.0.1:5188/workspace');await ready();report.performance.push({operation:'initial daily 240 load',ms:Date.now()-start});
 const initial=await read();expect(initial.dataset).toBe('demo_wuhan_daily_v1');expect(initial.filter.end).toBe(86400);expect(initial.stats.vehicles.value).toBe(240);pass('启动默认240辆全天模拟');
 if(!process.argv.includes('--flows')){
 await click('街区细览');await page.waitForTimeout(1200);
 for(const time of [0,19800,28800,32400,43200,57600,72000,84600]){
   await page.evaluate(t=>document.querySelector('.map-canvas').__wuhanClock.seek(t),time);
   const r=await read();expect(r.diagnostic.od.length).toBe(240);expect(r.diagnostic.od.every(s=>s.position.every(Number.isFinite))).toBe(true);report.times.push({time,states:r.diagnostic.instances.reduce((a,s)=>{a[s.state]=(a[s.state]||0)+1;return a;},{})});
 }pass('八个全天关键时刻均有可恢复实际状态');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.seek(28800));await shot('daily-0800-buildings');const before=await read();
 for(const zoom of [12,15.1,17]){await page.evaluate(z=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({zoom:z,pitch:45}),zoom);await page.waitForTimeout(450);const r=await read();expect(r.stats).toEqual(before.stats);report.scales.push({zoom,heads:r.heads.length,represented:r.diagnostic.represented,mode:r.diagnostic.zoomMode});await shot('traffic-zoom-'+zoom);}
 expect(report.scales[0].heads).toBeLessThan(report.scales[0].represented);pass('缩放聚合/混合/代表轨迹与业务统计隔离');
 await click('显示设置');const size=page.getByRole('slider',{name:'粒子大小',exact:true});await size.fill('2');expect((await read()).stats).toEqual(before.stats);await size.fill('1');
 await page.getByRole('switch',{name:'建筑轮廓拉伸',exact:true}).click();expect((await read()).buildingVisibility).toBe('none');await page.getByRole('switch',{name:'建筑轮廓拉伸',exact:true}).click();
 await page.getByRole('slider',{name:'建筑透明度',exact:true}).fill('0.4');await expect.poll(async()=>(await read()).buildingOpacity).toBe(0.4);await page.getByRole('slider',{name:'建筑透明度',exact:true}).fill('0.65');
 for(const color of ['energy','class','volume'])await page.getByLabel('着色方式',{exact:true}).selectOption(color);
 await shot('settings-connected');await page.keyboard.press('Escape');pass('显示比例/着色/建筑开关/透明度驱动真实图层');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({roadLightingMode:'manual',highlightScope:'secondary',particles:false}));expect((await read()).layers).toContain('query-road-core');expect((await read()).stats).toEqual(before.stats);await shot('roads-without-particles');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({particles:true,roadLightingMode:'off'}));
 await click('隐藏碳减排卡片');expect(await page.locator('.carbon-card').count()).toBe(0);await click('显示设置');await page.locator('summary').filter({hasText:'成果浮层'}).click();await page.getByRole('switch',{name:'显示碳减排卡片',exact:true}).click();await page.keyboard.press('Escape');expect(await page.locator('.carbon-card').count()).toBe(1);pass('道路独立、碳卡隐藏恢复');
 await page.getByLabel('播放倍速',{exact:true}).selectOption('60');await click('播放回放');await page.waitForTimeout(1200);await click('暂停回放');const paused=await read();await page.waitForTimeout(350);expect((await read()).heads).toEqual(paused.heads);expect(paused.time).toBeGreaterThan(28800);pass('播放暂停倍速与冻结');
 await page.mouse.move(720,350);await page.mouse.down({button:'right'});await page.mouse.move(830,405,{steps:10});await page.mouse.up({button:'right'});await page.waitForTimeout(350);await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.stop());const camera=(await read()).camera;
 await nav('对比分析');await expect(page.locator('.result-table')).toBeVisible();await shot('compare-results');const table=await page.locator('.result-table').innerText();report.compare=table;await page.getByLabel('分析车型',{exact:true}).selectOption('heavy');expect(await page.locator('.result-table').innerText()).not.toBe(table);await page.getByLabel('分析车型',{exact:true}).selectOption('');
 await nav('地图工作台');await ready();expect((await read()).camera[3]).toBeCloseTo(camera[3],1);pass('对比筛选真重算、页面往返保留相机');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setFilter({regions:['SD-01']}));await queryReady();expect((await read()).heads).toHaveLength(0);expect((await read()).stats.vehicles.value).toBeNull();await shot('uncovered-region');await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().reset());await queryReady();pass('无覆盖不沿用旧粒子、不作为零');
 for(const [w,h]of [[1920,1080],[1440,900],[1366,768]]){await page.setViewportSize({width:w,height:h});await click('街区细览');await page.waitForTimeout(800);await shot('workspace-'+w);await click('显示设置');await shot('settings-'+w);await page.keyboard.press('Escape');}pass('1920/1440/1366窗口操作与截图');await page.setViewportSize({width:1440,height:900});
 await page.evaluate(async()=>{const e=document.querySelector('.map-canvas'),{localStyle}=await import('/src/map/style.ts');e.__wuhanMap.setStyle(structuredClone(localStyle));});await page.waitForTimeout(2000);expect((await read()).layers).toContain('buildings');expect((await read()).layers).toContain('query-road-core');pass('样式重载后自定义图层恢复');
 }
 await nav('环境与情景');await click('环境分析');await click('运行计算');await expect(page.locator('.environment-results')).toBeVisible();await shot('environment-result');report.environment=await page.locator('.environment-results').innerText();await page.getByLabel('污染物',{exact:true}).selectOption('NOx');await click('运行计算');await expect(page.getByRole('alert')).toContainText('缺少');await shot('environment-missing-factors');await page.getByLabel('污染物',{exact:true}).selectOption('CO2');await click('运行计算');pass('排放真实复算、缺NOx因子阻断');
 await click('交通情景');await page.getByLabel('交通活动规模',{exact:true}).fill('1');await click('运行交通情景');await expect(page.getByRole('alert')).toContainText('24—960');
 await page.getByLabel('交通活动规模',{exact:true}).fill('48');await page.getByLabel('限制结束',{exact:true}).fill('18');let t=Date.now();await click('运行交通情景');await expect(page.getByRole('status')).toContainText('completed',{timeout:180000});report.performance.push({operation:'fleet48',ms:Date.now()-t});await shot('scenario-completed');const firstRun=await page.locator('.result-table').innerText();await click('运行交通情景');await expect(page.getByRole('status')).toContainText('completed',{timeout:180000});expect(await page.locator('.result-table').innerText()).toBe(firstRun);expect(await page.getByLabel('历史运行',{exact:true}).locator('option').count()).toBe(2);
 await page.getByLabel('交通活动规模',{exact:true}).fill('384');t=Date.now();await click('运行交通情景');await expect(page.getByRole('status')).toContainText('completed',{timeout:180000});report.performance.push({operation:'fleet384',ms:Date.now()-t});
 await page.getByLabel('交通活动规模',{exact:true}).fill('96');await click('运行交通情景');await click('取消运行');await expect(page.getByRole('status')).toContainText('cancelled');pass('非法参数、48/384规模、重复复现、历史与取消');
 await nav('地图工作台');await ready();expect((await read()).stats.vehicles.value).toBe(384);
 const playback=await page.evaluate(async()=>{const e=document.querySelector('.map-canvas'),c=e.__wuhanClock;c.seek(57600);c.speed=60;c.play();const samples=[];let last=performance.now();return new Promise(resolve=>{const frame=t=>{samples.push(t-last);last=t;if(samples.length<90)requestAnimationFrame(frame);else{c.pause();resolve({frames:samples.length,meanMs:samples.reduce((a,b)=>a+b,0)/samples.length,maxMs:Math.max(...samples)});}};requestAnimationFrame(frame);});});report.performance.push({operation:'384 fleet 90 RAF intervals',...playback});
 await nav('数据配置');await page.locator('summary').filter({hasText:'CSV / 结构化 JSON'}).click();await page.getByLabel('跨格式文件',{exact:true}).setInputFiles('public/packages/sample-import.csv');await page.getByLabel('确认坐标时间与速度约定',{exact:true}).check();await click('校验跨格式草稿');await expect(page.getByRole('heading',{name:/实际校验：40/})).toBeVisible();await shot('import-validation');await page.getByLabel('确认导入警告',{exact:true}).check();await click('确认启用并设为当前数据集');await ready();expect((await read()).stats.vehicles.value).toBe(40);expect((await read()).dataset).toMatch(/^demo_import_/);await shot('import-activated-map');pass('CSV导入映射校验预览启用到地图40辆');
 await nav('数据配置');await page.locator('summary').filter({hasText:'CSV / 结构化 JSON'}).click();await page.getByLabel('跨格式文件',{exact:true}).setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from('vehicleId,start_time\nunknown,no-time\n')});await page.getByLabel('确认坐标时间与速度约定',{exact:true}).check();await click('校验跨格式草稿');await expect(page.getByRole('status')).toContainText('失败');await nav('地图工作台');await ready();expect((await read()).stats.vehicles.value).toBe(40);pass('失败导入保留原数据');
 await click('进入车流演示');await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp.getState().active?.dailyPair,null,{timeout:180000});await ready();expect((await read()).dataset).toBe('demo_wuhan_daily_v1');pass('可从导入数据回退到全天合成数据');
 await page.goto('http://127.0.0.1:5188/scenarios');await expect(page.getByRole('heading',{name:'环境分析与交通情景',exact:true})).toBeVisible();await click('交通情景');await expect(page.getByRole('button',{name:'运行交通情景',exact:true})).toBeVisible();pass('直接访问与刷新/scenarios基本操作');expect(report.errors).toEqual([]);
}catch(e){report.failure=e.stack;await shot('failure');throw e;}
finally{report.finishedAt=new Date().toISOString();fs.writeFileSync(out+'/browser-report.json',JSON.stringify(report,null,2));await browser.close();}
await import('./daily-native-zoom.mjs');
