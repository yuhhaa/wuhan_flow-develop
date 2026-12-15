import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {singleRoadHighlight} from '../src/map/SingleRoadHighlight.ts';
const out=path.resolve('../docs/screenshots/closed-regions-groups');fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}}),report={checks:[],lighting:[],errors:[],areas:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
const ready=()=>page.waitForFunction(()=>['ready','partial','empty'].includes(document.querySelector('.map-canvas')?.__wuhanApp.getState().status));
const read=()=>page.evaluate(()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,
 h=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads');return {query:s.snapshot.query_id,stats:s.snapshot.stats,version:s.snapshot.data_version,time:e.__wuhanClock.time,
 particleRadiusUnits:h.props.radiusUnits,particleMinPixels:h.props.radiusMinPixels,
 heads:h.props.data.map(p=>({id:p.id,weight:p.weight,state:p.state,speed:p.speed,operation:p.operation,position:h.props.getPosition(p),radius:h.props.getRadius(p),color:h.props.getFillColor(p)})),
 roads:m.getSource('query-road-glow').serialize().data,regions:m.getSource('regions').serialize().data,
 lit:e.dataset.roadLit,zoom:m.getZoom(),bearing:m.getBearing(),pitch:m.getPitch(),camera:JSON.parse(e.dataset.cameraIntent),
 carbon:document.querySelector('.carbon-value')?.textContent || document.querySelector('.carbon-card')?.textContent};});
