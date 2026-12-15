import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const base = process.env.CHECK_URL || "http://127.0.0.1:5180";
const out = path.resolve("../docs/screenshots/aerial-od");
fs.mkdirSync(out, { recursive: true });
const args = ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args,
});
const report = {
  url: base,
  browser: browser.version(),
  platform: os.platform(),
  cpu: os.cpus()[0].model,
  checks: [],
  errors: [],
  network: [],
  scales: [],
  gestures: [],
  lifecycle: [],
  layouts: [],
};
const pass = (name) => {
  report.checks.push(name);
  console.log("PASS", name);
};
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const shot = async (p, name) => {
  const cdp = await p.context().newCDPSession(p);
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, "base64"));
  await cdp.detach();
};
const state = (p) =>
  p.evaluate(async () => {
    const clock = document.querySelector(".map-canvas").__wuhanClock;
    const useApp = document.querySelector(".map-canvas").__wuhanApp;
    const s = useApp.getState();
    return {
      time: clock.time,
      playing: clock.playing,
      loop: clock.loop,
      query: s.snapshot?.query_id,
      stats: s.snapshot?.stats,
      version: s.snapshot?.data_version,
    };
  });
const camera = (p) =>
  p.evaluate(() => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    return {
      center: m.getCenter().toArray(),
      zoom: m.getZoom(),
      pitch: m.getPitch(),
      bearing: m.getBearing(),
    };
  });
const seek = (p, t) =>
  p.evaluate(async (t) => {
    const clock = document.querySelector(".map-canvas").__wuhanClock;
    clock.pause();
    clock.seek(t);
  }, t);
