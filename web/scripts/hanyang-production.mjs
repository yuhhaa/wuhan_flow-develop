// Edge probes attach to the production map and Three's own devtools event.
// No patched application bundle; no second renderer or alternate dataset.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile, readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { serve } from "./phase3-p0-server.mjs";

const out = "../docs/3d-city-sandbox/evidence-p1/";
const tiles = JSON.parse(
  await readFile("src/map/sandbox/districts.json", "utf8"),
);
const mode = process.argv[2] || "inspection";
const reps = Number(process.argv[3] || 1);
const toggleLabel = "切换二维/三维";
import { mapProbe, locateSite } from "./hanyang-probe.mjs";
async function trial(variant, i) {
  const server = serve(variant === "A" ? "p1-before" : "B");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      serviceWorkers: "block",
    });
    const sys = await browser.newBrowserCDPSession(),
      main = await page.context().newCDPSession(page);
    const root = "http://127.0.0.1:" + server.address().port;
    const result = {
      variant,
      i,
      mode,
      browser: browser.version(),
      errors: [],
      stages: [],
      views: [],
    };
    await page.route(/^https?:/, (r) =>
      new URL(r.request().url()).origin === root ? r.continue() : r.abort(),
    );
    page.on("pageerror", (e) => result.errors.push(e.message));
    await page.addInitScript(mapProbe);
    const start = performance.now();
    await page.goto(root + "/workspace", { waitUntil: "commit" });
    const play = page.getByLabel("播放回放", { exact: true }),
      toggle = page.getByLabel(toggleLabel, { exact: true });
    await play.waitFor();
    result.buttonMs = performance.now() - start;
    await page
      .getByTestId("vehicles")
      .filter({ hasText: "2,000" })
      .first()
      .waitFor({ timeout: 90000 });
    result.statisticsMs = performance.now() - start;
    await page.evaluate(locateSite, tiles);
    if (mode === "device")
      await page.evaluate(() => {
        // Wall time from decoded HTTP body availability to a positioned district
        // entering the scene. Includes main-thread scheduling and glTF parsing.
        const bodyReady = new Map();
        window.siteParses = [];
        const original = Response.prototype.arrayBuffer;
        Response.prototype.arrayBuffer = async function (...args) {
          const bytes = await original.apply(this, args);
          if (this.url.includes("/districts/") && this.url.includes(".glb"))
            bodyReady.set(new URL(this.url).pathname, performance.now());
          return bytes;
        };
        window.__THREE_DEVTOOLS__.addEventListener("observe", ({ detail }) => {
          if (!detail.isScene) return;
          detail.addEventListener("childadded", ({ child: group }) => {
            group.addEventListener("childadded", ({ child: node }) => {
              const url = node.name.split("?")[0];
              if (!bodyReady.has(url) || !node.userData.block) return;
              window.siteParses.push({
                url,
                bodyToSceneMs: performance.now() - bodyReady.get(url),
              });
              bodyReady.delete(url);
            });
          });
        });
      });
    const stage = async (name) => {
      const { processInfo } = await sys.send("SystemInfo.getProcessInfo");
      const pids = (type) =>
        processInfo
          .filter((p) => p.type.toLowerCase() === type)
          .map((p) => p.id)
          .join(",");
      const query = (type) =>
        "(Get-Process -Id " +
        pids(type) +
        " | Measure-Object PrivateMemorySize64 -Sum).Sum";
      const [renderer, gpu] = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          query("renderer") + ";" + query("gpu"),
        ],
        { encoding: "utf8", windowsHide: true },
      )
        .trim()
        .split(/\s+/)
        .map(Number);
      let wddm;
      if (mode === "device" || mode === "endurance") {
        const ids = pids("gpu").split(",").join("|");
        const ps =
          "$rows=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction Stop | Where-Object {$_.Name -match '^pid_(" +
          ids +
          ")_'}); if($rows.Count){@{dedicatedBytes=($rows | Measure-Object DedicatedUsage -Sum).Sum;sharedBytes=($rows | Measure-Object SharedUsage -Sum).Sum;adapters=$rows.Count} | ConvertTo-Json -Compress}else{'null'}";
        wddm = JSON.parse(
          execFileSync(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-Command", ps],
            { encoding: "utf8", windowsHide: true },
          ),
        );
      }
      const state = await page.evaluate(() => {
        const m = window.siteMap,
          info = window.siteRenderer?.deref()?.info;
        return {
          gl: { ...window.siteGL },
          geometry: info?.memory.geometries ?? 0,
          threeTextures: info?.memory.textures ?? 0,
          triangles: info?.render.triangles ?? 0,
          calls: info?.render.calls ?? 0,
          center: m.getCenter().toArray(),
          bearing: m.getBearing(),
          zoom: m.getZoom(),
          pitch: m.getPitch(),
          stats: document.querySelector('[data-testid="vehicles"]').textContent,
          panel: Array.from(
            document.querySelectorAll(".metrics strong"),
            (el) => el.textContent.trim(),
          ),
          clock: Number(
            document.querySelector('[aria-label="回放游标"]').value,
          ),
        };
      });
      result.stages.push({
        name,
        renderer,
        gpu,
        wddm,
        heap: (await main.send("Runtime.getHeapUsage")).usedSize,
        liveWorkers: page
          .workers()
          .map((w) => new URL(w.url()).pathname.split("/").pop()),
        ...state,
      });
      return state;
    };
    const ready = () =>
      page.waitForFunction(() => window.siteReady(), null, { timeout: 25000 });
    const shot = (name) =>
      mode === "inspection" &&
      page.screenshot({ path: out + variant + "-" + name + ".png" });
    const inspect = mode !== "load";
    if (inspect) await stage("2d");
    const on = performance.now();
    await toggle.click();
    await page.waitForFunction(
      () => window.siteRenderer?.deref()?.info.render.triangles > 0,
    );
    result.firstThreeFrameMs = performance.now() - on;
    await ready();
    result.districtReadyMs = performance.now() - on;
    result.firstAssets = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((e) => new URL(e.name).pathname.endsWith(".glb"))
        .map((e) => ({
          path: new URL(e.name).pathname,
          bytes: e.encodedBodySize,
          durationMs: e.duration,
        })),
    );
    if (inspect) {
      await stage("first-3d");
      if (variant === "B") {
        await page
          .getByRole("button", { name: "汉阳桥头", exact: true })
          .click();
        await ready();
      }
      await page.getByLabel("回放游标", { exact: true }).fill("2136");
      await play.click();
      for (const [name, center, zoom, bearing, pitch] of [
        ["riverside", [114.27915, 30.55841], 18.65, 145, 60],
        ["street", [114.2762, 30.5556], 18.4, -30, 45],
        ["bridge", [114.2808, 30.5534], 16.8, 45, 55],
      ]) {
        const gaps = await page.evaluate(
          ({ center, zoom, bearing, pitch }) =>
            new Promise((resolve) => {
              const m = window.siteMap,
                intervals = [];
              let last;
              const frame = () => {
                const t = performance.now();
                if (last !== undefined) intervals.push(t - last);
                last = t;
              };
              m.on("render", frame);
              m.once("moveend", () => {
                m.off("render", frame);
                resolve(intervals);
              });
              m.easeTo({
                center,
                zoom,
                bearing,
                pitch,
                duration: 4200,
                essential: true,
              });
            }),
          { center, zoom, bearing, pitch },
        );
        if (zoom >= 17) await ready();
        result.views.push({ name, gaps });
        await stage(name);
        if (mode === "device" && variant === "B" && name === "riverside") {
          const passage = await page.evaluate(() => {
            const m = window.siteMap;
            const f = m
              .querySourceFeatures("buildings")
              .find(({ properties: p }) => String(p.osm_id) === "675137415");
            return {
              base: f?.properties.visual_base,
              roads: f?.properties.passage_roads,
              expression: m.getPaintProperty(
                "buildings",
                "fill-extrusion-base",
              ),
            };
          });
          assert.ok(
            passage.base > 0 &&
              JSON.stringify(passage.expression).includes("visual_base"),
          );
          assert.equal(passage.roads, "osm-1055558222,osm-1055558225");
          result.passage = passage;
        }
        await shot(name);
      }
      const pause = page.getByLabel("暂停回放", { exact: true });
      await pause.click();
      await page.evaluate(() =>
        window.siteMap.jumpTo({
          center: [114.2795, 30.55865],
          zoom: 18.9,
          bearing: 10,
          pitch: 0,
        }),
      );
      await ready();
      await shot("plan");
      const before = await stage("paused");
      await toggle.click();
      await page.waitForTimeout(500);
      const after = await stage("return-2d");
      for (const k of ["clock", "stats", "panel"])
        assert.deepEqual(after[k], before[k], k);
      assert.ok(
        before.center.every((v, j) => Math.abs(after.center[j] - v) < 1e-8),
      );
      for (const k of ["bearing", "zoom"])
        assert.ok(Math.abs(after[k] - before[k]) < 1e-8, k);
      assert.ok(result.stages.find((s) => s.name === "street").clock > 2136);
      if (mode === "endurance") {
        for (let j = 0; j < 10; j++) {
          await toggle.click();
          await ready();
          await toggle.click();
          await page.waitForTimeout(500);
          await stage("cycle-" + (j + 1));
        }
        await toggle.click();
        await ready();
        await play.click();
        await page.evaluate(() => {
          let previous;
          const gaps = [];
          const sample = () => {
            const t = performance.now();
            if (previous !== undefined) gaps.push(t - previous);
            previous = t;
          };
          window.siteMap.on("render", sample);
          window.endPlaybackSample = () => {
            window.siteMap.off("render", sample);
            return gaps;
          };
        });
        for (let j = 0; j < 10; j++) {
          await page.waitForTimeout(60000);
          await stage("play-minute-" + (j + 1));
        }
        result.playbackIntervals = await page.evaluate(() =>
          window.endPlaybackSample(),
        );
        await pause.click();
        await toggle.click();
        await page.waitForTimeout(5000);
        await stage("settled");
        await main.send("HeapProfiler.collectGarbage");
        await stage("post-page-gc");
      }
    }
    assert.deepEqual(result.errors, []);
    if (mode === "device")
      result.decodeAndAttach = await page.evaluate(() => window.siteParses);
    await writeFile(
      out + mode + "-" + variant + "-" + i + ".json",
      JSON.stringify(result),
    );
    console.log(mode, variant, i, Math.round(result.districtReadyMs));
  } finally {
    await browser.close();
    server.close();
  }
}
for (let i = 0; i < reps; i++)
  for (const variant of mode === "endurance"
    ? ["B"]
    : i % 2
      ? ["B", "A"]
      : ["A", "B"])
    await trial(variant, i);
