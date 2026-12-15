// Public basemap only. The workspace runs the fixed synthetic fleet.
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {chromium} from "@playwright/test";
import {locateSite} from "../hanyang-probe.mjs";
const root="http://127.0.0.1:5268",dir="../docs/3d-city-sandbox/lod1-release/evidence/";
const browser=await chromium.launch({channel:"msedge"});
const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:"block"});
const record={browser:browser.version(),externalOK:0,externalFailed:0,complete:false};
try{
  await page.route(/^https?:/,r=>{
    const u=new URL(r.request().url());
    return u.origin===root||u.origin==="https://tiles.openfreemap.org"?r.continue():r.abort();
  });
  page.on("response",r=>{if(r.url().startsWith("https://tiles.openfreemap.org/")&&r.ok())record.externalOK++;});
  page.on("requestfailed",r=>{if(r.url().startsWith("https://tiles.openfreemap.org/"))record.externalFailed++;});
  await page.goto(root+"/workspace",{waitUntil:"commit"});
  await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:60000});
  await page.evaluate(locateSite,[]);
  const point=[114.319,30.554];
  const view=p=>page.evaluate(center=>{window.siteMap.jumpTo({center,zoom:16.8,bearing:12,pitch:45});},p);
  const counts=()=>page.evaluate(()=>{
    const m=window.siteMap;
    return {online:m.queryRenderedFeatures({layers:["base-buildings"]}).length,
      unfilteredSourceFragments:m.querySourceFeatures("basemap",{sourceLayer:"building"}).length,
      local:m.getLayer("wuhan-lod1-first-near")?new Set(m.queryRenderedFeatures({layers:["wuhan-lod1-first-near"]}).map(f=>f.properties.uid)).size:0};
  });
  await view(point);
  const haveBase=()=>page.waitForFunction(()=>window.siteMap.queryRenderedFeatures({layers:["base-buildings"]}).length>0,null,{timeout:25000});
  await haveBase();record.before=await counts();
  const toggle=page.getByLabel("切换二维/三维",{exact:true});
  await toggle.click();
  await page.waitForFunction(()=>{const m=window.siteMap,id="wuhan-lod1-first-near";return m.getLayer(id)&&m.getPaintProperty(id,"fill-extrusion-opacity")>0&&
    m.queryRenderedFeatures({layers:[id]}).length>0&&!m.queryRenderedFeatures({layers:["base-buildings"]}).length;});
  record.inside=await counts();assert.ok(record.inside.unfilteredSourceFragments>0);
  await page.screenshot({path:dir+"online-core.png"});
  await view([114.4072,30.479]);await haveBase();record.outside=await counts();
  await toggle.click();await view(point);await haveBase();record.restored=await counts();
  assert.ok(record.externalOK>0);record.complete=true;
}catch(e){record.reason=e.message.split("\n")[0];process.exitCode=1;}
finally{await writeFile(dir+"online.json",JSON.stringify(record,null,2));await browser.close();console.log(record);}
