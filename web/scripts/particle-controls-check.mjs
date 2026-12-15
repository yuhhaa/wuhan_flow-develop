import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
const out = fileURLToPath(
  new URL("../../docs/screenshots/particle-controls", import.meta.url),
);
fs.mkdirSync(out, { recursive: true });
if (process.argv.includes("--zoom")) {
  await import("./particle-zoom-check.mjs");
  process.exit(0);
}
if (process.argv.includes("--gesture")) {
  await import("./particle-gesture-check.mjs");
  process.exit(0);
}
if(process.argv.includes("--production")){await import("./particle-production-check.mjs");process.exit(0);}
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = {
  date: new Date().toISOString(),
  browser: browser.version(),
  checks: [],
  errors: [],
  sizes: [],
  angles: [],
  layouts: [],
};
page.on("pageerror", (e) => report.errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") report.errors.push(m.text());
});
const pass = (s) => {
  report.checks.push(s);
  console.log("PASS", s);
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const shot = (name) => page.screenshot({ path: out + "/" + name + ".png" });
const data = async (name) =>
  JSON.parse(await page.locator(".map-canvas").getAttribute("data-" + name));
const result = () =>
  page.locator(".carbon-card").getAttribute("data-result-kg");
const range = async (name, v) => {
  await page.getByLabel(name, { exact: true }).evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
  await page.waitForTimeout(250);
};
const waitMap = async () => {
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await expect(page.locator(".map-error")).toHaveCount(0);
  await expect
    .poll(async () => (await data("particles"))?.active)
    .toBeGreaterThan(0);
  await page.waitForTimeout(800);
};
const seek = (t) => range("回放游标", t);
const mode = (m) =>
  page.getByLabel("道路亮灯方式", { exact: true }).selectOption(m);
const lit = async (v) => {
  await expect(page.locator(".map-canvas")).toHaveAttribute(
    "data-road-lit",
    String(v),
  );
  if (v) await expect(page.locator(".road-glow-legend")).toBeVisible();
  else await expect(page.locator(".road-glow-legend")).toBeHidden();
};
const stats = async () => ({
  counts: await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/stores/app.ts")?.name;
    const { useApp } = await import(url || "/src/stores/app.ts");
    return useApp.getState().snapshot.stats;
  }),
  result: await result(),
  road: await data("road-activity"),
});
const invariants = async (original) => expect(await stats()).toEqual(original);
const sameView = (a, b) => {
  expect(a.center[0]).toBeCloseTo(b.center[0], 8);
  expect(a.center[1]).toBeCloseTo(b.center[1], 8);
  expect(a.zoom).toBeCloseTo(b.zoom, 8);
};
const rects = () =>
  page.evaluate(() => {
    const r = (s) => {
      const e = document.querySelector(s);
      return e && getComputedStyle(e).visibility !== "hidden"
        ? e.getBoundingClientRect().toJSON()
        : null;
    };
    return {
      width: innerWidth,
      height: innerHeight,
      card: r(".carbon-card"),
      tools: r(".map-tools"),
      timeline: r(".timeline"),
      drawer: r(".drawer"),
      analysis: r(".analysis:not(.compact)"),
      legend: r(".map-legend"),
      control: r(".map-control-popover"),
      map: r(".workspace"),
    };
  });
const disjoint = (a, b) =>
  !a ||
  !b ||
  a.right <= b.left ||
  b.right <= a.left ||
  a.bottom <= b.top ||
  b.bottom <= a.top;
