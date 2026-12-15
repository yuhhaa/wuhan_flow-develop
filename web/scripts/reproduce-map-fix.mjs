import { chromium } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(
  new URL("../../docs/screenshots/map-nav-dropdown/", import.meta.url),
);
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
await page.waitForTimeout(10000);
const beforeDetail = await page
  .locator(".map-canvas")
  .getAttribute("data-camera");
await page.getByRole("button", { name: "片区总览", exact: true }).click();
await page.waitForTimeout(1800);
const beforeOverview = await page
  .locator(".map-canvas")
  .getAttribute("data-camera");
await page.screenshot({ path: dir + "/before-overview.png" });
await page.getByRole("button", { name: "分析范围", exact: true }).click();
await page.screenshot({ path: dir + "/before-dropdown.png" });
const popup = await page
  .locator(".region-menu")
  .evaluate((el) =>
    Object.fromEntries(
      [...el.children].map((e, i) => [
        i,
        {
          rect: e.getBoundingClientRect().toJSON(),
          display: getComputedStyle(e).display,
          flex: getComputedStyle(e).flex,
        },
      ]),
    ),
  );
const report = {
  beforeDetail: JSON.parse(beforeDetail),
  beforeOverview: JSON.parse(beforeOverview),
  popup,
  serviceWorkers: await page.evaluate(
    async () => (await navigator.serviceWorker.getRegistrations()).length,
  ),
};
fs.writeFileSync(dir + "/before.json", JSON.stringify(report, null, 2));
console.log(report);
await browser.close();
