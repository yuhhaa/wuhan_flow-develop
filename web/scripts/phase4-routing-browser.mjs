import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const cases = (await read("../docs/optimization/round3/after-scenarios.json"))
  .records;
const net = await read("public/geo/citywide-network.json");
const bridge = net.ways.find((w) => w.id === "osm-28908192");
const server = process.env.D4_URL ? null : await preview({
  preview: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
const site = process.env.D4_URL || "http://127.0.0.1:" + server.httpServer.address().port;
const output = process.env.D4_OUTPUT;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(90000);
  const errors = [],
    checks = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function download(name) {
    const file = page.waitForEvent("download");
    await button(name).click();
    return readFile(await (await file).path(), "utf8");
  }
  async function experiment() {
    const details = page
      .locator("details")
      .filter({ has: page.getByText("实验技术信息与溯源", { exact: true }) });
    if (!(await details.evaluate((el) => el.open)))
      await details.locator("summary").click();
    return JSON.parse(await download("导出本次实验 JSON"));
  }
  for (const id of [
    "local",
    "long-cross-district",
    "wrong-direction-neighbours",
    "disconnected",
    "before-start-occupancy",
    "yangtze-bridge",
  ]) {
    const expected = cases.find((r) => r.id === id);
    await page.goto(
      site +
        "/routing?" +
        new URLSearchParams({ request: JSON.stringify(expected.q) }),
    );
    await page.locator(".route-reading").waitFor();
    const r = await experiment();
    for (const [i, o] of r.outcomes.entries()) {
      assert.equal(o.status, expected.outcomes[i].status);
      if (o.plan)
        assert.deepEqual(o.plan.edgeIds, expected.outcomes[i].plan.edges);
    }
    if (id === "disconnected") assert.match(r.networkDiagnosis, /互不相连/);
    checks.push({ id, status: r.outcomes.map((o) => o.status) });
  }
  // Project two interior positions using the visible end markers of the public bridge.
  // Marker anchor and pixel offset are part of the RouteMap UI.
  await button("地图选起点").click();
  const map = page.locator(".route-map");
  await map.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const box = await map.boundingBox();
  const pixels = [];
  for (const el of await page.locator(".route-endpoint").all()) {
    const b = await el.boundingBox();
    pixels.push([b.x - box.x - 12, b.y - box.y + b.height / 2 + 6]);
  }
  assert.equal(pixels.length, 2);
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const coords = bridge.coordinates,
    a = coords[0],
    z = coords.at(-1);
  const project = ([lng, lat]) => ({
    x:
      pixels[0][0] +
      ((lng - a[0]) / (z[0] - a[0])) * (pixels[1][0] - pixels[0][0]),
    y:
      pixels[0][1] +
      ((merc(lat) - merc(a[1])) / (merc(z[1]) - merc(a[1]))) *
        (pixels[1][1] - pixels[0][1]),
  });
  const mid = (i) =>
    project(coords[i].map((x, j) => (x + coords[i + 1][j]) / 2));
  // Try points across the river; its near bank also has registered roads.
  for (const offset of [60, -60, 95, -95, 125, -125]) {
    const water = mid(8);
    water.y += offset;
    if (water.y < 5 || water.y > box.height - 5) continue;
    await map.click({ position: water });
    await page.waitForFunction(
      () =>
        /确认下方道路|未覆盖|没有可接入|请重新选点/.test(
          document.querySelector(".map-stop-controls")?.innerText || "",
        ),
      null,
      { timeout: 10000 },
    );
    if (
      await page
        .locator(".map-stop-controls")
        .getByText(/未覆盖|没有可接入/)
        .count()
    )
      break;
  }
  assert.match(
    await page.locator(".map-stop-controls").innerText(),
    /未覆盖|没有可接入/,
  );
  assert.equal(await button("使用此位置").count(), 0);
  for (const [end, segment] of [
    ["起点", 4],
    ["终点", 12],
  ]) {
    if (end === "终点") await button("地图选终点").click();
    await map.click({ position: mid(segment) });
    const select = page.getByLabel("吸附道路");
    await select.waitFor();
    const labels = await select.locator("option").allTextContents();
    const option = labels.find(
      (t) => t.includes("武汉长江大桥") && /向西/.test(t),
    );
    assert.ok(option, JSON.stringify(labels));
    await select.selectOption({ label: option });
    await button("使用此位置").click();
    assert.equal(await page.locator(".route-reading").count(), 0);
  }
  await page.getByLabel("车辆类型", { exact: true }).selectOption("heavy");
  const d4 = !!await button("交换起终点").count();
  if(d4){
    const endpoints=()=>Promise.all(["起点","终点"].map(v=>page.getByLabel(v,{exact:true}).inputValue()));
    const before=await endpoints();
    await button("交换起终点").click();
    assert.deepEqual(await endpoints(),before.slice().reverse());
    assert.equal(await page.locator(".map-stop-controls small").filter({hasText:"吸附"}).count(),2);
    await button("撤销选点").click();
    assert.deepEqual(await endpoints(),before);
  }
  await page.getByLabel("计划发车时间（上海）").fill(d4?"09:23:17":"09:23");
  await button("计算路径").click();
  await button("可行 · 查看 S0 路线").waitFor();
  const single = await experiment();
  if (output) {
    await writeFile(output+"/single.json", JSON.stringify(single,null,2));
    await page.locator(".route-map").screenshot({path:output+"/bridge.png"});
  }
  assert.match(single.request.origin, /^pick:osm-28908192:/);
  assert.match(single.request.destination, /^pick:osm-28908192:/);
  assert.ok(single.outcomes[0].plan.edgeIds.some((id) => id.includes("@")));
  await page.getByRole("link", { name: "对多项任务开始实验" }).click();
  await button("开始分析").click();
  await page.getByText("计算完成", { exact: true }).waitFor();
  await page.getByText("保存与打开实验", { exact: true }).click();
  const batch = JSON.parse(await download("导出完整复现文件（JSON）"));
  const [row] = batch.variants[0].rows;
  assert.equal(batch.variants[0].rows.length, 1);
  assert.deepEqual(row.request, single.request);
  for (const [i, o] of row.outcomes.entries()) {
    assert.equal(o.plan ? "feasible" : o.status, single.outcomes[i].status);
    assert.equal(
      o.routeHash,
      createHash("sha256")
        .update(JSON.stringify(single.outcomes[i].plan.edgeIds))
        .digest("hex"),
    );
    for (const [key, value] of Object.entries(o.plan))
      assert.equal(value, single.outcomes[i].plan[key]);
  }
  const summary = JSON.parse(await download("下载实验结果"));
  const csv = await download("下载摘要 CSV");
  if (output) {
    await writeFile(output+"/batch.json", JSON.stringify(batch,null,2));
    await writeFile(output+"/summary.json", JSON.stringify(summary,null,2));
    await writeFile(output+"/summary.csv", csv);
    await page.locator(".evaluation-spread").first().screenshot({path:output+"/comparison.png"});
  }
  for (const [name, values] of [
    ["S1−S0", summary.政策相对基准],
    ["S2−S1", summary.优化相对政策],
  ]) {
    assert.equal(values.共同完成任务数, 1);
    assert.equal(values.双侧可核算数, 1);
    for (const [k, v] of Object.entries(values))
      assert.ok(csv.includes([name, k, v].join(",")));
  }
  if (d4) {
    assert.equal(row.request.departure,9*3600+23*60+17);
    assert.equal(summary.任务明细.length,3);
    assert.ok(csv.includes(row.id+"/S2"));
    const displayed=await page.locator(".evaluation-spread").innerText();
    const pairUi=await page.locator("p").filter({hasText:/^S[12]−S[01]：共同完成/}).allTextContents();
    if(output) await writeFile(output+"/ui.json", JSON.stringify({displayed,pairUi}));
    await page.getByLabel("新增发车时间").fill("09:25:01");
    await button("添加时间").click();
    assert.equal(await button("下载实验结果").count(),0);
    await button("开始分析").click();
    await page.getByText("计算完成",{exact:true}).waitFor();
    const expanded=JSON.parse(await download("导出完整复现文件（JSON）"));
    assert.equal(expanded.variants[0].rows.length,2);
    assert.deepEqual(expanded.variants[0].rows.find(r=>r.id===row.id),row);
    await page.getByText("逐项任务状态",{exact:true}).click();
    await page.locator('details[open] a[href^="/routing?"]').first().click();
    await page.locator(".route-reading").waitFor();
    const restored=await experiment();
    assert.deepEqual(restored.request,single.request);
    assert.deepEqual(restored.outcomes.map(o=>o.plan?.edgeIds),single.outcomes.map(o=>o.plan?.edgeIds));
    await page.goBack();
    await button("下载实验结果").waitFor();
    checks.push({id:"swap-undo-seconds-add-return", originalTaskId:row.id,expandedTasks:2});
  }
  checks.push({
    id: "free-snap-to-batch",
    tasks: 1,
    paired: 1,
    matchedMetrics: true,
    emptySnap: true,
  });
  assert.deepEqual(errors, []);
  await writeFile(
    (output || "../docs/optimization/round4") + "/routing-browser.json",
    JSON.stringify({ browser: browser.version(), checks }, null, 2),
  );
} finally {
  await browser.close();
  await server?.close();
}
