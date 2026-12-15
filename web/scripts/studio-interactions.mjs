import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const out = path.resolve(
  import.meta.dirname,
  "../../docs/competition-upgrade/spatial-studio/interaction",
);
const server = process.env.CHECK_URL || "http://127.0.0.1:5270";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
const errors = [],
  resources = [],
  workers = [];
page.on("pageerror", (error) => errors.push(error.message));
context.on("request", (r) => {
  if (/citywide-(network\.json|roads\.geojson)/.test(r.url()))
    resources.push(new URL(r.url()).pathname);
});
page.on("worker", (worker) => workers.push(new URL(worker.url()).pathname));
const shot = (name) =>
  page.screenshot({
    path: path.join(out, name + ".png"),
    animations: "disabled",
  });
const button = (name) => page.getByRole("button", { name, exact: true });
const pick = (i) => button("可行 · 查看 S" + i + " 路线");
const report = {
  browser: browser.version(),
  at: new Date().toISOString(),
  errors,
};
async function fitsPage() {
  const widths = await page
    .locator(".page:visible")
    .evaluate((el) => [
      innerWidth,
      document.documentElement.scrollWidth,
      el.clientWidth,
      el.scrollWidth,
    ]);
  assert.ok(
    widths[1] <= widths[0] + 1 && widths[3] <= widths[2] + 1,
    "水平溢出 " + widths.join("/"),
  );
}
try {
  await page.goto(server + "/routing");
  await pick(0).click();
  const canvas = page.locator(".route-map canvas");
  await canvas.scrollIntoViewIfNeeded();
  const node = await canvas.elementHandle();
  const endpoint = page.locator(".route-map .route-endpoint").last();
  await endpoint.waitFor();
  const xy = () => endpoint.evaluate((el) => el.style.transform);
  const initialPosition = await xy();
  const box = await canvas.boundingBox();
  const x = box.x + box.width * 0.72,
    y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 85, y + 28, { steps: 12 });
  await page.waitForTimeout(160);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const panned = await xy();
  assert.notEqual(panned, initialPosition);
  const loads = resources.length,
    workerCount = workers.length;
  const switchTimes = [];
  for (const i of [2, 1, 0, 2, 1, 0]) {
    const start = performance.now();
    await pick(i).click();
    await expect(page.locator(".route-reading")).toHaveAttribute(
      "data-scenario",
      String(i),
    );
    switchTimes.push(+(performance.now() - start).toFixed(1));
    await expect.poll(xy).toBe(panned);
  }
  assert.ok(
    await node.evaluate(
      (el) => el === document.querySelector(".route-map canvas"),
    ),
  );
  assert.equal(resources.length, loads);
  assert.equal(workers.length, workerCount);
  report.switching = {
    switchTimesMs: switchTimes,
    additionalRoadRequests: resources.length - loads,
    additionalWorkers: workers.length - workerCount,
    observedResources: resources.slice(),
    observedWorkers: workers.slice(),
    cameraRetained: true,
    sameCanvas: true,
  };
  await button("播放路线").click();
  const slider = page.getByLabel("路线回放进度");
  const first = +(await slider.inputValue());
  report.frames = await page.evaluate(async () => {
    const intervals = [];
    let last = await new Promise(requestAnimationFrame);
    const start = last;
    while (last - start < 3000) {
      const now = await new Promise(requestAnimationFrame);
      intervals.push(now - last);
      last = now;
    }
    intervals.sort((a, b) => a - b);
    return {
      sampleMs: last - start,
      frames: intervals.length,
      medianMs: intervals[Math.floor(intervals.length * 0.5)],
      p95Ms: intervals[Math.floor(intervals.length * 0.95)],
    };
  });
  assert.ok(+(await slider.inputValue()) > first);
  await shot("route-playing");
  await button("暂停路线").click();
  await button("政策设置").focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("限行区域").selectOption("LT-02");
  await expect(
    dialog.getByRole("img", { name: "东湖合围区域空间范围预览" }),
  ).toBeVisible();
  await expect(dialog).toContainText("更改尚未生效");
  await button("添加规则").click();
  await expect(dialog.locator('[aria-expanded="true"]')).toHaveCount(1);
  await dialog
    .locator(".drawer-body")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(button("应用政策并重新计算")).toBeInViewport();
  await shot("policy-long-draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button("政策设置")).toBeFocused();
  await expect(page.locator(".stage-head")).toContainText("1 条假设规则");
  await page.goto(server + "/datasets");
  await page.locator(".sample-links a").first().waitFor();
  await expect(page.locator(".active-config strong")).not.toHaveText("正在加载本地演示配置", {timeout:60000});
  await fitsPage();
  await shot("datasets");
  const sample = page.locator(".sample-links a[href$='sample-T.json']");
  const pending = page.waitForEvent("download");
  await sample.click();
  const downloaded = await pending;
  await page
    .getByLabel("选择轨迹文件")
    .setInputFiles({
      name: downloaded.suggestedFilename(),
      mimeType: "application/json",
      buffer: await fs.readFile(await downloaded.path()),
    });
  await button("下一步：核对字段").click();
  await button("校验当前草稿").click();
  await expect(button("下一步：确认启用")).toBeEnabled({ timeout: 30000 });
  report.import = await page.locator(".report-counts").innerText();
  await page.locator(".report-counts").scrollIntoViewIfNeeded();
  await shot("datasets-validated");
  await page.goto(server + "/compare");
  await expect(page.getByRole("heading", { name: "对比分析" })).toBeVisible();
  await button("加载基准与政策对比").click();
  await expect(page.getByRole("heading",{name:"实施假设政策后，哪些行程还能完成？"})).toBeVisible({timeout:90000});
  await page.getByRole("heading",{name:"每小时路段通过次数"}).scrollIntoViewIfNeeded();
  await shot("compare");
  await page.goto(server + "/workspace");
  await page.locator(".workspace canvas").first().waitFor();
  await expect(page.getByTestId("vehicles").first()).toHaveText(/[0-9]/,{timeout:90000});
  await expect(page.locator(".map-status")).toContainText(/在线地理底图|本地道路参考降级|部分在线瓦片/,{timeout:60000});
  report.workspaceMapStatus=await page.locator(".map-status").innerText();
  await shot("workspace");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 680, height: 800 });
  for (const [name, route, target] of [
    ["routing", "/routing", '[aria-label="当前方案指标"]'],
    ["assessment", "/scenarios?view=energy", ".completion-plot"],
    ["experiment", "/scenarios?view=custom", ".task-picker"],
  ]) {
    await page.goto(server + route);
    await page.locator(target).waitFor();
    await fitsPage();
    if (name === "routing") {
      await pick(2).click();
      await page.locator(".route-stage").scrollIntoViewIfNeeded();
    } else if (name === "experiment") {
      const selected = await page
        .locator(".task-picker header span")
        .innerText();
      await page.getByLabel("搜索运输任务").fill("东湖");
      await expect(
        page.locator(".task-picker input[type=checkbox]"),
      ).toHaveCount(1);
      await expect(page.locator(".task-picker header span")).toHaveText(
        selected,
      );
      await page.getByLabel("搜索运输任务").fill("");
      await button("政策设置").click();
      await expect(button("应用政策并重新计算")).toBeInViewport();
      await page.keyboard.press("Escape");
      await page.locator(".page").evaluate((el) => (el.scrollTop = 0));
    }
    await shot("narrow-" + name);
  }
  report.narrow = "680×800";
  report.reducedMotion = true;
  assert.deepEqual(errors, []);
} finally {
  await fs.writeFile(
    path.join(out, "results.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
