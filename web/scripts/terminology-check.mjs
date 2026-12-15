import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const before = process.argv.includes("--before");
const dir = path.resolve(
  import.meta.dirname,
  "../../docs/user-terminology",
  process.argv.includes("--correction") ? "../algorithm-correction/screenshots/site" : before ? "before" : "after",
);
await fs.mkdir(dir, { recursive: true });
const url = process.env.CHECK_URL || "http://127.0.0.1:5281";
const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(90000);
const button = (name) => p.getByRole("button", { name, exact: true });
const photo = (name) =>
  p.screenshot({ path: path.join(dir, name + ".png"), animations: "disabled" });
try {
  await p.goto(url + "/workspace");
  await expect(p.getByTestId("vehicles").first()).toHaveText(/[0-9]/, {
    timeout: 90000,
  });
  await p.getByLabel("回放游标").fill("32400");
  await p.waitForFunction(
    () => {
      const el = document.querySelector("[data-particles]");
      if (!el) return false;
      const d = JSON.parse(el.dataset.particles);
      return d.time === 32400 && d.active > 0;
    },
    null,
    { timeout: 45000 },
  );
  await p.waitForTimeout(500);
  const map = await p.locator("[data-particles]").evaluate((el) => {
    const d = JSON.parse(el.dataset.particles);
    return {
      active: d.active,
      represented: d.represented,
      time: d.time,
      units: d.units,
    };
  });
  const stats = await p
    .locator(".analysis:visible .metrics strong")
    .allTextContents();
  if(process.argv.includes("--correction")) {
    const mapLayers = await p.locator("[data-particles]").evaluate(el=>({styleLayers:el.__wuhanMap.getStyle().layers.length,canvases:document.querySelectorAll("canvas").length}));
    await fs.writeFile(path.join(dir,"map-layers.json"),JSON.stringify(mapLayers));
  }
  await photo("workspace");
  await p.goto(url + "/compare");
  await button("加载基准与政策对比").click();
  await p.waitForSelector(".result-table", { state: "attached" });
  const totals = await p
    .locator(
      before
        ? ".result-table tbody tr"
        : "#comparison-reading details .result-table tbody tr",
    )
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.cells)
          .slice(1, 3)
          .map((c) => c.textContent),
      ),
    );
  const target = before
    ? p.locator(".result-table")
    : p.locator("#comparison-reading");
  await target.first().scrollIntoViewIfNeeded();
  await photo("compare");
  const record = { map, stats, totals };
  if (!before) {
    await p.getByText("查看两个方案的完整数据表", { exact: true }).click();
    const download = p.waitForEvent("download");
    await button("下载对比数据").click();
    const payload = JSON.parse(
      await fs.readFile(await (await download).path(), "utf8"),
    );
    await fs.writeFile(
      path.join(dir, "comparison.json"),
      JSON.stringify(payload, null, 2),
    );
    await p.getByText("查看两个方案的完整数据表", { exact: true }).click();
    const old = JSON.parse(
      await fs.readFile(path.resolve(import.meta.dirname,"../../docs/user-terminology/before/readings.json"), "utf8"),
    );
    assert.deepEqual(record, old);
    for (const [w, h] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [680, 800],
    ]) {
      await p.setViewportSize({ width: w, height: h });
      await p
        .locator("#comparison-reading")
        .evaluate((e) => e.scrollIntoView({ block: "start" }));
      await photo(w + "-compare");
      assert.ok(
        await p
          .locator(".compare-studio")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
    }
    await p.setViewportSize({ width: 1440, height: 900 });
  }
  await fs.writeFile(
    path.join(dir, "readings.json"),
    JSON.stringify(record, null, 2),
  );
  for (const [name, route, target] of [
    ["planner", "/routing", ".route-reading"],
    ["energy", "/scenarios?view=energy", ".completion-plot"],
    ["custom", "/scenarios?view=custom", ".task-picker"],
    ["datasets", "/datasets", ".import-steps"],
  ]) {
    await p.goto(url + route);
    await p.locator(target).waitFor();
    await photo(name);
    if (name === "planner") {
      await button("政策设置").click();
      await p.locator(".scope-preview svg").waitFor();
      await photo("policy");
      await p.keyboard.press("Escape");
    }
  }
  if (!before) {
    const input = p.getByLabel("选择轨迹文件");
    await input.setInputFiles(
      path.resolve(import.meta.dirname, "../public/packages/sample-T.json"),
    );
    await button("下一步：核对字段").click();
    await p
      .locator(".mapping-grid select")
      .first()
      .selectOption("vehicle_token");
    await button("校验当前草稿").click();
    await expect(button("下一步：确认启用")).toBeEnabled();
    assert.match(await p.locator(".report-counts").innerText(), /600/);
    await button("下一步：确认启用").click();
    await button("设为当前并前往地图").click();
    await p.waitForURL(/workspace\?dataset=/);
    await expect(p.getByTestId("vehicles").first()).toHaveText(/[0-9]/);
    await p.goto(url + "/routing");
    await p.locator(".route-reading").waitFor();
    await button("政策设置").click();
    await p.getByLabel("限行区域").selectOption("LT-02");
    await expect(p.getByRole("dialog")).toContainText("更改尚未生效");
    await p.keyboard.press("Escape");
    await button("政策设置").click();
    await expect(p.getByLabel("限行区域")).toHaveValue("LT-01");
    await p.keyboard.press("Escape");
    await p.goto(url + "/scenarios?view=environment");
    await p.getByRole("heading", { name: "核算参数" }).waitFor();
    await photo("environment");
    await button("交通情景").click();
    await photo("traffic");
    await p.setViewportSize({ width: 680, height: 800 });
    await p.goto(url + "/routing");
    await p.locator(".route-reading").waitFor();
    await button("政策设置").click();
    const dialog = p.getByRole("dialog");
    const apply = dialog.getByRole("button", { name: "应用政策并重新计算" });
    await expect(apply).toBeVisible();
    const bounds = await apply.boundingBox();
    assert.ok(
      bounds &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= 800 &&
        bounds.x + bounds.width <= 681,
    );
    await photo("680-policy");
    await p.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await p.goto(url + "/workspace");
    await button("选区分析").click();
    const explanation = p
      .locator(".analysis:visible summary")
      .filter({ hasText: "这些数量怎样统计" });
    await explanation.click();
    await expect(p.locator(".analysis:visible details[open]")).toContainText(
      "一个点可代表多辆",
    );
    await photo("680-statistics");
    await explanation.click();
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.goto(url + "/workspace");
    await expect(p.getByTestId("vehicles").first()).toHaveText(/2,000/,{timeout:90000});
    await button("演示布局").click();
    await expect(p.locator(".presentation-stats")).toContainText(
      "路段通过次数",
    );
    await button("退出演示").click();
    if ((await button("碳减排卡片").getAttribute("aria-pressed")) === "false")
      await button("碳减排卡片").click();
    await button("加载基准并估算").click();
    const carbon = p.locator(".carbon-card");
    await expect(carbon.locator(".carbon-mode")).toContainText(
      "相对无政策基准 · 排放减少",
      { timeout: 90000 },
    );
    await expect(carbon.getByTestId("carbon-value")).toHaveText("100.0");
    await expect(p.locator('.timeline-meta')).toContainText('路段通过次数');
    await photo("carbon");
    await button("查看详情与口径").click();
    await expect(carbon).toContainText("两种方案完成量可能不同");
    await fs.writeFile(
      path.join(dir, "verification.json"),
      JSON.stringify(
        {
          browser: browser.version(),
          sizes: [
            [1920, 1080],
            [1440, 900],
            [1366, 768],
            [680, 800],
          ],
          mapMatchesBefore: true,
          totalsMatchBefore: true,
          comparisonDownload: true,
          carbonMatchedDailyPair: true,
          presentationLabels: true,
          registeredSampleImported: true,
          draftCancelled: true,
          narrowExplanation: true,
          narrowPolicyActionBounds: bounds,
          errors,
        },
        null,
        2,
      ),
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      before,
      stats,
      totals,
      active: map.active,
      represented: map.represented,
      errors,
    }),
  );
} finally {
  await browser.close();
}
