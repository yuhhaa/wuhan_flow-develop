import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const site = "http://127.0.0.1:5318",
  directory = "../docs/optimization/d5/evidence/";
const browser = await chromium.launch({ channel: "msedge" });
const checks = [],
  errors = [];
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  serviceWorkers: "block",
});
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(90000);
await page.route("**/*", (r) =>
  new URL(r.request().url()).hostname === "127.0.0.1"
    ? r.continue()
    : r.abort(),
);
const button = (name) => page.getByRole("button", { name, exact: true });
const audit = page.getByRole("region", { name: "三方案碳排放核算" });
async function download(label, name) {
  const pending = page.waitForEvent("download");
  await button(label).click();
  await (await pending).saveAs(directory + name);
}
async function saveAudit(name) {
  await download("导出核算 JSON", name + ".json");
  await download("导出核算 CSV", name + ".csv");
  return JSON.parse(await readFile(directory + name + ".json", "utf8"));
}
async function shot(name, loc) {
  await loc.scrollIntoViewIfNeeded();
  await page.screenshot({ path: directory + name + ".png" });
}
try {
  const timings = [];
  for (let i = 0; i < 3; i++)
    for (const port of i % 2 ? [5318, 5316] : [5316, 5318]) {
      const start = performance.now();
      await page.goto("http://127.0.0.1:" + port + "/assessment?view=energy", {
        waitUntil: "commit",
      });
      await (
        port === 5318
          ? audit.locator(".audit-pairs button").last()
          : page.locator(".evaluation-spread .completion-row").last()
      ).waitFor();
      timings.push({
        port,
        navigationToComparisonMs: performance.now() - start,
      });
    }
  await page.goto(site + "/assessment?view=energy");
  await audit.waitFor();
  await shot(
    "archive",
    audit.getByRole("heading", { name: "三方案碳排放核算" }),
  );
  const archive = await saveAudit("archive");
  assert.equal(archive.scenarios[0].demand, 192);
  await page.getByLabel("实验假设").selectOption("idleUse");
  await page.getByLabel("核算车型").selectOption("heavy");
  const filtered = await saveAudit("archive-heavy-wait");
  assert.ok(filtered.ledger.some((r) => r.waitKg > 0));
  assert.ok(filtered.ledger.every((r) => r.vehicleClass === "heavy"));
  await button("自定义批量评估").click();
  await button("开始分析").click();
  await audit.waitFor();
  const full = await saveAudit("four");
  await shot(
    "four-comparison",
    audit.getByRole("heading", { name: "三方案碳排放核算" }),
  );
  assert.equal(full.scenarios[0].demand, 4);
  for (const [i, p] of full.comparisons.entries()) {
    const card = audit.locator(".audit-pairs button").nth(i);
    assert.ok(
      (await card.innerText()).includes(Math.abs(p.reductionKg).toFixed(3)),
    );
    assert.ok(
      (await card.innerText()).includes(p.reductionKg > 0 ? "减少" : "增加"),
    );
  }
  await button("道路等级与估计速度修正 S2−S0 明细").click();
  assert.equal(await audit.locator(".audit-detail tbody tr").count(), 8);
  await shot("ledger", audit.locator(".audit-detail summary"));
  await shot(
    "attribution",
    audit.getByRole("heading", { name: "排放变化原因" }),
  );
  await page.getByLabel("核算车型").selectOption("unknown");
  let empty = await saveAudit("empty");
  assert.equal(empty.ledger.length, 0);
  assert.equal(empty.comparisons[0].reductionRate, null);
  await page.getByLabel("核算车型").selectOption("all");
  await page.getByLabel("比较用量假设").selectOption("1");
  const high = await saveAudit("four-high");
  assert.notEqual(high.variant, full.variant);
  await page.getByLabel("动力类型").selectOption("electric");
  assert.equal(await audit.count(), 0);
  await button("已有实验结果").click();
  await audit.waitFor();
  await button("自定义批量评估").click();
  assert.equal(await audit.count(), 0);
  assert.equal(await page.getByLabel("动力类型").inputValue(), "electric");
  await button("开始分析").click();
  await audit.waitFor();
  const electric = await saveAudit("four-electric");
  assert.ok(
    electric.ledger.every(
      (r) => r.unit === "kWh" && r.factorUnit === "kg CO₂/kWh",
    ),
  );
  // Deliver a genuine worker result after the user changes the conditions.
  await page.addInitScript(() => {
    const Native = window.Worker;
    window.Worker = class extends Native {
      set onmessage(handler) {
        super.onmessage = (e) => {
          if (e.data?.batch && window.holdD5) {
            window.holdD5 = false;
            window.deliverD5 = () => handler.call(this, e);
          } else handler.call(this, e);
        };
      }
    };
  });
  await page.reload();
  await page.evaluate(() => {
    window.holdD5 = true;
  });
  await button("开始分析").click();
  await page.waitForFunction(() => typeof window.deliverD5 === "function");
  await page.getByLabel("动力类型").selectOption("fuel");
  await page.evaluate(() => window.deliverD5());
  assert.equal(await audit.count(), 0);
  checks.push(
    "archive and sensitivity, four newly solved tasks, rendered signs, factor drilldown, empty filter, recalculation, navigation and delayed real worker reply",
  );
  await page.goto(site + "/workspace");
  const date = page.getByLabel("回放日期", { exact: true });
  await date.fill("2026-10-25");
  await page
    .getByRole("link", { name: "对比分析", exact: true })
    .first()
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="分析日期"]')?.value === "2026-10-25",
  );
  await button("加载基准与政策对比").click();
  await page.locator("#comparison-reading").waitFor({ timeout: 180000 });
  await page.getByText("查看两个方案的完整数据表", { exact: true }).click();
  await download("下载对比数据", "daily.json");
  await download("下载行程对账 CSV", "daily.csv");
  checks.push(
    "2026-10-25 public synthetic pair, both activity and trip ledgers downloaded",
  );
  assert.deepEqual(errors, []);
  await writeFile(
    directory + "browser.json",
    JSON.stringify(
      {
        browser: browser.version(),
        viewport: [1440, 900],
        dpr: 1,
        timings,
        checks,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
