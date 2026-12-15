// Functional equivalence uses Vite development handles. Timing is measured separately on production bundles.
import assert from "node:assert/strict";
import { existsSync, createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const auditMemory = process.argv.includes("--p01");
const originalEvidence = "../docs/3d-city-sandbox/evidence-p0/";
const output = process.argv.includes("--lod1") ? "../docs/3d-city-sandbox/lod1-release/evidence/" : process.argv.includes("--hanyang") ? "../docs/3d-city-sandbox/evidence-p1/" : auditMemory ? "../docs/3d-city-sandbox/evidence-p01/" : originalEvidence;
const old = path.resolve("../private/phase3-p0-before/web");
const src = path.resolve("src").replaceAll("\\", "/") + "/";
const parity = {},
  interactions = {};
const blocks = JSON.parse(
  await readFile("public/geo/city-sandbox/blocks.geojson", "utf8"),
).features;
const save = (name, data) =>
  writeFile(output + name + ".json", JSON.stringify(data, null, 2));
const only = process.argv.slice(2).find(arg => arg === "A" || arg === "B");
const sourceOverlay = {
  name: "frozen-source",
  enforce: "pre",
  async load(id) {
    const filename = id.split("?")[0].replaceAll("\\", "/");
    if (!filename.startsWith(src)) return;
    const frozen = path.join(old, "src", filename.slice(src.length));
    if (existsSync(frozen)) return readFile(frozen, "utf8");
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const uri = (req.url || "").split("?")[0];
      if (!uri.startsWith("/geo/city-sandbox/") || uri.includes(".."))
        return next();
      const file = path.join(old, "public", uri);
      if (!existsSync(file)) return next();
      createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
    });
  },
};
async function digestHour({ h }) {
  const map = document.querySelector(".map-canvas"),
    s = map.__wuhanApp.getState(),
    win = map.__wuhanWindow.getState().schedule;
  const { clipSegment } = await import("/src/traffic/engine.ts"),
    { pathKm } = await import("/src/emissions/DemoEmissionProvider.ts");
  const hash = async (value) =>
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify(value)),
        ),
      ),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const digest = async (rows) => {
    const hashes = [];
    for (let i = 0; i < rows.length; i += 256)
      hashes.push(await hash(rows.slice(i, i + 256)));
    return hash(hashes);
  };
  const start = h * 3600,
    end = start + 3600;
  const query = await s.provider.query(
    { ...s.options, regions: [], start, end },
    "parity-" + h,
  );
  const rows = query.segments.filter(
    (r) => r.start < end && (r.start >= start || !h),
  );
  const distanceKm = query.segments.reduce(
    (sum, row) =>
      sum + (row.trip_id ? pathKm(clipSegment(row, start, end).path) : 0),
    0,
  );
  // Window stages contain drive/dwell timing, ordered render IDs, motion profiles and exact coordinates.
  const vehicles = win.vehicles.map((v) => ({
    ...v,
    stages: v.stages.map((stage) => ({
      ...stage,
      segments: stage.segments.map((seg) => seg.render_id),
    })),
  }));
  const vehicleIDs = [...new Set(rows.map((s) => s.vehicle_token))];
  return {
    h,
    vehicleIDs,
    vehicleWindowIds: win.vehicles.map((v) => v.id),
    stageDigest: await digest(vehicles),
    windowGeometry: await digest(win.segments),
    rowDigest: await digest(rows),
    pointCount: rows.reduce((n, r) => n + r.timestamps.length, 0),
    segments: rows.length,
    events: query.events.length,
    eventDigest: await digest(
      query.events.map((e) => [e.render_id, e.edge_id, e.event_time]),
    ),
    distanceKm,
    stats: query.stats,
  };
}
async function checkHours(page, variant) {
  const full = await page.evaluate(
    () =>
      document.querySelector(".map-canvas").__wuhanApp.getState().worldSnapshot
        .stats,
  );
  const all = new Set(),
    windowIds = new Set(),
    hours = [];
  for (let h = 0; h < 24; h++) {
    await page.evaluate(
      (h) =>
        document.querySelector(".map-canvas").__wuhanClock.seek(h * 3600 + 1),
      h,
    );
    await page.waitForFunction(
      (h) => {
        const w = document
          .querySelector(".map-canvas")
          .__wuhanWindow.getState();
        return (
          w.status === "ready" &&
          w.start <= h * 3600 + 1 &&
          w.end > h * 3600 + 1
        );
      },
      h,
      { timeout: 60000 },
    );
    const { vehicleIDs, vehicleWindowIds, ...hour } = await page.evaluate(
      digestHour,
      { h },
    );
    vehicleIDs.forEach((v) => all.add(v));
    vehicleWindowIds.forEach((v) => windowIds.add(v));
    hours.push(hour);
  }
  const { createHash } = await import("node:crypto");
  const idDigest = (set) =>
    createHash("sha256")
      .update(JSON.stringify([...set].sort()))
      .digest("hex");
  const result = {
    full,
    vehicleCount: all.size,
    vehicleIdsSha256: idDigest(all),
    windowVehicleCount: windowIds.size,
    windowIdsSha256: idDigest(windowIds),
    totals: {
      points: hours.reduce((n, h) => n + h.pointCount, 0),
      segments: hours.reduce((n, h) => n + h.segments, 0),
      events: hours.reduce((n, h) => n + h.events, 0),
      distanceKm: hours.reduce((n, h) => n + h.distanceKm, 0),
    },
    hours,
  };
  assert.equal(all.size, 2000);
  assert.equal(windowIds.size, 2000);
  await save("parity-" + variant, result);
  return result;
}
async function screenshots(page, variant) {
  await page
    .getByRole("button", { name: "切换二维/三维", exact: true })
    .click();
  await page.waitForFunction(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.getLayer("wuhan-city-landmarks"),
  );
  const checked = [];
  for (const id of [1490035692, 614353287, 1313911146]) {
    const f = blocks.find((f) => Number(f.id) === id),
      ring = f.geometry.coordinates[0].slice(0, -1);
    const center = [0, 1].map(
      (i) =>
        (Math.min(...ring.map((p) => p[i])) +
          Math.max(...ring.map((p) => p[i]))) /
        2,
    );
    await page.evaluate((center) => {
      const map = document.querySelector(".map-canvas").__wuhanMap;
      map.stop();
      map.jumpTo({ center, zoom: 18.6, pitch: 42, bearing: 8 });
    }, center);
    await page.waitForFunction(() =>
      document
        .querySelector(".map-canvas")
        .__wuhanMap.isSourceLoaded("buildings"),
    );
    if (variant === "B") {
      await page.waitForFunction((id) => {
        const m = document.querySelector(".map-canvas").__wuhanMap;
        return m
          .queryRenderedFeatures({ layers: ["sandbox-review-outline"] })
          .some(
            (f) =>
              String(f.id) === String(id) ||
              String(f.properties.osm_id) === String(id),
          );
      }, id);
      const evidence = await page.evaluate(() => {
        const m = document.querySelector(".map-canvas").__wuhanMap;
        return {
          visible: m
            .queryRenderedFeatures({ layers: ["sandbox-review-outline"] })
            .map((f) => ({
              id: f.id,
              osm: f.properties.osm_id,
              reason: f.properties.spatial_review,
            })),
          filter: m.getFilter("buildings"),
        };
      });
      checked.push({ id, ...evidence });
    }
    await page.screenshot({ path: output + variant + "-way-" + id + ".png" });
    if (auditMemory && variant === "B") {
      await page.waitForFunction(()=>document.querySelector(".map-canvas").__sandboxResources?.geometries > 0);
      checked.at(-1).three = await page.evaluate(()=>document.querySelector(".map-canvas").__sandboxResources);
    }
  }
  await page
    .getByRole("button", { name: "切换二维/三维", exact: true })
    .click();
  if (auditMemory && variant === "B") {
    await page.waitForFunction(()=>!document.querySelector(".map-canvas").__sandboxResources);
  }
  return checked;
}
async function interactionsB(page, created) {
  const ready = () =>
    page.waitForFunction(
      () =>
        document.querySelector(".map-canvas")?.__wuhanApp?.getState()
          .worldSnapshot?.activity_index_status === "ready",
    );
  const inspect = () =>
    page.evaluate(() => {
      const el = document.querySelector(".map-canvas"),
        s = el.__wuhanApp.getState();
      const w = el.__wuhanWindow.getState();
      return {
        t: el.__wuhanClock.time,
        playing: el.__wuhanClock.playing,
        window: [w.start, w.end, w.status],
        date: s.active.odSchedule.daily.input.date,
        filter: s.worldSnapshot.filter,
        vehicles: s.worldSnapshot.stats.vehicles.value,
        resources: el.__wuhanReplayDiagnostics(),
      };
    });
  const slider = page.getByLabel("回放游标", { exact: true });
  const seek = (value) =>
    slider.evaluate((el, value) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, String(value));
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  await seek(3520);
  await page.getByLabel("播放倍速").selectOption("60");
  await page.getByLabel("播放回放", { exact: true }).click();
  await page.waitForFunction(() => {
    const e = document.querySelector(".map-canvas"),
      w = e.__wuhanWindow.getState();
    return (
      e.__wuhanClock.time > 3600 && w.start === 3600 && w.status === "ready"
    );
  });
  await page.getByLabel("暂停回放", { exact: true }).click();
  const paused = await inspect();
  await page.waitForTimeout(300);
  assert.equal((await inspect()).t, paused.t);
  await page.getByLabel("播放回放", { exact: true }).click();
  await page.waitForFunction(
    (t) => document.querySelector(".map-canvas").__wuhanClock.time > t + 10,
    paused.t,
  );
  await page.getByLabel("暂停回放", { exact: true }).click();
  const box = await slider.boundingBox(),
    y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.04, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.79, y, { steps: 6 });
  await page.mouse.up();
  const dragged = await inspect();
  assert.ok(dragged.t > 60000);
  interactions.realPointerDrag = dragged.t;
  await seek(21602);
  await page.waitForFunction(() => {
    const w = document.querySelector(".map-canvas").__wuhanWindow.getState();
    return w.status === "ready" && w.start === 21600;
  });
  interactions.seek = await inspect();
  interactions.crossWindowAndPause = paused;
  const chip = page.getByRole("button", { name: "新能源", exact: true });
  await chip.click();
  await page.waitForFunction(() => {
    const s = document.querySelector(".map-canvas").__wuhanApp.getState();
    return (
      s.status !== "loading" && !s.snapshot.filter.energies.includes("electric")
    );
  });
  interactions.filter = await inspect();
  assert.ok(interactions.filter.vehicles < 2000);
  await page.getByLabel("重置所有筛选").click();
  await ready();
  const date = page.getByLabel("回放日期");
  await date.fill("2026-10-19");
  await date.fill("2026-10-20");
  await page.waitForFunction(
    () => {
      const s = document.querySelector(".map-canvas").__wuhanApp.getState();
      return (
        s.active.odSchedule.daily.input.date === "2026-10-20" &&
        s.worldSnapshot?.activity_index_status === "ready" &&
        s.worldSnapshot.time_origin_ms === s.manifest.time_origin_ms
      );
    },
    null,
    { timeout: 90000 },
  );
  interactions.finalDate = await inspect();
  assert.equal(interactions.finalDate.vehicles, 2000);
  if (auditMemory) {
    const current=await page.evaluate(()=>{const s=document.querySelector(".map-canvas").__wuhanApp.getState();return {
      stats:s.worldSnapshot.stats,version:s.worldSnapshot.data_version,origin:s.worldSnapshot.time_origin_ms,
    };});
    assert.deepEqual(current.stats,parity.B.full);
    assert.equal(current.origin,Date.parse("2026-10-20T00:00:00+08:00"));
    assert.ok(current.version.includes("2026-10-20"));
    interactions.reboundSummary={statsIdentical:true,version:current.version,origin:current.origin};
  }
  const before = created.filter((w) => w.includes("activity.worker")).length;
  for (let i = 0; i < 4; i++) {
    await page.getByRole("link", { name: "对比分析", exact: true }).click();
    await page
      .getByRole("heading", { name: "对比分析", exact: true })
      .waitFor();
    await page.getByRole("link", { name: "地图工作台", exact: true }).click();
    await slider.waitFor();
    await ready();
  }
  const after = created.filter((w) => w.includes("activity.worker")).length;
  const living = page.workers().map((w) => w.url().split("/").pop());
  interactions.tabs = {
    roundTrips: 4,
    createdActivityBefore: before,
    createdActivityAfter: after,
    live: living,
  };
  assert.equal(before, after);
  assert.equal(living.filter((w) => w.includes("activity.worker")).length, 1);
  interactions.afterReturn = await inspect();
  assert.equal(interactions.afterReturn.date, "2026-10-20");
  await save("interactions", interactions);
}
for (const variant of only ? [only] : ["A", "B"]) {
  const server = await createServer({
    plugins: variant === "A" ? [sourceOverlay] : [],
    server: { host: "127.0.0.1", port: 0, hmr: false },
    logLevel: "error",
  });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge" });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const workers = [];
    page.on("worker", (w) => workers.push(w.url()));
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    await page.route(/^https?:/, (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    await page.goto(origin + "/workspace", { waitUntil: "commit" });
    await page
      .getByTestId("vehicles")
      .filter({ hasText: "2,000" })
      .first()
      .waitFor({ timeout: 120000 });
    if (auditMemory && process.argv.includes("--play-day")) {
      await page.getByLabel("回放游标",{exact:true}).fill("0");
      await page.getByLabel("播放倍速",{exact:true}).selectOption("900");
      await page.evaluate(() => {
        const map = document.querySelector(".map-canvas");
        const clock = map.__wuhanClock;
        const audit = { hours: [], loadingTicks: 0, failedTicks: 0, backwards: 0, last: 0 };
        window.__dayAudit = audit;
        const unsubscribe = clock.subscribe(t => {
          const w = map.__wuhanWindow.getState();
          if (t < audit.last) audit.backwards++;
          audit.last = t;
          if (w.status === "ready" && w.start <= t && t < w.end) {
            const hour = Math.floor(w.start / 3600);
            if (audit.hours.at(-1) !== hour) audit.hours.push(hour);
          } else if (w.status === "failed") audit.failedTicks++;
          else audit.loadingTicks++;
          if (!clock.playing && t >= 86399) unsubscribe();
        });
      });
      await page.getByLabel("播放回放",{exact:true}).click();
      await page.waitForFunction(() => window.__dayAudit.last >= 86399 && !document.querySelector(".map-canvas").__wuhanClock.playing, null, {timeout:150000});
      const day = await page.evaluate(() => ({
        ...window.__dayAudit,
        playing:document.querySelector(".map-canvas").__wuhanClock.playing,
        stats:document.querySelector(".map-canvas").__wuhanApp.getState().worldSnapshot.stats,
      }));
      await save("continuous-day",{speed:900,...day,errors});
      assert.deepEqual(day.hours,Array.from({length:24},(_,i)=>i));
      assert.equal(day.backwards,0);
      assert.equal(day.failedTicks,0);
      assert.equal(day.playing,false);
      assert.equal(day.stats.trips.value,18154);
      assert.equal(day.stats.vehicles.value,2000);
      assert.deepEqual(errors,[]);
      continue;
    }
    if (!process.argv.includes("--ui-only")) {
      parity[variant] = await checkHours(page, variant);
      if (auditMemory) {
        const frozen = JSON.parse(await readFile(originalEvidence+"parity-A.json","utf8"));
        const captured = JSON.parse(await readFile(output+"parity-"+variant+".json","utf8"));
        assert.deepEqual(captured, frozen);
        assert.equal(parity[variant].full.trips.value,18154);
      }
      console.log(variant, "24 hours", parity[variant].totals);
    }
    interactions[variant + "Geometry"] = await screenshots(page, variant);
    if (variant === "B") {
      await interactionsB(page, workers);
      await save("ui-errors", errors);
      assert.deepEqual(errors, []);
      const retry = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      });
      let rejectIndex = true;
      await retry.context().route(/^https?:/, (r) => {
        const url = new URL(r.request().url());
        if (url.origin !== origin) return r.abort();
        if (rejectIndex && url.pathname.endsWith("/policy-index.json.gz"))
          return r.fulfill({ status: 503, body: "test" });
        return r.continue();
      });
      await retry.goto(origin + "/workspace", { waitUntil: "commit" });
      await retry
        .getByRole("button", { name: "重试统计索引" })
        .waitFor({ timeout: 60000 });
      await retry.getByLabel("播放回放", { exact: true }).click();
      await retry.waitForFunction(
        () =>
          Number(document.querySelector('[aria-label="回放游标"]').value) > 0,
      );
      rejectIndex = false;
      await retry.getByRole("button", { name: "重试统计索引" }).click();
      await retry
        .getByTestId("vehicles")
        .filter({ hasText: "2,000" })
        .first()
        .waitFor({ timeout: 90000 });
      interactions.retry = {
        index503: true,
        playedWhileFailed: true,
        vehiclesAfterRetry: 2000,
      };
      await save("interactions", interactions);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
if (
  !process.argv.includes("--ui-only") &&
  existsSync(output + "parity-A.json") &&
  existsSync(output + "parity-B.json")
) {
  const a = JSON.parse(await readFile(output + "parity-A.json")),
    b = JSON.parse(await readFile(output + "parity-B.json"));
  assert.deepEqual(a, b);
  await save("parity", {
    equal: true,
    hours: 24,
    vehicles: b.vehicleCount,
    totals: b.totals,
    idDigest: b.vehicleIdsSha256,
  });
}
