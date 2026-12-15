import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const out = path.resolve("../docs/screenshots/visible-roads-continuous");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = {
  checks: [],
  errors: [],
  roads: [],
  matrix: [],
  frames: [],
  browser: browser.version(),
};
page.on("pageerror", (e) => report.errors.push(e.message));
const pass = (s) => {
  console.log("PASS", s);
  report.checks.push(s);
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const control = (patch) =>
  page.evaluate(
    (p) =>
      document.querySelector(".map-canvas").__wuhanApp.getState().setStyle(p),
    patch,
  );
const read = () =>
  page.evaluate(() => {
    const e = document.querySelector(".map-canvas"),
      s = e.__wuhanApp.getState(),
      m = e.__wuhanMap,
      c = e.__wuhanClock,
      l = e.__wuhanOverlay._deck.props.layers,
      h = l.find((l) => l.id === "traffic-heads");
    return {
      time: c.time,
      playing: c.playing,
      selected: s.selectedDemoVehicle,
      stats: s.snapshot.stats,
      query: s.snapshot.query_id,
      carbon: document.querySelector(".carbon-card")?.textContent,
      camera: [
        m.getCenter().toArray(),
        m.getZoom(),
        m.getPitch(),
        m.getBearing(),
      ],
      heads: h.props.data.map((p) => ({
        id: p.id,
        alpha: p.alpha,
        state: p.state,
        position: h.props.getPosition(p),
        speed: p.speed,
      })),
      identity: h.props.data.every(
        (p) => !window.instances || window.instances.get(p.id) === p,
      ),
      layers: l.map((l) => l.id),
      road: ["context", "halo", "band", "core"].map((n) => ({
        visible: m.getLayoutProperty(`query-road-${n}`, "visibility"),
        paint: ["line-width", "line-opacity", "line-color"].map((k) =>
          m.getPaintProperty(`query-road-${n}`, k),
        ),
      })),
      phase: JSON.parse(e.dataset.particles).od,
      scale: {
        radius: h.props.getRadius,
        units: h.props.radiusUnits,
        min: h.props.radiusMinPixels,
        trail: l.find((l) => l.id === "traffic-trails").props.opacity,
      },
    };
  });
const seek = (t) =>
  page.evaluate((t) => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    c.pause();
    c.seek(t);
  }, t);
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.getByTestId("vehicles")).toHaveText("48", {
    timeout: 30000,
  });
  await expect(page).toHaveURL(/dataset=demo_wuhan_continuous_v2/);
  await page.waitForFunction(
    () =>
      !!document
        .querySelector(".map-canvas")
        ?.__wuhanOverlay?._deck?.props.layers.find(
          (l) => l.id === "traffic-heads",
        ),
  );
  await page.waitForTimeout(1400);
  report.basemap = await page.locator(".map-status").innerText();
  const initial = await read();
  expect(initial.heads).toHaveLength(48);
  expect(
    initial.heads.every((p) => p.alpha === 0 && p.state === "pending"),
  ).toBe(true);
  await page.evaluate(() => {
    const e = document.querySelector(".map-canvas");
    window.instances = new Map(
      e.__wuhanOverlay._deck.props.layers
        .find((l) => l.id === "traffic-heads")
        .props.data.map((p) => [p.id, p]),
    );
  });
  await shot("initial-pending");
  pass(
    "48 fixed instances initially pending and invisible, distinct from preserved v1",
  );
  await seek(300);
  await control({
    roadLightingMode: "manual",
    highlightScope: "major",
    glowPalette: "aurora",
    glowIntensity: 1,
    roadOpacity: 1,
    roadWidth: 1,
  });
  // Compare real rendered WebGL pixels, not merely layer property values.
  for (const [name, zoom] of [
    ["far", 13.5],
    ["medium", 15],
    ["near", 16.5],
  ]) {
    await page.evaluate(
      (zoom) =>
        document.querySelector(".map-canvas").__wuhanMap.jumpTo({
          center: [114.296, 30.5865],
          zoom,
          pitch: 0,
          bearing: 0,
        }),
      zoom,
    );
    await control({ roadLightingMode: "off" });
    await page.waitForTimeout(1000);
    const off = await page.screenshot({
      clip: { x: 520, y: 210, width: 470, height: 260 },
    });
    await shot(`${name}-off`);
    await control({ roadLightingMode: "manual" });
    await page.waitForTimeout(250);
    const on = await page.screenshot({
      clip: { x: 520, y: 210, width: 470, height: 260 },
    });
    await shot(`${name}-on`);
    const pixels = await page.evaluate(
      async ({ off, on }) => {
        const decode = async (a) => {
          const bitmap = await createImageBitmap(
            new Blob([new Uint8Array(a)], { type: "image/png" }),
          );
          const c = new OffscreenCanvas(bitmap.width, bitmap.height),
            ctx = c.getContext("2d");
          ctx.drawImage(bitmap, 0, 0);
          return ctx.getImageData(0, 0, c.width, c.height).data;
        };
        const a = await decode(off),
          b = await decode(on);
        let brighter = 0,
          total = 0,
          peak = 0;
        for (let i = 0; i < a.length; i += 4) {
          const delta =
            (b[i] + b[i + 1] + b[i + 2] - (a[i] + a[i + 1] + a[i + 2])) / 3;
          if (delta > 20) brighter++;
          total += Math.max(0, delta);
          peak = Math.max(peak, delta);
        }
        return {
          brighterPixels: brighter,
          totalAddedBrightness: total,
          peak,
          coverage: brighter / (a.length / 4),
        };
      },
      { off: [...off], on: [...on] },
    );
    expect(pixels.brighterPixels).toBeGreaterThan(100);
    expect(pixels.coverage).toBeLessThan(0.3);
    report.roads.push({ name, zoom, ...pixels });
  }
  pass(
    "actual far/mid/near pixels brighten with manual lighting without a full-screen wash",
  );
  await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.jumpTo({ zoom: 15.1, pitch: 35 }),
  );
  await page.waitForTimeout(600);
  const fixed = await read();
  await click("显示设置");
  for (const color of ["energy", "speed", "volume", "operation"]) {
    await page.getByLabel("着色方式", { exact: true }).selectOption(color);
    for (const mode of ["off", "manual", "playing"]) {
      await page.getByLabel("道路亮灯方式", { exact: true }).selectOption(mode);
      for (const playing of [false, true]) {
        await page.evaluate((p) => {
          const c = document.querySelector(".map-canvas").__wuhanClock;
          c.speed = 0;
          if (p) c.play();
          else c.pause();
        }, playing);
        await page.waitForTimeout(80);
        const s = await read(),
          visible = mode === "manual" || (mode === "playing" && playing);
        expect(
          s.road.every((r) => r.visible === (visible ? "visible" : "none")),
        ).toBe(true);
        expect(s.road.map((r) => r.paint)).toEqual(
          fixed.road.map((r) => r.paint),
        );
        expect(s.heads).toEqual(fixed.heads);
        expect(s.stats).toEqual(fixed.stats);
        expect(s.carbon).toBe(fixed.carbon);
        expect(s.camera).toEqual(fixed.camera);
        expect(s.identity).toBe(true);
        report.matrix.push({ color, mode, playing, visible });
      }
    }
  }
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanClock.pause(),
  );
  await page.getByLabel("道路亮灯方式", { exact: true }).selectOption("manual");
  await page.getByLabel("粒子大小", { exact: true }).fill("2");
  await page.getByLabel("粒子尾迹强度", { exact: true }).fill("0.3");
  await page.waitForTimeout(150);
  expect((await read()).scale.radius).toBe(20);
  expect((await read()).scale.trail).toBeCloseTo(0.85 * 0.3);
  await page
    .getByRole("switch", { name: "粒子缩放跟随地图", exact: true })
    .click();
  await page.waitForTimeout(150);
  expect((await read()).scale.units).toBe("pixels");
  await page
    .getByRole("switch", { name: "粒子缩放跟随地图", exact: true })
    .click();
  await page.getByLabel("粒子大小", { exact: true }).fill("1");
  await page.getByLabel("粒子尾迹强度", { exact: true }).fill("0.8");
  await page.getByLabel("道路配色", { exact: true }).selectOption("violet");
  await page.waitForTimeout(150);
  expect((await read()).road[3].paint[2]).not.toEqual(fixed.road[3].paint[2]);
  await shot("controls-connected");
  await click("关闭抽屉");
  pass(
    "24 lighting/color cases preserve fleet/stats/camera and actual size/follow-map/tail/theme controls work",
  );
  await control({ glowPalette: "aurora", colorBy: "energy" });
  await click("片区总览");
  await page.waitForTimeout(700);
  await click("重新演示");
  await page.getByLabel("播放倍速").selectOption("20");
  const targets = await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanApp.getState()
      .snapshot.odSchedule.vehicles.map((v) => ({
        id: v.id,
        end: v.stages[4].start + 1,
      })),
  );
  const seen = new Map(targets.map((v) => [v.id, []]));
  const start = Date.now();
  let mixed = false,
    lastPhase = "pending";
  await click("播放回放");
  while (Date.now() - start < 100000) {
    await page.waitForTimeout(160);
    const s = await read();
    expect(s.heads).toHaveLength(48);
    expect(s.identity).toBe(true);
    expect(s.selected).toBe("");
    report.frames.push({ time: s.time, heads: s.heads });
    for (const p of s.heads) {
      const phases = seen.get(p.id);
      if (phases.at(-1) !== p.state) phases.push(p.state);
    }
    if (s.heads[0].state !== lastPhase && seen.get(s.heads[0].id).length <= 5) {
      lastPhase = s.heads[0].state;
      await shot(`cycle-${seen.get(s.heads[0].id).length}-${lastPhase}`);
    }
    if (
      !mixed &&
      ["moving", "arrived", "returning"].every((state) =>
        s.heads.some((p) => p.state === state),
      )
    ) {
      mixed = true;
      await shot("parallel-moving-arrived-returning");
    }
    if (s.time >= Math.max(...targets.map((t) => t.end))) break;
  }
  await click("暂停回放");
  report.wallSeconds = (Date.now() - start) / 1000;
  report.sequences = Object.fromEntries(seen);
  for (const phases of seen.values())
    expect(phases.slice(0, 5)).toEqual([
      "pending",
      "moving",
      "arrived",
      "returning",
      "idle-recycle",
    ]);
  expect(mixed).toBe(true);
  const paused = await read();
  await page.waitForTimeout(300);
  expect((await read()).heads).toEqual(paused.heads);
  await seek(300);
  await page.waitForTimeout(100);
  expect((await read()).heads).toEqual(fixed.heads);
  pass(
    "all 48 stable instances complete a continuous cycle, fade in, dwell, legally return and reproduce on seek",
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(250);
  await shot("layout-1366");
  await click("碳减排卡片");
  await expect(page.locator(".carbon-card")).toHaveCount(0);
  await click("碳减排卡片");
  await expect(page.locator(".carbon-card")).toBeVisible();
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "环境分析与交通情景" }),
  ).toBeVisible();
  await click("交通情景");
  await page.getByRole("link", { name: "数据配置", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "数据接入与配置", exact: true }),
  ).toBeVisible();
  pass(
    "1366 layout, carbon restore, scenarios tabs and configuration remain accessible",
  );
  expect(report.errors).toEqual([]);
} catch (e) {
  report.failure = e.stack;
  await shot("failure").catch(() => {});
  throw e;
} finally {
  fs.writeFileSync(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
