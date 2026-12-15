import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const url = process.env.CHECK_URL ?? "http://127.0.0.1:5293";
const dir = "../docs/algorithm-audit/evidence/final-browser";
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
  await page.getByLabel("发车搜索版本").selectOption("event-v1");
  await button("计算路径").click();
  await button("可行 · 查看 S2 路线").click();
  await button("播放路线").click();
  await expect
    .poll(async () =>
      Number(await page.getByLabel("路线回放进度").inputValue()),
    )
    .toBeGreaterThan(0);
  await button("暂停路线").click();
  await page.screenshot({ path: dir + "/event-v1.png" });
  await details("实验技术信息与溯源");
  const experiment = await download("导出本次实验 JSON");
  assert.equal(experiment.request.searchVersion, "event-v1");
  assert.ok(experiment.method.endsWith("event-v1"));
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
