import {chromium,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const out=path.resolve('../docs/screenshots/policy-regional');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const report={checks:[],errors:[],matrix:[],filters:[],frames:[],browser:browser.version()};
page.on('pageerror',e=>report.errors.push(e.message));
const pass=s=>{console.log('PASS',s);report.checks.push(s);};
const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
const style=p=>page.evaluate(p=>document.querySelector('.map-canvas').__wuhanApp.getState().setStyle(p),p);
const seek=t=>page.evaluate(t=>{const c=document.querySelector('.map-canvas').__wuhanClock;c.pause();c.seek(t);},t);
const ready=()=>page.waitForFunction(()=>['ready','empty','partial'].includes(document.querySelector('.map-canvas')?.__wuhanApp.getState().status));
const filter=async p=>{await page.evaluate(p=>document.querySelector('.map-canvas').__wuhanApp.getState().setFilter(p),p);await ready();};
const read=()=>page.evaluate(async()=>{
 const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,c=e.__wuhanClock;
 const layers=e.__wuhanOverlay._deck.props.layers,h=layers.find(l=>l.id==='traffic-heads');
 return {time:c.time,playing:c.playing,query:s.snapshot.query_id,stats:s.snapshot.stats,version:s.snapshot.data_version,
  options:s.options,filter:s.filter,geometry:await m.getSource('query-road-glow').getData(),
  camera:[m.getCenter().toArray(),m.getZoom(),m.getBearing(),m.getPitch()],
  road:['context','halo','band','core'].map(n=>m.getLayoutProperty('query-road-'+n,'visibility')),
  heads:h.props.data.map(p=>({id:p.id,state:p.state,alpha:p.alpha,mode:p.operation,position:h.props.getPosition(p),speed:p.speed})),
  pickable:h.props.pickable,layers:layers.map(l=>l.id),carbon:document.querySelector('.carbon-card')?.textContent,
  instancesMatch:h.props.data.every(p=>!window.poolRefs||window.poolRefs.get(p.id)===p)};
});
try {
 await page.addInitScript(()=>localStorage.setItem('wuhan-flow-style',JSON.stringify({visualVersion:4,solo:true,selectedDemoVehicle:'SYN-OD-01',glowPalette:'cyan',particleDisplayScale:1})));
 await page.goto('http://127.0.0.1:5180/workspace?dataset=demo_wuhan_continuous_v2&solo=SYN-OD-01&mode=single');
 await expect(page.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap.getLayer('query-road-core'));
 await expect(page.locator('.map-error')).toHaveCount(0,{timeout:30000});
 await page.waitForTimeout(15000);
 expect(page.url()).not.toContain('solo=');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('wuhan-flow-style')).solo)).toBeUndefined();
 await seek(0);let initial=await read();expect(initial.heads).toHaveLength(168);expect(initial.heads.every(h=>h.alpha===1&&h.state==='pending')).toBe(true);
 await style({roadLightingMode:'manual',particles:false,glowPalette:'aurora',highlightScope:'major'});
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({center:[114.2945,30.5865],zoom:15.8,pitch:0,bearing:0}));
 await seek(200);await page.waitForTimeout(1000);await shot('after-roads-particles-off');
 const base=await read();expect(base.heads).toHaveLength(0);expect(base.geometry.features.length).toBeGreaterThan(20);
 report.structure={features:base.geometry.features.length,version:base.version,stats:base.stats,basemap:await page.locator('.map-status').innerText()};
 fs.writeFileSync(path.join(out,'after-geometry.json'),JSON.stringify(base.geometry));
 const before=JSON.parse(fs.readFileSync(path.resolve('../docs/screenshots/continuous-cleanup/before.json')));
 const id='osm-178329464', original=before.roads.features.find(r=>r.properties.edge_id===id);
 const allRoads=JSON.parse(fs.readFileSync('public/geo/demo-region-roads.geojson'));
 const sources=new Map([...allRoads.features,...before.roads.features].map(r=>[r.properties.edge_id,r]));
 const corridor=base.geometry.features.filter(f=>f.properties.edges.some(e=>sources.get(e)?.properties.name===original.properties.name));
 const distance=(p,a,b)=>{const x=(p[0]-a[0])*95700,y=(p[1]-a[1])*111200,dx=(b[0]-a[0])*95700,dy=(b[1]-a[1])*111200;
  const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy)));return Math.hypot(x-t*dx,y-t*dy);};
 // Confirm coverage along the former gap, allowing the single chosen original
 // opposing carriageway. Every rendered primitive is an actual source edge.
 for(const p of original.geometry.coordinates)
  expect(Math.min(...corridor.flatMap(f=>f.geometry.coordinates.slice(1).map((b,i)=>distance(p,f.geometry.coordinates[i],b))))).toBeLessThanOrEqual(32);
 for(const f of corridor) for(let i=1;i<f.geometry.coordinates.length;i++) {
   const a=f.geometry.coordinates[i-1],b=f.geometry.coordinates[i],source=sources.get(f.properties.edges[0]);
   expect(source.geometry.coordinates.slice(1).some((p,j)=>JSON.stringify(p)===JSON.stringify(b)&&JSON.stringify(source.geometry.coordinates[j])===JSON.stringify(a))).toBe(true);
 }
 report.roadExample={...original.properties,coordinates:original.geometry.coordinates,before:before.geometry.features.filter(f=>f.properties.edges.some(e=>e.startsWith(id))).map(f=>f.geometry.coordinates)};
 pass('full source major-road geometry persists with heads and trails disabled; no paths invented');
 for(const colorBy of ['energy','speed','operation','volume']) for(const mode of ['off','manual','playing']) for(const playing of [false,true]) {
  await style({colorBy,roadLightingMode:mode});
  await page.evaluate(p=>{const c=document.querySelector('.map-canvas').__wuhanClock;if(p)c.play();else c.pause();},playing);
  await page.waitForTimeout(100);const r=await read();
  expect(r.geometry).toEqual(base.geometry);expect(r.query).toBe(base.query);expect(r.stats).toEqual(base.stats);
  const expected=mode==='manual'||mode==='playing'&&playing?'visible':'none';expect(r.road.every(v=>v===expected)).toBe(true);
  report.matrix.push({colorBy,mode,playing,visibility:expected});
 }
 await seek(200);await style({particles:true,roadLightingMode:'manual',colorBy:'energy'});await page.waitForTimeout(250);
 const paused=await read();
 for(const colorBy of ['operation','speed','volume','energy']) {
  await style({colorBy});await page.waitForTimeout(80);const r=await read();
  expect(r.heads).toEqual(paused.heads);expect(r.carbon).toBe(paused.carbon);expect(r.camera).toEqual(paused.camera);
 }
 pass('24 color / lighting / playback combinations; paused positions, counts, statistics, carbon and camera unchanged');
 for(const cls of base.options.classes) {
  await filter({classes:[cls]});const r=await read();
  expect(r.stats.vehicles.value).toBe(42);expect(r.options.classes).toHaveLength(4);expect(r.geometry).toEqual(base.geometry);
  report.filters.push({class:cls,vehicles:r.stats.vehicles.value,passages:r.stats.passages.value});
 }
 await filter({classes:base.options.classes});
 for(const operation of base.options.operations) {
  await filter({operations:[operation]});const r=await read();expect(r.options.operations).toHaveLength(5);expect(r.geometry).toEqual(base.geometry);
  expect(r.heads.every(h=>h.mode===operation)).toBe(true);report.filters.push({operation,segments:r.stats.segments.value,vehicles:r.stats.vehicles.value});
  if(operation!=='unknown')expect(r.stats.segments.value).toBeGreaterThan(0);else expect(r.stats.vehicles.value).toBe(0);
 }
 await filter({operations:base.options.operations});await seek(200);await page.waitForTimeout(200);
 await page.locator('.filter-scroll').evaluate(e=>e.scrollTop=230);await shot('complete-filters');
 await page.locator('.filter-scroll').evaluate(e=>e.scrollTop=0);
 await page.locator('.map-legend').screenshot({path:path.join(out,'compact-legend.png')});
 expect(await page.locator('body').innerText()).not.toMatch(/合成往返演示|有向 OD 行程|在途\s*\d|只看单点|全体并行|单点观察|单车跟随/);
 await expect(page.locator('.replay-time')).toContainText('车流回放');
 expect((await read()).layers).not.toContain('selected-vehicle-explanation');expect((await read()).pickable).toBe(false);
 // All 168 persistent objects, including co-located waiting heads; sample actual playback across a full cycle.
 await seek(0);await page.evaluate(()=>{const e=document.querySelector('.map-canvas');window.poolRefs=new Map(e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads').props.data.map(p=>[p.id,p]));e.__wuhanClock.speed=20;e.__wuhanClock.play();});
 for(let i=0;i<40;i++) {
  await page.waitForTimeout(1000);const r=await read();expect(r.heads).toHaveLength(168);expect(r.instancesMatch).toBe(true);expect(r.geometry).toEqual(base.geometry);
  report.frames.push({time:r.time,heads:r.heads});
  if(i===5||i===18)await shot('multi-motion-'+i);
 }
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.pause());
 const phases=report.frames[0].heads.map(h=>({id:h.id,phases:[...new Set(report.frames.flatMap(f=>f.heads.filter(v=>v.id===h.id).map(v=>v.state)))]}));
 report.completed=phases.filter(p=>['moving','arrived','returning','idle-recycle'].every(x=>p.phases.includes(x)));
 expect(report.completed.length).toBeGreaterThanOrEqual(3);
 await seek(200);expect((await read()).heads).toEqual(paused.heads);
 // A click at a vehicle does not pick/isolate it or move the camera.
 const point=await page.evaluate(()=>{const e=document.querySelector('.map-canvas'),p=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads');const h=p.props.data.find(v=>{const q=e.__wuhanMap.project(p.props.getPosition(v));return q.x>520&&q.x<900&&q.y>220&&q.y<500;});if(!h)return null;const q=e.__wuhanMap.project(p.props.getPosition(h)),b=e.getBoundingClientRect();return{x:b.x+q.x,y:b.y+q.y};});
 if(point){await page.mouse.move(point.x,point.y);await page.mouse.click(point.x,point.y);await page.waitForTimeout(200);expect((await read()).heads).toEqual(paused.heads);expect((await read()).camera).toEqual(paused.camera);}
 report.clickedVehicle=point;pass('all filters act on data; full-cycle parallel playback retains all 168 identities; click never isolates');
 // Actual gestures, not injected orientation state.
 const c0=(await read()).camera;
 await page.mouse.move(730,350);await page.mouse.down({button:'right'});await page.mouse.move(850,350,{steps:12});await page.mouse.up({button:'right'});await page.waitForTimeout(300);
 const c1=(await read()).camera;expect(Math.abs(c1[2]-c0[2])).toBeGreaterThan(10);
 await page.mouse.move(760,430);await page.mouse.down({button:'right'});await page.mouse.move(760,310,{steps:12});await page.mouse.up({button:'right'});await page.waitForTimeout(300);const c2=(await read()).camera;expect(Math.abs(c2[3]-c1[3])).toBeGreaterThan(3);
 await page.mouse.wheel(0,-220);await page.waitForTimeout(700);expect((await read()).camera[1]).toBeGreaterThan(c2[1]);
 report.gestures={before:c0,rotated:c1,pitched:c2};
 // End-of-window pause and no global return teleport.
 await seek(1799);await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanClock.play());await page.waitForTimeout(400);const last=await read();expect(last.playing).toBe(false);expect(last.time).toBeCloseTo(1799.999);expect(last.heads).toHaveLength(168);
 await page.getByRole('button',{name:'重新演示',exact:true}).click();expect((await read()).time).toBe(0);
 report.performance=await page.evaluate(async()=>{const c=document.querySelector('.map-canvas').__wuhanClock;c.seek(150);c.play();const samples=[];await new Promise(resolve=>{let start=performance.now(),prev=start;function tick(t){samples.push(t-prev);prev=t;if(t-start>=3000)resolve();else requestAnimationFrame(tick);}requestAnimationFrame(tick);});c.pause();samples.sort((a,b)=>a-b);return{frames:samples.length,meanMs:samples.reduce((a,b)=>a+b)/samples.length,p95Ms:samples[Math.floor(samples.length*.95)]};});
 await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(700);await page.locator('.filter-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);await shot('filters-1366');
 for(const label of ['轻型','中型','重型','停留','匀速行驶','加速','减速','未分类'])await expect(page.locator('.filters').getByRole('button',{name:label,exact:true})).toBeVisible();
 pass('right drag rotation/pitch, zoom, end pause/replay, 1366 filters accessible');
 expect(report.errors).toEqual([]);
} catch(e) {report.failure=e.stack;await shot('failure').catch(()=>{});throw e;}
finally {fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));await browser.close();}

