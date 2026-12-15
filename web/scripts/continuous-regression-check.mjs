import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const out = path.resolve("../docs/screenshots/visible-roads-continuous");
const args = ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = { checks: [], errors: [], aliases: [] };
page.on("pageerror", (e) => report.errors.push(e.message));
const pass = (s) => {
  console.log("PASS", s);
  report.checks.push(s);
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const camera = () =>
  page.evaluate(() => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    return { bearing: m.getBearing(), pitch: m.getPitch(), zoom: m.getZoom() };
  });
let zoom;
try {
  await page.goto("http://127.0.0.1:5180/workspace");
  await expect(page.getByTestId("vehicles")).toHaveText("48", {
    timeout: 30000,
  });
  await page.waitForFunction(
    () => !!document.querySelector(".map-canvas")?.__wuhanMap,
  );
  await page.waitForTimeout(800);
  const c0 = await camera();
  await page.mouse.move(700, 330);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(870, 230, { steps: 20 });
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(900);
  const c1 = await camera();
  expect(Math.abs(c1.bearing - c0.bearing)).toBeGreaterThan(20);
  expect(c1.pitch).toBeGreaterThan(10);
  await page.keyboard.down("Control");
  await page.mouse.move(700, 330);
  await page.mouse.down();
  await page.mouse.move(780, 330, { steps: 15 });
  await page.mouse.up();
  await page.keyboard.up("Control");
  await page.waitForTimeout(900);
  expect((await camera()).bearing).not.toBe(c1.bearing);
  const z = (await camera()).zoom;
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(900);
  expect((await camera()).zoom).toBeGreaterThan(z);
  const lock = await camera();
  await click("播放回放");
  await page.waitForTimeout(500);
  await click("暂停回放");
  expect(await camera()).toEqual(lock);
  pass(
    "actual right/Ctrl rotation, pitch, wheel and playback camera preservation",
  );
  await click("燃油");
  await expect(page.getByTestId("vehicles")).toHaveText("32");
  await click("燃油");
  await expect(page.getByTestId("vehicles")).toHaveText("48");
  await page.getByLabel("查询结束").selectOption("900");
  await page.waitForTimeout(500);
  await page.getByLabel("查询结束").selectOption("1800");
  await page.waitForTimeout(500);
  await click("中型");
  await expect(page.getByTestId("vehicles")).toHaveText("0");
  await click("中型");
  await expect(page.getByTestId("vehicles")).toHaveText("48");
  await click("分析范围");
  await page.getByLabel("搜索分析范围").fill("三阳");
  await page.getByRole("option").filter({ hasText: "三阳" }).first().click();
  await page.waitForTimeout(800);
  await click("重置所有筛选");
  await expect(page.getByTestId("vehicles")).toHaveText("48");
  await click("数据说明");
  await expect(page.locator(".data-info")).toContainText("合成");
  await click("关闭说明");
  await click("显示设置");
  await expect(
    page.getByRole("button", { name: "重新生成车流演示", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "切回原演示 A", exact: true }),
  ).toHaveCount(0);
  await click("关闭抽屉");
  pass(
    "energy/class/time/region filters, reset, data explanation and a single demo entry",
  );
  report.performance = await page.evaluate(async () => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    c.seek(150);
    c.speed = 20;
    c.play();
    const samples = [];
    await new Promise((resolve) => {
      let prev = performance.now();
      const start = prev;
      const tick = (now) => {
        samples.push(now - prev);
        prev = now;
        if (now - start >= 3000) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    c.pause();
    samples.sort((a, b) => a - b);
    return {
      samples: samples.length,
      meanMs: samples.reduce((a, b) => a + b, 0) / samples.length,
      p95Ms: samples[Math.floor(samples.length * 0.95)],
    };
  });
  const base = "http://127.0.0.1:4173";
  expect(await (await fetch(base)).text()).toBe(
    fs.readFileSync("dist/index.html", "utf8"),
  );
  report.latestDistMatches = true;
  for (const alias of [
    "/workspace",
    "/workspace?dataset=demo_wuhan_v1",
    "/workspace?dataset=demo_wuhan_od_cycles_v1",
  ]) {
    await page.goto(base + alias);
    await expect(page.getByTestId("vehicles")).toHaveText("48", {
      timeout: 30000,
    });
    await expect(page).toHaveURL(/dataset=demo_wuhan_continuous_v2/);
    report.aliases.push(alias);
  }
  expect(
    await page.locator(".map-canvas").evaluate((e) => e.__wuhanMap),
  ).toBeUndefined();
  await click("道路亮灯");
  await page.getByLabel("快捷道路亮灯方式").selectOption("manual");
  await click("关闭地图控件");
  await page.getByLabel("播放倍速").selectOption("20");
  await click("播放回放");
  await page.waitForTimeout(2500);
  await click("暂停回放");
  await page.screenshot({ path: path.join(out, "production-1440.png") });
  pass(
    "latest production build and all old demo links converge to one continuous dataset",
  );
  const profile = fs.mkdtempSync(
    path.join(os.tmpdir(), "wuhan-continuous-125-"),
  );
  fs.mkdirSync(path.join(profile, "Default"));
  fs.writeFileSync(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({
      partition: { default_zoom_level: { x: Math.log(1.25) / Math.log(1.2) } },
    }),
  );
  zoom = await chromium.launchPersistentContext(profile, {
    channel: "msedge",
    headless: true,
    viewport: null,
    args: [...args, "--window-size=1366,768"],
  });
  const p = zoom.pages()[0];
  await p.goto(base + "/workspace");
  await expect(p.getByTestId("vehicles")).toHaveText("48", { timeout: 30000 });
  await expect(p.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await expect(p.locator(".map-status")).toContainText(/在线地理底图|简化降级/, { timeout: 30000 });
  await p.waitForTimeout(500);
  await p.getByRole("button", { name: "显示设置", exact: true }).click();
  report.zoom = await p.evaluate(() => ({
    dpr: devicePixelRatio,
    width: innerWidth,
    height: innerHeight,
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
  expect(report.zoom.dpr).toBeCloseTo(1.25);
  expect(report.zoom.overflow).toBe(false);
  const cdp = await p.context().newCDPSession(p),
    screenshot = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
  fs.writeFileSync(
    path.join(out, "production-native-125.png"),
    Buffer.from(screenshot.data, "base64"),
  );
  pass("native 125% production layout and controls");
  expect(report.errors).toEqual([]);
} catch (e) {
  report.failure = e.stack;
  await page
    .screenshot({ path: path.join(out, "regression-failure.png") })
    .catch(() => {});
  throw e;
} finally {
  fs.writeFileSync(
    path.join(out, "regression-report.json"),
    JSON.stringify(report, null, 2),
  );
  await zoom?.close();
  await browser.close();
}
