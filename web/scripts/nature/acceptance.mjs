// Run from web/. All camera and CDP probes are test-only.
import {chromium} from '@playwright/test';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {natureServer} from './server.mjs';
import {trialServer} from '../lod1/batch2-server.mjs';
import {serve} from '../phase3-p0-server.mjs';
import {mapProbe,locateSite} from '../hanyang-probe.mjs';
import {isolateGroup,inspectResources,inspectAlpha,systemGpu} from './memory/probes.mjs';

const variant=process.argv[2]??'N',gallery=process.argv.includes('--gallery'),tag=process.argv.find(s=>s.startsWith('--tag='))?.slice(6)??'1';
const study=process.argv.includes('--p11'), group=process.argv.find(s=>s.startsWith('--group='))?.slice(8);
if(group&&(!study||!['A','B','C','D','E','F','G'].includes(group)))throw Error('Invalid attribution group');
const dir='../docs/3d-city-sandbox/'+(study?'nature-p11':'nature-p1')+'/evidence/';
mkdirSync(dir,{recursive:true});
const sourceServer=variant==='M2'&&study?natureServer('../tmp/nature-p11-context-build'):variant==='M'&&study?natureServer('../tmp/nature-p11-build'):variant==='N'?natureServer():variant==='T'?trialServer('T'):serve('B');
const faults=process.argv.includes('--faults'),rejected=new Set();
const server=faults?createServer((req,res)=>{
  if([...rejected].some(group=>req.url.includes('/20261210-r1/'+group+'/'))){res.writeHead(503).end();return;}
  sourceServer.listeners('request')[0](req,res);
}):sourceServer;
const wire=[];
if(process.argv.includes('--entry-only')){
  server.prependListener('request',(req,res)=>{
    const item={path:req.url,body:0,done:false,status:null};wire.push(item);
    for(const method of ['write','end']){
      const original=res[method];
      res[method]=function(chunk,...rest){
        if(typeof chunk==='string')item.body+=Buffer.byteLength(chunk,typeof rest[0]==='string'?rest[0]:'utf8');
        else if(chunk instanceof Uint8Array)item.body+=chunk.byteLength;
        return original.call(this,chunk,...rest);
      };
    }
    res.on('finish',()=>{item.done=true;item.status=res.statusCode;});
  });
}
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
await page.addInitScript(mapProbe);
await page.addInitScript(()=>performance.setResourceTimingBufferSize(20000));
const report={variant,gallery,version:browser.version(),errors:[],http:[],scenes:[],intentionalFailure:false};
const save=()=>writeFileSync(dir+(gallery?(study?variant+'-gallery':'gallery'):variant+'-'+tag)+'.json',JSON.stringify(report,null,2));
page.on('pageerror',e=>report.errors.push(e.message));
page.on('response',r=>{if(r.url().includes('/geo/nature/')&&!r.ok())report.http.push([r.status(),r.url().split('/geo/nature/')[1]]);});
const sys=await browser.newBrowserCDPSession(),main=await page.context().newCDPSession(page);
await main.send('Network.enable');
if(faults)await main.send('Network.setCacheDisabled',{cacheDisabled:true});
await main.send('Network.setBlockedURLs',{urls:['https://*']});
async function memory(){
  const {processInfo}=await sys.send('SystemInfo.getProcessInfo');
  const sum=type=>'(Get-Process -Id '+processInfo.filter(p=>p.type.toLowerCase()===type).map(p=>Number(p.id)).join(',')+' | Measure-Object PrivateMemorySize64 -Sum).Sum';
  const os=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command','@{renderer='+sum('renderer')+';gpu='+sum('gpu')+'}|ConvertTo-Json -Compress'],{encoding:'utf8',windowsHide:true}));
  const worker=[];
  for(const t of (await sys.send('Target.getTargets')).targetInfos.filter(t=>t.type==='worker')){
    const {sessionId}=await sys.send('Target.attachToTarget',{targetId:t.targetId,flatten:false});
    const reply=new Promise(resolve=>{const listen=e=>{if(e.sessionId===sessionId&&JSON.parse(e.message).id===1){sys.off('Target.receivedMessageFromTarget',listen);resolve(JSON.parse(e.message).result);}};sys.on('Target.receivedMessageFromTarget',listen);});
    await sys.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:1,method:'Runtime.getHeapUsage'})});
    worker.push({name:t.url.split('/').pop(),...await reply});await sys.send('Target.detachFromTarget',{sessionId});
  }
  return {...os,main:await main.send('Runtime.getHeapUsage'),worker,...(study?{wddm:systemGpu(processInfo)}:{})};
}
const settle=()=>page.waitForFunction(()=>{
  const m=window.siteMap;
  return !m.isMoving()&&!!m.getLayer('wuhan-city-landmarks')&&window.siteRenderer?.deref()&&
    ['nature-vector','nature-relief','nature-dem','wuhan-lod1-first'].every(id=>!m.getSource(id)||m.isSourceLoaded(id));
},null,{timeout:60000});
const sites=JSON.parse(readFileSync('../tmp/terrain-water-audit/views/index.json'));
const frames=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const start=performance.now(),samples=[];let last=start;
  const timeout=setTimeout(()=>{window.siteMap.off('render',tick);reject(Error('No advancing map frames'));},20000);
  const tick=()=>{const now=performance.now();samples.push(now-last);last=now;if(now-start<5500)return;
    clearTimeout(timeout);window.siteMap.off('render',tick);samples.sort((a,b)=>a-b);resolve({count:samples.length,p50:samples[Math.ceil(samples.length*.5)-1],p95:samples[Math.ceil(samples.length*.95)-1]});};window.siteMap.on('render',tick);
}));
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/workspace',{waitUntil:'commit'});
  await page.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor({timeout:100000});
  await page.evaluate(()=>performance.setResourceTimingBufferSize(20000));
  report.flatBytes=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/geo/nature/')).reduce((s,e)=>s+e.encodedBodySize,0));
  const dimension=page.getByLabel('切换二维/三维',{exact:true});
  await page.evaluate(locateSite,[]);
  if(variant==='M2'&&process.argv.includes('--mountain-switches')){
    report.originalContextLimits=await page.evaluate(()=>{
      const managers=window.siteMap.style.tileManagers;
      return Object.fromEntries(['roads','regions','buildings','sandbox-parks'].filter(id=>managers[id])
        .map(id=>[id,managers[id]._maxTileCacheSize??null]));
    });
  }
  if(study&&variant==='M'&&process.argv.includes('--retired-context-trial')){
    // Diagnostic only: does the large number of retired base-context tiles explain
    // the remaining process delta? Compare the same four fully populated views.
    await page.evaluate(()=>{
      const map=window.siteMap;
      const limit=()=>{
        for(const id of ['roads','regions','buildings','sandbox-parks']){
          const tm=map.style.tileManagers[id];
          if(tm&&tm._maxTileCacheSize!==2){tm._maxTileCacheSize=2;tm._outOfViewCache.setMaxSize(2);}
        }
      };
      limit();map.on('sourcedata',limit);
    });
  }
  if(group&&variant==='N')await page.evaluate(isolateGroup,group);
  if(faults)await page.evaluate(()=>{window.natureBase=window.siteMap.getStyle();window.natureBase.layers=window.natureBase.layers.filter(l=>l.type!=='custom');});
  const initial=process.argv.includes('--entry-city')?{center:[114.386793,30.67],zoom:8.38}:process.argv.includes('--entry-mountain')?{center:[114.3918751,31.0978099],zoom:13.1}:{center:[114.3,30.567],zoom:12.5};
  await page.evaluate(c=>window.siteMap.jumpTo({...c,pitch:0}),initial);
  await dimension.click();
  await settle();
  report.firstEnvironmentBody=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/geo/nature/')).reduce((s,e)=>s+e.encodedBodySize,0));
  report.entryResources=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin+'/')).map(e=>({path:new URL(e.name).pathname,encoded:e.encodedBodySize,transfer:e.transferSize})));
  if(process.argv.includes('--entry-only')){
    report.wire=structuredClone(wire);
    report.entryCamera=await page.evaluate(()=>({center:window.siteMap.getCenter().toArray(),zoom:window.siteMap.getZoom(),pitch:window.siteMap.getPitch()}));
  }
  if(faults){
    const checks=[];
    for(const group of ['vector','relief']){
      await dimension.click();await main.send('Network.clearBrowserCache');rejected.add(group);await dimension.click();
      await page.waitForFunction(s=>!window.siteMap.getSource('nature-'+s)&&!!document.querySelector('.nature-controls [role=status]'),group);
      const fallback=await page.evaluate(()=>({water:window.siteMap.getLayoutProperty('water','visibility'),roads:!!window.siteMap.getLayer('roads'),
        vector:!!window.siteMap.getSource('nature-vector'),relief:!!window.siteMap.getSource('nature-relief')}));
      assert.ok(fallback.roads);
      if(group==='vector')assert.ok(fallback.water!=='none'&&fallback.relief);
      else assert.ok(fallback.vector);
      rejected.clear();await page.locator('.nature-controls summary').click();
      await page.getByText('重试环境图层',{exact:true}).click();await settle();
      await page.locator('.nature-controls summary').click();checks.push({group,fallback});
    }
    await page.evaluate(()=>{window.siteMap.setStyle(window.natureBase,{diff:false});});
    await page.waitForFunction(()=>['roads','nature-wood','nature-water','nature-relief','wuhan-city-landmarks'].every(id=>window.siteMap.getLayer(id)));
    await settle();report.faultChecks=checks;report.styleReload=true;
  }
  const forest={key:'forest',center:[114.3918751,31.0978099],z:16.2};
  const list=group?[sites[0],sites[11],forest,{...sites[0],key:'exit'},{...sites[11],key:'reentry'}]:process.argv.includes('--entry-only')?[]:gallery?[{key:'city',center:[114.386793,30.67],z:8.38},...sites,forest]:
    [{key:'overview',center:[114.31,30.53],z:10.4},sites[0],sites[11],{key:'bridge',center:[114.285,30.5518],z:16.5}];
  for(const site of list){
    if(gallery&&site.key!=='forest'){
      await page.locator('.nature-controls summary').click();
      await page.getByLabel('自然地理取景',{exact:true}).selectOption(site.key);
      await page.locator('.nature-controls summary').click();
      await page.waitForFunction(s=>Math.abs(window.siteMap.getZoom()-s.z)<.02&&Math.abs(window.siteMap.getCenter().lng-s.center[0])<.001,site);
    }else await page.evaluate(s=>window.siteMap.jumpTo({center:s.center,zoom:s.z,pitch:s.key==='city'?0:45,bearing:12}),site);
    await settle();
    await page.waitForTimeout(400);
    const scene=await page.evaluate(()=>{
      const m=window.siteMap,ls=m.getStyle().layers;
      const counts={};for(const id of ['nature-green','nature-wood','nature-water','nature-channel','nature-basin','nature-park']){
        if(m.getLayer(id))counts[id]=new Set(m.queryRenderedFeatures({layers:[id]}).map(f=>f.properties.uid)).size;
      }
      let crowns=0;window.siteScene?.deref()?.traverse(o=>{if(o.visible&&o.name?.startsWith('nature-trees/'))crowns+=o.count;});
      const rtt=m.painter.renderToTexture;
      const terrainTextures=rtt?{size:rtt.rttSize,stacks:rtt._stacks.length,
        resident:Object.values(m.terrain.tileManager._tiles).reduce((n,t)=>n+t.rttObjects.filter(Boolean).length,0)}:null;
      return {center:m.getCenter().toArray(),zoom:m.getZoom(),relief:!!m.getLayer('nature-relief'),terrain:m.getTerrain()?.source??null,elevation:m.queryTerrainElevation(m.getCenter()),
        counts,crowns,terrainTextures,buildings:new Set(m.queryRenderedFeatures({layers:ls.filter(l=>l.type==='fill-extrusion').map(l=>l.id)}).map(f=>f.properties.uid??f.properties.osm_id??f.id).filter(id=>id!=null)).size,
        gl:{...window.siteGL},sourceTiles:Object.fromEntries(Object.entries(m.style.tileManagers).filter(([k])=>k.startsWith('nature')).map(([k,v])=>[k,v.getIds().length]))};
    });
    const row={...site,...scene};report.scenes.push(row);save();
    if(study)row.resources=await page.evaluate(inspectResources);
    if(study&&gallery){
      row.identity=await page.evaluate(async()=>{
        const m=window.siteMap,sets={};
        const digest=async values=>{
          const bytes=new TextEncoder().encode([...new Set(values)].sort().join('\n'));
          return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
        };
        for(const id of ['nature-wood','nature-green','nature-water','nature-channel','nature-park','nature-basin'])
          sets[id]=await digest(m.queryRenderedFeatures({layers:[id]}).map(f=>f.properties.uid));
        const ids=m.getStyle().layers.filter(l=>l.type==='fill-extrusion').map(l=>l.id);
        sets.buildings=await digest(m.queryRenderedFeatures({layers:ids}).map(f=>f.properties.uid??f.properties.osm_id??f.id).filter(v=>v!=null).map(String));
        return sets;
      });
    }
    if(gallery){
      await page.screenshot({path:dir+(study?variant+'-':'')+site.key+'.png'});
      assert.ok(scene.relief&&Object.values(scene.counts).some(Boolean),'environment missing '+site.key);
      assert.equal(scene.terrain,['huangpi','forest'].includes(site.key)?'nature-dem':null,site.key);
      if(site.key==='forest')assert.ok(scene.crowns>0);
    }else{
      const play=page.getByLabel('播放回放',{exact:true});if(await play.isVisible())await play.click();
      const cursor=page.getByLabel('回放游标',{exact:true}),before=await cursor.inputValue();row.frames=await frames();row.playbackMoved=before!==await cursor.inputValue();row.memory=await memory();assert.ok(row.playbackMoved);
    }
    save();
    if(group==='G'&&site.key==='reentry'&&scene.terrain)row.alpha=await page.evaluate(inspectAlpha);
    if(!study&&site.key==='huangpi'&&process.argv.includes('--continuity')){
      // Isolated, supported per-source LOD experiment. The DSM source is removed upon leaving this site.
      await page.evaluate(()=>window.siteMap.setSourceTileLodParams(5,1,'nature-dem'));
      await settle();await page.waitForTimeout(1000);
      report.dsmLodTrial=await page.evaluate(()=>{
        const m=window.siteMap,r=m.painter.renderToTexture;
        return {parameters:[5,1],center:m.getCenter().toArray(),height:m.queryTerrainElevation(m.getCenter()),size:r.rttSize,
          stacks:r._stacks.length,resident:Object.values(m.terrain.tileManager._tiles).reduce((n,t)=>n+t.rttObjects.filter(Boolean).length,0)};
      });
      report.dsmLodTrial.frames=await frames(); report.dsmLodTrial.memory=await memory();save();
    }
  }
  if(study&&process.argv.includes('--retained-heap')){
    // Supplemental diagnostic after the original four timed views. The release gates
    // always use untouched samples above. Hold the paused scene fixed across both reads.
    const pause=page.getByLabel('暂停回放',{exact:true});
    if(await pause.isVisible())await pause.click();
    await settle();
    report.heapDiagnostic={before:await memory(),glBefore:await page.evaluate(inspectResources)};
    await main.send('HeapProfiler.collectGarbage');
    report.heapDiagnostic.after=await memory();
    report.heapDiagnostic.glAfter=await page.evaluate(inspectResources);
  }
  if(gallery){
    await dimension.click();
    report.flatReleased=await page.evaluate(()=>{const m=window.siteMap;return ['nature-vector','nature-dem','nature-relief'].every(s=>!m.getSource(s))&&!m.getTerrain()&&!!m.getLayer('roads');});assert.ok(report.flatReleased);
    await page.route('**/geo/nature/**/dem/**',r=>r.fulfill({status:503,body:'acceptance'}));report.intentionalFailure=true;
    await dimension.click();
    await page.waitForFunction(()=>!window.siteMap.getTerrain()&&!!document.querySelector('.nature-controls [role=status]'));
    report.fallback=await page.evaluate(()=>!!window.siteMap.getLayer('nature-water')&&!!window.siteMap.getLayer('roads'));
    await page.unroute('**/geo/nature/**/dem/**');await page.locator('.nature-controls summary').click();
    await page.getByText('重试环境图层',{exact:true}).click();await settle();
    await page.getByLabel('水面与河渠',{exact:true}).uncheck();assert.ok(await page.evaluate(()=>!window.siteMap.getLayer('nature-water')&&!!window.siteMap.getLayer('nature-wood')));
    await page.getByLabel('水面与河渠',{exact:true}).check();
    report.retry=await page.evaluate(()=>window.siteMap.getTerrain()?.source==='nature-dem');assert.ok(report.fallback&&report.retry);
  }
  if(process.argv.includes('--continuity')){
    await page.getByLabel('暂停回放',{exact:true}).click();
    const cursor=page.getByLabel('回放游标',{exact:true});
    await cursor.fill('2136');
    const metrics=()=>page.locator('.metrics strong').allTextContents();
    const before={clock:await cursor.inputValue(),stats:await metrics()};
    report.switches=[];
    const mountainSwitches=study&&process.argv.includes('--mountain-switches');
    if(mountainSwitches){
      await page.evaluate(s=>window.siteMap.jumpTo({center:s.center,zoom:s.z,pitch:45,bearing:12}),sites[11]);
      await settle();
    }
    for(let i=0;i<10;i++){
      await dimension.click();await page.waitForFunction(()=>!window.siteMap.getSource('nature-vector')&&!window.siteMap.getTerrain());
      const flat=mountainSwitches?await page.evaluate(inspectResources):null;
      assert.deepEqual(await metrics(),before.stats);assert.equal(await cursor.inputValue(),before.clock);
      await dimension.click();await settle();
      const restored=await page.evaluate(()=>({canvases:document.querySelectorAll('.map-canvas canvas.maplibregl-canvas').length,...window.siteGL}));
      assert.equal(restored.canvases,1);
      if(mountainSwitches){
        const raised=await page.evaluate(inspectResources);
        assert.ok(flat.terrain.slots===0&&flat.terrain.sharedFbo===0&&!flat.caches['nature-dem']);
        assert.ok(raised.terrain.slots>0&&raised.caches['nature-dem']);
        for(const [id,original] of Object.entries(report.originalContextLimits??{})){
          if(flat.caches[id])assert.equal(flat.caches[id].retiredLimit,original,id+' 2D cache');
          if(raised.caches[id])assert.equal(raised.caches[id].retiredLimit,Math.min(original??2,2),id+' 3D cache');
        }
        Object.assign(restored,{flat,raised});
      }
      report.switches.push(restored);
    }
    await page.getByRole('link',{name:'数据配置',exact:true}).click();
    await page.waitForFunction(()=>!window.siteMap.getSource('nature-vector')&&!window.siteMap.getLayer('wuhan-city-landmarks'));
    await page.getByRole('link',{name:'地图工作台',exact:true}).click();
    await settle();assert.deepEqual(await metrics(),before.stats);assert.equal(await cursor.inputValue(),before.clock);
    report.returned=true;save();
  }
  if(process.argv.includes('--endurance')){
    const cursor=page.getByLabel('回放游标',{exact:true});
    const play=page.getByLabel('播放回放',{exact:true});if(await play.isVisible())await play.click();
    const started=performance.now();report.minutes=[];
    for(let i=1;i<=10;i++){
      await page.waitForTimeout(Math.max(0,started+i*60000-performance.now()-5500));
      const frame=await frames();report.minutes.push({elapsedMs:performance.now()-started,cursor:await cursor.inputValue(),frames:frame,memory:await memory(),...(study?{resources:await page.evaluate(inspectResources)}:{})});save();
    }
    assert.ok(new Set(report.minutes.map(m=>m.cursor)).size>1);
  }
  if(process.argv.includes('--continuity')){
    await page.getByRole('link',{name:'路径规划',exact:true}).click();
    await page.getByRole('button',{name:'可行 · 查看 S2 路线',exact:true}).click();
    await page.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();
    const path=()=>page.evaluate(async()=>{
      const data=await window.siteMap.getSource('competition-synthetic-route').getData();
      return data.geometry.coordinates;
    });
    await page.waitForFunction(()=>!!window.siteMap.getLayer('competition-synthetic-route'));
    const before=await path();await dimension.click();
    assert.deepEqual(await path(),before);await dimension.click();assert.deepEqual(await path(),before);
    report.routeCoordinatesVerified=before.length;assert.ok(before.length>=2);
  }
  assert.deepEqual(report.errors,[]);report.complete=true;
}catch(e){report.failure=e.stack;report.diagnostics=await page.evaluate(()=>({title:document.title,status:document.querySelector('.map-status')?.innerText,notice:document.querySelector('.nature-controls')?.innerText,sources:Object.keys(window.siteMap?.getStyle()?.sources??{}),layers:window.siteMap?.getStyle()?.layers?.map(l=>l.id)})).catch(()=>null);throw e;}
finally{save();await browser.close();server.close();}
