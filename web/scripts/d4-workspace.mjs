import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {chromium} from "@playwright/test";

const site=process.env.D4_URL || "http://127.0.0.1:5316";
const output=process.env.D4_OUTPUT || "../docs/optimization/d4/ordinary";
const browser=await chromium.launch({channel:"msedge"});
const page=await browser.newPage({viewport:{width:1440,height:900}, serviceWorkers:"block"});
page.setDefaultTimeout(90000);
const evidence={browser:browser.version(),site,checks:[],errors:[]};
page.on("pageerror", e=>evidence.errors.push(e.message));
const save=async(check,values={})=>{
  evidence.checks.push({check,...values});
  await writeFile(output+"/workspace.json",JSON.stringify(evidence,null,2));
};
await page.route("**/*",r=>new URL(r.request().url()).origin===site ? r.continue() : r.abort());
const b=name=>page.getByRole("button",{name,exact:true});
const l=name=>page.getByLabel(name,{exact:true});
const tally=page.getByTestId("vehicles").first();
const full=()=>tally.filter({hasText:"2,000"}).waitFor();
const link=name=>page.getByRole("link",{name,exact:true}).first();
try {
  await page.goto(site+"/workspace",{waitUntil:"commit"});
  await full();
  await l("回放游标").fill("28800");
  await l("播放倍速").selectOption("10");
  await b("播放回放").click();
  await page.waitForFunction(()=>Number(document.querySelector('[aria-label="回放游标"]').value)>28803);
  await b("暂停回放").click();
  const cursor=await l("回放游标").inputValue();
  for(const [width,height] of [[1440,900],[1280,720]]){
    await page.setViewportSize({width,height});
    await b("切换二维/三维").click();
    await page.waitForTimeout(450);
    assert.equal(await l("回放游标").inputValue(),cursor);
    await page.screenshot({path:output+"/workspace-"+width+".png"});
    const compact=!(await tally.isVisible());
    const controls=await Promise.all([b("切换二维/三维"),l("回放游标"),compact ? b("选区分析") : tally].map(v=>v.boundingBox()));
    for(const rect of controls)assert.ok(rect && rect.x>=0 && rect.y>=0 && rect.x+rect.width<=width+1 && rect.y+rect.height<=height+1);
    if(compact){
      await b("选区分析").click();await full();
      await page.screenshot({path:output+"/workspace-"+width+"-stats.png"});
      await b("关闭抽屉").click();
    }
    await save("viewport and paused clock",{width,height,cursor,controls,compact});
  }
  await page.setViewportSize({width:1440,height:900});
  await link("数据配置").click();
  await link("地图工作台").click();
  await full();
  assert.equal(await l("回放游标").inputValue(),cursor);
  await page.setViewportSize({width:1440,height:900});
  const fuels=page.locator(".control-section").filter({has:page.getByText("能源类型",{exact:false})}).locator(".chips button");
  const count=await fuels.count();assert.ok(count>=3);
  await fuels.first().click();
  await page.waitForFunction(()=>{const v=Number(document.querySelector('[data-testid=vehicles]')?.textContent.replaceAll(",",""));return v>0 && v<2000});
  const matched=await tally.textContent();
  for(let i=1;i<count;i++)await fuels.nth(i).click();
  await tally.filter({hasText:/^0$/}).waitFor();
  await b("重置所有筛选").click();await full();
  await page.locator(".multi-regions summary").click();
  const regions=page.locator(".multi-range-options input");
  await regions.nth(0).check();await regions.nth(1).check();
  await b("分析范围").filter({hasText:"2 个分析范围"}).waitFor();
  await b("重置所有筛选").click();await full();
  await l("查询起始").selectOption("82800");
  assert.equal(await l("查询结束").inputValue(),"86400");
  assert.ok((await l("查询结束").locator("option").evaluateAll(list=>list.map(o=>+o.value))).every(t=>t>82800 && t<=86400));
  await b("重置所有筛选").click();await full();
  await save("energy matching / empty / reset; two regions; last hour",{matched,restored:await tally.textContent()});
  const oldDate=await l("回放日期").inputValue();
  const nextDate=oldDate==="2026-10-25"?"2026-10-26":"2026-10-25";
  await l("回放日期").fill(nextDate);
  await full();
  await link("对比分析").click();
  await page.waitForFunction(d=>document.querySelector('[aria-label="分析日期"]')?.value===d,nextDate);
  if (process.env.D4_SHARED==="1") {await save("D3 business date handoff",{nextDate});}
  else {
    let injected=false;
    await page.route("**/baseline-index.json.gz",r=>{
      if(injected)return r.continue(); injected=true;
      return r.fulfill({status:503,body:"synthetic test failure"});
    });
    await b("加载基准与政策对比").click();
    await b("重试配对加载").waitFor();
    await b("重试配对加载").click();
    await page.locator("#comparison-reading").waitFor({timeout:180000});
    assert.ok(injected);
    await page.getByText("查看两个方案的完整数据表",{exact:true}).click();
    const pending=page.waitForEvent("download");
    await b("下载对比数据").click();
    const file=await pending;await file.saveAs(output+"/traffic.json");
    const csv=page.waitForEvent("download");
    await b("下载行程对账 CSV").click();
    await (await csv).saveAs(output+"/traffic.csv");
    const reading=page.locator("#comparison-reading");
    const originalCohort=await reading.locator("p").first().innerText();
    const filterStart=performance.now();
    await l("分析车型").selectOption("heavy");
    await l("分析能源").selectOption("unknown");
    await reading.getByText("缺少双侧排放因子",{exact:true}).waitFor();
    const filteredCohort=await reading.locator("p").first().innerText();
    assert.notEqual(filteredCohort,originalCohort);
    const filteredMs=performance.now()-filterStart;
    const resetStart=performance.now();
    await l("分析车型").selectOption("");
    await l("分析能源").selectOption("");
    await page.waitForFunction(expected=>document.querySelector("#comparison-reading p")?.innerText===expected,originalCohort);
    await save("paired truck class and unknown energy, restore full cohort",{filteredCohort,filteredMs,resetMs:performance.now()-resetStart});
    await page.getByRole("combobox",{name:"地图查看情景"}).selectOption("baseline");
    await b("查看变化道路与车流").click();
    await b("播放回放").waitFor();
    const card=page.getByLabel("碳减排效益",{exact:true});
    await page.waitForFunction(()=>Number.isFinite(Number(document.querySelector(".carbon-card")?.dataset.resultKg)));
    const cardKg=Number(await card.getAttribute("data-result-kg"));
    const {readFile}=await import("node:fs/promises");
    const daily=JSON.parse(await readFile(output+"/traffic.json","utf8"));
    assert.ok(Math.abs(cardKg-(daily.baseline.emissionsKg-daily.policy.emissionsKg))<1e-7);
    await save("workspace aggregate reduction matches both activity totals",{cardKg});
    await link("同日车流对比 →").click();
    await l("分析日期").fill(oldDate);
    await b("加载基准与政策对比").waitFor();
    assert.equal(await b("下载对比数据").count(),0);
    await link("地图工作台").click();
    await b("加载基准并估算").click();
    await page.getByTestId("carbon-value").waitFor();
    const energy=page.locator(".control-section").filter({has:page.getByText("能源类型",{exact:false})}).locator(".chips button");
    for(const chip of await energy.all()) if(await chip.getAttribute("aria-pressed")==="true")await chip.click();
    await page.getByTestId("carbon-value").filter({hasText:"数据不足"}).waitFor();
    await save("baseline HTTP 503, retry, export, date invalidation",{oldDate,nextDate});
  }
  assert.deepEqual(evidence.errors,[]);
} catch(error) {
  await save("failed",{message:String(error),page:page.url(),visible:await page.locator("body").innerText().then(x=>x.slice(-1800)).catch(()=>null)});
  throw error;
} finally {await browser.close();}