const select=async code=>{
 await page.getByRole('button',{name:'分析范围',exact:true}).click();await page.getByLabel('搜索分析范围').fill(code);
 await page.locator('.region-menu [role=option]').click();await ready();await page.waitForTimeout(800);
 await page.getByRole('button',{name:'片区总览',exact:true}).click();await page.waitForTimeout(800);
};
try{
 await page.goto('http://127.0.0.1:5180/workspace');await expect(page.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap.getLayer('query-road-core'));
 await page.waitForFunction(()=>document.querySelector('.map-canvas').__wuhanMap.getSource('query-road-glow').serialize().data.features.length>1200,{timeout:30000});
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(160);e.__wuhanApp.getState().setStyle({roadLightingMode:'manual',particles:true,regions:true,weight:4,colorBy:'energy'});});
 report.all=await read();expect(report.all.heads.length).toBe(42);expect(report.all.heads.reduce((n,p)=>n+p.weight,0)).toBe(168);
 expect(report.all.particleRadiusUnits).toBe('meters');expect(report.all.particleMinPixels).toBe(1);await shot('all-groups-overview');
 expect(report.all.version).toContain('continuous-v5');
 for(const code of ['LT-01','LT-02']){
  await select(code);const a=await read(),f=a.regions.features.find(f=>f.properties.code===code);
  expect(f.geometry.type).toBe('Polygon');expect(f.geometry.coordinates[0][0]).toEqual(f.geometry.coordinates[0].at(-1));
  const oldZoom=await page.evaluate(()=>{const e=document.querySelector('.map-canvas'),m=e.__wuhanMap,b=e.__wuhanApp.getState().trafficCoverage;return m.cameraForBounds([[b[0],b[1]],[b[2],b[3]]],{padding:JSON.parse(e.dataset.cameraIntent).padding,maxZoom:16.2,bearing:0}).zoom;});
  expect(a.zoom).toBeGreaterThan(oldZoom+1);expect(a.roads.features.length).toBeGreaterThan(20);
  expect(a.roads.features.every(r=>!['residential','service','tertiary','unknown'].includes(r.properties.roadClass))).toBe(true);
  report.areas.push({code,zoom:a.zoom,oldOverviewZoom:oldZoom,heads:a.heads.length,represented:a.stats.vehicles.value,roads:a.roads.features.length,vertices:f.geometry.coordinates[0].length});
  await shot(code+'-overview');
  await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({particles:false}));await page.waitForTimeout(200);await shot(code+'-roads-without-particles');
  const noParticles=await read();expect(noParticles.heads).toHaveLength(0);expect(noParticles.roads).toEqual(a.roads);
  await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle({particles:true}));
 }
 // Reproduce the previous misbinding on the same actual browser/camera. These
 // are acquired full policy ways, not a mock screenshot or newly invented road.
 const beforeSource=JSON.parse(fs.readFileSync('../tools/geo-source/policy/boundary-source-ways.json','utf8'));
 const raw=JSON.parse(fs.readFileSync('public/geo/regions.geojson','utf8')).features.find(f=>f.properties.code==='LT-02');
 const ways=beforeSource.filter(w=>raw.properties.source_way_ids.includes(w.id));
 const lines=singleRoadHighlight({type:'FeatureCollection',features:ways.map(w=>({type:'Feature',properties:{edge_id:w.id,name:w.tags.name||'',highway:w.tags.highway,oneway:w.tags.oneway||'no',length:1,region_ids:[],layer:w.tags.layer,bridge:w.tags.bridge,tunnel:w.tags.tunnel},geometry:{type:'LineString',coordinates:w.coordinates}}))}).features.map(f=>f.geometry.coordinates);
 const fixed=await read();
 await page.evaluate(lines=>{const m=document.querySelector('.map-canvas').__wuhanMap,d=m.getSource('regions').serialize().data;
  m.getSource('regions').setData({...d,features:d.features.map(f=>f.properties.code==='LT-02'?{...f,geometry:{type:'MultiLineString',coordinates:lines}}:f)});
  m.setFilter('selected-line',['==',['get','code'],'LT-02']);m.setPaintProperty('selected-line','line-color','#40DCEB');m.setPaintProperty('selected-line','line-width',2.5);m.setPaintProperty('selected-line','line-opacity',1);m.setPaintProperty('selected-line','line-dasharray',[1,0]);
 },lines);await page.waitForTimeout(350);await shot('LT-02-before-reproduced');
 await page.evaluate(d=>{const m=document.querySelector('.map-canvas').__wuhanMap;m.getSource('regions').setData(d);
  m.setFilter('selected-line',['all',['==',['geometry-type'],'Polygon'],['==',['get','code'],'LT-02']]);
  m.setPaintProperty('selected-line','line-color','#a7adc3');m.setPaintProperty('selected-line','line-width',1.5);m.setPaintProperty('selected-line','line-opacity',.75);m.setPaintProperty('selected-line','line-dasharray',[3,2]);
 },fixed.regions);await page.waitForTimeout(350);await shot('LT-02-after-same-view');
 await select('LT-01');const base=await read();
 for(const colorBy of ['volume','energy','speed','operation'])for(const mode of ['off','manual','playing'])for(const play of [false,true]){
  await page.evaluate(({colorBy,mode,play})=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(160);
   e.__wuhanApp.getState().setStyle({colorBy,roadLightingMode:mode});if(play)e.__wuhanClock.play();},{colorBy,mode,play});
  await page.waitForTimeout(75);const r=await read();expect(r.lit).toBe(String(mode==='manual'||mode==='playing'&&play));
  expect(r.roads).toEqual(base.roads);expect(r.stats).toEqual(base.stats);expect(r.query).toBe(base.query);expect(r.heads.map(p=>[p.id,p.weight])).toEqual(base.heads.map(p=>[p.id,p.weight]));
  report.lighting.push({colorBy,mode,play,lit:r.lit});
 }
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(260);e.__wuhanClock.speed=4;e.__wuhanApp.getState().setStyle({roadLightingMode:'manual',colorBy:'energy'});e.__wuhanApp.getState().focus('__detail');});
 await page.waitForTimeout(800);await page.getByRole('button',{name:'播放回放',exact:true}).click();await page.waitForTimeout(1000);const t1=await read();await shot('multi-motion-1');await page.waitForTimeout(1600);const t2=await read();await shot('multi-motion-2');
 await page.getByRole('button',{name:'暂停回放',exact:true}).click();
 expect(t2.time).toBeGreaterThan(t1.time);expect(t2.heads.map(p=>p.id)).toEqual(t1.heads.map(p=>p.id));
 expect(t2.heads.filter((p,i)=>JSON.stringify(p.position)!==JSON.stringify(t1.heads[i].position)).length).toBeGreaterThan(1);
 report.motion={first:t1.heads,second:t2.heads,times:[t1.time,t2.time]};
 // Inspect seekable full lifecycle of three independent groups in the actual
 // rendered head layer. No single-point selection or camera following.
 report.lifecycle=[];
 for(const index of [0,1,2]){
  const stages=await page.evaluate(index=>document.querySelector('.map-canvas').__wuhanApp.getState().active.odSchedule.vehicles[index*4].stages.slice(0,5).map(s=>({phase:s.phase,time:(s.start+s.end)/2})),index);
  const group=[];
  for(const stage of stages){await page.evaluate(t=>document.querySelector('.map-canvas').__wuhanClock.seek(t),stage.time);const r=await read();expect(r.heads).toHaveLength(12);if(index===0){await page.waitForTimeout(150);await shot('lifecycle-'+group.length+'-'+stage.phase);}group.push({phase:stage.phase,time:stage.time,head:r.heads[index]});}
  report.lifecycle.push(group);
 }
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.seek(200);
  const h=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads'),p=h.props.data[0];
  e.__wuhanMap.jumpTo({center:h.props.getPosition(p),zoom:15.5,pitch:0,bearing:0});});
 report.scale=[];
 for(const z of [14,15.3,16.5]){
  await page.evaluate(z=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({zoom:z}),z);await page.waitForTimeout(250);
  const value=await page.evaluate(()=>{const e=document.querySelector('.map-canvas'),m=e.__wuhanMap,h=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads'),p=h.props.data[0],q=h.props.getPosition(p),r=h.props.getRadius(p),a=m.project(q),b=m.project([q[0]+r/95700,q[1]]);return {zoom:m.getZoom(),radius:r,projected:Math.hypot(a.x-b.x,a.y-b.y),maxPixels:h.props.radiusMaxPixels,screen:[a.x,a.y],position:q,query:e.__wuhanApp.getState().snapshot.query_id};});
  report.scale.push(value);await shot('scale-'+z);
 }
 expect(report.scale[0].projected).toBeLessThan(report.scale[1].projected);expect(report.scale[1].projected).toBeLessThan(report.scale[2].projected);
 for(const s of report.scale){expect(s.position).toEqual(report.scale[0].position);expect(s.projected).toBeLessThan(s.maxPixels);expect(s.screen[0]).toBeGreaterThan(300);expect(s.screen[0]).toBeLessThan(1050);expect(s.screen[1]).toBeGreaterThan(70);expect(s.screen[1]).toBeLessThan(760);}
 report.performance=await page.evaluate(()=>new Promise(resolve=>{const e=document.querySelector('.map-canvas'),c=e.__wuhanClock,intervals=[],begin=performance.now();let previous=begin;c.play();
  const sample=now=>{intervals.push(now-previous);previous=now;if(now-begin<3000)requestAnimationFrame(sample);else{c.pause();intervals.sort((a,b)=>a-b);resolve({actualPlaying:true,activeUnits:12,represented:48,durationMs:now-begin,frames:intervals.length,meanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length,p95Ms:intervals[Math.floor(intervals.length*.95)],userAgent:navigator.userAgent});}};requestAnimationFrame(sample);}));
 // Drive the visible size and representative controls without changing queries.
 await page.getByRole('button',{name:'图层设置',exact:true}).click();
 await page.getByLabel('代表比例',{exact:true}).selectOption('2');await page.waitForTimeout(150);const split=await read();expect(split.heads).toHaveLength(24);expect(split.stats).toEqual(base.stats);
 await page.getByLabel('代表比例',{exact:true}).selectOption('4');await page.waitForTimeout(150);expect((await read()).heads).toHaveLength(12);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({zoom:15.5,pitch:40}));await page.waitForTimeout(200);await shot('oblique-groups');
 const b=await read();await page.mouse.move(710,330);await page.mouse.down({button:'right'});await page.mouse.move(840,410,{steps:14});await page.mouse.up({button:'right'});await page.waitForTimeout(350);const r=await read();expect(Math.abs(r.bearing-b.bearing)).toBeGreaterThan(5);expect(Math.abs(r.pitch-b.pitch)).toBeGreaterThan(2);
 report.gesture={before:[b.bearing,b.pitch],after:[r.bearing,r.pitch]};
 for(const cls of ['轻型','中型','重型']){await page.locator('.filters').getByRole('button',{name:cls,exact:true}).click();await ready();const r=await read();expect(r.stats.vehicles.value).toBeLessThan(48);await expect(page.locator('.filters').getByRole('button',{name:'重型',exact:true})).toBeVisible();await page.locator('.filters').getByRole('button',{name:'全部车型',exact:true}).click();await ready();}
 await page.locator('.filters').getByRole('button',{name:'全部模式',exact:true}).scrollIntoViewIfNeeded();await shot('complete-filters-1440');
 await page.getByRole('button',{name:'隐藏碳减排卡片',exact:true}).click();await expect(page.locator('.carbon-card')).toHaveCount(0);await page.getByRole('button',{name:'碳减排卡片',exact:true}).click();await expect(page.locator('.carbon-card')).toBeVisible();
 await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(350);await shot('workspace-1366');
 await page.getByRole('link',{name:'数据配置',exact:true}).click();await expect(page.getByRole('heading',{name:'数据接入与配置',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'环境与情景',exact:true}).click();await expect(page.getByRole('button',{name:'环境分析',exact:true})).toBeVisible();await page.getByRole('button',{name:'交通情景',exact:true}).click();await expect(page.getByRole('heading',{name:'情景参数',exact:true})).toBeVisible();
 expect(report.errors).toEqual([]);report.checks.push('closed LT-01/LT-02 faces; independent roads with particles off','24 color/lighting/play combinations stable','42 groups represent 168; multi-point actual playback and full seekable lifecycle','world projected radii increase; actual right drag changes bearing/pitch','class filters, carbon hide/restore, data config and both scenario tabs');
}catch(e){report.failure=e.stack;await shot('failure').catch(()=>{});throw e;}
finally{if(report.all){report.all.roads={features:report.all.roads.features.length};report.all.regions={features:report.all.regions.features.map(f=>({code:f.properties.code,type:f.geometry.type}))};}fs.writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));await browser.close();}
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wuhan-region-125-'));fs.mkdirSync(path.join(profile,'Default'));
fs.writeFileSync(path.join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(1.25)/Math.log(1.2)}}}));
const ctx=await chromium.launchPersistentContext(profile,{channel:'msedge',headless:true,viewport:null,args:['--window-size=1366,768','--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
try{const p=ctx.pages()[0];await p.goto('http://127.0.0.1:5180/workspace');await expect(p.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 const layout=await p.evaluate(()=>({dpr:devicePixelRatio,w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth}));expect(layout.dpr).toBeCloseTo(1.25);expect(layout.scroll).toBeLessThanOrEqual(layout.w);
 for(const label of ['轻型','中型','重型','停留','匀速行驶','加速','减速','未分类'])await p.locator('.filters').getByRole('button',{name:label,exact:true}).scrollIntoViewIfNeeded();
 await p.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanApp.getState().setFilter({regions:['LT-01']});e.__wuhanApp.getState().setStyle({roadLightingMode:'manual'});e.__wuhanApp.getState().focus('__overview');});await p.waitForTimeout(900);
 const cdp=await ctx.newCDPSession(p),data=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(out,'native-125.png'),Buffer.from(data.data,'base64'));
 await p.getByRole('button',{name:'分析范围',exact:true}).click();const menu=await p.locator('.region-menu').boundingBox();expect(menu.x+menu.width).toBeLessThanOrEqual(layout.w);expect(menu.y+menu.height).toBeLessThanOrEqual(layout.h);
 fs.writeFileSync(path.join(out,'native-125.json'),JSON.stringify({layout,menu},null,2));
}finally{await ctx.close();}
