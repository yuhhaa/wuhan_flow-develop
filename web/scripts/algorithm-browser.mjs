import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const url = process.env.CHECK_URL ?? "http://127.0.0.1:5293";
const dir = process.argv.includes("--correction")?"../docs/algorithm-correction/screenshots":"../docs/algorithm-audit/evidence/final-browser";
const version = process.argv.includes("--correction") ? "event-label-v2" : "event-v1";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(120000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const details = (name) =>
  page.locator("summary").filter({ hasText: name }).click();
async function download(name) {
  const pending = page.waitForEvent("download");
  await button(name).click();
  return JSON.parse(await fs.readFile(await (await pending).path(), "utf8"));
}
try {
  await page.goto(url + "/routing");
  await button("可行 · 查看 S1 路线").waitFor();
  await details("高级规划设置");
  if (process.argv.includes("--correction")) assert.equal(await page.getByLabel("发车搜索版本").inputValue(), version);
  await page.getByLabel("发车搜索版本").selectOption(version);
  await button("计算路径").click();
  await button("可行 · 查看 S2 路线").click();
  await button("播放路线").click();
  await expect
    .poll(async () =>
      Number(await page.getByLabel("路线回放进度").inputValue()),
    )
    .toBeGreaterThan(0);
  await button("暂停路线").click();
  await page.screenshot({ path: dir + "/" + version + ".png" });
  await details("实验技术信息与溯源");
  const experiment = await download("导出本次实验 JSON");
  assert.equal(experiment.request.searchVersion, version);
  assert.ok(experiment.method.endsWith(version));
  assert.equal(
    experiment.searchScope.upperBoundKg,
    experiment.outcomes[2].plan.kg,
  );
  await page.goto(url + "/compare");
  await button("加载基准与政策对比").click();
  await expect(page.getByText(/56\.4%/).first()).toBeVisible({
    timeout: 120000,
  });
  await page.screenshot({ path: dir + "/paired-coverage.png" });
  await details("查看两个方案的完整数据表");
  const paired = await download("下载对比数据");
  const archive = JSON.parse(
    await fs.readFile("../docs/user-terminology/after/comparison.json", "utf8"),
  );
  assert.deepEqual(paired, archive);
  await page.goto(url + "/datasets");
  await expect(
    page.getByText("选择文件", { exact: true }).first(),
  ).toBeVisible();
  await page.screenshot({ path: dir + "/datasets.png" });
  if (process.argv.includes("--correction")) {
    await page.getByRole("link", {name: "高级数据处理", exact: true}).click();
    await button("打开 GPS 处理").click();
    await page.getByRole("heading", {name: "固定合成 GPS 实验"}).waitFor();
    await page.locator("#gps-processing").scrollIntoViewIfNeeded();
    await page.screenshot({path: dir + "/synthetic-gps.png"});
    await page.goto(url + "/scenarios?view=custom");
    await details("高级计算设置");
    assert.equal(await page.getByLabel("发车搜索版本").inputValue(), version);
    await details("高级计算设置");
    await button("开始分析").click();
    await page.getByText("计算完成", {exact: true}).waitFor();
    await details("保存与打开实验");
    const batch = await download("导出完整复现文件（JSON）");
    assert.ok(batch.model.endsWith(version));
    await page.getByLabel("打开已保存实验").setInputFiles({
      name: "synthetic-batch.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(batch)),
    });
    await button("开始分析").click();
    await page.getByText("复算指纹一致", {exact: true}).waitFor();
    const replayed = await download("导出完整复现文件（JSON）");
    assert.deepEqual(replayed, batch);
    await fs.writeFile(dir + "/new-batch.json", JSON.stringify({
      model: batch.model, network: batch.network, fingerprint: batch.fingerprint,
      variants: batch.variants.map(v=>({label:v.label, summary:v.summary})),
      importedResultEqualsOriginal: true,
    }, null, 2));
  }
  assert.deepEqual(errors, []);
  await fs.writeFile(
    dir + "/algorithm-browser.json",
    JSON.stringify(
      {
        browser: browser.version(),
        method: experiment.method,
        scope: experiment.searchScope,
        comparisonEqualsArchive: true,
        paired: paired.paired,
        datasets: true,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
