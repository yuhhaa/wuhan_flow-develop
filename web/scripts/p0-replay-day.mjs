import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const server = process.env.P0_URL
  ? null
  : await createServer({
      server: {
        host: "127.0.0.1",
        port: 5335,
        strictPort: true,
        hmr: false,
        watch: null,
      },
    });
await server?.listen();
const site = process.env.P0_URL || "http://127.0.0.1:5335";
const trace = process.argv.includes("--visibility");
const out = "../docs/optimization/p0-continuity/evidence/"+(trace?"visibility-day":"day")+".json";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:/, (r) =>
    new URL(r.request().url()).origin === site ? r.continue() : r.abort(),
  );
  await p.goto(site + "/workspace");
  p.setDefaultTimeout(120000);
  await p
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor();
  const cursor = p.getByLabel("回放游标", { exact: true }),
    speed = p.getByLabel("播放倍速");
  await cursor.fill("0");
  await speed.selectOption("10");
  await p.evaluate((trace) => {
    const el = document.querySelector(".maplibregl-map"),
      clock = el.__wuhanClock;
    const ids = [
      "SYN-DAY-0001",
      "SYN-DAY-0002",
      "SYN-DAY-0003",
      "SYN-DAY-0004",
    ];
    const s = (window.p0 = {
      start: performance.now(),
      hours: [],
      samples: [],
      ids,
      frames: [],
      states: {},
      errors: 0,
      emptySchedules: 0,
    });
    let lastWall = 0,
      lastSample = -Infinity,
      lastT = -1;
    function observe() {
      const wall = performance.now(),
        t = clock.time;
      if (clock.playing && t !== lastT) {
        if (lastWall) s.frames.push(wall - lastWall);
        lastWall = wall;
        lastT = t;
        const data = el.__wuhanWindow.getState();
        s.states[data.status] = (s.states[data.status] ?? 0) + 1;
        if (!data.schedule) s.emptySchedules++;
        const hour = Math.floor(t / 3600);
        const fresh = s.hours.at(-1) !== hour;
        if (fresh) s.hours.push(hour);
        if (fresh || wall - lastSample >= (trace?40:500)) {
          const layer = el.__wuhanOverlay._props.layers.find(
            (l) => l.id === "traffic-heads",
          );
          const heads = layer?.props.data ?? [];
          if (!s.samples.length && data.schedule)
            ids.splice(
              0,
              ids.length,
              ...data.schedule.vehicles.slice(0, 4).map((v) => v.id),
            );
          const positions = ids.map((id) => {
            const v = data.schedule?.vehicles.find((v) => v.id === id);
            const stage = v?.stages.find((a) => a.start <= t && t < a.end);
            const seg = stage?.segments.find((a) => a.start <= t && t < a.end);
            const h = heads.find((h) => (h.representativeId ?? h.id) === id);
            let pos = null;
            if (seg) {
              const j = seg.timestamps.findIndex((x) => x > t);
              if (j > 0) {
                const f =
                  (t - seg.timestamps[j - 1]) /
                  (seg.timestamps[j] - seg.timestamps[j - 1]);
                pos = seg.path[j - 1].map(
                  (x, i) => x + (seg.path[j][i] - x) * f,
                );
              }
            }
            const xy = h ? layer.props.getPosition(h) : null;
            const visible=!!h && (h.alpha??1)>0;
            const map=el.__wuhanMap,c=map.getCanvas();
            const cap=Math.round(Math.max(96,Math.min(520,c.clientWidth*c.clientHeight/3800)));
            const reason=visible?'visible':!seg?'no-observation':!map.getBounds().contains(pos)?'offscreen':
              !stage.motion?'depot':heads.some(other=>other.edgeId===seg.edge_id && other.energy===seg.energy && other.operation===seg.operation && other.vehicleClass===seg.vehicle_class)?'represented-on-road':
              heads.length>=cap?'viewport-budget':'unclassified';
            return {
              id,
              stage: stage?.phase,
              segment: seg?.render_id,
              source: pos,
              screenHead: xy,
              visible,reason,
            };
          });
          s.samples.push({
            time: t,
            wall: wall - s.start,
            hour,
            status: data.status,
            heads: heads.length,
            positions,
          });
          lastSample = wall;
        }
      }
      if (!s.stop) requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
  },trace);
  await p.getByRole("button", { name: "播放回放", exact: true }).click();
  const start = Date.now();
  let lastSpeed = 10;
  const result = {
    browser: browser.version(),
    viewport: [1440, 900],
    fleet: 2000,
    errors,
  };
  for (;;) {
    await p.waitForTimeout(5000);
    const elapsed = Date.now() - start;
    const n = trace?900:elapsed < 15000 ? 10 : elapsed < 560000 ? 60 : 900;
    if (n !== lastSpeed) {
      await speed.selectOption(String(n));
      lastSpeed = n;
    }
    const status = await p.evaluate(() => {
      const c = document.querySelector(".maplibregl-map").__wuhanClock;
      return {
        time: c.time,
        playing: c.playing,
        frames: window.p0.frames.length,
        hours: window.p0.hours,
      };
    });
    if (!status.playing || elapsed > 700000) {
      result.durationMs = elapsed;
      result.end = status;
      break;
    }
  }
  const raw = await p.evaluate(() => {
    window.p0.stop = true;
    return window.p0;
  });
  Object.assign(result, raw, {
    frameP95Ms: raw.frames.toSorted((a, b) => a - b)[
      Math.floor(raw.frames.length * 0.95)
    ],
  });
  await writeFile(out, JSON.stringify(result));
  assert.equal(raw.hours.length, 24);
  assert.ok((trace || result.durationMs >= 600000) && result.end.time >= 86399);
  assert.equal(raw.emptySchedules, 0);
  assert.deepEqual(errors, []);
  console.log("Edge day complete", result.durationMs, result.frameP95Ms);
} finally {
  await browser.close();
  await server?.close();
}
