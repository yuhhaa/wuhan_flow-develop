import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";
const out = new URL("../../docs/screenshots/", import.meta.url);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
const errors = [],
  requests = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("request", (r) => requests.push(r.url()));
const base = process.env.CHECK_URL || "http://127.0.0.1:5173";
const shot = async (name) => {
  await page.screenshot({ path: fileURLToPath(new URL(name + ".png", out)) });
};
const check = (name) => {
  checks.push(name);
  console.log("PASS", name);
};
try {
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "播放回放", exact: true }).click();
  await page.waitForTimeout(500);
  const t0 = await page.getByTestId("replay-time").textContent();
  const movingA = await page.screenshot({
    clip: { x: 650, y: 330, width: 330, height: 200 },
  });
  await page.waitForTimeout(1000);
  const movingB = await page.screenshot({
    clip: { x: 650, y: 330, width: 330, height: 200 },
  });
  expect(movingA.equals(movingB)).toBe(false);
  expect(await page.getByTestId("replay-time").textContent()).not.toBe(t0);
  check("播放：回放时间与中央地图像素发生变化");
  await page.getByRole("button", { name: "暂停回放", exact: true }).click();
  await page.waitForTimeout(500);
  const frozenTime = await page.getByTestId("replay-time").textContent();
  const freezeA = await page.screenshot({
    clip: { x: 650, y: 330, width: 330, height: 200 },
  });
  await page.waitForTimeout(700);
  const freezeB = await page.screenshot({
    clip: { x: 650, y: 330, width: 330, height: 200 },
  });
  expect(await page.getByTestId("replay-time").textContent()).toBe(frozenTime);
  expect(freezeA.equals(freezeB)).toBe(true);
  check("暂停：时间及地图像素冻结");
  await page.getByRole("slider", { name: "回放游标", exact: true }).focus();
  await page.keyboard.press("Home");
  await expect(page.getByTestId("replay-time")).toHaveText("08:00:00");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("replay-time")).toHaveText("08:00:01");
  await page
    .getByRole("slider", { name: "回放游标", exact: true })
    .evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(el, "1320");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  await expect(page.getByTestId("replay-time")).toHaveText("08:22:00");
  check("键盘与拖动事件定位游标");
  const passages = await page.getByTestId("passages").textContent();
  await page.getByLabel("显示设置", { exact: true }).click();
  await page.getByLabel("代表比例", { exact: true }).selectOption("20");
  await expect(page.locator(".map-legend")).toContainText("最多代表20");
  await page.getByLabel("关闭抽屉", { exact: true }).click();
  await expect(page.getByTestId("passages")).toHaveText(passages);
  check("代表比例变化不改变完整统计");
  await page.getByLabel("研究区域", { exact: true }).selectOption("LT-01");
  await expect(page.getByTestId("passages")).not.toHaveText(passages);
  await page.getByRole("button", { name: "燃油", exact: true }).click();
  await page.getByRole("button", { name: "未知", exact: true }).click();
  await expect(page.locator(".energy-rows")).toContainText("100.0");
  const regionPassages = await page.getByTestId("passages").textContent();
  await page.getByRole("button", { name: "Cruise", exact: true }).click();
  await expect(page.getByTestId("passages")).not.toHaveText(regionPassages);
  check("区域、能源与运行模式交集查询同步统计");
  await page.getByLabel("重置所有筛选", { exact: true }).click();
  await page.getByRole("button", { name: "片区细览", exact: true }).click();
  await page.waitForTimeout(1200);
  await page.getByLabel("本地操作助手", { exact: true }).click();
  await page.getByRole("button", { name: "生成操作预览" }).click();
  await page.getByRole("button", { name: "应用操作", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("已应用");
  await page.getByRole("button", { name: "撤销上次操作" }).click();
  await page.getByLabel("关闭抽屉", { exact: true }).click();
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  check("本地指令预览、应用、摘要与撤销");
  await page.getByLabel("显示设置", { exact: true }).click();
  await page.getByLabel("代表比例", { exact: true }).selectOption("5");
  await page.getByLabel("关闭抽屉", { exact: true }).click();
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "片区细览", exact: true }).click();
    await page.waitForTimeout(1300);
    await shot(`workspace-${width}`);
    const timeline = await page.locator(".timeline").boundingBox();
    expect(timeline.y + timeline.height).toBeLessThanOrEqual(height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByLabel("显示设置", { exact: true }).click();
    await shot(`settings-${width}`);
    const drawer = await page.locator(".drawer").boundingBox();
    expect(drawer.y + drawer.height).toBeLessThan(timeline.y);
    await page.getByLabel("关闭抽屉", { exact: true }).click();
    await page.getByRole("button", { name: "演示布局", exact: true }).click();
    await expect(page.locator(".map-legend")).toContainText("演示数据");
    await expect(page.locator(".map-attribution")).toBeVisible();
    await shot(`presentation-${width}`);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "演示布局", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "数据中心", exact: true }).click();
    await shot(`datasets-${width}`);
    await page.getByRole("link", { name: "地图工作台", exact: true }).click();
    await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
    check(`${width}×${height} 工作台、设置、演示布局、数据中心截图与遮挡检查`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("研究区域", { exact: true }).selectOption("LS-08");
  await expect(page.locator(".map-empty")).toContainText("无合成记录");
  check("无道路覆盖选区显示空态，不填充虚构数据");
  await page.getByRole("link", { name: "数据中心", exact: true }).click();
  await page.getByRole("button", { name: "合成包预览", exact: true }).click();
  await page
    .getByLabel("选择合成包", { exact: true })
    .setInputFiles(
      fileURLToPath(
        new URL("../public/packages/demo-wuhan.json", import.meta.url),
      ),
    );
  await expect(page.getByRole("status")).toContainText("校验通过");
  await shot("synthetic-package-preview");
  await page
    .getByLabel("选择合成包", { exact: true })
    .setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"approved":true,"source_kind":"observed"}'),
    });
  await expect(page.getByRole("status")).toContainText("校验失败");
  check("合成包通过；自称 approved 的真实包被拒绝");
  await page.goto(
    base + "/workspace?dataset=legacy_apr&release_profile=analyst_internal",
  );
  await expect(page.locator(".dataset-gate")).toContainText(
    "当前来源尚未获准展示",
  );
  await expect(
    page.getByRole("slider", { name: "回放游标", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".profile")).toHaveText("public_demo");
  check("真实源不回退演示；URL不能提升发布配置");
  await page.getByRole("link", { name: "对比分析", exact: true }).click();
  await expect(page.locator(".compare-metrics").first()).toContainText("1,369");
  await shot("compare");
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "运行计算 · blocked" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "交通情景", exact: true }).click();
  await shot("scenarios");
  check("辅助页面交互及模型未计算状态");
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await page.getByRole("button", { name: "播放回放", exact: true }).click();
  const fps = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const start = performance.now();
        let n = 0;
        function frame(now) {
          n++;
          if (now - start >= 3000) resolve((n * 1000) / (now - start));
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }),
  );
  await page.getByRole("button", { name: "暂停回放", exact: true }).click();
  const active = await page.locator(".map-legend p").innerText();
  const result = {
    date: new Date().toISOString(),
    os: os.platform() + " " + os.release(),
    cpu: os.cpus()[0]?.model,
    memoryGiB: Math.round(os.totalmem() / 2 ** 30),
    browser: await browser.version(),
    renderer: await page.evaluate(() => {
      const gl = document
        .querySelector(".maplibregl-canvas")
        .getContext("webgl2");
      return gl.getParameter(
        gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL,
      );
    }),
    deviceScaleFactor: 1,
    checks,
    errors,
    externalRequests: requests.filter(
      (url) =>
        !url.startsWith(base) &&
        !url.startsWith("blob:") &&
        !url.startsWith("data:"),
    ),
    observedRafFps3Seconds: fps,
    active,
    limits:
      "Not 10-minute pressure test; RAF rate is not end-to-end GPU frame timing; 5000 concurrent/100000 vertex target not certified",
  };
  fs.writeFileSync(
    new URL("../../docs/browser-acceptance.json", import.meta.url),
    JSON.stringify(result, null, 2),
  );
  expect(errors).toEqual([]);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
