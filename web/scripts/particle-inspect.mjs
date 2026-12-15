import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
const out = fileURLToPath(
  new URL("../../docs/screenshots/particle-controls", import.meta.url),
);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out + "/first-overview.png" });
  console.log(
    JSON.stringify({
      errors,
      card: await page.locator(".carbon-card").boundingBox(),
      particles: await page
        .locator(".map-canvas")
        .getAttribute("data-particles"),
      camera: await page.locator(".map-canvas").getAttribute("data-camera"),
    }),
  );
  await page.getByRole("button", { name: "视角", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + "/first-controls.png" });
  await page.getByRole("button", { name: "图层设置", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + "/first-settings.png" });
  console.log("ERRORS", errors);
} finally {
  await browser.close();
}
