import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const out=path.resolve('../docs/screenshots/overview-motion-date-region/regions');
fs.mkdirSync(out,{recursive:true});
const fixture=JSON.parse(fs.readFileSync('tests/fixtures/region-display.geojson','utf8'));
const url=process.env.CHECK_URL||'http://127.0.0.1:5192/workspace';
const report={url,errors:[],selections:[],styleChecks:[],viewports:[],fixture:{source:'tests/fixtures/region-display.geojson',nature:'人工合成验证面，非政策/研究区域'}};
if(!process.argv.includes('--native-only')) {
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.routeWebSocket('**/*',ws=>ws.close());
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error' && !m.text().includes('ERR_'))report.errors.push(m.text().slice(0,500));});
const ready=()=>page.waitForFunction(()=>['ready','partial','empty'].includes(document.querySelector('.map-canvas')?.__wuhanApp?.getState().status));
const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
const read=()=>page.evaluate(()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,ids=m.getStyle().layers.map(l=>l.id);
 return {selected:s.filter.regions,query:s.snapshot.query_id,stats:s.snapshot.stats,fill:m.getPaintProperty('selected-fill','fill-opacity'),fillVisibility:m.getLayoutProperty('selected-fill','visibility'),boundaryVisibility:m.getLayoutProperty('selected-line','visibility'),referenceVisibility:m.getLayoutProperty('region-boundary','visibility'),lineColor:m.getPaintProperty('selected-line','line-color'),lineOpacity:m.getPaintProperty('selected-line','line-opacity'),lineFilter:m.getFilter('selected-line'),lineOrder:ids.indexOf('selected-line'),buildingOrder:ids.indexOf('buildings'),fillOrder:ids.indexOf('selected-fill'),source:m.getSource('regions').serialize().data,layerCount:ids.length,uniqueCount:new Set(ids).size,zoom:m.getZoom(),pitch:m.getPitch()};});
