import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const out = path.resolve("../docs/screenshots/multi-point-road-decoupling");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = {
  browser: browser.version(),
  cpu: os.cpus()[0].model,
  checks: [],
  matrix: [],
  lifecycle: [],
  errors: [],
  network: [],
};
page.on("pageerror", (e) => report.errors.push(e.message));
page.on("requestfailed", (r) =>
  report.network.push({ url: r.url(), failure: r.failure() }),
);
const pass = (s) => {
  report.checks.push(s);
  console.log("PASS", s);
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const shot = async (name) => {
  await page.screenshot({ path: path.join(out, `${name}.png`) });
};
const read = () =>
  page.evaluate(async () => {
    const el = document.querySelector(".map-canvas"),
      m = el.__wuhanMap,
      s = el.__wuhanApp.getState(),
      c = el.__wuhanClock,
      layers = el.__wuhanOverlay._deck.props.layers,
      head = layers.find((l) => l.id === "traffic-heads"),
      source = m.getSource("query-road-glow");
    return {
      time: c.time,
      playing: c.playing,
      selected: s.selectedDemoVehicle,
      camera: [
        m.getCenter().toArray(),
        m.getZoom(),
        m.getBearing(),
        m.getPitch(),
      ],
      query: s.snapshot.query_id,
      version: s.snapshot.data_version,
      stats: s.snapshot.stats,
      carbon: document.querySelector(".carbon-card")?.textContent,
      heads: head.props.data.map((p) => ({
        id: p.id,
        position: head.props.getPosition(p),
        speed: p.speed,
        operation: p.operation,
      })),
      od: JSON.parse(el.dataset.particles).od,
      layerIds: layers.map((l) => l.id),
      explanation: layers.find((l) => l.id === "selected-vehicle-explanation")
        .props.data.length,
      geometry: await source.getData(),
      road: ["context", "halo", "band", "core"].map((n) => ({
        id: n,
        visibility: m.getLayoutProperty(`query-road-${n}`, "visibility"),
        paint: ["line-color", "line-opacity", "line-width"].map((k) =>
          m.getPaintProperty(`query-road-${n}`, k),
        ),
      })),
      roadStyle: [
        s.style.glowPalette,
        s.style.glowIntensity,
        s.style.roadOpacity,
        s.style.roadWidth,
        s.style.highlightScope,
      ],
      bucket: JSON.parse(el.dataset.roadActivity),
      sameSchedule:
        !window.baselineSchedule ||
        s.snapshot.odSchedule === window.baselineSchedule,
      sameSource: !window.baselineSource || source === window.baselineSource,
    };
  });
const invariant = (s) => ({
  heads: s.heads,
  od: s.od,
  query: s.query,
  version: s.version,
  stats: s.stats,
  carbon: s.carbon,
  camera: s.camera,
  geometry: s.geometry,
  roadStyle: s.roadStyle,
});
try {
  await page.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await expect(page.getByTestId("vehicles")).toHaveText("2,400", {
    timeout: 30000,
  });
  await page.waitForFunction(
    () =>
      !!document
        .querySelector(".map-canvas")
        ?.__wuhanOverlay?._deck?.props.layers.find(
          (l) => l.id === "traffic-heads",
        ),
  );
  await page.waitForTimeout(1800);
  await expect(page.locator(".map-status")).toContainText(
    /在线地理底图|简化降级/,
    { timeout: 30000 },
  );
  report.basemapStatus = await page.locator(".map-status").innerText();
  report.onlineBasemap = report.basemapStatus.includes("在线地理底图");
  await page.evaluate(() => {
    const e = document.querySelector(".map-canvas");
    e.__wuhanClock.pause();
    e.__wuhanClock.seek(1320);
  });
  await click("显示设置");
  const legacy = await read();
  expect(legacy.heads.length).toBeGreaterThan(1);
  await page.getByLabel("着色方式", { exact: true }).selectOption("energy");
  await page.waitForTimeout(150);
  expect(invariant(await read())).toEqual(invariant(legacy));
  await page.getByLabel("着色方式", { exact: true }).selectOption("volume");
  await page.waitForTimeout(150);
  expect(invariant(await read())).toEqual(invariant(legacy));
  report.legacyParticleCount = legacy.heads.length;
  pass(
    "legacy aggregate volume/energy switches preserve every point, query, carbon and camera",
  );
  await click("往返行程演示（合成）");
  await expect(page.getByTestId("vehicles")).toHaveText("12", {
    timeout: 30000,
  });
  if (await page.getByRole("button", { name: "关闭抽屉", exact: true }).count())
    await click("关闭抽屉");
  await page.waitForTimeout(1500);
  await expect(page.locator(".map-status")).toContainText(/在线地理底图|简化降级/, { timeout: 30000 });
  report.odBasemapStatus = await page.locator(".map-status").innerText();
  const initial = await read();
  expect(initial.selected).toBe("");
  expect(initial.playing).toBe(false);
  expect(initial.heads).toHaveLength(12);
  expect(
    initial.od.every((v) => v.phase === "origin_dwell" && v.speed === 0),
  ).toBe(true);
  expect(initial.layerIds).not.toContain("demo-dwell-counts");
  expect(initial.explanation).toBe(0);
  await shot("all-points-initial-paused");
  await page.evaluate(() => {
    const e = document.querySelector(".map-canvas");
    e.__wuhanClock.seek(300);
    e.__wuhanApp
      .getState()
      .setStyle({
        glowPalette: "cyan",
        glowIntensity: 0.8,
        roadOpacity: 0.8,
        roadWidth: 0.9,
      });
    window.baselineSchedule = e.__wuhanApp.getState().snapshot.odSchedule;
    window.baselineSource = e.__wuhanMap.getSource("query-road-glow");
  });
  await page.waitForTimeout(200);
  await click("显示设置");
  const colors = await page
    .getByLabel("着色方式", { exact: true })
    .locator("option")
    .evaluateAll((options) => options.map((o) => o.value));
  expect(colors.sort()).toEqual(["energy", "operation", "speed", "volume"]);
  const base = await read(),
    paints = base.road.map((r) => r.paint);
  for (const color of colors) {
    await page.getByLabel("着色方式", { exact: true }).selectOption(color);
    for (const mode of ["off", "manual", "playing"]) {
      await page.getByLabel("道路亮灯方式", { exact: true }).selectOption(mode);
      for (const playing of [false, true]) {
        // Freeze only the display matrix, so camera/point comparisons use exactly one instant.
        await page.evaluate((playing) => {
          const c = document.querySelector(".map-canvas").__wuhanClock;
          c.speed = 0;
          if (playing) c.play();
          else c.pause();
        }, playing);
        await page.waitForTimeout(160);
        const s = await read(),
          lit = mode === "manual" || (mode === "playing" && playing);
        expect(
          s.road.every((r) => r.visibility === (lit ? "visible" : "none")),
        ).toBe(true);
        expect(s.road.map((r) => r.paint)).toEqual(paints);
        expect(invariant(s)).toEqual(invariant(base));
        expect(s.sameSchedule && s.sameSource).toBe(true);
        expect(s.layerIds).not.toContain("demo-dwell-counts");
        report.matrix.push({
          color,
          mode,
          playing,
          lit,
          heads: s.heads.length,
          query: s.query,
          unchanged: true,
        });
      }
    }
    await page.evaluate(() => {
      const e = document.querySelector(".map-canvas");
      e.__wuhanClock.pause();
      e.__wuhanApp.getState().setStyle({ roadLightingMode: "manual" });
    });
    await click("关闭抽屉");
    await page.waitForTimeout(200);
    await shot(`color-${color}-manual-paused-300s`);
    await click("显示设置");
  }
  await click("关闭抽屉");
  pass(
    "24 color/lighting/playback combinations; identical heads, schedule, statistics, carbon, road source/paints/geometry, camera",
  );
  // A real query interval with movement on a verified primary road but no road-entry events.
  const range = await page.evaluate(() => {
    const e = document.querySelector(".map-canvas"),
      s = e.__wuhanApp.getState();
    window.fullFilter = structuredClone(s.filter);
    const major = new Set(
      s.roads.features
        .filter((r) =>
          ["primary", "trunk", "motorway"].includes(r.properties.highway),
        )
        .map((r) => r.properties.edge_id),
    );
    for (const segment of s.snapshot.segments) {
      if (!major.has(segment.edge_id.replace(/-(forward|reverse)$/, "")))
        continue;
      for (let t = segment.start + 1; t < segment.end - 2; t += 1) {
        if (
          !s.snapshot.events.some(
            (ev) => ev.event_time >= t && ev.event_time < t + 1,
          )
        ) {
          s.setFilter({ start: t, end: t + 1 });
          return { start: t, end: t + 1 };
        }
      }
    }
    throw Error("No suitable zero-event query found");
  });
  await page.waitForFunction(() =>
    ["ready", "partial"].includes(
      document.querySelector(".map-canvas").__wuhanApp.getState().status,
    ),
  );
  await page.waitForTimeout(300);
  const zero = await read();
  expect(zero.bucket.events).toBe(0);
  expect(zero.bucket.bucketSum).toBe(0);
  expect(
    zero.geometry.features.some((f) => f.properties.roadClass === "primary"),
  ).toBe(true);
  expect(
    zero.road.every(
      (r) =>
        r.visibility === "visible" &&
        !JSON.stringify(r.paint).includes("feature-state"),
    ),
  ).toBe(true);
  report.zeroActivityQuery = {
    range,
    geometry: zero.geometry.features.length,
    ...zero.bucket,
  };
  await shot("manual-zero-events-real-query");
  pass(
    "manual structural highlight survives a genuine zero-event query containing verified primary geometry",
  );
  await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanApp.getState()
      .setFilter(window.fullFilter),
  );
  await page.waitForFunction(() =>
    ["ready", "partial"].includes(
      document.querySelector(".map-canvas").__wuhanApp.getState().status,
    ),
  );
  await click("重新演示");
  await page.getByLabel("播放倍速").selectOption("20");
  await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanApp.getState()
      .setStyle({ colorBy: "energy", roadLightingMode: "manual" }),
  );
  await page.waitForTimeout(250);
  const before = await read();
  const target = await page.evaluate(
    () =>
      Math.max(
        ...document
          .querySelector(".map-canvas")
          .__wuhanApp.getState()
          .snapshot.odSchedule.vehicles.map((v) => v.stages[4].start),
      ) + 2,
  );
  const seen = new Map(before.od.map((v) => [v.id, [v.phase]]));
  const start = Date.now();
  let mixedShot = false,
    lastFirstPhase = "origin_dwell";
  await shot("parallel-cycle-01-origin");
  await click("播放回放");
  while (Date.now() - start < 90000) {
    await page.waitForTimeout(140);
    const s = await read();
    expect(s.selected).toBe("");
    expect(s.explanation).toBe(0);
    expect(s.heads).toHaveLength(12);
    expect(s.camera).toEqual(before.camera);
    expect(s.stats).toEqual(before.stats);
    report.lifecycle.push({ time: s.time, vehicles: s.od });
    for (const v of s.od) {
      const phases = seen.get(v.id);
      if (phases.at(-1) !== v.phase) phases.push(v.phase);
    }
    const phases = new Set(s.od.map((v) => v.phase));
    if (
      !mixedShot &&
      phases.has("inbound") &&
      phases.has("outbound") &&
      (phases.has("destination_dwell") || phases.has("origin_dwell"))
    ) {
      await shot("parallel-mixed-outbound-inbound-dwell");
      mixedShot = true;
    }
    if (s.od[0].phase !== lastFirstPhase && seen.get(s.od[0].id).length <= 5) {
      lastFirstPhase = s.od[0].phase;
      await shot(
        `parallel-cycle-0${seen.get(s.od[0].id).length}-${lastFirstPhase}`,
      );
    }
    if (s.time >= target) break;
  }
  await click("暂停回放");
  report.elapsedPlaybackSeconds = (Date.now() - start) / 1000;
  report.phaseSequences = Object.fromEntries(seen);
  expect(report.lifecycle.at(-1).time).toBeGreaterThanOrEqual(target);
  for (const phases of seen.values())
    expect(phases.slice(0, 5)).toEqual([
      "origin_dwell",
      "outbound",
      "destination_dwell",
      "inbound",
      "origin_dwell",
    ]);
  expect(mixedShot).toBe(true);
  expect(
    new Set(
      report.lifecycle.flatMap((s) =>
        s.vehicles
          .filter((v) => v.phase === "outbound")
          .map((v) => v.speed.toFixed(3)),
      ),
    ).size,
  ).toBeGreaterThan(12);
  pass(
    "all 12 unselected points continuously complete dwell/outbound/dwell/inbound/origin, with simultaneous mixed phases and stable camera",
  );
  const paused = await read();
  await page.waitForTimeout(400);
  expect((await read()).heads).toEqual(paused.heads);
  await page.evaluate(() => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    c.seek(300);
  });
  await page.waitForTimeout(150);
  const replay = await read();
  expect(replay.heads).toEqual(base.heads);
  expect(replay.od).toEqual(base.od);
  pass("pause holds the full fleet; seek back exactly reproduces every point");
  expect(report.errors).toEqual([]);
} catch (error) {
  report.failure = error.stack;
  await shot("failure").catch(() => {});
  throw error;
} finally {
  fs.writeFileSync(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
