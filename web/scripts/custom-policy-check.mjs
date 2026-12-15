import fs from "node:fs/promises";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
const out =
  process.env.CHECK_OUT ||
  path.resolve(
    import.meta.dirname,
    "../../docs/competition-upgrade/custom-policy",
  );
await fs.mkdir(out, { recursive: true });
const origin = process.env.CHECK_URL || "http://127.0.0.1:5266";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const report = {
  origin,
  at: new Date().toISOString(),
  browser: browser.version(),
  cases: [],
  errors: [],
  frozenReads: [],
};
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(90000);
page.on("pageerror", (e) => report.errors.push(e.message));
let customRun = true;
page.on("request", (r) => {
  if (!customRun) return;
  if (
    r.url().includes("/competition/assessment-round2") ||
    r.url().includes("/competition/cohort-summary")
  )
    report.frozenReads.push(r.url());
});
const btn = (name) => page.getByRole("button", { name, exact: true });
const openDetails = async (title) => {
  const d = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: title }) })
    .last();
  if ((await d.getAttribute("open")) === null)
    await d.locator("summary").first().click();
};
const grab = async (name, file) => {
  if (name === "导出本次实验 JSON") await openDetails("实验技术信息与溯源");
  const pending = page.waitForEvent("download");
  await btn(name).click();
  const d = await pending;
  const text = await fs.readFile(await d.path(), "utf8");
  if (file) await fs.writeFile(path.join(out, file), text);
  return JSON.parse(text);
};
const shot = async (name) =>
  page.screenshot({ path: path.join(out, name + ".png") });
