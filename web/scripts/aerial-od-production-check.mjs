import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const base = "http://127.0.0.1:4173",
  out = path.resolve("../docs/screenshots/aerial-od");
const expectedHtml = fs.readFileSync("dist/index.html", "utf8");
const servedHtml = await (await fetch(base)).text();
expect(servedHtml).toBe(expectedHtml);
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }),
  errors = [],
  network = [],
  loaded = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("requestfailed", (r) =>
  network.push({ url: r.url(), failure: r.failure() }),
);
page.on("response", (r) => {
  if (r.url().startsWith(base + "/assets/")) loaded.push(r.url());
});
const click = (name) => page.getByRole("button", { name, exact: true }).click();
let delayedTileRequests = 0;
try {
  await page.goto(base + "/workspace?dataset=demo_wuhan_od_cycles_v1");
  await expect(
    page.getByRole("heading", { name: "生成合成往返行程" }),
  ).toBeVisible({ timeout: 30000 });
  const odActivatedAt = Date.now();
  await click("往返行程演示（合成）");
  await expect(page).toHaveURL(/dataset=demo_wuhan_od_cycles_v1/);
  await expect(page.getByTestId("vehicles")).toHaveText("12");
  await expect(page.getByTestId("passages")).toHaveText("525");
  await expect(page.getByTestId("carbon-value")).toHaveText("25.3");
  await expect(page.getByTestId("od-counts")).toHaveText("在途 0 · 停留 12");
  await expect(page.locator(".map-status")).toContainText(
    /在线地理底图|简化降级/,
    { timeout: 30000 },
  );
  expect(
    await page.locator(".map-canvas").evaluate((el) => el.__wuhanMap),
  ).toBeUndefined();
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  // Hold new zoom tiles across the initial 12 s deadline. A source that already
  // loaded must remain present during subsequent camera-driven requests.
  const tiles = "**/tiles.openfreemap.org/**/*.pbf";
  await page.route(tiles, async (route) => {
    delayedTileRequests++;
    await new Promise((resolve) => setTimeout(resolve, 4000));
    try {
      await route.continue();
    } catch {
      /* camera may cancel obsolete tiles */
    }
  });
  await page.waitForTimeout(Math.max(0, 10000 - (Date.now() - odActivatedAt)));
  await click("街区细览");
  await page.waitForTimeout(3000);
  await expect(page.locator(".map-status")).toContainText("在线地理底图");
  await page.waitForTimeout(2500);
  await page.unroute(tiles);
  expect(delayedTileRequests).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: path.join(out, "production-initial-1440.png"),
  });
  await page.getByLabel("跟踪合成车辆").selectOption("SYN-OD-01");
  await page.getByLabel("播放倍速").selectOption("60");
  await click("播放回放");
  await expect(page.getByTestId("od-state")).toContainText("去程运行", {
    timeout: 6000,
  });
  await page.waitForTimeout(1000);
  await click("暂停回放");
  const paused = await page.getByTestId("replay-time").innerText();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("replay-time")).toHaveText(paused);
  await click("显示设置");
  await page.getByLabel("道路亮灯方式", { exact: true }).selectOption("manual");
  await page.getByLabel("高亮范围").selectOption("secondary");
  await click("关闭抽屉");
  await click("街区细览");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(out, "production-aerial-1440.png") });
  await expect(page.getByTestId("carbon-value")).toHaveText("25.3");
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(out, "production-aerial-1366.png") });
  expect(loaded.some((u) => u.includes("schedule.worker-"))).toBe(true);
  expect(errors).toEqual([]);
  fs.writeFileSync(
    path.join(out, "production-report.json"),
    JSON.stringify(
      {
        url: base,
        browser: browser.version(),
        latestDistHtmlMatches: true,
        loadedAssets: [...new Set(loaded)],
        onlineBasemap: (await page.locator(".map-status").innerText()).includes(
          "在线地理底图",
        ),
        network,
        delayedTileRequests,
        vehicles: 12,
        passages: 525,
        carbonKg: 25.3,
        paused,
        errors,
        checks: [
          "latest production entry and bundled schedule worker",
          "explicit OD switch starts paused with 12 heads",
          "actual play and pause",
          "unchanged statistics under lighting and camera",
          "1440x900 and 1366x768 actual production screenshots",
          "development inspection references absent",
          "4 second delayed zoom tiles across initial 12 second deadline do not remove a loaded basemap",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS latest production build, Worker, OD playback, statistics and both viewports; basemap availability recorded",
  );
} finally {
  fs.writeFileSync(
    path.join(out, "production-attempt.json"),
    JSON.stringify(
      {
        network,
        errors,
        loadedAssets: [...new Set(loaded)],
        delayedTileRequests,
        status: await page
          .locator(".map-status")
          .innerText()
          .catch(() => null),
      },
      null,
      2,
    ),
  );
  await browser.close();
}