const checkLayout = async () => {
  const r = await rects();
  report.layouts.push(r);
  expect(r.card).not.toBeNull();
  expect(r.card.bottom).toBeLessThan(r.timeline.top);
  expect(r.card.x).toBeGreaterThanOrEqual(0);
  expect(r.card.right).toBeLessThanOrEqual(r.width);
  for (const key of ["tools", "drawer", "analysis", "legend", "control"])
    expect(disjoint(r.card, r[key]), key + " overlaps card").toBe(true);
  return r;
};
const listeners = () =>
  page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/timeline/clock.ts")?.name;
    const { clock } = await import(url || "/src/timeline/clock.ts");
    return clock.listeners.size;
  });
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  await lit(false);
  await seek(1350);
  expect(await page.locator(".topbar nav a").allTextContents()).toEqual([
    "地图工作台",
    "对比分析",
    "数据配置",
    "环境与情景",
  ]);
  report.runtime = await page.evaluate(async () => ({
    url: location.href,
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    caches: await caches.keys(),
    vite: performance
      .getEntriesByType("resource")
      .some((e) => e.name.includes("/@vite/client")),
  }));
  report.initial = await stats();
  report.cameraInitial = await data("camera");
  const initialListeners = await listeners();
  await checkLayout();
  await shot("default-off-1440");
  await click("显示设置");
  for (const representation of ["演示聚合", "演示轨迹"]) {
    await click(representation);
    const original = await data("particles");
    for (const diameter of [4, 8, 16]) {
      await range("粒子大小（直径）", diameter);
      const after = await data("particles");
      expect(after).toEqual({ ...original, diameter });
      await invariants(report.initial);
      report.sizes.push(after);
      await shot(
        (representation === "演示聚合" ? "aggregate" : "trips") +
          "-" +
          diameter +
          "px",
      );
    }
    for (const preset of ["analysis", "detail", "glow"]) {
      await page.getByLabel("显示预设", { exact: true }).selectOption(preset);
      expect((await data("particles")).diameter).toBe(16);
      await lit(false);
      await invariants(report.initial);
    }
  }
  await click("演示聚合");
  await range("粒子大小（直径）", 8);
  await page.getByRole("switch", { name: "显示流动粒子", exact: true }).click();
  await expect(
    page.getByLabel("粒子大小（直径）", { exact: true }),
  ).toBeDisabled();
  await page.getByRole("switch", { name: "显示流动粒子", exact: true }).click();
  expect((await data("particles")).diameter).toBe(8);
  pass(
    "聚合/轨迹两模式暂停调4/8/16px；三个预设保留尺寸，计数/坐标/查询/减排不变",
  );
  for (const m of ["off", "manual", "playing"]) {
    await mode(m);
    await lit(m === "manual");
    await click("播放回放");
    await lit(m !== "off");
    await page.waitForTimeout(400);
    await click("暂停回放");
    await lit(m === "manual");
    await seek(1350);
    await lit(m === "manual");
  }
  await mode("manual");
  await page.getByLabel("道路配色", { exact: true }).selectOption("violet");
  await lit(true);
  await page.getByLabel("显示预设", { exact: true }).selectOption("analysis");
  await lit(true);
  await page.getByLabel("道路配色", { exact: true }).selectOption("aurora");
  await page.getByLabel("显示预设", { exact: true }).selectOption("glow");
  await click("关闭抽屉");
  await shot("manual-same-view");
  await click("道路亮灯");
  await page
    .getByLabel("快捷道路亮灯方式", { exact: true })
    .selectOption("off");
  await lit(false);
  await click("关闭地图控件");
  pass("道路三方式×播放/暂停/暂停拖动；换主题预设不改选择；快捷入口同一状态");
  await click("播放回放");
  await page.waitForTimeout(650);
  report.moving1 = await data("particles");
  await shot("moving-t1");
  await page.waitForTimeout(650);
  report.moving2 = await data("particles");
  await shot("moving-t2");
  expect(report.moving2.time).toBeGreaterThan(report.moving1.time);
  expect(report.moving2.firstPosition).not.toEqual(
    report.moving1.firstPosition,
  );
  await lit(false);
  await click("暂停回放");
  await page.waitForTimeout(400);
  const frozen = await page.screenshot({
    clip: { x: 450, y: 260, width: 340, height: 250 },
  });
  await page.waitForTimeout(450);
  expect(
    frozen.equals(
      await page.screenshot({
        clip: { x: 450, y: 260, width: 340, height: 250 },
      }),
    ),
  ).toBe(true);
  await seek(1350);
  pass("关灯时两个实际播放时刻的粒子位置变化；暂停地图像素冻结");
  await click("隐藏碳减排卡片");
  await expect(page.locator(".carbon-overlay")).toHaveCount(0);
  await shot("card-hidden");
  await click("演示布局");
  await expect(page.locator(".carbon-overlay")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".carbon-overlay")).toHaveCount(0);
  await click("碳减排卡片");
  await checkLayout();
  await invariants(report.initial);
  const before = await page.locator(".carbon-card").boundingBox();
  await page.mouse.move(before.x + 45, before.y + 18);
  await page.mouse.down();
  await page.mouse.move(before.x - 145, before.y - 62, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const dragged = await page.locator(".carbon-card").boundingBox();
  expect(dragged.x).not.toBe(before.x);
  await checkLayout();
  await click("查看详情与口径");
  await expect(page.locator(".carbon-method")).toBeVisible();
  await expect(page.locator(".carbon-method")).toContainText("假设基准");
  await shot("carbon-details");
  await click("恢复卡片位置");
  await click("关闭口径");
  await checkLayout();
  await click("显示设置");
  await page.locator("summary").filter({ hasText: "成果浮层" }).click();
  await page
    .getByRole("switch", { name: "显示碳减排卡片", exact: true })
    .click();
  await expect(page.locator(".carbon-card")).toHaveCount(0);
  await page
    .getByRole("switch", { name: "显示碳减排卡片", exact: true })
    .click();
  await click("关闭抽屉");
  pass("卡片×隐藏/工具恢复/设置同步；演示布局不强制弹回；标题拖动/复位/口径");
  await click("视角");
  const originalView = await data("camera");
  for (const bearing of [0, 90, 180, 270, 359, 360]) {
    await range("水平旋转", bearing);
    const view = await data("camera");
    sameView(view, originalView);
    expect(((view.bearing % 360) + 360) % 360).toBeCloseTo(bearing % 360, 4);
    report.angles.push(view);
    await invariants(report.initial);
    if ([90, 180].includes(bearing)) await shot("bearing-" + bearing);
  }
  for (const pitch of [0, 30, 60]) {
    await range("俯仰角度", pitch);
    const view = await data("camera");
    sameView(view, originalView);
    expect(view.pitch).toBeCloseTo(pitch, 4);
    report.angles.push(view);
    await invariants(report.initial);
    await shot("pitch-" + pitch);
  }
  await range("水平旋转", 90);
  await click("回正北");
  await page.waitForTimeout(350);
  sameView(await data("camera"), originalView);
  expect((await data("camera")).pitch).toBe(60);
  await click("切换二维/三维");
  await page.waitForTimeout(350);
  expect((await data("camera")).pitch).toBe(0);
  await click("切换二维/三维");
  await page.waitForTimeout(350);
  expect((await data("camera")).pitch).toBe(60);
  await range("俯仰角度", 30);
  await range("水平旋转", 0);
  await click("关闭地图控件");
  await page.mouse.move(700, 410);
  await page.mouse.down({ button: "right" });
  await page.waitForTimeout(100);
  await page.mouse.move(820, 460, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(500);
  const gesture = await data("camera");
  expect(Math.abs(gesture.bearing)).toBeGreaterThan(1);
  await click("视角");
  await expect(page.getByLabel("水平旋转", { exact: true })).toHaveValue(
    String(Math.round(((gesture.bearing % 360) + 360) % 360) % 360),
  );
  await click("显示设置");
  await range("粒子大小（直径）", 16);
  await shot("particle-and-angle-controls");
  await click("关闭抽屉");
  await click("播放回放");
  await page.waitForTimeout(650);
  await click("暂停回放");
  await page.waitForTimeout(250);
  const retained = await data("camera");
  sameView(retained, gesture);
  expect(retained.bearing).toBe(gesture.bearing);
  expect(retained.pitch).toBe(gesture.pitch);
  await seek(1350);
  await click("视角");
  await range("水平旋转", 0);
  await range("俯仰角度", 0);
  await click("关闭地图控件");
  await click("显示设置");
  await range("粒子大小（直径）", 8);
  await click("关闭抽屉");
  pass(
    "0/90/180/270/359/360与俯仰0/30/60；右拖手势同步、回北、2D/3D；播放和显示设置不抢相机",
  );
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(450);
    await checkLayout();
    await shot("default-" + width);
    await click("显示设置");
    await page.waitForTimeout(250);
    await checkLayout();
    await shot("settings-" + width);
    await click("关闭抽屉");
    await click("视角");
    await expect(page.locator(".map-control-popover")).toBeVisible();
    await checkLayout();
    await shot("camera-controls-" + width);
    await click("关闭地图控件");
  }
  await click("演示布局");
  await page.waitForTimeout(350);
  await lit(false);
  await checkLayout();
  await shot("presentation");
  await page.keyboard.press("Escape");
  pass("1920/1440/1366和演示布局：浮层不压时间轴/工具/侧栏");
  await page.setViewportSize({ width: 1440, height: 900 });
  const pick = async (name) => {
    await click("分析范围");
    await page.getByLabel("搜索分析范围").fill(name);
    await page.getByRole("option").filter({ hasText: name }).click();
  };
  await pick("LT-01");
  await expect(page.getByTestId("passages")).not.toHaveText("16,564");
  await pick("LT-02");
  await expect(page.locator(".map-empty")).toBeVisible();
  expect((await data("road-activity")).features).toBe(0);
  expect((await data("particles")).active).toBe(0);
  await lit(false);
  expect(await result()).toBe("unavailable");
  await click("重置所有筛选");
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  await seek(1350);
  for (const label of ["燃油", "重型", "Accel"]) {
    await page
      .locator(".filters")
      .getByRole("button", { name: label, exact: true })
      .click();
    await expect.poll(result).not.toBe(report.initial.result);
    await click("重置所有筛选");
    await expect.poll(result).toBe(report.initial.result);
  }
  await page.getByLabel("播放倍速").selectOption("60");
  await seek(3599);
  await click("播放回放");
  await page.waitForTimeout(350);
  await click("暂停回放");
  await expect(page.getByTestId("replay-time")).toContainText("08:00:");
  expect(await result()).toBe(report.initial.result);
  await page.getByLabel("播放倍速").selectOption("10");
  pass("范围/能源/车型/模式筛选；覆盖外清空粒子/结果；倍速和循环不累加");
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "样例 B", exact: true }).click();
  await page.getByLabel("选择轨迹文件").setInputFiles(await (await dl).path());
  await click("下一步：字段与约定");
  await click("校验当前草稿");
  await expect(page.getByRole("heading", { name: "本次校验报告" })).toBeVisible(
    { timeout: 30000 },
  );
  await click("下一步：确认启用");
  await click("设为当前并前往地图");
  await waitMap();
  await expect(page.getByTestId("vehicles")).toHaveText("800");
  report.resultB = await result();
  await lit(false);
  await shot("dataset-B");
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await click("交通情景");
  await expect(page.getByRole("heading", { name: "情景参数" })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/scenarios/);
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  expect(await page.locator(".maplibregl-canvas").count()).toBe(1);
  expect(await listeners()).toBe(initialListeners);
  pass(
    "数据配置导入启用B；四导航/环境两个原Tab/刷新；切页后单地图和播放监听数量不增加",
  );
  await page.evaluate(() => {
    localStorage.setItem(
      "wuhan-flow-style",
      JSON.stringify({
        visualVersion: 2,
        roadHighlight: true,
        size: 1.8,
        weight: 5,
        colorBy: "energy",
      }),
    );
    localStorage.setItem(
      "wuhan-flow-camera",
      JSON.stringify({
        center: [114.29, 30.58],
        zoom: 10,
        pitch: 52,
        bearing: -25,
      }),
    );
  });
  await page.reload();
  await waitMap();
  await lit(false);
  expect((await data("particles")).diameter).toBe(8);
  expect((await data("camera")).zoom).toBeGreaterThan(12);
  await click("显示设置");
  await expect(page.getByLabel("代表比例", { exact: true })).toHaveValue("5");
  await mode("manual");
  await click("关闭抽屉");
  await page.reload();
  await waitMap();
  await lit(true);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("wuhan-flow-style")),
  );
  expect(saved.visualVersion).toBe(3);
  expect(saved.roadLightingMode).toBe("manual");
  report.migration = saved;
  pass(
    "旧默认常亮迁移关灯一次，保留其他设置，随后手动选择可持久化；旧远相机不覆盖定位",
  );
  expect(report.errors).toEqual([]);
} finally {
  fs.writeFileSync(
    out + "/browser-report.json",
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
