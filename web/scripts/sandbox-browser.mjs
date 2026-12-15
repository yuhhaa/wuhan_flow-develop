// Edge integration against actual workspace layers. Only synthetic default data; no outbound HTTP.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
const dir = process.argv.includes("--hanyang") ? "../docs/3d-city-sandbox/evidence-p1/" : "../docs/3d-city-sandbox/evidence-phase2/";
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, open: false },
  logLevel: "warn",
});
await server.listen();
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
await page.addInitScript(() => {
  const raf = window.requestAnimationFrame.bind(window),
    cancel = window.cancelAnimationFrame.bind(window),
    pending = new Set();
  window.requestAnimationFrame = (cb) => {
    const id = raf((t) => {
      pending.delete(id);
      cb(t);
    });
    pending.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(id);
    cancel(id);
  };
  window.sandboxRafCount = () => pending.size;
  const counts = {};
  for (const kind of ["Buffer", "Texture", "Program"]) {
    const proto = WebGL2RenderingContext.prototype,
      make = "create" + kind,
      del = "delete" + kind;
    const create = proto[make],
      dispose = proto[del],
      live = new WeakSet();
    counts[kind] = 0;
    proto[make] = function (...args) {
      const obj = create.apply(this, args);
      if (obj) {
        live.add(obj);
        counts[kind]++;
      }
      return obj;
    };
    proto[del] = function (obj) {
      if (obj && live.delete(obj)) counts[kind]--;
      return dispose.call(this, obj);
    };
  }
  window.sandboxGlCounts = counts;
});
const results = {
  browser: browser.version(),
  checks: [],
  pageErrors: [],
  cycles: [],
};
const url = "http://127.0.0.1:" + server.httpServer.address().port;
const cdp = await page.context().newCDPSession(page);
async function resources(gc = false) {
  if (gc) await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  return {
    heapMiB: usedSize / 1048576,
    ...(await page.evaluate(() => ({
      gl: { ...window.sandboxGlCounts },
      three: document.querySelector(".map-canvas").__sandboxResources || null,
    }))),
  };
}
await page.route(/^https?:/, (r) =>
  new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
);
page.on("pageerror", (e) => results.pageErrors.push(e.message));
const state = () =>
  page.evaluate(() => {
    const el = document.querySelector(".map-canvas"),
      m = el.__wuhanMap,
      s = el.__wuhanApp.getState();
    return {
      time: el.__wuhanClock.time,
      playing: el.__wuhanClock.playing,
      dataset: s.active.id,
      regions: s.filter.regions,
      center: m.getCenter().toArray(),
      zoom: m.getZoom(),
      bearing: m.getBearing(),
      canvases: document.querySelectorAll("canvas").length,
      style: Number(!!m.getLayer("wuhan-city-landmarks")),
    };
  });
const sameView = (a, b) => {
  for (const k of ["time", "playing", "dataset", "regions"])
    assert.deepEqual(b[k], a[k], k);
  for (const k of ["zoom", "bearing"]) assert(Math.abs(a[k] - b[k]) < 1e-8, k);
  assert(
    a.center.every((v, i) => Math.abs(v - b.center[i]) < 1e-8),
    "center",
  );
};
const toggle = page.getByRole("button", { name: "切换二维/三维", exact: true });
const ready = async () => {
  await page.waitForFunction(
    () =>
      document
        .querySelector(".map-canvas")
        ?.__wuhanMap?.getLayer("wuhan-city-landmarks") &&
      !document
        .querySelector(".map-status")
        ?.textContent.includes("正在载入城市沙盘") &&
      document.querySelector(".map-canvas")?.__sandboxResources?.pending === 0,
    {},
    { timeout: 45000 },
  );
  const detail = await page.evaluate(
    () => document.querySelector(".map-canvas").__sandboxResources,
  );
  assert.deepEqual(detail.failed, [], "all visible detail assets loaded");
};
const shot = async (name) => {
  await page.screenshot({ path: dir + name + ".png" });
};
async function camera(pitch, bearing) {
  await page.evaluate(
    ([pitch, bearing]) =>
      document
        .querySelector(".map-canvas")
        .__wuhanMap.jumpTo({ pitch, bearing }),
    [pitch, bearing],
  );
  await page.waitForTimeout(300);
}
const frames = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const m = document.querySelector(".map-canvas").__wuhanMap;
        const gaps = [];
        let last;
        const frame = () => {
          const now = performance.now();
          if (last !== undefined) gaps.push(now - last);
          last = now;
        };
        m.on("render", frame);
        m.once("moveend", () => {
          m.off("render", frame);
          gaps.sort((a, b) => a - b);
          resolve({
            samples: gaps.length,
            p50: gaps[Math.floor(gaps.length * 0.5)],
            p95: gaps[Math.floor(gaps.length * 0.95)],
          });
        });
        m.easeTo({
          bearing: m.getBearing() + 140,
          duration: 4200,
          essential: true,
        });
      }),
  );
