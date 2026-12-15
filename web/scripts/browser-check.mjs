import { chromium } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const out = new URL("../../docs/screenshots/", import.meta.url);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: [
    "--enable-webgl",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
await page.goto("http://127.0.0.1:5173/workspace?dataset=demo_wuhan_v1");
await page.waitForTimeout(10000);
await page.screenshot({
  path: fileURLToPath(new URL("initial-workspace-1440.png", out)),
});
console.log(
  JSON.stringify(
    {
      errors,
      body: (await page.locator("body").innerText()).slice(0, 4500),
      browser: await browser.version(),
    },
    null,
    2,
  ),
);
await browser.close();
