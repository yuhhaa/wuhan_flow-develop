import {createRequire} from "node:module";
import {writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {auditServer} from "./server.mjs";
const {chromium}=createRequire(new URL("../../../web/package.json",import.meta.url))("@playwright/test");
const server=auditServer();await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({channel:"msedge"}),page=await browser.newPage({viewport:{width:1440,height:900}});
const result={errors:[]};page.on("pageerror",e=>result.errors.push(e.message));
try{
  await page.goto("http://127.0.0.1:"+server.address().port+"/workspace");
  await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:90000});
  const state=()=>page.evaluate(()=>({mesh:window.auditView.map?.getTerrain()?.source??null,pitch:window.auditView.map?.getPitch(),water:!!window.auditView.map?.getLayer("audit-water")}));
  await page.evaluate(async()=>{await window.auditView.show("huangpi");});
  result.from2D=await state();assert.deepEqual(result.from2D,{mesh:null,pitch:0,water:true});
  await page.getByLabel("切换二维/三维",{exact:true}).click();
  await page.evaluate(async()=>{await window.auditView.show("huangpi");});
  await page.waitForFunction(()=>window.auditView.map.queryTerrainElevation(window.auditView.map.getCenter())>0);
  result.from3D=await state();assert.equal(result.from3D.mesh,"audit-dem");
  await page.getByLabel("切换二维/三维",{exact:true}).click();
  await page.waitForFunction(()=>Math.abs(window.auditView.map.getPitch())<0.01&&!window.auditView.map.isMoving());
  result.returned=await state();assert.equal(result.returned.mesh,null);assert.equal(result.returned.water,false);
  await page.getByRole("link",{name:"路径规划",exact:true}).first().click();
  await page.locator("#audit-workspace-tools").waitFor({state:"hidden"});
  result.hiddenOnPlanner=true;assert.deepEqual(result.errors,[]);
  writeFileSync(new URL("screenshots/mode-check.json",import.meta.url),JSON.stringify(result,null,2));
}finally{await browser.close();server.close();}
