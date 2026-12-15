import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const base = process.env.WUHAN_BASE_URL || 'http://127.0.0.1:5196';
const gcDiagnostic=process.argv.includes('--gc-diagnostic');
const noNavigation=process.argv.includes('--no-navigation');
const retainedWorkspace=process.argv.includes('--retained-workspace');
const runLabel=process.argv.find(v=>v.startsWith('--label='))?.slice(8);
if(runLabel&&!/^[a-z0-9-]+$/.test(runLabel))throw Error('Invalid output label');
const duration = Number(process.env.WUHAN_STABILITY_MS || (gcDiagnostic?180000:600000));
const out = path.resolve(`../docs/screenshots/citywide-traffic/${gcDiagnostic?retainedWorkspace?'stability-gc-retained-workspace':noNavigation?'stability-gc-no-navigation':'stability-gc-diagnostic':'stability'}${runLabel?'-'+runLabel:''}`);
await fs.mkdir(out, { recursive: true });
const report = { base, durationMs: duration, fleet: 384, window: [1440,900], engine: 'Edge headless / D3D11', startedAt: new Date().toISOString(), mode: gcDiagnostic?'Explicit GC retained-heap diagnostic, not an application FPS or normal-use memory score':'Single actual application clock, 300x then 900x; independent browser context; no cache/storage clearing',retainedWorkspace,navigationEnabled:!noNavigation,navigation:[], samples: [], errors: [] };
const save = () => fs.writeFile(path.join(out,'stability-report.json'), JSON.stringify(report,null,2));
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11'] });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.addInitScript(() => {
    localStorage.setItem('wuhan-flow-replay-date-v1',JSON.stringify({schema:2,source_kind:'synthetic',input:{date:'2026-10-18',fleet:384,seed:20261018,policyStart:7,policyEnd:19,restriction:'occupancy'}}));
    window.__stabilityFrames = { frames: 0, since: performance.now() };
    const frame = () => { window.__stabilityFrames.frames++; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  });
  page.on('pageerror', error => report.errors.push({ type: 'pageerror', message: error.message, at: new Date().toISOString() }));
  const cdp = await context.newCDPSession(page);
  await page.goto(`${base}/workspace`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => {
    const host = document.querySelector('.map-canvas'), app = host?.__wuhanApp;
    const state = typeof app?.getState === 'function' ? app.getState() : app;
    return host?.__wuhanMap && host?.__wuhanClock && state?.active?.odSchedule?.daily?.input?.fleet === 384;
  }, null, { timeout: 120000 });
  const initialise = () => page.evaluate(() => {
    const host = document.querySelector('.map-canvas'), app = host.__wuhanApp;
    const state = typeof app?.getState === 'function' ? app.getState() : app;
    state.setFilter({ energies: ['electric','fuel','unknown'], classes: ['light','medium','heavy','unknown'], operations: ['Idle','Cruise','Accel','Decel','unknown'] });
    const clock = host.__wuhanClock;
    clock.speed = 300; clock.seek(8*3600+60); clock.play();
  });
  await initialise();
  if(retainedWorkspace)await page.evaluate(()=>{window.__stabilityMap=document.querySelector('.map-canvas').__wuhanMap;});
  const started = Date.now();
  let lastRouteMinute = -1;
  let lastGcMinute=-1;
  for (;;) {
    const elapsed = Date.now()-started;
    const sample = await page.evaluate((retainedWorkspace) => {
      const host = document.querySelector('.map-canvas');
      if (!host) return { mapPresent: false };
      const map = host.__wuhanMap, clock = host.__wuhanClock, app = host.__wuhanApp;
      const state = typeof app?.getState === 'function' ? app.getState() : app;
      const frames = window.__stabilityFrames, now = performance.now();
      const fps = frames.frames * 1000 / (now-frames.since);
      frames.frames=0; frames.since=now;
      let particles = null;
      try { particles = JSON.parse(host.dataset.particles || 'null'); } catch {}
      const renderedHeads=host.__wuhanOverlay?._deck?.props?.layers?.find(layer=>layer.id==='traffic-heads')?.props?.data;
      return {
        mapPresent: Boolean(map), mapCanvasCount: document.querySelectorAll('.maplibregl-canvas').length,
        ...(retainedWorkspace?{sameMapReference:map===window.__stabilityMap}:{}),
        time: clock?.time, playing: clock?.playing, speed: clock?.speed,
        clockListeners: clock?.listeners?.size, animationRafActive: Boolean(clock?.raf),
        styleLayers: map?.getStyle()?.layers?.length, styleSources: Object.keys(map?.getStyle()?.sources || {}).length,
        dataset: state?.active?.manifest?.data_version, activeDate: state?.active?.odSchedule?.daily?.input?.date,
        activityIndexReady:state?.active?.activityIndexReady,snapshotStatus:state?.snapshot?.status,
        camera:map?{center:map.getCenter().toArray(),zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()}:null,
        fleet: state?.active?.odSchedule?.daily?.input?.fleet, query: state?.worldSnapshot?.query_id || state?.snapshot?.query_id,
        particleSummary: particles ? { diagnosticSampleCount: particles.instances?.length, renderedHeads:renderedHeads?.length, lod: particles.lod ?? particles.zoom?.lod } : null,
        cache: host.__wuhanReplayDiagnostics?.(), fps,
        replayWindow: host.__wuhanWindow?.getState ? {start:host.__wuhanWindow.getState().start,end:host.__wuhanWindow.getState().end,status:host.__wuhanWindow.getState().status,vehicles:host.__wuhanWindow.getState().schedule?.vehicles.length,segments:host.__wuhanWindow.getState().schedule?.segments.length} : null,
      };
    },retainedWorkspace);
    if(retainedWorkspace && !sample.sameMapReference)throw Error('Page navigation replaced the retained map instance');
    const heap = await cdp.send('Runtime.getHeapUsage');
    let afterExplicitGc;
    if(gcDiagnostic&&(Math.floor(elapsed/60000)!==lastGcMinute||elapsed>=duration)){
      lastGcMinute=Math.floor(elapsed/60000);
      await cdp.send('HeapProfiler.collectGarbage');
      afterExplicitGc=await cdp.send('Runtime.getHeapUsage');
    }
    report.samples.push({ elapsedMs: elapsed, ...sample, heap,...(afterExplicitGc?{afterExplicitGc}:{}) });
    await save();
    if (report.samples.length === 1 || elapsed >= duration) await page.screenshot({path:path.join(out,elapsed>=duration?'stability-final.png':'stability-start.png')});
    if (elapsed >= duration) break;
    const minute = Math.floor(elapsed/60000);
    if (!noNavigation && minute > 0 && minute !== lastRouteMinute) {
      lastRouteMinute = minute;
      // Exercise the existing navigation and return; one mounted map/RAF must
      // remain after every return. No page is expanded by this check.
      await page.getByRole('link',{name:'对比分析',exact:true}).click();
      await page.waitForTimeout(700);
      if(retainedWorkspace){
        const hidden=await page.evaluate(()=>{const host=document.querySelector('.map-canvas'),clock=host.__wuhanClock;return{path:location.pathname,sameMapReference:host.__wuhanMap===window.__stabilityMap,playing:clock.playing,rafActive:Boolean(clock.raf),containerWidth:host.getBoundingClientRect().width,mapWidth:host.__wuhanMap.getCanvas().width/devicePixelRatio};});
        report.navigation.push({elapsedMs:Date.now()-started,hidden});
        if(hidden.path!=='/compare'||!hidden.sameMapReference||hidden.playing||hidden.rafActive||hidden.containerWidth!==0||hidden.mapWidth<=0)throw Error('Hidden workspace did not retain its map transform and pause its clock');
      }
      await page.getByRole('link',{name:'地图工作台',exact:true}).click();
      await page.waitForFunction(() => document.querySelector('.map-canvas')?.__wuhanClock, null, { timeout: 15000 });
    }
    await page.evaluate((elapsed) => {
      const clock = document.querySelector('.map-canvas')?.__wuhanClock;
      if (!clock) return;
      clock.speed = elapsed > 180000 ? 900 : 300;
      if (!clock.playing) {
        clock.seek(clock.time > 86390 ? 0 : clock.time);
        clock.play();
      }
    }, elapsed);
    await page.waitForTimeout(Math.max(0,Math.min(15000,duration-(Date.now()-started))));
  }
  report.finishedAt = new Date().toISOString();
  if(retainedWorkspace){
    await page.getByRole('link',{name:'对比分析',exact:true}).click();
    await page.setViewportSize({width:1366,height:768});
    await page.getByRole('link',{name:'地图工作台',exact:true}).click();
    await page.waitForFunction(()=>{const host=document.querySelector('.map-canvas');return host.__wuhanMap.getCanvas().width/devicePixelRatio===host.clientWidth&&host.clientWidth===1366;},null,{timeout:15000});
    report.hiddenResize=await page.evaluate(()=>{const host=document.querySelector('.map-canvas');return{viewport:[innerWidth,innerHeight],containerWidth:host.clientWidth,mapWidth:host.__wuhanMap.getCanvas().width/devicePixelRatio,sameMapReference:host.__wuhanMap===window.__stabilityMap};});
    await page.screenshot({path:path.join(out,'retained-map-after-hidden-resize.png')});
  }
  report.completed = true;
  await context.close();
} catch (error) {
  report.completed = false;
  report.errors.push({type:'runner',message:error.stack||String(error)});
  process.exitCode = 1;
} finally {
  await save();
  await browser?.close();
}
process.stdout.write(JSON.stringify({completed:report.completed,samples:report.samples.length,report:path.join(out,'stability-report.json'),errors:report.errors.length})+'\n');