try {
  await page.goto(origin + "/routing");
  await btn("政策设置").click();
  await btn("添加规则").click();
  const rule2 = page.locator(".policy-rule").nth(1);
  await rule2.getByLabel("范围类型").selectOption("way");
  await rule2.getByLabel("登记道路").selectOption("osm-27402443");
  await rule2.getByLabel("限行方式").selectOption("entry");
  await openDetails("保存、加载与高级配置");
  await btn("保存配置").click();
  const config = await grab("导出配置", "policy.json");
  expect(config.rules[1].target).toBe("osm-27402443");
  await btn("恢复默认").click();
  await expect(page.locator(".policy-rule")).toHaveCount(1);
  await openDetails("保存、加载与高级配置");
  await btn("加载配置").click();
  await expect(page.locator(".policy-rule")).toHaveCount(2);
  await page.getByRole("dialog").evaluate((el) => (el.scrollTop = 0));
  await shot("1440-policy-editor");
  await btn("应用假设政策").click();
  await page.getByRole("heading", { name: "路线与送达对比" }).waitFor();
  const restricted = await grab("导出本次实验 JSON");
  expect(restricted.request.customPolicy.rules.length).toBe(2);
  expect(restricted.method).toContain("custom");
  expect(restricted.outcomes[1].plan.distanceKm).toBeGreaterThan(
    restricted.outcomes[0].plan.distanceKm,
  );
  expect(restricted.outcomes[2].plan.waitS).toBeGreaterThan(0);
  report.cases.push({
    case: "两条假设规则",
    policy: restricted.policyVersion,
    roadLines: restricted.policyMap.lines.length,
    outcomes: restricted.outcomes.map((o) => ({
      name: o.name,
      km: o.plan?.distanceKm,
      kg: o.plan?.kg,
      wait: o.plan?.waitS,
    })),
  });
  await btn("可行 · 查看 S2 路线").click();
  await btn("播放路线").click();
  const range = page.getByLabel("路线回放进度");
  const before = Number(await range.inputValue());
  await expect
    .poll(async () => Number(await range.inputValue()))
    .toBeGreaterThan(before);
  await btn("暂停路线").click();
  await page.locator(".route-map").scrollIntoViewIfNeeded();
  await shot("1440-wait-and-routes");
  await btn("可行 · 查看 S1 路线").click();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.locator(".route-map").scrollIntoViewIfNeeded();
  await shot("1920-detour");
  await btn("政策设置").click();
  await page.locator(".policy-rule").first().getByLabel("启用").uncheck();
  await btn("应用假设政策").click();
  const relaxed = await grab("导出本次实验 JSON");
  expect(relaxed.policyVersion).not.toBe(restricted.policyVersion);
  expect(relaxed.outcomes[1].plan.distanceKm).toEqual(
    relaxed.outcomes[0].plan.distanceKm,
  );
  report.cases.push({
    case: "禁用三阳路规则",
    policy: relaxed.policyVersion,
    s1km: relaxed.outcomes[1].plan.distanceKm,
  });
  await page.reload();
  expect((await grab("导出本次实验 JSON")).policyVersion).toBe(
    relaxed.policyVersion,
  );
  await btn("政策设置").click();
  await openDetails("保存、加载与高级配置");
  await btn("加载配置").click();
  await btn("应用假设政策").click();
  await page.getByRole("heading", { name: "路线与送达对比" }).waitFor();
  await page.getByRole("link", { name: "对多项任务开始实验" }).click();
  await page.setViewportSize({ width: 1366, height: 768 });
  await btn("移除 19:10").click();
  await page.getByLabel("新增发车时间").fill("09:00");
  await btn("添加时间").click();
  await openDetails("保存与打开实验");
  await btn("开始分析").click();
  await btn("导出实验与复现配置").waitFor({ timeout: 180000 });
  const batch = await grab("导出实验与复现配置", "batch.json");
  const results = batch.variants[0].summary;
  expect(results.tasks).toBe(4);
  expect(results.completed[1]).toBeLessThan(results.completed[0]);
  expect(results.policy.n).toBe(results.completed[1]);
  await page.getByLabel("比较用量假设").selectOption("1");
  await openDetails("详细数据");
  await page
    .locator(".wf-lab table")
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  await expect(
    page.getByRole("cell", { name: "-7.637", exact: true }),
  ).toBeInViewport();
  await shot("1366-batch-sensitivity");
  await page
    .getByLabel("打开已保存实验")
    .setInputFiles(path.join(out, "batch.json"));
  await page
    .getByText("已载入配置，请计算以核对指纹", { exact: true })
    .waitFor();
  await btn("开始分析").click();
  await page
    .getByText("复算指纹一致", { exact: true })
    .waitFor({ timeout: 180000 });
  report.cases.push({
    case: "两组参数、批量导出后复算",
    hash: batch.fingerprint,
    variants: batch.variants.map((v) => v.summary),
  });
  await page.getByText("任务清单与不可行原因").click();
  await page.locator("details[open] a[href^='/routing?']").first().click();
  const fromBatch = await grab("导出本次实验 JSON");
  expect(fromBatch.outcomes[0].plan.kg).toBeCloseTo(
    batch.variants[0].rows[0].outcomes[0].plan.kg,
    7,
  );
  await page.getByText("配送时间与绕行约束", { exact: true }).click();
  await page.getByLabel("从计划发车到送达（分钟）").fill("1");
  await btn("计算路径").click();
  const impossible = await grab("导出本次实验 JSON");
  expect(impossible.outcomes.every((o) => o.plan === null)).toBe(true);
  await expect(page.locator(".route-map canvas")).toBeVisible();
  await btn("查看政策范围").click();
  report.cases.push({
    case: "到达期限 1 分钟",
    reasons: impossible.outcomes.map((o) => o.reasons),
  });
  expect(report.errors).toEqual([]);
  expect(report.frozenReads).toEqual([]);
  customRun = false;
  await page.goto(
    origin + "/routing?variant=reference&task=0%2Fmedium%2Ffuel%2F67500",
  );
  const frozen = await grab("导出本次实验 JSON");
  expect(frozen.archive.verified).toBe(true);
  report.cases.push({
    case: "原 192 任务参考组抽查",
    task: frozen.archive.task,
    model: frozen.method,
    verified: true,
  });
  expect(report.errors).toEqual([]);
  report.passed = true;
} catch (e) {
  report.failure = String(e);
  console.error(
    "当前页面",
    new URL(page.url()).pathname,
    (await page.locator("body").innerText()).slice(-1600),
  );
  throw e;
} finally {
  await fs.writeFile(
    path.join(out, "browser.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
