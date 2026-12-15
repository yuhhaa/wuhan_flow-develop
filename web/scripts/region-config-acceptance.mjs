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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }),
  errors = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
const base = process.env.CHECK_URL || "http://127.0.0.1:5173";
const click = async (name) =>
  page.getByRole("button", { name, exact: true }).click();
const shot = async (name) =>
  page.screenshot({ path: fileURLToPath(new URL(name + ".png", out)) });
try {
  await page.goto(base + "/datasets");
  await expect(page.locator(".active-config")).toContainText("合成样例 A", {
    timeout: 30000,
  });
  await page
    .getByLabel("选择轨迹文件")
    .setInputFiles("public/packages/sample-B.json");
  await click("下一步：字段与约定");
  await click("校验当前草稿");
  await expect(
    page.getByRole("heading", { name: "本次校验报告" }),
  ).toBeVisible();
  await click("下一步：确认启用");
  await click("保存配置");
  await page.locator("summary").filter({ hasText: "车辆属性关联" }).click();
  await page
    .getByLabel("选择合成属性", { exact: true })
    .setInputFiles("public/packages/attributes-B-partial.json");
  await expect(page.getByRole("status").last()).toContainText("属性已加入");
  await page.locator("summary").filter({ hasText: "研究区域配置" }).click();
  const source = JSON.parse(
    fs.readFileSync("public/geo/regions.geojson", "utf8"),
  );
  const region = {
    ...source,
    features: source.features
      .filter((f) => f.properties.code === "LT-01")
      .map((f) => ({
        ...f,
        properties: { ...f.properties, code: "DRAFT-01" },
      })),
  };
  await page.getByLabel("选择区域 GeoJSON").setInputFiles({
    name: "research-reference.geojson",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(region)),
  });
  await page.getByLabel("区域坐标约定").selectOption("EPSG:4326");
  await click("校验并加入区域草稿");
  await expect(page.getByRole("status").last()).toContainText("区域已加入");
  await page.waitForTimeout(1200);
  await page.locator(".related-assets").scrollIntoViewIfNeeded();
  await shot("region-draft-preview");
  await click("校验当前草稿");
  await expect(page.locator(".validation-issues")).toContainText("未匹配 200");
  await click("下一步：确认启用");
  await click("设为当前并前往地图");
  await expect(page.getByLabel("回放日期")).toHaveValue("2026-09-23");
  await expect(page.locator(".filters")).toContainText("1 份研究参考边界");
  await expect(
    page.locator(".filters .control-section").filter({ hasText: "车辆类别" }),
  ).toContainText("未知");
  await page.waitForTimeout(1200);
  await shot("region-attributes-activated");
  await click("分析范围");
  await page.getByRole("option").filter({ hasText: "DRAFT-01" }).click();
  await expect(page.locator(".selection-title")).toContainText(
    "三阳路合围区域",
  );
  await expect(page.locator(".selection-title")).toContainText(
    "仅统计已覆盖部分",
  );
  await page.waitForTimeout(900);
  await shot("region-version-query");
  checks.push(
    "区域/属性草稿启用：新区域编码重新空间关联、车型增加 unknown，统计同版本",
  );
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  await page.reload();
  await expect(page.locator(".active-config")).toContainText("合成样例 A", {
    timeout: 30000,
  });
  await expect(page.locator(".saved-configurations")).toContainText(
    "需重新选择文件",
  );
  const row = page
    .locator(".saved-configurations tr")
    .filter({ hasText: "可恢复内置引用" });
  await row.getByRole("button", { name: "设为当前", exact: true }).click();
  await expect(page.locator(".filters")).toContainText("14 份研究参考边界");
  await expect(page.getByTestId("vehicles")).toHaveText("800");
  checks.push(
    "刷新诚实标识会话失效；恢复 B 内置引用使用原研究边界，不混用失效区域",
  );
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  const aRow = page
    .locator(".saved-configurations tr")
    .filter({ hasText: "合成样例 A" });
  await aRow.getByRole("button", { name: /移除/ }).click();
  await click("取消");
  await expect(aRow).toHaveCount(1);
  await aRow.getByRole("button", { name: /移除/ }).click();
  await click("确认移除");
  await expect(aRow).toHaveCount(0);
  expect(fs.existsSync("public/packages/sample-A.json")).toBe(true);
  const current = page
    .locator(".saved-configurations tr")
    .filter({ hasText: "当前配置" });
  await expect(current.getByRole("button", { name: /移除/ })).toBeDisabled();
  checks.push("删除有确认，当前不可删除，只移除配置，不删除样例源文件");
  await page
    .getByLabel("选择轨迹文件")
    .setInputFiles("public/packages/sample-B.json");
  await click("下一步：字段与约定");
  await click("校验当前草稿");
  await page
    .getByLabel("合成车辆标识", { exact: true })
    .selectOption("start")
    .catch(async () => {
      await click("修改映射");
      await page
        .getByLabel("合成车辆标识", { exact: true })
        .selectOption("start");
    });
  await page.waitForTimeout(700);
  await expect(page.locator(".import-preview")).toContainText("尚未校验");
  checks.push("连续修改不接受旧校验报告");
  await shot("saved-session-state");
  expect(errors).toEqual([]);
} finally {
  fs.writeFileSync(
    new URL("region-config-report.json", out),
    JSON.stringify({ checks, errors, browser: browser.version() }, null, 2),
  );
  console.log(checks);
  await browser.close();
}