async function select(code){
 await page.getByRole('button',{name:'分析范围',exact:true}).click();
 await page.getByLabel('搜索分析范围').fill(code);
 await page.locator('.region-menu [role=option]').click();
 await ready();await page.waitForTimeout(1000);
}
try{
 await page.goto(url);
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp?.getState().snapshot?.odSchedule?.daily,{timeout:180000});
 await page.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanMap.getLayer('selected-line-casing'));
 for(const code of ['LT-01','LT-02']){
  await select(code);
  await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({regions:false,selectedRegionFill:true,regionFillOpacity:0.12,roadLightingMode:'manual'}));
  await page.waitForTimeout(400);
  const state=await read();expect(state.fillVisibility).toBe('visible');expect(state.boundaryVisibility).toBe('visible');expect(state.referenceVisibility).toBe('none');expect(state.lineColor).toBe('#C8B1FF');expect(state.lineOrder).toBeGreaterThan(state.buildingOrder);expect(state.fillOrder).toBeLessThan(state.buildingOrder);
  report.selections.push({...state,source:state.source.features.map(f=>({code:f.properties.code,type:f.geometry.type}))});await shot(code+'-glow');
 }
 await select('LT-01');const baseline=await read();
 for(const [name,style] of [['no-glow',{roadLightingMode:'off'}],['references',{regions:true}],['no-fill',{selectedRegionFill:false}],['restore',{regions:false,selectedRegionFill:true,roadLightingMode:'manual'}]]){
  await page.evaluate(style=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle(style),style);await page.waitForTimeout(200);const state=await read();expect(state.stats).toEqual(baseline.stats);expect(state.query).toBe(baseline.query);expect(state.boundaryVisibility).toBe('visible');expect(state.uniqueCount).toBe(state.layerCount);report.styleChecks.push({name,...state,source:undefined});await shot(name);
 }
 await page.getByRole('button',{name:'图层设置',exact:true}).click();
 await page.getByRole('switch',{name:'选区填色',exact:true}).scrollIntoViewIfNeeded();
 await page.getByRole('switch',{name:'选区填色',exact:true}).click();expect((await read()).fillVisibility).toBe('none');
 await page.getByRole('switch',{name:'选区填色',exact:true}).click();
 await page.getByLabel('区域底色透明度',{exact:true}).press('End');
 await expect(page.getByLabel('区域底色透明度',{exact:true})).toHaveValue('0.18');
 await page.getByRole('button',{name:'恢复选区默认样式',exact:true}).click();await expect(page.getByLabel('区域底色透明度',{exact:true})).toHaveValue('0.12');await page.keyboard.press('Escape');
 for(const vp of [{width:1920,height:1080},{width:1440,height:900},{width:1366,height:768}]){
  await page.setViewportSize(vp);await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(700);await shot(`${vp.width}-overview`);
  await page.getByRole('button',{name:'街区细览',exact:true}).click();await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({pitch:48,bearing:24}));await page.waitForTimeout(700);await shot(`${vp.width}-detail-oblique`);const state=await read();expect(state.stats).toEqual(baseline.stats);report.viewports.push({vp,zoom:state.zoom,pitch:state.pitch,query:state.query});
 }
 await page.evaluate(f=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState();e.__wuhanApp.setState({regions:[...s.regions,f]});},fixture);
 await select('QA-FACE');await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(700);const third=await read();expect(third.source.features.find(f=>f.properties.code==='QA-FACE').geometry).toEqual(fixture.geometry);await shot('fixture-multipolygon-hole');report.fixture.actualType='MultiPolygon';
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanApp.setState(s=>({regions:s.regions.filter(r=>r.properties.code!=='QA-FACE')}));});
 await select('LT-01');
 await page.evaluate(async()=>{const style=await import('/src/map/style.ts');document.querySelector('.map-canvas').__wuhanMap.setStyle(style.localStyle);});
 await page.waitForFunction(()=>{const m=document.querySelector('.map-canvas').__wuhanMap;return m.isStyleLoaded()&&m.getLayer('selected-line-casing')&&m.getLayoutProperty('selected-line','visibility')==='visible';},{timeout:60000});
 const restored=await read();expect(restored.source.features.some(f=>f.properties.code==='QA-FACE')).toBe(false);expect(restored.uniqueCount).toBe(restored.layerCount);await shot('style-restored');report.styleReload={layers:restored.layerCount,selected:restored.selected};
 await select('SD-01');const linear=await read();expect(linear.source.features.find(f=>f.properties.code==='SD-01').geometry.type).toBe('MultiLineString');expect(linear.boundaryVisibility).toBe('visible');await shot('bridge-original-linear');report.linearType='MultiLineString';
 expect(report.errors).toEqual([]);
}catch(e){report.failure=e.stack;await shot('failure').catch(()=>{});throw e;}
finally{fs.writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));await browser.close();}
}

// A dedicated temporary Edge profile performs native browser zoom without
// deleting or changing the user's stored configuration.
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wuhan-region125-'));fs.mkdirSync(path.join(profile,'Default'));
fs.writeFileSync(path.join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(1.25)/Math.log(1.2)}}}));
const context=await chromium.launchPersistentContext(profile,{channel:'msedge',headless:true,viewport:null,args:['--window-size=1366,768','--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try{const p=context.pages()[0];await p.routeWebSocket('**/*',ws=>ws.close());await p.goto(url);await p.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanApp?.getState().snapshot?.odSchedule?.daily,{timeout:180000});await p.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanMap.getLayer('selected-line-casing'));
 await p.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanApp.getState().setFilter({regions:['LT-01']});e.__wuhanApp.getState().setStyle({roadLightingMode:'manual'});e.__wuhanApp.getState().focus('LT-01');});await p.waitForTimeout(1300);
 await p.waitForFunction(()=>{const m=document.querySelector('.map-canvas').__wuhanMap;return m.isStyleLoaded() && m.areTilesLoaded();},{timeout:90000});
 const layout=await p.evaluate(()=>({dpr:devicePixelRatio,w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth}));expect(layout.dpr).toBeCloseTo(1.25);expect(layout.scroll).toBeLessThanOrEqual(layout.w);
 const cdp=await context.newCDPSession(p),data=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(out,'native125.png'),Buffer.from(data.data,'base64'));fs.writeFileSync(path.join(out,'native125.json'),JSON.stringify(layout,null,2));
}finally{await context.close();}
