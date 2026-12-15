import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const site = process.env.D4_URL || "http://127.0.0.1:5316";
const output = process.env.D4_OUTPUT || "../docs/optimization/d4/ordinary";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", r => new URL(r.request().url()).origin === site ? r.continue() : r.abort());
  page.setDefaultTimeout(60000);
  const button = name => page.getByRole("button", { name, exact: true });
  const link = name => page.getByRole("link", { name, exact: true }).first();
  const cursor = page.getByLabel("回放游标", { exact: true });
  const tally = page.getByTestId("vehicles").first();
  const fuels = page.locator(".control-section").filter({ has: page.getByText("能源类型", { exact: false }) }).locator(".chips button");
  await page.goto(site + "/workspace");
  await tally.filter({ hasText: "2,000" }).waitFor();
  await fuels.first().click();
  await page.waitForFunction(() => {
    const count = Number(document.querySelector('[data-testid="vehicles"]')?.textContent.replaceAll(",", ""));
    return count > 0 && count < 2000;
  });
  const vehicles = await tally.innerText();
  const selectedFuels = await fuels.evaluateAll(items => items.map(el => el.getAttribute("aria-pressed")));
  await cursor.fill("28800");
  const paused = await cursor.inputValue();
  await link("路径规划").click();
  await button("可行 · 查看 S2 路线").click();
  const reading = await page.locator('.route-reading[data-scenario="2"]').innerText();
  await link("在工作台叠加此路线").click();
  const restore = link("查看路线能耗");
  await restore.waitFor();
  const routeUrl = new URL(await restore.getAttribute("href"), site);
  assert.equal(routeUrl.searchParams.get("view"), "S2");
  assert.equal(JSON.parse(routeUrl.searchParams.get("request")).searchVersion, "event-label-v3");
  await button("定位路线").click();
  await button("演示布局").click();
  await page.locator(".map-attribution").waitFor();
  await button("退出演示").click();
  for (let i = 0; i < 2; i++) {
    await button("切换二维/三维").click();
    assert.equal(await cursor.inputValue(), paused);
    assert.equal(await tally.innerText(), vehicles);
    assert.deepEqual(await fuels.evaluateAll(items => items.map(el => el.getAttribute("aria-pressed"))), selectedFuels);
    assert.equal(await restore.getAttribute("href"), routeUrl.pathname + routeUrl.search);
  }
  await restore.click();
  assert.equal(await page.locator('.route-reading[data-scenario="2"]').innerText(), reading);
  assert.deepEqual(errors, []);
  await writeFile(output + "/route-handoff.json", JSON.stringify({
    site, browser: browser.version(), vehicles, selectedFuels, paused, restoredScenario: "S2",
    presentationAndAttribution: true, dimensionToggles: 2, restoredReadingMatches: true, errors,
  }, null, 2));
} finally {
  await browser.close();
}
