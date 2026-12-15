import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: [
    "--enable-webgl",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("console", (m) => console.log(m.type(), m.text()));
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("requestfailed", (r) => console.log("FAIL", r.url(), r.failure()));
page.on("response", (r) => {
  if (r.status() >= 400 || /geo\/|worker|wasm/.test(r.url()))
    console.log("HTTP", r.status(), r.url());
});
await page.goto("http://127.0.0.1:5173/workspace?dataset=demo_wuhan_v1");
await page.waitForTimeout(25000);
console.log(await page.locator("canvas").count());
console.log(await page.locator(".map-canvas").innerHTML());
await browser.close();
