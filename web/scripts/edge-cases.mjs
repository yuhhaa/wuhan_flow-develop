import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
const checks = [];
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.goto("http://127.0.0.1:4173/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await page.getByLabel("显示设置", { exact: true }).click();
  await page.getByRole("button", { name: "演示轨迹", exact: true }).click();
  await page.getByLabel("着色方式", { exact: true }).selectOption("speed");
  await expect(page.locator(".map-legend")).toContainText("km/h");
  await page.getByRole("button", { name: "演示聚合", exact: true }).click();
  await expect(page.getByLabel("着色方式", { exact: true })).toHaveValue(
    "energy",
  );
  await expect(page.locator(".map-legend")).toContainText("新能源");
  checks.push("轨迹速度着色→聚合时复位为能源，无合成聚合速度真值");
  await page.getByLabel("关闭抽屉", { exact: true }).click();
  await page.getByLabel("查询起始", { exact: true }).selectOption("900");
  await page.getByLabel("查询结束", { exact: true }).selectOption("1800");
  await expect(page.locator(".timeline-meta")).toContainText("08:15 — 08:30");
  await expect(page.getByTestId("passages")).not.toHaveText("16,564");
  checks.push("窄查询窗与时序图覆盖同步");
  await page.locator(".multi-regions summary").click();
  await page
    .locator(".multi-regions")
    .getByRole("button", { name: "LT-01", exact: true })
    .click();
  await page
    .locator(".multi-regions")
    .getByRole("button", { name: "LT-03", exact: true })
    .click();
  await expect(page.locator(".filter-summary")).toContainText("LT-01、LT-03");
  checks.push("多区域联合选择进入同一查询");
  const failure = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await failure.route("**/geo/roads.geojson", (r) => r.abort());
  await failure.goto("http://127.0.0.1:4173/workspace?dataset=demo_wuhan_v1");
  await expect(failure.locator(".global-error")).toContainText(
    "地理资产加载失败",
  );
  await failure.unroute("**/geo/roads.geojson");
  await failure.getByRole("button", { name: "重试加载", exact: true }).click();
  await expect(failure.getByTestId("vehicles")).toHaveText("2,400");
  checks.push("本地道路请求失败显示错误，解除故障后重试恢复");
} finally {
  await browser.close();
}
const noGl = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--disable-webgl"],
});
try {
  const page = await noGl.newPage();
  await page.goto("http://127.0.0.1:4173/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-error")).toContainText("WebGL 初始化失败");
  checks.push("WebGL禁用显示明确失败与重试入口");
} finally {
  await noGl.close();
}
fs.writeFileSync(
  new URL("../../docs/edge-case-acceptance.json", import.meta.url),
  JSON.stringify({ checks, status: "passed" }, null, 2),
);
console.log(checks);
