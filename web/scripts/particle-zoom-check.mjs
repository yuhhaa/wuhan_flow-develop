import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const out = fileURLToPath(
  new URL("../../docs/screenshots/particle-controls", import.meta.url),
);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wuhan-particle-zoom-"));
fs.mkdirSync(path.join(profile, "Default"));
fs.writeFileSync(
  path.join(profile, "Default", "Preferences"),
  JSON.stringify({
    partition: { default_zoom_level: { x: Math.log(1.25) / Math.log(1.2) } },
  }),
);
const context = await chromium.launchPersistentContext(profile, {
  channel: "msedge",
  headless: true,
  viewport: null,
  args: [
    "--window-size=1366,768",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--use-angle=d3d11",
  ],
});
const page = context.pages()[0],
  cdp = await context.newCDPSession(page),
  report = { errors: [] };
page.on("pageerror", (e) => report.errors.push(e.message));
const shot = async (name) => {
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  fs.writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const layout = () =>
  page.evaluate(() => {
    const r = (s) => {
      const e = document.querySelector(s);
      return e && getComputedStyle(e).visibility !== "hidden"
        ? e.getBoundingClientRect().toJSON()
        : null;
    };
    return {
      dpr: devicePixelRatio,
      width: innerWidth,
      height: innerHeight,
      card: r(".carbon-card"),
      timeline: r(".timeline"),
      tools: r(".map-tools"),
      drawer: r(".drawer"),
      control: r(".map-control-popover"),
    };
  });
const disjoint = (a, b) =>
  !a ||
  !b ||
  a.right <= b.left ||
  b.right <= a.left ||
  a.bottom <= b.top ||
  b.bottom <= a.top;
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await page.waitForTimeout(1000);
  report.normal = await layout();
  expect(report.normal.dpr).toBeCloseTo(1.25, 2);
  await shot("native-125-normal");
  await click("视角");
  await expect(page.locator(".map-control-popover")).toBeVisible();
  await shot("native-125-camera");
  report.camera = await layout();
  expect(disjoint(report.camera.card, report.camera.control)).toBe(true);
  await click("关闭地图控件");
  await click("显示设置");
  await page
    .getByLabel("粒子大小（直径）", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.getByLabel("粒子大小（直径）", { exact: true }).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByLabel("粒子大小（直径）", { exact: true }),
  ).toHaveValue("5");
  await page.waitForTimeout(300);
  report.settings = await layout();
  await shot("native-125-settings");
  expect(report.settings.card).not.toBeNull();
  expect(disjoint(report.settings.card, report.settings.drawer)).toBe(true);
  expect(disjoint(report.settings.card, report.settings.tools)).toBe(true);
  if (report.settings.card)
    expect(report.settings.card.bottom).toBeLessThan(
      report.settings.timeline.top,
    );
  await click("查看详情与口径");
  await expect(page.locator(".drawer")).toHaveCount(0);
  await expect(page.locator(".carbon-method")).toBeVisible();
  await click("关闭口径");
  await click("分析范围");
  report.menu = await page.locator(".region-menu").evaluate((el) => {
    const r = (s) => el.querySelector(s).getBoundingClientRect().toJSON();
    return {
      search: r(".region-search"),
      list: r("[role=listbox]"),
      footer: r("footer"),
      rect: el.getBoundingClientRect().toJSON(),
    };
  });
  expect(report.menu.search.bottom).toBeLessThanOrEqual(
    report.menu.list.top + 0.02,
  );
  expect(report.menu.list.bottom).toBeLessThanOrEqual(
    report.menu.footer.top + 0.02,
  );
  expect(report.menu.rect.bottom).toBeLessThanOrEqual(report.normal.height);
  await shot("native-125-region");
  await page.getByLabel("搜索分析范围").fill("不存在的区域");
  await expect(page.locator(".region-menu")).toContainText("没有");
  await shot("native-125-empty-search");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "分析范围", exact: true }),
  ).toBeFocused();
  await click("查看详情与口径");
  await expect(page.locator(".carbon-method")).toBeVisible();
  await shot("native-125-carbon-details");
  await click("关闭口径");
  expect(report.errors).toEqual([]);
  console.log("PASS native125", JSON.stringify(report));
} finally {
  fs.writeFileSync(out + "/zoom-report.json", JSON.stringify(report, null, 2));
  await context.close();
}
