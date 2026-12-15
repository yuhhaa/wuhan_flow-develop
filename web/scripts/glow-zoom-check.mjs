import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const out = fileURLToPath(
  new URL("../../docs/screenshots/road-glow/", import.meta.url),
);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wuhan-glow-zoom-"));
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
  report = {};
const shot = async (name) => {
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  fs.writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await click("街区细览");
  await page.waitForTimeout(1200);
  await shot("compact-125");
  report.layout = await page.evaluate(() => {
    const rect = (s) =>
      document.querySelector(s)?.getBoundingClientRect().toJSON();
    return {
      dpr: devicePixelRatio,
      width: innerWidth,
      height: innerHeight,
      card: rect(".carbon-card"),
      timeline: rect(".timeline"),
      tools: rect(".map-tools"),
    };
  });
  expect(report.layout.dpr).toBeCloseTo(1.25, 2);
  expect(report.layout.card.right).toBeLessThanOrEqual(
    report.layout.tools.left,
  );
  expect(report.layout.card.bottom).toBeLessThan(report.layout.timeline.top);
  await click("分析范围");
  report.menu = await page.locator(".region-menu").evaluate((el) => ({
    search: el.querySelector(".region-search").getBoundingClientRect().toJSON(),
    list: el.querySelector("[role=listbox]").getBoundingClientRect().toJSON(),
    footer: el.querySelector("footer").getBoundingClientRect().toJSON(),
    rect: el.getBoundingClientRect().toJSON(),
  }));
  expect(report.menu.search.bottom).toBeLessThanOrEqual(
    report.menu.list.top + 0.02,
  );
  expect(report.menu.list.bottom).toBeLessThanOrEqual(
    report.menu.footer.top + 0.02,
  );
  expect(report.menu.rect.bottom).toBeLessThanOrEqual(report.layout.height);
  expect(report.menu.rect.right).toBeLessThan(report.layout.card.left);
  await shot("region-card-125");
  await page.locator(".region-menu [role=listbox]").hover();
  await page.mouse.wheel(0, 450);
  await page.waitForTimeout(300);
  await shot("region-scroll-125");
  await page.getByLabel("搜索分析范围").fill("三阳");
  await shot("region-search-125");
  await page.getByLabel("搜索分析范围").fill("不存在的范围");
  await expect(page.locator(".region-menu")).toContainText("没有匹配");
  await shot("region-empty-125");
  await page.keyboard.press("Escape");
  await expect(page.locator(".region-menu")).toHaveCount(0);
  await click("展开成果卡");
  await page
    .locator(".carbon-foot")
    .getByRole("button", { name: "口径" })
    .click();
  await shot("method-125");
  const expanded = await page.locator(".carbon-card").boundingBox();
  expect(expanded.y + expanded.height).toBeLessThan(report.layout.timeline.top);
  await click("关闭口径");
  await click("展开成果卡");
  await click("显示设置");
  await shot("settings-card-125");
  report.drawer = await page.evaluate(() => ({
    tabs: document.querySelector('.map-tabs').getBoundingClientRect().toJSON(),
    card: document
      .querySelector(".carbon-card")
      .getBoundingClientRect()
      .toJSON(),
    tools: document
      .querySelector(".map-tools")
      .getBoundingClientRect()
      .toJSON(),
  }));
  expect(report.drawer.card.right).toBeLessThanOrEqual(
    report.drawer.tools.left,
  );
  expect(report.drawer.tabs.right).toBeLessThanOrEqual(report.drawer.card.left);
  await click("关闭抽屉");
  await click("演示布局");
  await shot("presentation-125");
  await page.keyboard.press("Escape");
  // Decode the actual captured canvas video as an independent playback check.
  const videoPath = out + "/map-playback-12s.webm";
  if (fs.existsSync(videoPath)) {
    await page.goto("about:blank");
    await page.setContent(
      '<video muted playsinline style="width:100%;height:auto"></video>',
    );
    report.video = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const video = document.querySelector("video");
      video.src = URL.createObjectURL(
        new Blob([bytes], { type: "video/webm" }),
      );
      await video.play();
      await new Promise((r) => setTimeout(r, 1800));
      video.pause();
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        time: video.currentTime,
        frames: video.getVideoPlaybackQuality().totalVideoFrames,
      };
    }, fs.readFileSync(videoPath).toString("base64"));
    expect(report.video.frames).toBeGreaterThan(10);
    expect(report.video.width).toBe(1440);
    await page
      .locator("video")
      .screenshot({ path: out + "/recording-decoded-frame.png" });
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  fs.writeFileSync(
    out + "/zoom125-report.json",
    JSON.stringify(report, null, 2),
  );
  await context.close();
}
