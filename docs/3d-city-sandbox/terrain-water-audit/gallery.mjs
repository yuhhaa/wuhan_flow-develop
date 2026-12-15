import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
import {auditServer} from "./server.mjs";
const {chromium}=createRequire(new URL("../../../web/package.json",import.meta.url))("@playwright/test");
const dir=fileURLToPath(new URL("./screenshots/",import.meta.url));
mkdirSync(dir,{recursive:true});
const sites=JSON.parse(readFileSync("../tmp/terrain-water-audit/views/index.json","utf8"));
const server=auditServer();await new Promise(r=>server.listen(0,"127.0.0.1",r));
const root="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({channel:"msedge",args:["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]});
const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:"block"});
const record={browser:browser.version(),viewport:[1440,900],scenes:[],errors:[],bad:[]};
page.on("pageerror",e=>record.errors.push(e.message));
page.on("response",r=>{if(r.url().includes("/audit/")&&!r.ok())record.bad.push([r.url().split("/audit/")[1],r.status()]);});
try{
  await page.goto(root+"/workspace");
  await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:90000});
  await page.getByLabel("切换二维/三维",{exact:true}).click();
  for(const site of sites){
    const t=performance.now();
    await page.evaluate(async key=>{await window.auditView.show(key);},site.key);
    await page.waitForFunction(()=>{const m=window.auditView.map;return m.isSourceLoaded("audit-env")&&m.isSourceLoaded("audit-relief")&&!m.isMoving()&&
      (!m.getTerrain()||m.queryTerrainElevation(m.getCenter())>0);},null,{timeout:40000});
    await page.evaluate(()=>new Promise(resolve=>{const m=window.auditView.map;m.once("idle",resolve);m.triggerRepaint();}));
    const state=await page.evaluate(()=>{
      const m=window.auditView.map, counts={};
      for(const f of m.queryRenderedFeatures({layers:["audit-water","audit-green","audit-wood","audit-park","audit-channel"]})){
        (counts[f.properties.class]??=new Set()).add(f.properties.uid);
      }
      const requests=performance.getEntriesByType("resource").filter(e=>e.name.includes("/audit/tiles/"));
      return {visible:Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v.size])),terrain:m.getTerrain()?.source??null,
        demCompletedRequestsCumulative:requests.length,demBodyBytesCumulative:requests.reduce((a,e)=>a+e.encodedBodySize,0),
        pageHeapBytes:performance.memory?.usedJSHeapSize,
        center:m.getCenter().toArray(),z:m.getZoom(),pitch:m.getPitch(),centerElevation:m.queryTerrainElevation(m.getCenter()),
        buildings:m.getLayer("wuhan-lod1-first-near")!==undefined,
        buildingIDs:new Set(m.queryRenderedFeatures({layers:m.getStyle().layers.filter(l=>l.type==="fill-extrusion").map(l=>l.id)}).map(f=>f.properties.uid??f.properties.osm_id).filter(Boolean)).size};
    });
    assert.equal(state.terrain,site.key==="huangpi"?"audit-dem":null,site.key);
    assert.ok(Object.keys(state.visible).length>0,site.key);
    await page.locator('select[aria-label="环境审查样区"]').selectOption(site.key);
    record.scenes.push({...site,...state,wallToIdleMs:Math.round(performance.now()-t)});
    await page.screenshot({path:dir+site.key+".png"});
    writeFileSync(dir+"views.json",JSON.stringify(record,null,2));
  }
  await page.getByRole("button",{name:"恢复工作台"}).click();
  await page.getByLabel("切换二维/三维",{exact:true}).click();
  record.fallback2D=await page.evaluate(()=>{const m=window.auditView.map;return !m.getTerrain()&&!m.getSource("audit-dem")&&!m.getSource("audit-env")&&!!m.getLayer("roads");});
  assert.deepEqual(record.bad,[]);assert.deepEqual(record.errors,[]);
  // Reload the map and intercept fresh requests to test loss of terrain data.
  await page.reload();await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:90000});
  await page.getByLabel("切换二维/三维",{exact:true}).click();
  await page.route("**/audit/tiles/**",route=>route.fulfill({status:503,body:"test"}));
  await page.evaluate(async()=>{await window.auditView.show("huangpi");});
  await page.waitForFunction(()=>!window.auditView.map.getTerrain()&&document.body.innerText.includes("高程瓦片不可用"),null,{timeout:18000});
  record.failedDemKeepsWater=await page.evaluate(()=>!!window.auditView.map.getLayer("audit-water")&&!!window.auditView.map.getLayer("roads"));
  const play=page.getByLabel("播放回放",{exact:true}), cursor=page.getByLabel("回放游标",{exact:true});
  const before=await cursor.inputValue();await play.click();await page.waitForFunction(v=>document.querySelector('[aria-label="回放游标"]').value!==v,before);
  record.playAfterFallback=true;
  assert.ok(record.fallback2D&&record.failedDemKeepsWater);
  record.complete=true;
}catch(e){record.failure=e.message;throw e;}
finally{writeFileSync(dir+"views.json",JSON.stringify(record,null,2));await browser.close();server.close();}
