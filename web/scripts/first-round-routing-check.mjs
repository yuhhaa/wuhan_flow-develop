import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const site = process.env.D4_URL || "http://127.0.0.1:" + server.httpServer.address().port;
const browser = await chromium.launch({channel:"msedge"});
try {
  let page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const button = name => page.getByRole("button",{name,exact:true});
  async function download(name) {
    const pending = page.waitForEvent("download");
    await button(name).click();
    return readFile(await (await pending).path(), "utf8");
  }
  await page.goto(site+"/routing");
  await button("可行 · 查看 S1 路线").waitFor();
  assert.match(await page.locator(".route-reading").innerText(), /16\.25/);
  await page.getByText(/S1 的优化目标为距离最短/).waitFor();
  await button("可行 · 查看 S2 路线").click();
  await page.getByText(/同一条 S2 路线若按原时刻发车/).waitFor();
  const evidence = await page.getByText(/同一条 S2 路线若按原时刻发车/).innerText();
  assert.match(evidence,/18:58:55/);
  assert.match(evidence,/19:00:00/);
  assert.match(evidence,/19:00:00\.256/);
  await page.getByText(/S2 的优化目标为估算 CO₂ 最低/).waitFor();
  await page.getByText(/场站等待用量按 0 L\/h/).waitFor();
  await page.getByText(/已找到合规方案，尚未证明最优/).waitFor();
  await page.getByText("实验技术信息与溯源",{exact:true}).click();
  const experiment=JSON.parse(await download("导出本次实验 JSON"));
  assert.equal(experiment.request.searchVersion,"event-label-v3");
  assert.equal(experiment.timingEvidence.release,68400);
  assert.equal(experiment.outcomes[2].plan.waitS,65);
  assert.ok(experiment.outcomes[2].plan.edgeIds.includes(experiment.timingEvidence.edge));
  await button("播放路线").click();
  const slider = page.getByLabel("路线回放进度");
  await page.waitForFunction(() => +document.querySelector('[aria-label="路线回放进度"]').value > 67501);
  await button("暂停路线").click();
  assert.equal(+await slider.getAttribute("min"),67500);
  assert.ok(Math.abs(+await slider.getAttribute("max")-68996.355074)<1e-4);
  await page.getByText("配送时间与绕行约束",{exact:true}).click();
  await page.getByLabel("放行安全余量",{exact:true}).selectOption("60");
  await button("计算路径").click();
  await button("可行 · 查看 S2 路线").click();
  assert.match(await page.locator(".route-reading").innerText(), /18:47:05/);
  assert.match(await page.getByText(/同一条 S2 路线若按原时刻发车/).innerText(), /19:01:00/);
  await page.getByText(/稳健方案采用 60 秒/).waitFor();
  await button("政策设置").click();
  await page.getByRole("checkbox",{name:"启用",exact:true}).first().uncheck();
  await button("应用政策并重新计算").click();
  await button("可行 · 查看 S1 路线").click();
  assert.match(await page.locator(".route-reading").innerText(), /13\.17/);
  await button("政策设置").click();
  await page.getByRole("checkbox",{name:"启用",exact:true}).first().check();
  await button("应用政策并重新计算").click();
  await button("可行 · 查看 S2 路线").click();
  assert.match(await page.getByText(/同一条 S2 路线若按原时刻发车/).innerText(), /19:01:00/);
  const technical=page.locator("details").filter({has:page.getByText("实验技术信息与溯源",{exact:true})});
  if (!await technical.evaluate(el=>el.open)) await technical.locator("summary").click();
  const applied=JSON.parse(await download("导出本次实验 JSON"));
  assert.equal(applied.request.releaseMarginS,60);
  assert.equal(applied.request.customPolicy.rules[0].enabled,true);
  assert.equal(applied.timingEvidence.release,68400);
  assert.equal(applied.outcomes[2].plan.waitS,125);
  if(process.env.D4_OUTPUT){
    const key=page.locator("details.map-key");
    await key.locator("summary").click();
    await button("定位起点等待").click();
    assert.equal(+await slider.inputValue(),applied.request.departure);
    assert.match(await page.locator(".route-transport output").innerText(),/场站等待/);
    await button("定位绕行路段").click();
    await page.getByRole("link",{name:"全天合成车流对比",exact:true}).click();
    await page.getByRole("link",{name:"返回这笔运输的 S0 / S1 / S2",exact:true}).click();
    await page.locator('.route-reading[data-scenario="2"]').waitFor();
    assert.match(await page.locator(".route-reading").innerText(),/18:47:05/);
  }
  if(process.env.D4_OUTPUT) {
    await writeFile(process.env.D4_OUTPUT+"/pair0.json",JSON.stringify([experiment,applied].map(r=>({request:r.request,waitS:r.outcomes[2].plan.waitS,timingEvidence:r.timingEvidence})),null,2));
  }
  const ref=JSON.parse(await readFile("../docs/optimization/round2/runs.json","utf8")).records
    .find(r=>r.task==="1/light/fuel/67500");
  await page.goto(site+"/routing?"+new URLSearchParams({request:JSON.stringify({...ref.input,searchVersion:"event-label-v3"})}));
  await button("可行 · 查看 S2 路线").click();
  const [a,b]=ref.v3.outcomes.slice(1).map(o=>o.plan);
  await page.getByText(new RegExp(`少行驶 ${((a.km-b.km)*1000).toFixed(1)} 米，晚到 ${(b.arrive-a.arrive).toFixed(1)} 秒`)).waitFor();
  await page.goto(site+"/assessment?view=custom");
  await button("开始分析").click();
  const summary = JSON.parse(await download("下载实验结果"));
  const csv = await download("下载摘要 CSV");
  if(process.env.D4_OUTPUT){
    const dir=process.env.D4_OUTPUT;
    await writeFile(dir+"/multi-summary.json",JSON.stringify(summary,null,2));
    await writeFile(dir+"/multi-summary.csv",csv);
    await writeFile(dir+"/multi-ui.json",JSON.stringify({displayed:await page.locator(".evaluation-spread").innerText(),pairUi:await page.locator("p").filter({hasText:/^S[12]−S[01]：共同完成/}).allTextContents()}));
    await page.locator(".evaluation-spread").screenshot({path:dir+"/multi-comparison.png"});
    await page.getByText("保存与打开实验",{exact:true}).click();
    await writeFile(dir+"/multi-batch.json",await download("导出完整复现文件（JSON）"));
  }
  for (const {方案, 总任务数, 完成率, ...counts} of summary.方案状态) {
    assert.equal(Object.values(counts).reduce((a,b)=>a+b), 总任务数);
    assert.equal(完成率, counts.成功完成/总任务数);
    for (const [k,n] of Object.entries(counts)) assert.ok(csv.includes([方案,k,n].join(",")));
  }
  for (const [label,obj] of [["S1−S0",summary.政策相对基准],["S2−S1",summary.优化相对政策]])
    for (const [k,v] of Object.entries(obj)) assert.ok(csv.includes([label,k,v].join(",")));
  assert.deepEqual(errors,[]);
  if(process.env.D4_OUTPUT){
    await page.close();
    page = await browser.newPage({viewport:{width:1440,height:900}});
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(60000);
    const start=performance.now();
    await page.goto(site+"/routing");
    await button("可行 · 查看 S2 路线").click();
    await button("播放路线").click();
    await button("暂停路线").click();
    await page.getByRole("link",{name:"对多项任务开始实验",exact:true}).click();
    await button("开始分析").click();
    await download("下载摘要 CSV");
    const elapsedMs=performance.now()-start;
    assert.ok(elapsedMs<180000);
    await writeFile(process.env.D4_OUTPUT+"/demo.json",JSON.stringify({elapsedMs,browser:browser.version(),steps:["routing","S2","play","pause","linked batch","compute","CSV"]},null,2));
    await page.goto(site+"/assessment?view=energy");
    await page.getByText("实验技术信息与溯源",{exact:true}).click();
    const archive=JSON.parse(await download("导出评估 JSON"));
    assert.equal(Object.keys(archive.tasks).length,archive.totalTasks);
    assert.deepEqual(errors,[]);
  }
  console.log("PASS: S1/S2, release evidence, playback, policy reapply, JSON/CSV counts and paired denominators.");
} finally {
  await browser.close();
  await server.close();
}