try {
  await page.goto(url + "/workspace", { waitUntil: "domcontentloaded" });
  await page
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor({ timeout: 180000 });
  await page.waitForFunction(() =>
    document.querySelector(".map-canvas")?.__wuhanMap?.getLayer("buildings"),
  );
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanMap.jumpTo({
      center: [114.292, 30.57858],
      zoom: 17.3,
      bearing: 0,
      pitch: 0,
    }),
  );
  await shot("01-2d");
  const old = await state();
  results.before2D = old;
  results.heapBefore = await resources(true);
  await toggle.click();
  await ready();
  sameView(old, await state());
  results.after3D = await state();
  await shot("01-3d-same-center");
  results.checks.push("paused camera, time, dataset and region preserved");
  // Exercise the actual display settings and their corresponding MapLibre/deck layers.
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanApp.getState().setStyle({
      particles: false,
      buildings: false,
      regions: false,
      roadLightingMode: "manual",
    }),
  );
  await page.waitForFunction(() => {
    const e = document.querySelector(".map-canvas");
    return (
      e.__wuhanMap.getLayoutProperty("buildings", "visibility") === "none" &&
      e.__wuhanMap.getLayoutProperty("region-fill", "visibility") === "none" &&
      e.__wuhanOverlay._deck?.props.layers.find((l) => l.id === "traffic-heads")
        ?.props.data.length === 0
    );
  });
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanApp.getState().setStyle({
      particles: true,
      buildings: true,
      regions: true,
      roadLightingMode: "off",
    }),
  );
  results.checks.push(
    "buildings, particles, road lighting and area display settings accepted",
  );
  for (const [file, center, zoom, pitch, bearing] of [
    ["00-river-city", [114.285, 30.562], 13.9, 52, 20],
    ["00-street", [114.2931, 30.5828], 18.2, 60, 30],
    ["00-bridge-side", [114.28302, 30.55217], 17.5, 60, 34],
  ]) {
    if (file === "00-bridge-side")
      await page.evaluate(
        (opts) => document.querySelector(".map-canvas").__wuhanMap.jumpTo(opts),
        { center, zoom, pitch, bearing },
      );
    else {
      await page
        .getByRole("button", {
          name: file === "00-street" ? "沿江街区" : "两岸鸟瞰",
          exact: true,
        })
        .click();
      await page.waitForTimeout(1200);
    }
    await ready();
    await page.waitForTimeout(400);
    await shot(file);
    if (file === "00-street") {
      results.street = await resources(true);
      assert(results.street.three.urls.some((url) => url.includes("face")));
      results.streetFramesPaused = await frames();
    }
    if (file === "00-bridge-side") results.bridgeResources = await resources();
  }
  for (const [name, file, pitch, bearing] of [
    ["江汉关大楼", "02-customs-45", 45, 160],
    ["黄鹤楼", "03-tower-60", 60, -20],
    ["武汉长江大桥", "04-bridge-top", 0, 0],
    ["武汉长江大桥", "05-bridge-45", 45, 0],
    ["武汉长江大桥", "06-bridge-60-opposite", 60, 180],
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(600);
    await camera(pitch, bearing);
    await ready();
    const expected =
      { 江汉关大楼: "customs", 黄鹤楼: "tower", 武汉长江大桥: "bridge" }[name] +
      "-detail.glb";
    assert(
      (await resources()).three.urls.some((url) => url.endsWith(expected)),
      expected,
    );
    await shot(file);
  }
  // The published synthetic schedule supplies the time and position for the bridge shots.
  results.bridgeTrip = await page.evaluate(() => {
    const el = document.querySelector(".map-canvas"),
      s = el.__wuhanApp.getState();
    const seg = s.active.odSchedule.segments.find(
      (x) =>
        x.end - x.start > 4 &&
        /28908192|455183575/.test(x.edge_id || "") &&
        x.trip_id,
    );
    if (!seg) return null;
    const i = Math.floor((seg.path.length - 1) / 2);
    return {
      id: seg.vehicle_token,
      edge: seg.edge_id,
      t: seg.timestamps[i],
      end: seg.end,
      xy: seg.path[i],
    };
  });
  assert(results.bridgeTrip, "registered synthetic vehicle on bridge");
  if (results.bridgeTrip) {
    const { t, xy, id } = results.bridgeTrip;
    await page.evaluate(
      ({ t, xy }) => {
        const e = document.querySelector(".map-canvas");
        e.__wuhanMap.jumpTo({ center: xy, zoom: 17, pitch: 45, bearing: 0 });
        e.__wuhanClock.seek(t + 0.1);
      },
      { t, xy },
    );
    await page.waitForFunction(
      (id) =>
        JSON.parse(
          document.querySelector(".map-canvas").dataset.particles || "{}",
        ).units?.some((p) => p.id === id),
      id,
      { timeout: 15000 },
    );
    const renderedPosition = () =>
      page.evaluate((id) => {
        const e = document.querySelector(".map-canvas");
        const heads = e.__wuhanOverlay._deck.props.layers.find(
          (l) => l.id === "traffic-heads",
        ).props;
        const vehicle = heads.data.find((p) => p.id === id);
        return { time: e.__wuhanClock.time, xy: heads.getPosition(vehicle) };
      }, id);
    results.motionA = await renderedPosition();
    await shot("07-bridge-vehicle-a");
    await page.evaluate(() => {
      const c = document.querySelector(".map-canvas").__wuhanClock;
      c.play();
    });
    await page.waitForTimeout(380);
    await page.evaluate(() =>
      document.querySelector(".map-canvas").__wuhanClock.pause(),
    );
    await shot("08-bridge-vehicle-b");
    results.motionB = await renderedPosition();
    assert(results.motionB.time > results.motionA.time);
    assert.notDeepEqual(results.motionB.xy, results.motionA.xy);
    results.bridgeEnd = await state();
  }
  // Use actual style reconstruction, including MapLibre's custom-layer teardown.
  await page.evaluate(async () => {
    const el = document.querySelector(".map-canvas");
    const { trafficMapStyle } = await import("/src/map/style.ts");
    el.__wuhanMap.setStyle(trafficMapStyle(true), { diff: false });
  });
  await ready();
  results.checks.push("offline style reload");
  await toggle.click();
  await page.waitForTimeout(350);
  const start = await state();
  results.beforeCycles = await resources(true);
  await page.evaluate(() => {
    window.sandboxHost = document.querySelector(".map-canvas").__wuhanMap;
  });
  for (let i = 0; i < 10; i++) {
    await toggle.click();
    await ready();
    await toggle.click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector(".map-canvas")
          .__wuhanMap.getLayer("wuhan-city-landmarks"),
    );
    const s = await state();
    assert.equal(s.canvases, start.canvases);
    assert.equal(s.style, 0);
    await page.waitForTimeout(350);
    assert(
      await page.evaluate(
        () =>
          document.querySelector(".map-canvas").__wuhanMap ===
          window.sandboxHost,
      ),
    );
    results.cycles.push({
      canvases: s.canvases,
      workers: page.workers().length,
      pendingRaf: await page.evaluate(() => window.sandboxRafCount()),
      resources: await resources(true),
    });
  }
  assert.equal(
    results.cycles.at(-1).resources.gl.Texture,
    results.cycles[0].resources.gl.Texture,
  );
  await page.route("**/city-sandbox/tower.glb", (r) => r.abort());
  await toggle.click();
  await page
    .getByText("沙盘资源不可用，已返回二维地图。可再次打开重试。")
    .waitFor();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  results.checks.push("failed asset returns to 2D");
  await page.unroute("**/city-sandbox/tower.glb");
  await toggle.click();
  await ready();
  await page.getByRole("button", { name: "黄鹤楼", exact: true }).click();
  await page.waitForTimeout(600);
  const screen = await page.evaluate(() => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    const p = m.project([114.2970471, 30.54707765]);
    const rect = m.getCanvas().getBoundingClientRect();
    return { x: p.x + rect.left, y: p.y + rect.top };
  });
  await page.mouse.click(screen.x, screen.y);
  assert.match(await page.locator(".city-datum").innerText(), /黄鹤楼/);
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanClock.play(),
  );
  await ready();
  results.tower = await resources();
  results.frames3D = await frames();
  const playingBefore = await state();
  await toggle.click();
  const playingAfter = await state();
  assert(playingAfter.playing && playingAfter.time >= playingBefore.time);
  results.frames2D = await frames();
  results.checks.push("playback continues across toggle");
  await page.evaluate(() =>
    document.querySelector(".map-canvas").__wuhanClock.pause(),
  );
  await page
    .getByRole("link", { name: "路径规划", exact: true })
    .first()
    .click();
  await page
    .getByRole("link", { name: "在工作台叠加此路线" })
    .click({ timeout: 90000 });
  await page.getByRole("button", { name: "定位路线", exact: true }).click();
  const route = () =>
    page.evaluate(() =>
      document
        .querySelector(".map-canvas")
        .__wuhanMap.getSource("competition-synthetic-route")
        .getData(),
    );
  const planned = await route();
  await toggle.click();
  await ready();
  assert.deepEqual(await route(), planned);
  await toggle.click();
  assert.deepEqual(await route(), planned);
  results.checks.push(
    "computed planner route geometry identical through both mode switches",
  );
  assert.deepEqual(results.pageErrors, []);
} finally {
  await writeFile(dir + "browser.json", JSON.stringify(results, null, 2));
  await browser.close();
  await server.close();
}
