import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wuhan-zoom-check-"));
fs.mkdirSync(path.join(profile, "Default"));
// Chromium native page zoom: log(1.25)/log(1.2), not CSS zoom or DPR emulation.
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
const page = context.pages()[0];
const cdp = await context.newCDPSession(page);
const shot = async (name) => {
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  fs.writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
};
const out = fileURLToPath(
  new URL("../../docs/screenshots/map-nav-dropdown/", import.meta.url),
);
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.getByTestId("vehicles")).toHaveText("2,400", {
    timeout: 30000,
  });
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "分析范围", exact: true }).click();
  const result = await page
    .locator(".region-menu")
    .evaluate((el) => ({
      dpr: devicePixelRatio,
      width: innerWidth,
      height: innerHeight,
      outerWidth,
      outerHeight,
      search: el
        .querySelector(".region-search")
        .getBoundingClientRect()
        .toJSON(),
      list: el.querySelector("[role=listbox]").getBoundingClientRect().toJSON(),
      footer: el.querySelector("footer").getBoundingClientRect().toJSON(),
      rect: el.getBoundingClientRect().toJSON(),
    }));
  console.log(result);
  expect(result.dpr).toBeCloseTo(1.25, 2);
  expect(result.search.bottom).toBeLessThanOrEqual(result.list.top + 0.02);
  expect(result.list.bottom).toBeLessThanOrEqual(result.footer.top + 0.02);
  expect(result.rect.bottom).toBeLessThanOrEqual(result.height);
  await shot("dropdown-125percent");
  await page.locator(".region-menu [role=listbox]").hover();
  await page.mouse.wheel(0, 450);
  await page.waitForTimeout(300);
  await shot("dropdown-125percent-scroll");
  await page.getByLabel("搜索分析范围").fill("三阳");
  await shot("dropdown-125percent-search");
  await page.keyboard.press("Escape");
  await expect(page.locator(".region-menu")).toHaveCount(0);
  fs.writeFileSync(out + "/zoom125.json", JSON.stringify(result, null, 2));
} finally {
  await context.close();
}