const attach = (p) => {
  p.on("pageerror", (e) => report.errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("Failed to load resource"))
      report.errors.push(m.text());
  });
  p.on("requestfailed", (r) =>
    report.network.push({ url: r.url(), failure: r.failure() }),
  );
};
const enter = async (p) => {
  attach(p);
  await p.goto(`${base}/workspace?dataset=demo_wuhan_v1`);
  await expect(p.getByTestId("vehicles")).toHaveText("2,400", {
    timeout: 30000,
  });
  await expect(p.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await p.waitForTimeout(1600);
  await click(p, "显示设置");
  await click(p, "往返行程演示（合成）");
  await expect(p).toHaveURL(/dataset=demo_wuhan_od_cycles_v1/, {
    timeout: 30000,
  });
  if (await p.getByRole("button", { name: "关闭抽屉" }).count())
    await click(p, "关闭抽屉");
  await expect(p.getByTestId("vehicles")).toHaveText("12");
  await p.waitForTimeout(1600);
};
const layout = async (p, name) => {
  const data = await p.evaluate(() => {
    const r = (s) => {
      const e = document.querySelector(s);
      return e && getComputedStyle(e).display !== "none"
        ? e.getBoundingClientRect().toJSON()
        : null;
    };
    return {
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      overflow: document.documentElement.scrollWidth > innerWidth,
      card: r(".carbon-card"),
      timeline: r(".timeline"),
      tools: r(".map-tools"),
      legend: r(".map-legend"),
    };
  });
  expect(data.overflow).toBe(false);
  if (data.card) expect(data.card.bottom).toBeLessThan(data.timeline.top + 1);
  report.layouts.push({ name, ...data });
  await shot(p, name);
};
let zoomContext;
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await enter(p);
  expect(await state(p)).toMatchObject({
    time: 0,
    playing: false,
    loop: false,
  });
  await expect(p.getByTestId("od-counts")).toHaveText("在途 0 · 停留 12");
  expect(await p.locator(".map-canvas").getAttribute("data-road-lit")).toBe(
    "false",
  );
  await layout(p, "initial-paused-1440");
  pass("independent dataset, initial paused heads and lighting off");
  const totals = await state(p);
  expect(totals.stats.vehicles.value).toBe(12);
  expect(totals.version).toContain("od-v1");
  await p.getByLabel("跟踪合成车辆").selectOption("SYN-OD-01");
  await click(p, "道路亮灯");
  await p.getByLabel("快捷道路亮灯方式").selectOption("manual");
  await click(p, "关闭地图控件");
  await seek(p, 120);
  await p.waitForTimeout(300);
  const particle = await p.evaluate(
    () =>
      JSON.parse(document.querySelector(".map-canvas").dataset.particles)
        .firstPosition,
  );
  for (const [name, zoom] of [
    ["far", 13.5],
    ["medium", 15],
    ["near", 16.5],
  ]) {
    await p.evaluate(
      ({ particle, zoom }) => {
        const m = document.querySelector(".map-canvas").__wuhanMap;
        m.jumpTo({
          center: particle,
          zoom,
          pitch: 0,
          bearing: 0,
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
      },
      { particle, zoom },
    );
    await p.waitForTimeout(700);
    const metrics = await p.evaluate(() => {
      const el = document.querySelector(".map-canvas"),
        m = el.__wuhanMap,
        o = el.__wuhanOverlay,
        head = o._deck.props.layers.find((l) => l.id === "traffic-heads"),
        p = JSON.parse(el.dataset.particles).firstPosition,
        r = head.props.getRadius,
        d = r / (111320 * Math.cos((p[1] * Math.PI) / 180)),
        left = m.project([p[0] - d, p[1]]),
        right = m.project([p[0] + d, p[1]]);
      return {
        zoom: m.getZoom(),
        diameter: right.x - left.x,
        radiusUnits: head.props.radiusUnits,
        minPixels: head.props.radiusMinPixels,
        billboard: head.props.billboard,
        trailUnits: o._deck.props.layers.find((l) => l.id === "traffic-trails")
          .props.widthUnits,
        sharedCanvas: o._deck.getCanvas() === m.getCanvas(),
        paints: ["context", "halo", "band", "core"].map((n) => ({
          id: n,
          visibility: m.getLayoutProperty("query-road-" + n, "visibility"),
          opacity: m.getPaintProperty("query-road-" + n, "line-opacity"),
        })),
      };
    });
    expect(metrics.radiusUnits).toBe("meters");
    expect(metrics.minPixels).toBe(0);
    expect(metrics.billboard).toBe(false);
    expect(metrics.trailUnits).toBe("meters");
    expect(metrics.sharedCanvas).toBe(true);
    expect(
      metrics.paints.every(
        (l) =>
          l.visibility === "visible" &&
          JSON.stringify(l.opacity).includes("roadClass") &&
          !JSON.stringify(l.opacity).includes("feature-state"),
      ),
    ).toBe(true);
    report.scales.push({ name, ...metrics });
    await shot(p, `${name}-same-time-120s`);
  }
  expect(report.scales[1].diameter).toBeGreaterThan(
    report.scales[0].diameter * 2,
  );
  expect(report.scales[2].diameter).toBeGreaterThan(
    report.scales[1].diameter * 2,
  );
  pass(
    "same-time far/mid/near world-scale particles, trails, all glow children and shared canvas",
  );
  report.continuousZoom = await p.evaluate(async () => {
    const el = document.querySelector(".map-canvas"),
      m = el.__wuhanMap,
      deck = el.__wuhanOverlay._deck;
    const p = JSON.parse(el.dataset.particles).firstPosition;
    m.jumpTo({ center: p, zoom: 14 });
    return await new Promise((resolve) => {
      const samples = [];
      let done = false;
      m.once("moveend", () => {
        done = true;
      });
      m.easeTo({ zoom: 16, duration: 900 });
      const tick = () => {
        const a = m.project(p),
          b = deck.getViewports()[0].project(p);
        samples.push({
          zoom: m.getZoom(),
          deckZoom: deck.getViewports()[0].zoom,
          alignmentPx: Math.hypot(a.x - b[0], a.y - b[1]),
        });
        if (done) resolve(samples);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  expect(report.continuousZoom.length).toBeGreaterThan(10);
  expect(report.continuousZoom.at(-1).zoom).toBeCloseTo(16);
  expect(
    report.continuousZoom
      .slice(2)
      .every((s, i) => s.zoom >= report.continuousZoom[i + 1].zoom - 1e-8),
  ).toBe(true);
  expect(
    Math.max(...report.continuousZoom.slice(2).map((s) => s.alignmentPx)),
  ).toBeLessThan(2);
  await p.mouse.move(700, 400);
  const beforeWheel = (await camera(p)).zoom;
  await p.mouse.wheel(0, -200);
  await p.waitForTimeout(900);
  expect((await camera(p)).zoom).toBeGreaterThan(beforeWheel);
  pass(
    "continuous zoom keeps deck/map aligned during motion; actual mouse wheel zooms",
  );
  await click(p, "显示设置");
  await p.getByLabel("高亮范围").selectOption("secondary");
  await p.getByLabel("粒子大小", { exact: true }).focus();
  await p.keyboard.press("Home");
  for (let i = 0; i < 10; i++) await p.keyboard.press("ArrowRight");
  await shot(p, "secondary-scope-settings");
  await p.getByLabel("道路亮灯方式", { exact: true }).selectOption("off");
  await click(p, "关闭抽屉");
  const unchanged = await state(p);
  expect(unchanged.query).toBe(totals.query);
  expect(unchanged.stats).toEqual(totals.stats);
  await p.evaluate(async () => {
    const useApp = document.querySelector(".map-canvas").__wuhanApp;
    useApp.getState().setStyle({
      particleDisplayScale: 1,
      highlightScope: "major",
      roadLightingMode: "manual",
    });
  });
  await click(p, "片区总览");
  await p.waitForTimeout(800);
  const drag = async (dx, dy, ctrl = false) => {
    const before = await camera(p);
    await p.mouse.move(650, 430);
    if (ctrl) await p.keyboard.down("Control");
    await p.mouse.down({ button: ctrl ? "left" : "right" });
    await p.mouse.move(650 + dx, 430 + dy, { steps: 20 });
    await p.mouse.up({ button: ctrl ? "left" : "right" });
    if (ctrl) await p.keyboard.up("Control");
    await p.waitForFunction(
      () => !document.querySelector(".map-canvas").__wuhanMap.isMoving(),
    );
    const after = await camera(p);
    report.gestures.push({ before, after, dx, dy, ctrl });
    return { before, after };
  };
  const horizontal = await drag(170, 0);
  expect(
    Math.abs(horizontal.after.bearing - horizontal.before.bearing),
  ).toBeGreaterThan(50);
  const vertical = await drag(0, -105);
  expect(vertical.after.pitch).toBeGreaterThan(20);
  expect(vertical.after.pitch).toBeLessThanOrEqual(60);
  const ctrl = await drag(90, 0, true);
  expect(ctrl.after.bearing).not.toBe(ctrl.before.bearing);
  for (let i = 0; i < 3; i++) await drag(170, 0);
  const locked = await camera(p);
  await click(p, "播放回放");
  await p.waitForTimeout(1400);
  await click(p, "暂停回放");
  expect(await camera(p)).toEqual(locked);
  await shot(p, "actual-mouse-pitch-rotation");
  pass(
    "actual right horizontal/vertical, Ctrl, >360 rotation and playback preserves camera",
  );
  // Real chronological playback: no seek or frame-counter-driven lifecycle.
  await p.evaluate(() => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    m.jumpTo({ bearing: 0, pitch: 35 });
  });
  await click(p, "片区总览");
  await p.waitForTimeout(800);
  await click(p, "重新演示");
  await p.getByLabel("播放倍速").selectOption("20");
  const vehicleStages = await p.evaluate(async () => {
    const useApp = document.querySelector(".map-canvas").__wuhanApp;
    return useApp
      .getState()
      .snapshot.odSchedule.vehicles.slice(0, 3)
      .map((v) => ({
        id: v.id,
        stages: v.stages
          .slice(0, 5)
          .map((s) => ({ phase: s.phase, start: s.start, end: s.end })),
      }));
  });
  const seen = new Map(vehicleStages.map((v) => [v.id, ["origin_dwell"]]));
  let lastShot = "origin_dwell";
  await shot(p, "cycle-01-origin-dwell");
  await p.evaluate(() => {
    window.odFrames = [];
    window.odLongTasks = [];
    window.odMeasure = true;
    let last = performance.now();
    const f = (now) => {
      if (!window.odMeasure) return;
      window.odFrames.push(now - last);
      last = now;
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
    window.odObserver = new PerformanceObserver((list) =>
      window.odLongTasks.push(...list.getEntries().map((e) => e.duration)),
    );
    window.odObserver.observe({ entryTypes: ["longtask"] });
  });
  await click(p, "播放回放");
  const start = Date.now();
  while (Date.now() - start < 46000) {
    await p.waitForTimeout(100);
    const frame = await p.evaluate(() =>
      JSON.parse(document.querySelector(".map-canvas").dataset.particles),
    );
    const selected = frame.od?.slice(0, 3) || [];
    report.lifecycle.push({ time: frame.time, states: selected });
    for (const s of selected) {
      const history = seen.get(s.id);
      if (history.at(-1) !== s.phase) history.push(s.phase);
    }
    const phase = selected[0]?.phase;
    if (phase && phase !== lastShot) {
      lastShot = phase;
      await p.waitForTimeout(300); // let the 5 Hz UI readout catch up with the actual phase
      await shot(
        p,
        `cycle-${seen.get("SYN-OD-01").length.toString().padStart(2, "0")}-${phase}`,
      );
    }
    if ([...seen.values()].every((v) => v.length >= 5)) break;
  }
  await click(p, "暂停回放");
  report.performance = await p.evaluate(() => {
    window.odMeasure = false;
    window.odObserver.disconnect();
    const sorted = window.odFrames.slice(5).sort((a, b) => a - b);
    const gl = document
        .querySelector(".map-canvas")
        .__wuhanMap.getCanvas()
        .getContext("webgl2"),
      ext = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      samples: sorted.length,
      meanFrameMs: sorted.reduce((s, n) => s + n, 0) / sorted.length,
      p95FrameMs: sorted[Math.floor(sorted.length * 0.95)],
      longTasks: window.odLongTasks,
      renderer: ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : "unavailable",
    };
  });
  report.histories = Object.fromEntries(seen);
  for (const history of seen.values())
    expect(history.slice(0, 5)).toEqual([
      "origin_dwell",
      "outbound",
      "destination_dwell",
      "inbound",
      "origin_dwell",
    ]);
  expect(report.lifecycle.every((frame) => frame.states.length === 3)).toBe(
    true,
  );
  pass(
    "three real full playback lifecycles with stable heads, staggered departures and phase screenshots",
  );
  const v = vehicleStages[0];
  await seek(p, (v.stages[2].start + v.stages[2].end) / 2);
  await p.waitForTimeout(350);
  const atDwell = await p.evaluate(
    () =>
      JSON.parse(document.querySelector(".map-canvas").dataset.particles).od[0],
  );
  await p.waitForTimeout(900);
  expect(
    await p.evaluate(
      () =>
        JSON.parse(document.querySelector(".map-canvas").dataset.particles)
          .od[0],
    ),
  ).toEqual(atDwell);
  expect(atDwell.speed).toBe(0);
  await seek(p, 120);
  await p.waitForTimeout(350);
  const beforeSeek = await p.evaluate(
    () =>
      JSON.parse(document.querySelector(".map-canvas").dataset.particles).od,
  );
  await seek(p, 420);
  await seek(p, 120);
  await p.waitForTimeout(350);
  await p.evaluate(async () => {
    document.querySelector(".map-canvas").__wuhanClock.emit();
  });
  await p.waitForTimeout(50);
  expect(
    await p.evaluate(
      () =>
        JSON.parse(document.querySelector(".map-canvas").dataset.particles).od,
    ),
  ).toEqual(beforeSeek);
  await seek(p, 1799);
  await click(p, "播放回放");
  await p.waitForTimeout(600);
  expect(await state(p)).toMatchObject({ playing: false, loop: false });
  expect((await state(p)).time).toBeGreaterThan(1799);
  await shot(p, "end-paused");
  await click(p, "重新演示");
  expect((await state(p)).time).toBe(0);
  pass(
    "dwell pause, deterministic seek, window end holds and explicit restart",
  );
  expect((await state(p)).stats).toEqual(totals.stats);
  await click(p, "碳减排卡片");
  await expect(p.locator(".carbon-card")).toHaveCount(0);
  await click(p, "碳减排卡片");
  await expect(p.locator(".carbon-card")).toBeVisible();
  await click(p, "分析范围");
  await p.getByLabel("搜索分析范围").fill("不存在的范围");
  await expect(p.locator(".region-menu")).toContainText("没有匹配");
  await shot(p, "region-empty-1440");
  await p.keyboard.press("Escape");
  await p.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(
    p.getByRole("heading", { name: "环境分析与交通情景" }),
  ).toBeVisible();
  await shot(p, "scenarios-preserved");
  await click(p, "交通情景");
  await shot(p, "scenarios-second-tab");
  await p.getByRole("link", { name: "数据配置", exact: true }).click();
  await expect(
    p.getByRole("heading", { name: "数据接入与配置", exact: true }),
  ).toBeVisible();
  await p.getByRole("link", { name: "地图工作台", exact: true }).click();
  await p.waitForTimeout(1500);
  await click(p, "显示设置");
  await click(p, "切回原演示 A");
  await expect(p.getByTestId("vehicles")).toHaveText("2,400");
  expect((await state(p)).loop).toBe(true);
  pass(
    "card restore, region popover, original scenarios/tabs/config and original aggregate dataset preserved",
  );
  await p.close();
  const smaller = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  await enter(smaller);
  await layout(smaller, "initial-paused-1366");
  await click(smaller, "显示设置");
  await shot(smaller, "settings-1366");
  await smaller.close();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wuhan-aerial-125-"));
  fs.mkdirSync(path.join(profile, "Default"));
  fs.writeFileSync(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({
      partition: { default_zoom_level: { x: Math.log(1.25) / Math.log(1.2) } },
    }),
  );
  zoomContext = await chromium.launchPersistentContext(profile, {
    channel: "msedge",
    headless: true,
    viewport: null,
    args: [...args, "--window-size=1366,768"],
  });
  const zp = zoomContext.pages()[0];
  await enter(zp);
  await layout(zp, "native-125");
  expect(report.layouts.at(-1).dpr).toBeCloseTo(1.25, 2);
  await click(zp, "分析范围");
  await zp.getByLabel("搜索分析范围").fill("三阳");
  await shot(zp, "native-125-region");
  await zp.keyboard.press("Escape");
  await click(zp, "视角");
  await shot(zp, "native-125-camera");
  await click(zp, "关闭地图控件");
  await click(zp, "显示设置");
  await shot(zp, "native-125-settings");
  pass("1440x900, 1366x768 and genuine native 125% layouts");
  expect(report.errors).toEqual([]);
} finally {
  await zoomContext?.close();
  await browser.close();
  fs.writeFileSync(
    path.join(out, "browser-report.json"),
    JSON.stringify(report, null, 2),
  );
}
