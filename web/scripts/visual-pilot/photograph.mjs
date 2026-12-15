// From web/. Use one paused workspace for every camera and every appearance.
import {chromium} from '@playwright/test';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {natureServer} from '../nature/server.mjs';
import {mapProbe,locateSite} from '../hanyang-probe.mjs';
export const out='../docs/3d-city-sandbox/visual-realism-pilot/';
export const center=[114.27754,30.55687];
export const views=[['top',16.67,0,20],['street',17.2,45,20],['reverse',17.2,45,-160]];
export async function openRun(frozen=false){
  const server=natureServer('../tmp/'+(frozen?'nature-p11-context-build':'visual-realism-pilot-build'));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
  await page.addInitScript(mapProbe);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const started=performance.now();
  await page.goto('http://127.0.0.1:'+server.address().port+'/workspace',{waitUntil:'commit'});
  const tiles=JSON.parse(readFileSync('src/map/sandbox/districts.json'));
  await page.getByLabel('播放回放',{exact:true}).waitFor();
  await page.waitForFunction(()=>!!document.querySelector('.map-canvas .maplibregl-canvas')&&!document.querySelector('[aria-label="播放回放"]').disabled);
  const interactiveMs=performance.now()-started;
  await page.getByTestId('vehicles').filter({hasText:'2,000'}).first().waitFor({timeout:100000});
  await page.evaluate(locateSite,tiles);
  await page.getByLabel('切换二维/三维',{exact:true}).click();
  await page.getByLabel('回放游标',{exact:true}).fill('28800');
  await camera(page,views[1]);
  return {browser,page,errors,interactiveMs,started,close:async()=>{await browser.close();server.close();}};
}
export async function camera(page,[,zoom,pitch,bearing]){
  await page.evaluate(c=>window.siteMap.jumpTo(c),{center,zoom,pitch,bearing});
  await page.waitForFunction(()=>{const m=window.siteMap;return !m.isMoving()&&m.getLayer('nature-water')&&window.siteRenderer?.deref()&&['wuhan-lod1-first','nature-vector','nature-relief','buildings','roads'].every(id=>m.getSource(id)&&m.isSourceLoaded(id))&&(m.getZoom()<17||window.siteReady());},null,{timeout:60000});
  await page.waitForTimeout(550);
}
export async function choose(page,mode){
  const summary=page.locator('.nature-controls summary');
  await summary.click();await page.getByLabel('视觉方案对比',{exact:true}).selectOption(mode);
  assert.equal(await page.getByLabel('视觉方案对比',{exact:true}).inputValue(),mode);
  await summary.click();await page.mouse.move(15,15);await page.waitForTimeout(500);
}
export async function snap(page){
  return page.evaluate(async()=>{
    const m=window.siteMap,scene=window.siteScene.deref();
    const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('');
    const layers=m.getStyle().layers;
    const ids=async ls=>{
      const fs=m.queryRenderedFeatures({layers:ls});
      const keys=[...new Set(fs.map(f=>JSON.stringify([f.source,f.properties.uid??f.properties.osm_id??f.id,f.geometry])) )].sort();
      return {count:keys.length,hash:await digest(keys)};
    };
    const deck=m._controls.find(c=>c._deck)?._deck;
    const heads=deck?.props.layers.flat(Infinity).find(l=>l?.id==='traffic-heads');
    const positions=heads?Array.from(heads.props.data,p=>[p.vehicleId,heads.props.getPosition(p)]):[];
    const route=m.getSource('competition-synthetic-route');
    return {center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing(),clock:document.querySelector('[aria-label="回放游标"]').value,
      stats:[...document.querySelectorAll('.metrics strong')].map(e=>e.textContent),buildings:await ids(layers.filter(l=>l.type==='fill-extrusion').map(l=>l.id)),
      waterGreen:await ids(['nature-water','nature-basin','nature-channel','nature-wood','nature-green','nature-park']),terrain:m.getTerrain(),relief:m.getLayer('nature-relief')?.source,
      heads:positions.length,positions:await digest(positions),route:route?await digest(await route.getData()):null,
      light:m.getLight(),lights:scene.children.filter(o=>o.isLight).map(o=>[o.type,o.intensity,o.position.toArray()]),scene:scene.uuid,
      resources:{...window.siteGL},canvases:document.querySelectorAll('.maplibregl-canvas').length};
  });
}
async function gallery(frozen){
  const name=frozen?'frozen':'gallery';
  if(frozen&&existsSync(out+'frozen.json'))throw Error('Frozen A already captured');
  const run=await openRun(frozen),shots=[];const {page}=run;
  try{
    for(const view of views){
      await camera(page,view);
      for(const mode of frozen?['M2']:['A','B','C','A-return']){
        if(!frozen)await choose(page,mode.startsWith('A')?'A':mode);
        await page.mouse.move(15,15);
        const state=await snap(page),file=mode+'-'+view[0]+'.png';
        await page.screenshot({path:out+'screenshots/'+file});
        shots.push({mode,view:view[0],file,...state});
      }
    }
    assert.deepEqual(run.errors,[]);
    writeFileSync(out+name+'.json',JSON.stringify({version:run.browser.version(),shots,errors:run.errors},null,2));
  }finally{await run.close();}
}
if(process.argv.includes('--frozen')||process.argv.includes('--gallery'))await gallery(process.argv.includes('--frozen'));
