import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const out = fileURLToPath(
  new URL("../../docs/screenshots/road-glow/", import.meta.url),
);
fs.mkdirSync(out, { recursive: true });
const base = process.env.CHECK_URL || "http://127.0.0.1:5180";
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const report = {
  browser: browser.version(),
  date: new Date().toISOString(),
  checks: [],
  errors: [],
  viewports: [],
  video: null,
};
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => report.errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") report.errors.push(m.text());
});
const pass = (name) => {
  report.checks.push(name);
  console.log("PASS", name);
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const shot = (name) => page.screenshot({ path: out + "/" + name + ".png" });
const road = async () =>
  JSON.parse(
    await page.locator(".map-canvas").getAttribute("data-road-activity"),
  );
const result = () =>
  page.locator(".carbon-card").getAttribute("data-result-kg");
const range = async (name, value) =>
  page.getByLabel(name, { exact: true }).evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
const query = () => page.locator(".carbon-card").getAttribute("data-query-id");
const waitMap = async () => {
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await expect(page.locator(".map-error")).toHaveCount(0);
  await expect.poll(async () => (await road())?.features).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
};
const seek = async (time) => {
  await page
    .getByRole("slider", { name: "回放游标", exact: true })
    .evaluate((el, t) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, String(t));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, time);
  await page.waitForTimeout(220);
};
const crop = { x: 585, y: 380, width: 165, height: 160 };
try {
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  expect(await page.locator(".topbar nav a").allTextContents()).toEqual([
    "地图工作台",
    "对比分析",
    "数据配置",
    "环境与情景",
  ]);
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  report.overviewCamera = JSON.parse(
    await page.locator(".map-canvas").getAttribute("data-camera"),
  );
  await shot("after-overview-1440");
  await click("街区细览");
  await page.waitForTimeout(1400);
  report.detailCamera = JSON.parse(
    await page.locator(".map-canvas").getAttribute("data-camera"),
  );
  report.roadA = await road();
  report.resultAkg = await result();
  expect(report.roadA.query).toBe(await query());
  expect(report.roadA.features).toBeGreaterThan(0);
  await shot("after-detail-1440");
  pass("默认辉光、短尾与合成结果；地图/成果同 query_id");
  const camera = await page.locator(".map-canvas").getAttribute("data-camera");
  await click("播放回放");
  await page.waitForTimeout(800);
  report.time1 = await page.getByTestId("replay-time").innerText();
  const a = await page.screenshot({ clip: crop });
  await shot("moving-t1");
  await page.waitForTimeout(800);
  report.time2 = await page.getByTestId("replay-time").innerText();
  const b = await page.screenshot({ clip: crop });
  await shot("moving-t2");
  expect(a.equals(b)).toBe(false);
  expect(report.time2).not.toBe(report.time1);
  await click("暂停回放");
  await page.waitForTimeout(500);
  const c = await page.screenshot({ clip: crop });
  await page.waitForTimeout(700);
  expect(c.equals(await page.screenshot({ clip: crop }))).toBe(true);
  expect(await result()).toBe(report.resultAkg);
  expect(await page.locator(".map-canvas").getAttribute("data-camera")).toBe(
    camera,
  );
  pass("不同播放时刻像素变化；暂停像素冻结；结果合计与相机不变");
  await seek(1350);
  const r1 = await road();
  await seek(1850);
  const r2 = await road();
  expect(r1.bucket).toBe(1200);
  expect(r2.bucket).toBe(1800);
  expect(r2.bucketSum).not.toBe(r1.bucketSum);
  expect(r2.maximum).toBe(r1.maximum);
  await seek(1350);
  expect(await road()).toEqual(r1);
  await click("放大");
  await page.waitForTimeout(700);
  expect((await road()).maximum).toBe(r1.maximum);
  await click("街区细览");
  await page.waitForTimeout(1000);
  pass("拖动按桶刷新、回退可复现；缩放不改固定色阶/总数");
  await click("显示设置");
  await page.getByRole("switch", { name: "显示流动粒子" }).click();
  await click("关闭抽屉");
  await page.waitForTimeout(500);
  await expect(page.locator(".map-legend")).toContainText("活动粒子 0");
  expect(await road()).toEqual(r1);
  expect(await result()).toBe(report.resultAkg);
  await shot("roads-without-particles");
  const emptyMotion = await page.screenshot({ clip: crop });
  await click("播放回放");
  await page.waitForTimeout(600);
  expect(emptyMotion.equals(await page.screenshot({ clip: crop }))).toBe(true);
  await click("暂停回放");
  await seek(1350);
  pass("关闭粒子仍有完整道路；同桶播放不每帧改变辉光");
  await click("显示设置");
  await page.getByRole("switch", { name: "显示流动粒子" }).click();
  await page.getByLabel("道路配色", { exact: true }).selectOption("violet");
  await page.getByLabel("代表比例", { exact: true }).selectOption("5");
  await range("粒子大小", 2.5);
  await range("辉光强度", 1.2);
  await click("关闭抽屉");
  await page.waitForTimeout(400);
  await shot("violet-alternative");
  expect(await result()).toBe(report.resultAkg);
  expect(await road()).toEqual(r1);
  await click("显示设置");
  await page.getByLabel("显示预设", { exact: true }).selectOption("analysis");
  await page.getByLabel("道路配色", { exact: true }).selectOption("cyan");
  await click("关闭抽屉");
  await page.waitForTimeout(350);
  await shot("analysis-preset");
  await click("显示设置");
  await page.getByLabel("着色方式", { exact: true }).selectOption("energy");
  await click("关闭抽屉");
  await expect(page.locator(".road-glow-legend")).toContainText("中性道路");
  expect(await result()).toBe(report.resultAkg);
  await click("显示设置");
  await click("恢复默认显示");
  await click("关闭抽屉");
  await click("收起成果卡");
  await expect(page.locator(".carbon-card")).toHaveCount(0);
  await page.locator(".carbon-restore").click();
  expect(await result()).toBe(report.resultAkg);
  await page
    .locator(".carbon-foot")
    .getByRole("button", { name: "口径" })
    .click();
  await expect(page.locator(".carbon-method")).toContainText("非官方");
  await shot("carbon-method");
  await click("关闭口径");
  pass("三配色/分析预设/比例/大小/透明参数不改总量；卡片收起恢复与口径有效");
  // Measure one real 12-second map playback, recording the actual WebGL canvas.
  await seek(1350);
  await click("播放回放");
  const video = await page.evaluate(async () => {
    const canvas = document.querySelector(".map-canvas canvas");
    const gpu = canvas.getContext("webgl2");
    const ext = gpu?.getExtension("WEBGL_debug_renderer_info");
    const renderer = ext
      ? gpu.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      : "unavailable";
    const heapBefore = performance.memory?.usedJSHeapSize;
    const times = [],
      chunks = [];
    let prev = performance.now(),
      raf = 0,
      stopped = false;
    const frame = (now) => {
      times.push(now - prev);
      prev = now;
      if (!stopped) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    let recorder, stream, done, error;
    try {
      stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, {
        mimeType: "video/webm;codecs=vp9",
        videoBitsPerSecond: 2500000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      done = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.start();
    } catch (e) {
      error = String(e);
    }
    await new Promise((resolve) => setTimeout(resolve, 12000));
    stopped = true;
    cancelAnimationFrame(raf);
    if (recorder) {
      recorder.stop();
      await done;
      stream.getTracks().forEach((t) => t.stop());
    }
    const sorted = [...times].sort((a, b) => a - b);
    const blob = new Blob(chunks, { type: "video/webm" });
    const encoded = chunks.length
      ? await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.readAsDataURL(blob);
        })
      : null;
    return {
      renderer,
      heapBefore,
      heapAfter: performance.memory?.usedJSHeapSize,
      frames: times.length,
      meanMs: times.reduce((s, v) => s + v, 0) / times.length,
      p95Ms: sorted[Math.floor(sorted.length * 0.95)],
      bytes: blob.size,
      error,
      encoded,
    };
  });
  await click("暂停回放");
  if (video.encoded)
    fs.writeFileSync(
      out + "/map-playback-12s.webm",
      Buffer.from(video.encoded, "base64"),
    );
  delete video.encoded;
  report.video = video;
  await seek(1350);
  report.performance = await page.evaluate(async () => {
    const loaded = (path) =>
      performance
        .getEntriesByType("resource")
        .find((e) => new URL(e.name).pathname === path)?.name || path;
    const { useApp } = await import(loaded("/src/stores/app.ts"));
    const { buildRoadActivity } = await import("/src/traffic/roadActivity.ts");
    const { aggregate, volumeFlows, weightedParticles, positionAt } =
      await import("/src/traffic/engine.ts");
    const { clock } = await import(loaded("/src/timeline/clock.ts"));
    const s = useApp.getState(),
      copy = structuredClone(s.snapshot),
      begin = performance.now();
    const activity = buildRoadActivity(copy, s.roads),
      buildMs = performance.now() - begin;
    const parts = weightedParticles(
      volumeFlows(aggregate(copy.events, copy.filter)),
      s.style.weight,
    );
    const active = parts.filter(
      (p) => p.start <= clock.time && p.end > clock.time,
    );
    const camera = JSON.parse(
      document.querySelector(".map-canvas").dataset.camera,
    );
    return {
      buildMs,
      geometryFeatures: activity.geometry.features.length,
      networkWays: new Set(
        activity.geometry.features.flatMap((f) =>
          f.properties.edges.map((e) => e.replace(/-(forward|reverse)$/, "")),
        ),
      ).size,
      vertices: activity.geometry.features.reduce(
        (n, f) => n + f.geometry.coordinates.length,
        0,
      ),
      allParticles: parts.length,
      activeParticles: active.length,
      activeParticleVertices: active.reduce((n, p) => n + p.path.length, 0),
      clockListeners: clock.listeners.size,
      camera,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigator.deviceMemory,
      userAgent: navigator.userAgent,
      firstPosition: active[0] ? positionAt(active[0], clock.time) : null,
    };
  });
  pass("实际播放 12 秒并采样帧间隔/堆内存、查询几何耗时与绘制规模");
  await seek(1350);
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await click("街区细览");
    await page.waitForTimeout(1100);
    const rects = await page.evaluate(() => {
      const r = (s) =>
        document.querySelector(s)?.getBoundingClientRect().toJSON();
      return {
        card: r(".carbon-card"),
        tools: r(".map-tools"),
        timeline: r(".timeline"),
        map: r(".workspace"),
      };
    });
    expect(rects.card.right).toBeLessThanOrEqual(rects.tools.left);
    expect(rects.card.bottom).toBeLessThan(rects.timeline.top);
    report.viewports.push({ width, height, ...rects });
    await shot("default-" + width);
    await click("演示布局");
    await page.waitForTimeout(500);
    await shot("presentation-" + width);
    await expect(page.locator(".carbon-card")).toBeVisible();
    await page.keyboard.press("Escape");
    await click("显示设置");
    await shot("settings-" + width);
    await click("关闭抽屉");
  }
  pass("三种分辨率、演示布局和设置抽屉；卡片与工具/时间轴不重叠");
  await page.setViewportSize({ width: 1440, height: 900 });
  const pickRegion = async (name) => {
    await click("分析范围");
    await page.getByLabel("搜索分析范围").fill(name);
    await page.getByRole("option").filter({ hasText: name }).click();
  };
  await pickRegion("LT-01");
  await expect(page.getByTestId("passages")).not.toHaveText("16,564");
  await expect.poll(async () => (await road())?.query).toBe(await query());
  await shot("filtered-region");
  await pickRegion("LT-02");
  await expect(page.locator(".map-empty")).toBeVisible();
  await expect(page.getByTestId("vehicles")).toHaveText("—");
  expect((await road()).features).toBe(0);
  expect(await result()).toBe("unavailable");
  await shot("uncovered-no-stale-results");
  await click("重置所有筛选");
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  await expect.poll(result).toBe(report.resultAkg);
  for (const names of [
    ["燃油"],
    ["重型"],
    ["Accel", "Decel", "Idle", "unknown"],
  ]) {
    const previous = await query();
    for (const name of names)
      await page
        .locator(".filters")
        .getByRole("button", { name, exact: true })
        .click();
    await expect.poll(query).not.toBe(previous);
    await expect.poll(query).not.toBe("pending");
    expect((await road()).query).toBe(await query());
    expect(await result()).not.toBe(report.resultAkg);
    await click("重置所有筛选");
    await expect.poll(result).toBe(report.resultAkg);
  }
  pass("区域/能源/车型/模式筛选统一查询；覆盖外清空辉光、粒子和成果");
  await page.getByLabel("播放倍速").selectOption("60");
  await seek(3599);
  await click("播放回放");
  await page.waitForTimeout(350);
  await click("暂停回放");
  await expect(page.getByTestId("replay-time")).toContainText("08:00:");
  expect((await road()).bucket).toBe(0);
  expect(await result()).toBe(report.resultAkg);
  await page.getByLabel("播放倍速").selectOption("10");
  pass("60倍速与循环重取时间桶，合计不累加");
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
  report.roadB = await road();
  report.resultBkg = await result();
  expect(report.resultBkg).not.toBe(report.resultAkg);
  expect(report.roadB.query).toBe(await query());
  await expect(page.getByTestId("replay-time")).toHaveText("14:12:30");
  await shot("dataset-B");
  pass("下载导入启用 B，道路/时间/统计/演示成果随 Provider 一起切换");
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await shot("environment-preserved");
  await click("交通情景");
  await expect(page.getByRole("heading", { name: "情景参数" })).toBeVisible();
  await shot("scenarios-preserved");
  await page.reload();
  await expect(page).toHaveURL(/scenarios/);
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  expect(await page.locator(".maplibregl-canvas").count()).toBe(1);
  const listeners = await page.evaluate(async () => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/timeline/clock.ts")?.name;
    const { clock } = await import(loaded || "/src/timeline/clock.ts");
    return clock.listeners.size;
  });
  expect(listeners).toBe(report.performance.clockListeners);
  pass("四项导航及 /scenarios 原两个 Tab/刷新保留；返回单地图、播放监听无增长");
  const failed = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await failed.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await failed.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(failed.locator(".map-status")).toContainText("简化降级", {
    timeout: 20000,
  });
  await expect
    .poll(
      async () =>
        JSON.parse(
          await failed
            .locator(".map-canvas")
            .getAttribute("data-road-activity"),
        )?.features,
    )
    .toBeGreaterThan(0);
  await failed.screenshot({ path: out + "/local-fallback.png" });
  await failed.close();
  pass("原在线底图失败时明确降级，本地道路辉光仍可用");
  expect(report.errors).toEqual([]);
} finally {
  fs.writeFileSync(
    out + "/browser-report.json",
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
