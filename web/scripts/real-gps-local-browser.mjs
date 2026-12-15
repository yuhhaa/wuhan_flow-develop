import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { createServer } from "vite";
const root = "../private/private-test-data/real-gps-sample";
const input = JSON.parse(
  await fs.readFile(root + "/real_gps_import.json", "utf8"),
);
const quality = JSON.parse(await fs.readFile(root + "/quality.json", "utf8"));
const origin = Date.parse(input.origin);
const evidence = await fs.mkdtemp(root + "/browser-phase4-");
process.env.WF_LOCAL_GPS_MANIFEST=resolve(root,"local-manifest.json");
const server=await createServer({server:{host:"127.0.0.1",port:0},logLevel:"error"});
await server.listen();
const site="http://127.0.0.1:"+server.httpServer.address().port;
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 },serviceWorkers:"block" });
page.setDefaultTimeout(45000);
const errors = [],
  external = [],
  checks = [],
  posts = [];
await page.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== site) {
    external.push(url.hostname);
    return route.abort();
  }
  if (route.request().method() === "POST")
    posts.push({
      path: url.pathname,
      keys: Object.keys(JSON.parse(route.request().postData() || "{}")),
    });
  return route.continue();
});
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const shot = (name) =>
  page.screenshot({ path: evidence + "/" + name + ".png" });
