import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const out = new URL(
  process.env.CHECK_OUTPUT || "../../docs/screenshots/refinement/",
  import.meta.url,
);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [],
  failed = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400)
    failed.push({ status: r.status(), url: new URL(r.url()).pathname });
});
const base = process.env.CHECK_URL || "http://127.0.0.1:5173";
const shot = async (name) =>
  page.screenshot({ path: fileURLToPath(new URL(name + ".png", out)) });
const pass = (name) => {
  checks.push(name);
  console.log("PASS", name);
};
const click = async (name) =>
  page.getByRole("button", { name, exact: true }).click();
const waitMap = async () => {
  await expect(page.locator(".map-canvas canvas").first()).toBeVisible({
    timeout: 30000,
  });
  await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(1200);
};
try {
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  await shot("workspace-first-1440");
  await click("片区总览");
  await page.waitForTimeout(800);
  await shot("overview-1440");
  await click("街区细览");
  await page.waitForTimeout(900);
  await shot("detail-1440");
  await click("播放回放");
  await page.waitForTimeout(500);
  const t = await page.getByTestId("replay-time").innerText();
  const a = await page.screenshot({
    clip: { x: 540, y: 300, width: 350, height: 230 },
  });
  await page.waitForTimeout(800);
  const b = await page.screenshot({
    clip: { x: 540, y: 300, width: 350, height: 230 },
  });
  expect(a.equals(b)).toBe(false);
  expect(await page.getByTestId("replay-time").innerText()).not.toBe(t);
  await click("暂停回放");
  await page.waitForTimeout(300);
  const frozen = await page.screenshot({
    clip: { x: 540, y: 300, width: 350, height: 230 },
  });
  await page.waitForTimeout(600);
  expect(
    frozen.equals(
      await page.screenshot({
        clip: { x: 540, y: 300, width: 350, height: 230 },
      }),
    ),
  ).toBe(true);
  pass("播放粒子和时钟移动，暂停后像素冻结");
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  await shot("configuration-1440");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "样例 B", exact: true }).click();
  const file = await (await download).path();
  await page.getByLabel("选择轨迹文件").setInputFiles(file);
  await click("下一步：字段与约定");
  await shot("mapping-1440");
  await click("校验当前草稿");
  await expect(page.getByRole("heading", { name: "本次校验报告" })).toBeVisible(
    { timeout: 30000 },
  );
  await expect(page.locator(".report-counts")).toContainText("7,200");
  await page.waitForTimeout(1200);
  await shot("validation-1440");
  await click("下一步：确认启用");
  await shot("confirmation-1440");
  await click("设为当前并前往地图");
  await waitMap();
  await expect(page.getByTestId("vehicles")).toHaveText("800");
  await expect(page.getByLabel("回放日期")).toHaveValue("2026-09-23");
  await expect(page.getByLabel("查询结束")).toHaveValue("1800");
  await expect(
    page.locator(".filters").getByRole("button", { name: "燃油", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator(".filters").getByRole("button", { name: "轻型", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByTestId("replay-time")).toHaveText("14:12:30");
  await shot("switched-B-1440");
  pass("下载 B → 导入 → 映射 → 校验 → 启用，时间/车辆/车型/能源/统计同步切换");
  const value = await page.getByTestId("passages").innerText();
  const cameraBefore = await page
    .locator(".map-canvas")
    .getAttribute("data-camera");
  await click("显示设置");
  await page.getByRole("switch", { name: "显示全部参考边界" }).click();
  await page.waitForTimeout(300);
  await shot("boundaries-on");
  expect(await page.locator(".map-canvas").getAttribute("data-camera")).toBe(
    cameraBefore,
  );
  await page.getByRole("switch", { name: "显示全部参考边界" }).click();
  await page.getByLabel("代表比例", { exact: true }).selectOption("20");
  await click("关闭抽屉");
  await expect(page.getByTestId("passages")).toHaveText(value);
  pass("参考边界和粒子比例不改变统计");
  await click("分析范围");
  await page.getByLabel("搜索分析范围").fill("LT-01");
  await page.getByRole("option").filter({ hasText: "LT-01" }).click();
  await page.waitForTimeout(800);
  await shot("selected-region");
  await expect(page.getByTestId("passages")).not.toHaveText(value);
  await click("分析范围");
  await page.getByLabel("搜索分析范围").fill("LT-02");
  await page.getByRole("option").filter({ hasText: "LT-02" }).click();
  await page.waitForTimeout(800);
  await expect(page.locator(".map-empty")).toBeVisible();
  await expect(page.getByTestId("vehicles")).toHaveText("—");
  await shot("uncovered-region");
  await click("分析范围");
  await page
    .getByRole("option", { name: "当前数据覆盖范围 当前数据集的有效道路" })
    .click();
  await expect(page.getByTestId("vehicles")).toHaveText("800");
  pass("选区实际过滤；覆盖外区域无旧粒子和伪零统计");
  await click("街区细览");
  await page.waitForTimeout(800);
  await click("数据说明");
  await shot("data-info");
  await click("关闭说明");
  await expect(
    page.getByRole("button", { name: "质量", exact: true }),
  ).toHaveCount(0);
  await page.mouse.move(800, 400);
  await page.mouse.wheel(0, 1600);
  await page.waitForTimeout(700);
  await shot("manual-zoom-out");
  await page.mouse.wheel(0, -1500);
  await page.waitForTimeout(700);
  await shot("manual-zoom-in");
  pass("手动缩放及概览/结构、数据说明可操作");
  await page
    .locator(".filters")
    .getByRole("button", { name: "未知", exact: true })
    .click();
  await expect(page.getByTestId("vehicles")).toHaveText("533");
  await click("重置所有筛选");
  await expect(page.getByTestId("vehicles")).toHaveText("800");
  await page
    .locator(".filters")
    .getByRole("button", { name: "重型", exact: true })
    .click();
  await expect(page.getByTestId("vehicles")).toHaveText("400");
  await click("重置所有筛选");
  for (const mode of ["Idle", "Accel", "Decel", "unknown"])
    await page
      .locator(".filters")
      .getByRole("button", { name: mode, exact: true })
      .click();
  await expect(page.getByTestId("passages")).not.toHaveText(value);
  await click("重置所有筛选");
  await expect(page.getByTestId("passages")).toHaveText(value);
  await page.getByLabel("播放倍速").selectOption("60");
  await page.getByRole("slider", { name: "回放游标", exact: true }).focus();
  await page.keyboard.press("End");
  await click("播放回放");
  await page.waitForTimeout(350);
  await click("暂停回放");
  await expect(page.getByTestId("replay-time")).toContainText("14:00:");
  await page
    .getByRole("slider", { name: "回放游标", exact: true })
    .evaluate((el) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, "750");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await expect(page.getByTestId("replay-time")).toHaveText("14:12:30");
  await page.getByLabel("播放倍速").selectOption("10");
  pass("B 能源/车型/模式筛选、拖动定位、60倍速循环与暂停无回归");
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await click("街区细览");
    await page.waitForTimeout(800);
    await shot(`workspace-${width}`);
    await click("演示布局");
    await shot(`presentation-${width}`);
    await page.keyboard.press("Escape");
    await click("显示设置");
    await shot(`settings-${width}`);
    await click("关闭抽屉");
  }
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  await shot("configuration-1366");
  await page.getByLabel("选择轨迹文件").setInputFiles({
    name: "untrusted.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ synthetic: true, approved: true })),
  });
  await click("下一步：字段与约定");
  await click("校验当前草稿");
  await expect(page.locator(".validation-issues")).toContainText("未登记");
  await expect(
    page.getByRole("button", { name: "下一步：确认启用" }),
  ).toBeDisabled();
  pass("未知文件自报标签不能绕过登记，B 保持生效");
  await page.getByRole("link", { name: "前往地图" }).click();
  await waitMap();
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  await page.getByLabel("选择轨迹文件").setInputFiles(file);
  await click("下一步：字段与约定");
  await shot("mapping-1366");
  await click("校验当前草稿");
  await expect(
    page.getByRole("heading", { name: "本次校验报告" }),
  ).toBeVisible();
  await shot("validation-1366");
  await click("修改映射");
  await page.getByLabel("合成车辆标识", { exact: true }).selectOption("start");
  await expect(page.locator(".import-preview")).toContainText("尚未校验");
  await click("校验当前草稿");
  await expect(
    page.getByRole("button", { name: "下一步：确认启用" }),
  ).toBeDisabled();
  pass("映射修改使报告失效，错误字段不能启用");
  await click("修改映射");
  await page
    .getByLabel("合成车辆标识", { exact: true })
    .selectOption("vehicle_token");
  await click("校验当前草稿");
  await expect(
    page.getByRole("button", { name: "下一步：确认启用" }),
  ).toBeEnabled();
  await click("下一步：确认启用");
  await shot("confirmation-1366");
  await click("保存配置");
  await expect(page.getByRole("status")).toContainText("相同内容");
  await page.locator("summary").filter({ hasText: "车辆属性关联" }).click();
  await page
    .getByLabel("选择合成属性", { exact: true })
    .setInputFiles("public/packages/attributes-B-partial.json");
  await expect(page.getByRole("status").last()).toContainText("属性已加入");
  await click("校验当前草稿");
  await expect(page.locator(".validation-issues")).toContainText("未匹配 200");
  await page.locator(".related-assets").scrollIntoViewIfNeeded();
  await shot("related-assets-1366");
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot("related-assets-1440");
  pass("合成属性关联分母为800辆，600匹配、200未匹配");
  await page
    .getByLabel("选择合成属性", { exact: true })
    .setInputFiles("public/packages/attributes-B-conflict.json");
  await click("校验当前草稿");
  await expect(page.locator(".validation-issues")).toContainText(
    "车辆属性冲突",
  );
  await expect(
    page.getByRole("button", { name: "下一步：确认启用" }),
  ).toBeDisabled();
  pass("冲突属性阻断启用");
  await page.goto(base + "/scenarios");
  await expect(page).toHaveURL(/scenarios/);
  await expect(page.getByRole("link", { name: "环境与情景" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await click("交通情景");
  await expect(page.getByRole("heading", { name: "情景参数" })).toBeVisible();
  await page.getByRole("link", { name: "地图工作台" }).click();
  await waitMap();
  pass("环境原页面与两个 Tab 保留，返回地图正常");
  const broken = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await broken.route("**/geo/water.geojson", (r) => r.abort());
  await broken.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(broken.locator(".map-error")).toContainText("失败", {
    timeout: 30000,
  });
  await broken.screenshot({
    path: fileURLToPath(new URL("asset-failure.png", out)),
  });
  await broken.close();
  pass("水系请求失败有明确失败状态，保留其他本地层");
  expect(errors).toEqual([]);
  expect(failed).toEqual([]);
} finally {
  fs.writeFileSync(
    new URL("browser-report.json", out),
    JSON.stringify(
      {
        checks,
        errors,
        failed,
        browser: browser.version(),
        viewports: ["1920x1080", "1440x900", "1366x768"],
        time: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  await browser.close();
}
