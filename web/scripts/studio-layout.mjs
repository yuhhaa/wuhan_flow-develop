import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const phase = process.argv[2] || "after";
const dir = path.resolve(
  import.meta.dirname,
  "../../docs/competition-upgrade/spatial-studio",
  phase,
);
await fs.mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const url = process.env.CHECK_URL || "http://127.0.0.1:5270";
const shot = (name) =>
  page.screenshot({
    path: path.join(dir, name + ".png"),
    animations: "disabled",
  });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(url + "/routing");
  await page.getByRole("button", { name: "计算路径", exact: true }).click();
  const selector = (i) =>
    page.getByRole("button", {
      name: "可行 · 查看 S" + i + " 路线",
      exact: true,
    });
  await selector(0).waitFor({ timeout: 90000 });
  await page.locator(".route-map canvas").waitFor();
  await page.waitForTimeout(550);
  await page.locator(".page").evaluate((el) => (el.scrollTop = 0));
  await shot("planner");
  const canvas = await page.locator(".route-map canvas").elementHandle();
  const metric = await page.evaluate(async () => {
    const frames = [];
    let last = performance.now();
    for (let i = 0; i < 45; i++) {
      const now = await new Promise(requestAnimationFrame);
      frames.push(now - last);
      last = now;
    }
    return frames.sort((a, b) => a - b)[22];
  });
  const resources = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((e) => e.name.includes("citywide-roads.geojson")).length,
    );
  const before = await resources();
  await selector(2).click();
  await selector(0).click();
  assert.ok(
    await canvas.evaluate(
      (el) => el === document.querySelector(".route-map canvas"),
    ),
  );
  const after = await resources();
  assert.equal(after, before);
  await page.locator(".page").evaluate((el) => (el.scrollTop = 0));
  await page.getByRole("button", { name: "政策设置", exact: true }).click();
  if (phase !== "before") await page.locator(".scope-preview svg").waitFor();
  await shot("policy");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  for (const [name, route, selector] of [
    ["assessment", "/scenarios?view=energy", "节能减排评估"],
    ["experiment", "/scenarios?view=custom", "开始分析"],
  ]) {
    await page.goto(url + route);
    await page.getByText(selector, { exact: true }).last().waitFor();
    if (name === "assessment") await page.getByLabel("实验任务").waitFor();
    await page.locator(".page").evaluate((el) => (el.scrollTop = 0));
    await shot(name);
  }
  await fs.writeFile(
    path.join(dir, "render.json"),
    JSON.stringify(
      {
        browser: browser.version(),
        frameIntervalMedianMs: metric,
        roadLoadsBefore: before,
        roadLoadsAfter: after,
        errors,
      },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