async function frame() {
  return page.locator(".map-canvas").evaluate((el) => {
    const overlay = el.__wuhanOverlay;
    const layer = overlay._deck.props.layers.find(
      (l) => l.id === "traffic-heads",
    );
    const items = layer?.props.data ?? [];
    const data = items.map((p) => ({
      id: p.id,
      position: layer.props.getPosition(p),
    }));
    const app = el.__wuhanApp.getState(),
      clock = el.__wuhanClock;
    return {
      data,
      source: app.worldSnapshot.source_kind,
      time: clock.time,
      loop: clock.loop,
    };
  });
}
try {
  await page.goto(site+"/datasets");
  await page.locator(".tabular-import summary").click();
  await page
    .getByLabel("跨格式文件")
    .setInputFiles(root + "/real_gps_import.json");
  assert.equal(
    await page.getByLabel("导入时间基准").inputValue(),
    input.origin.slice(0, 16),
  );
  assert.equal(await page.getByLabel("导入时间单位").inputValue(), "formatted");
  assert.equal(await button("保存字段映射").count(),0);
  await page.getByLabel("核对字段：匿名车辆ID").selectOption("vehicle_token");
  await page.getByLabel("确认坐标时间与速度约定").check();
  await button("校验跨格式草稿").click();
  await page.getByText(/本机文件指纹已核验/).waitFor();
  await page.getByLabel("导入路线二维预览").waitFor();
  await button("取消导入").click();
  assert.equal(await button("确认启用并设为当前数据集").count(),0);
  await button("校验跨格式草稿").click();
  await page.getByText(/本机文件指纹已核验/).waitFor();
  await page.waitForTimeout(700);
  await shot("import-preview");
  await page.getByLabel("确认导入警告").check();
  await button("确认启用并设为当前数据集").click();
  await page
    .getByRole("heading", { name: "本地真实GPS测试", exact: true })
    .waitFor();
  await page.waitForFunction(
    () =>
      !!document
        .querySelector(".map-canvas")
        ?.__wuhanOverlay?._deck.props.layers.find(
          (l) => l.id === "traffic-heads",
        )?.props.data.length,
  );
  let before = await frame();
  assert.equal(before.source, "observed");
  assert.equal(before.loop, false);
  assert.equal(before.data.length, quality.vehicles);
  assert.ok(before.data.every((p) => /^REAL-T\d{3}$/.test(p.id)));
  checks.push(
    "file mapping, validation, preview, activation, observed source, anonymous IDs, no looping",
  );
  await shot("map-replay");
  await page.getByLabel("本地真实GPS测试",{exact:true}).screenshot({path:evidence+"/replay-panel.png"});
  await page
    .getByRole("checkbox", { name: "显示原始观测点", exact: true })
    .uncheck();
  await page
    .getByRole("checkbox", { name: "显示原始观测点", exact: true })
    .check();
  const count = await page
    .locator(".map-canvas")
    .evaluate(
      (el) =>
        el.__wuhanMap
          .getStyle()
          .sources[
            "local-observations"
          ].data.features.filter((f) => f.geometry.type === "Point").length,
    );
  assert.equal(count, quality.points);
  await page.getByText("查看原始观测记录", { exact: true }).click();
  assert.equal(
    await page.locator(".local-observation-records tbody tr").count(),
    quality.points,
  );
  await shot("observations");
  checks.push("original observed points and original time/speed table");
  await page.getByLabel("播放倍速", { exact: true }).selectOption("10");
  await page.getByLabel("播放回放", { exact: true }).click();
  await page.waitForTimeout(1200);
  await page.getByLabel("暂停回放", { exact: true }).click();
  let after = await frame();
  assert.ok(after.time > before.time);
  assert.notDeepEqual(after.data[0].position, before.data[0].position);
  const paused = after.time;
  await page.waitForTimeout(250);
  assert.equal((await frame()).time, paused);
  const mid = (Date.parse(quality.quality[0].start) - origin) / 1000 + 600;
  await page.getByLabel("回放游标", { exact: true }).fill(String(mid));
  after = await frame();
  assert.ok(Math.abs(after.time - mid) < 0.01);
  checks.push("play, pause and time slider seek");
  const persisted = await page.evaluate(() =>
    [...Array(localStorage.length)]
      .map((_, i) => localStorage.getItem(localStorage.key(i)))
      .join("|"),
  );
  assert.ok(!persisted.includes("REAL-T001"));
  assert.ok(!persisted.includes("local_real_gps_"));
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [680, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    await shot("map-" + width);
    assert.ok(await page.getByLabel("播放回放",{exact:true}).isVisible());
    const box=await page.getByLabel("本地真实GPS测试",{exact:true}).boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=width+1 && box.y>=0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "查看主样本的离线压缩与候选 OD 结果", exact: true }).click();
  await button("查看本地GPS压缩与OD结果").click();
  await page.getByText(/原始观测 121 点/).waitFor();
  await shot("compression-od");
  await page
    .getByLabel("本地真实GPS压缩与OD结果", { exact: true })
    .screenshot({ path: evidence+"/processing-panel.png" });
  checks.push(
    "local real-data compression summary and honest no-OD conclusion",
  );
  await page.reload();
  assert.equal(
    await page
      .locator(".active-config")
      .getByText("本地真实GPS测试", { exact: true })
      .count(),
    0,
  );
  checks.push("refresh requires reimport; no precise observation persistence");
  const gapFile=JSON.parse(await fs.readFile(root+"/real_gps_gap_import.json","utf8"));
  await page.locator(".tabular-import summary").click();
  await page.getByLabel("跨格式文件").setInputFiles(root+"/real_gps_gap_import.json");
  await page.getByLabel("确认坐标时间与速度约定").check();
  await button("校验跨格式草稿").click();
  await page.getByText(/本机文件指纹已核验/).waitFor();
  await page.getByLabel("确认导入警告").check();
  await button("确认启用并设为当前数据集").click();
  await page.getByRole("heading",{name:"本地真实GPS测试",exact:true}).waitFor();
  const gap=gapFile.gaps[0];
  const midpoint=((Date.parse(gap.from)+Date.parse(gap.to))/2-Date.parse(gapFile.origin))/1000;
  await page.getByLabel("回放游标",{exact:true}).fill(String(midpoint));
  await page.waitForTimeout(150);
  assert.equal((await frame()).data.length,0);
  await shot("real-sampling-gap");
  await page.getByLabel("回放游标",{exact:true}).fill(String((Date.parse(gap.to)-Date.parse(gapFile.origin))/1000+1));
  await page.waitForFunction(()=>document.querySelector(".map-canvas").__wuhanOverlay._deck.props.layers.find(l=>l.id==="traffic-heads").props.data.length===1);
  checks.push("second real vehicle sample: no head inside actual sampling gap; resumes at next observation");
  await button("返回合成车流演示").click();
  await page.waitForFunction(()=>{
    const el=document.querySelector(".map-canvas");
    return el?.__wuhanApp?.getState().active?.manifest.source_kind==="synthetic"
      && !el.__wuhanMap.getSource("local-observations");
  });
  assert.equal(await page.getByRole("heading",{name:"本地真实GPS测试",exact:true}).count(),0);
  checks.push("switch back to synthetic replay clears observed layer and panel");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  assert.ok(
    posts.every(
      (p) => p.path === "/api/local-observations" && p.keys.join() === "sha256",
    ),
  );
} finally {
  await fs.writeFile(
    evidence + "/verification.json",
    JSON.stringify(
      { browser: browser.version(), checks, errors, external, posts },
      null,
      2,
    ),
  );
  await browser.close();
  await server.close();
}
