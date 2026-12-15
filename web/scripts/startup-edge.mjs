// Run from web/. The two production directories must already exist.
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import assert from "node:assert/strict";
import os from "node:os";
const v2 = process.argv.includes("--v2");
const out = "../docs/startup-particles/" + (v2 ? "v2/" : "") + "evidence/";
await mkdir(out, { recursive: true });
const servers = [];
const urls = {};
for (const kind of ["before", "after"]) {
  const s = await preview({
    build: {
      outDir:
        "../tmp/startup-" + (v2 ? (kind === "before" ? "after" : "v2") : kind),
    },
    preview: { host: "127.0.0.1", port: 0 },
  });
  servers.push(s);
  urls[kind] = "http://127.0.0.1:" + s.httpServer.address().port;
}
const browser = await chromium.launch({ channel: "msedge" });
const results = {
  browser: browser.version(),
  device: os.cpus()[0].model,
  logicalCores: os.cpus().length,
  localResourcesOnly: true,
  warmup: [],
  checks: [],
  timings: [],
};
const save = () =>
  writeFile(
    out +
      (process.argv.includes("--visibility")
        ? "visibility.json"
        : "edge-results.json"),
    JSON.stringify(results, null, 2),
  );
const play = '[aria-label="播放回放"]';
async function create(width = 1440, height = 900, options = {}) {
  const c = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    ...options,
  });
  await c.route(/^https?:\/\//, (r) =>
    new URL(r.request().url()).hostname === "127.0.0.1"
      ? r.continue()
      : r.abort(),
  );
  const p = await c.newPage();
  await p.addInitScript(() => {
    const info = (window.startupProbe = {
      ready: null,
      uncovered: null,
      overlays: 0,
    });
    let last = null;
    const observer = new MutationObserver(() => {
      const s = document.getElementById("freight-intro");
      if (s && s !== last) {
        info.overlays++;
        last = s;
      }
      const play = document.querySelector(
        '[aria-label="播放回放"]:not(:disabled)',
      );
      if (play) {
        info.ready ??= performance.now();
        const box = play.getBoundingClientRect();
        if (
          play.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ),
          )
        ) {
          info.uncovered = performance.now();
          observer.disconnect();
        }
      }
    });
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["inert", "class"],
    });
  });
  return { c, p };
}
async function mapReady(p) {
  await p.waitForSelector(play, { state: "attached", timeout: 90000 });
}
async function gone(p) {
  await p.waitForSelector("#freight-intro", {
    state: "detached",
    timeout: 15000,
  });
}
async function mark(p) {
  return p.evaluate(() =>
    performance
      .getEntriesByType("mark")
      .filter((m) => m.name.startsWith("wf-intro"))
      .map((m) => [m.name, m.startTime]),
  );
}
async function check(name, details = true) {
  results.checks.push({ name, details });
  await save();
  console.log("PASS", name);
}
async function capture() {
  const old = await create();
  if (v2) {
    const bytes = await readFile(
      "../docs/startup-particles/evidence/startup.mp4",
    );
    const reference = await old.p.evaluate(async (data) => {
      const video = document.createElement("video");
      video.src = "data:video/mp4;base64," + data;
      await new Promise((ok, fail) => {
        video.onloadeddata = ok;
        video.onerror = fail;
      });
      video.currentTime = 1.7;
      await new Promise((ok) => (video.onseeked = ok));
      const c = document.createElement("canvas");
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      return c.toDataURL("image/jpeg", 0.93).split(",")[1];
    }, bytes.toString("base64"));
    await writeFile(out + "old-film.jpg", Buffer.from(reference, "base64"));
  }
  await old.p.goto(urls.before + "/workspace", { waitUntil: "commit" });
  await mapReady(old.p);
  await old.p
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor({ timeout: 90000 });
  await old.p.screenshot({ path: out + "before-workspace.png" });
  await old.c.close();
  const { c, p } = await create();
  const cdp = await c.newCDPSession(p),
    frames = [];
  cdp.on("Page.screencastFrame", (e) => {
    frames.push({ t: e.metadata.timestamp * 1000, data: e.data });
    void cdp
      .send("Page.screencastFrameAck", { sessionId: e.sessionId })
      .catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 92,
    maxWidth: 1440,
    maxHeight: 900,
    everyNthFrame: 1,
  });
  await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
  await p.waitForSelector("#freight-intro");
  await gone(p);
  await mapReady(p);
  await p
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor({ timeout: 90000 });
  await p.screenshot({ path: out + "after-workspace.png" });
  await cdp.send("Page.stopScreencast");
  const marks = await mark(p);
  const start = await p.evaluate(
    () =>
      performance.timeOrigin +
      performance.getEntriesByName("wf-intro-open")[0].startTime,
  );
  const filmStart = await p.evaluate(
    (duration) =>
      performance.timeOrigin +
      performance.getEntriesByName("wf-intro-film-end")[0].startTime -
      duration,
    v2 ? 3750 : 2650,
  );
  const useful = frames.filter(
    (f) => f.t >= start - 100 && f.t <= start + 8000,
  );
  assert.ok(useful.length >= 12);
  for (const [name, offset] of v2
    ? [
        ["flow", 430],
        ["contour", 1150],
        ["assembling", 1580],
        ["truck", 2280],
        ["drive", 2800],
        ["return", 3180],
        ["brand", 3680],
      ]
    : [
        ["network", 250],
        ["truck", 1320],
        ["route", 1640],
        ["brand", 2480],
      ]) {
    const target = filmStart + offset;
    const best = useful.reduce((a, b) =>
      Math.abs(a.t - target) < Math.abs(b.t - target) ? a : b,
    );
    await writeFile(out + name + ".jpg", Buffer.from(best.data, "base64"));
  }
  // Transcode timestamped real Edge compositor frames after measurement.
  const enc = await c.newPage();
  const file = await enc.evaluate(async (input) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 900;
    const g = canvas.getContext("2d"),
      stream = canvas.captureStream(30);
    const type = ["video/mp4;codecs=avc1.42001E", "video/webm;codecs=vp8"].find(
      (t) => MediaRecorder.isTypeSupported(t),
    );
    const record = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: 6000000,
    });
    const chunks = [];
    record.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise(
      (resolve) =>
        (record.onstop = () => {
          const f = new FileReader();
          f.onload = () => resolve(f.result.split(",")[1]);
          f.readAsDataURL(new Blob(chunks, { type }));
        }),
    );
    const pics = await Promise.all(
      input.map(async (f) => {
        const im = new Image();
        im.src = "data:image/jpeg;base64," + f.data;
        await im.decode();
        return im;
      }),
    );
    g.drawImage(pics[0], 0, 0);
    record.start();
    const begun = performance.now();
    for (let i = 0; i < input.length; i++) {
      await new Promise((r) =>
        setTimeout(
          r,
          Math.max(0, input[i].t - input[0].t - (performance.now() - begun)),
        ),
      );
      g.drawImage(pics[i], 0, 0);
    }
    await new Promise((r) => setTimeout(r, 300));
    record.stop();
    const data = await done;
    stream.getTracks().forEach((t) => t.stop());
    const vid = document.createElement("video");
    vid.src = "data:" + type.split(";")[0] + ";base64," + data;
    await new Promise((resolve, reject) => {
      vid.onloadeddata = resolve;
      vid.onerror = reject;
    });
    return {
      type,
      data,
      width: vid.videoWidth,
      height: vid.videoHeight,
      duration: Number.isFinite(vid.duration) ? vid.duration : null,
    };
  }, useful);
  const filename = "startup." + (file.type.includes("mp4") ? "mp4" : "webm");
  await writeFile(out + filename, Buffer.from(file.data, "base64"));
  assert.equal(file.width, 1440);
  assert.equal(file.height, 900);
  await check("首播四幕、工作台和屏幕录制", {
    marks,
    filename,
    frames: useful.length,
    capturedMs: useful.at(-1).t - useful[0].t,
    width: file.width,
    height: file.height,
    duration: file.duration,
  });
  await c.close();
}
async function paired(kind, round) {
  const { c, p } = await create();
  const paths = [];
  p.on("request", (r) => paths.push(new URL(r.url()).pathname));
  await p.goto(urls[kind] + "/workspace", { waitUntil: "commit" });
  await mapReady(p);
  const slider = p.getByLabel("回放游标", { exact: true }),
    initial = await slider.inputValue();
  await p.locator(play).click();
  await p.waitForFunction(
    (v) => document.querySelector('[aria-label="回放游标"]')?.value !== v,
    initial,
  );
  const time = await p.evaluate(() => performance.now());
  await p
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor({ timeout: 90000 });
  const probe = await p.evaluate(() => window.startupProbe);
  const timing = {
    kind,
    round,
    readyMs: probe.ready,
    uncoveredMs: probe.uncovered,
    clockAdvancedObservedMs: time,
    workers: p.workers().length,
    canvases: await p.locator("canvas").count(),
    marks: await mark(p),
    startupRequests: paths.filter((x) => x.includes("/startup/")).length,
    regionRequests: paths.filter((x) => x === "/geo/regions.geojson").length,
    workspaceModuleRequests: paths.filter((x) =>
      /\/Workspace-[^/]+\.js$/.test(x),
    ).length,
  };
  (round === 0 ? results.warmup : results.timings).push(timing);
  await save();
  console.log(JSON.stringify(timing));
  assert.ok(
    timing.uncoveredMs && timing.clockAdvancedObservedMs >= timing.uncoveredMs,
  );
  if (kind === "after")
    assert.ok(
      timing.marks.some(
        ([n]) =>
          n === (v2 ? "wf-intro-exit-ready" : "wf-intro-exit-interaction"),
      ),
    );
  await c.close();
}
async function visibilityCheck() {
  {
    // Playwright's usual context forces every tab to appear focused. Use the
    // real Edge default context with overrides disabled for this test only.
    const profile = await mkdtemp(path.join(os.tmpdir(), "wf-startup-edge-"));
    const edge = path.join(
      process.env["ProgramFiles(x86)"],
      "Microsoft/Edge/Application/msedge.exe",
    );
    const proc = spawn(
      edge,
      [
        "--user-data-dir=" + profile,
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0",
        "--disable-features=CalculateNativeWinOcclusion",
        "--disable-backgrounding-occluded-windows",
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    let visible;
    try {
      let port;
      for (let tries = 0; tries < 100 && !port; tries++) {
        port = (
          await readFile(
            path.join(profile, "DevToolsActivePort"),
            "utf8",
          ).catch(() => "")
        )
          .split("\n")[0]
          .trim();
        if (!port) await new Promise((r) => setTimeout(r, 100));
      }
      assert.ok(port, "Edge diagnostic port");
      visible = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        noDefaults: true,
      });
      const c = visible.contexts()[0],
        p = c.pages()[0],
        other = await c.newPage();
      await c.route(/^https?:\/\//, (r) =>
        new URL(r.request().url()).hostname === "127.0.0.1"
          ? r.continue()
          : r.abort(),
      );
      const focus = await c.newCDPSession(p);
      await p.bringToFront();
      await focus.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
      await p.waitForSelector("#freight-intro canvas");
      await other.bringToFront();
      await focus.send("Emulation.setFocusEmulationEnabled", {
        enabled: false,
      });
      await p.waitForFunction(() => document.hidden, {}, { polling: 100 });
      await new Promise((r) => setTimeout(r, 1200));
      await p.bringToFront();
      await focus.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await p.waitForFunction(() => !document.hidden, {}, { polling: 100 });
      await gone(p);
      const marks = await mark(p);
      const span =
        marks.find(([n]) => n === "wf-intro-film-end")[1] - marks[0][1];
      assert.ok(span >= 3730, "background tab: " + JSON.stringify(marks));
      await check("Edge 标签页隐藏与恢复", {
        span,
        marks,
        foregroundFocusEmulated: true,
      });
    } finally {
      if (visible) {
        const client = await visible.newBrowserCDPSession();
        await client.send("Browser.close").catch(() => {});
        await visible.close();
      } else proc.kill();
    }
  }
}
async function isolationCheck() {
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
  ]) {
    const { c, p } = await create(width, height);
    let release;
    const gate = new Promise((ok) => {
      release = ok;
    });
    await p.route("**/startup/freight-intro-v2.js", async (r) => {
      await gate;
      await r.continue();
    });
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    await mapReady(p);
    await p.addStyleTag({
      content:
        'body::after{content:"";position:fixed;inset:0;z-index:2147483647;background:#ff00ff;pointer-events:none}',
    });
    const d = await c.newCDPSession(p);
    // Read the MapLibre camera via its public API on the live production object.
    const proto = await d.send("Runtime.evaluate", {
      expression: `(async()=>{
      const link=document.querySelector('link[rel="modulepreload"][href*="/maplibre-"]');
      const exports=Object.values(await import(link.href));
      return exports.find(x=>x?.prototype?.getZoom && x.prototype.getCanvas).prototype;
    })()`,
      awaitPromise: true,
      objectGroup: "startup-camera",
    });
    assert.ok(proto.result.objectId, "MapLibre camera prototype");
    const { objects } = await d.send("Runtime.queryObjects", {
      prototypeObjectId: proto.result.objectId,
      objectGroup: "startup-camera",
    });
    const camera = async () =>
      (
        await d.send("Runtime.callFunctionOn", {
          objectId: objects.objectId,
          returnByValue: true,
          functionDeclaration:
            "function(){const m=this.find(x=>x.getCanvas()?.isConnected);return {center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing(),moving:m.isMoving()};}",
        })
      ).result.value;
    for (let j = 0; j < 20 && (await camera()).moving; j++)
      await p.waitForTimeout(75);
    const initial = await camera(),
      workers = p.workers();
    await p.evaluate(() => {
      window.initialMapCanvas = document.querySelector(".maplibregl-canvas");
    });
    const clock = await p.locator('[aria-label="回放游标"]').inputValue();
    const samples = [];
    async function pixels(stage, covered) {
      const png = await p.screenshot();
      const count = await p.evaluate(async (base64) => {
        const im = new Image();
        im.src = "data:image/png;base64," + base64;
        await im.decode();
        const cv = document.createElement("canvas");
        cv.width = im.width;
        cv.height = im.height;
        const gc = cv.getContext("2d");
        gc.drawImage(im, 0, 0);
        const data = gc.getImageData(0, 0, cv.width, cv.height).data;
        let matches = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i] > 240 && data[i + 1] < 15 && data[i + 2] > 240) matches++;
        cv.width = cv.height = 0;
        return matches;
      }, png.toString("base64"));
      samples.push({ stage, pixels: count });
      if (covered) assert.equal(count, 0, stage);
      else assert.equal(count, width * height, "positive control");
    }
    await pixels("controller download pending", true);
    release();
    await p.waitForSelector("#freight-intro canvas");
    await p.waitForFunction(
      () => performance.getEntriesByName("wf-intro-app-ready").length > 0,
    );
    await p.keyboard.press("Tab");
    await p.mouse.move(width * 0.5, height * 0.55);
    await p.mouse.down();
    await p.mouse.move(width * 0.65, height * 0.65, { steps: 3 });
    await p.mouse.up();
    await p.mouse.wheel(0, -320);
    await p.mouse.click(width * 0.24, height * 0.945);
    assert.equal(
      await p.evaluate(
        () =>
          document.querySelector("#root").inert &&
          document.activeElement.closest("#freight-intro") !== null,
      ),
      true,
    );
    await pixels("after app ready and input attempts", true);
    await gone(p);
    await pixels("cover removed", false);
    const end = await camera();
    assert.deepEqual(end, initial);
    assert.equal(
      await p.locator('[aria-label="回放游标"]').inputValue(),
      clock,
    );
    assert.ok(
      await p.evaluate(
        () =>
          window.initialMapCanvas ===
          document.querySelector(".maplibregl-canvas"),
      ),
    );
    assert.ok(workers.every((w) => p.workers().includes(w)));
    await d.send("Runtime.releaseObjectGroup", {
      objectGroup: "startup-camera",
    });
    await check("全屏遮挡及业务隔离 " + width, {
      samples,
      camera: end,
      replayCursor: clock,
      retainedWorkers: workers.length,
    });
    await c.close();
  }
}
async function behavior() {
  if (v2) await isolationCheck();
  {
    const { p, c } = await create();
    await p.addInitScript(() => {
      const pending = new Set(),
        contexts = [];
      let painting = false,
        prevPaint = null;
      const paintGaps = [],
        submitTimes = [];
      const schedule = window.requestAnimationFrame.bind(window),
        cancel = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn) => {
        if (
          fn.name !== "frame" ||
          !new Error().stack.includes("freight-intro-v")
        )
          return schedule(fn);
        const id = schedule((t) => {
          pending.delete(id);
          painting = false;
          const start = performance.now();
          fn(t);
          if (painting) {
            if (prevPaint !== null) paintGaps.push(t - prevPaint);
            prevPaint = t;
            submitTimes.push(performance.now() - start);
          }
        });
        pending.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        pending.delete(id);
        cancel(id);
      };
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        const ctx = get.call(this, type, ...args);
        if (new Error().stack.includes("freight-intro-v")) {
          contexts.push({ type, canvas: this });
          if (this.closest("#freight-intro") && type === "2d" && ctx) {
            const clear = ctx.clearRect.bind(ctx);
            ctx.clearRect = (...bounds) => {
              painting = true;
              return clear(...bounds);
            };
          }
        }
        return ctx;
      };
      window.introResources = () => ({
        pending: pending.size,
        paintGaps,
        submitTimes,
        contexts: contexts.map(({ type, canvas }) => ({
          type,
          w: canvas.width,
          h: canvas.height,
          connected: canvas.isConnected,
        })),
      });
    });
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    await p.waitForSelector("#freight-intro canvas");
    await gone(p);
    const resources = await p.evaluate(() => window.introResources());
    if (v2)
      assert.equal(
        await p.locator('script[src$="/startup/freight-intro-v2.js"]').count(),
        0,
      );
    assert.equal(resources.pending, 0);
    assert.equal(resources.contexts.length, 2);
    assert.ok(
      resources.contexts.every(
        (x) => x.type === "2d" && !x.connected && !x.w && !x.h,
      ),
    );
    await check("粒子画布、字标采样画布和 RAF 已释放", resources);
    await c.close();
  }
  for (const [width, height, skip] of [
    [1280, 800, "button"],
    [768, 1024, "Enter"],
    [390, 844, "Space"],
    [1440, 900, "none"],
  ]) {
    const { p, c } = await create(width, height);
    const session = await c.newCDPSession(p);
    if (width === 1280)
      await session.send("Emulation.setHardwareConcurrencyOverride", {
        hardwareConcurrency: 2,
      });
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    const s = p.locator("#freight-intro");
    await s.waitFor();
    const box = await s.boundingBox();
    assert.equal(box.width, width);
    assert.equal(box.height, height);
    const count = Number(
      await s.locator("canvas").getAttribute("data-particles"),
    );
    if (width <= 390 || width === 1280) assert.ok(count <= (v2 ? 4200 : 360));
    if (width !== 1440) {
      await p.waitForTimeout(v2 ? 2180 : 1080);
      await p.screenshot({ path: out + "width-" + width + ".png" });
    }
    if (skip === "button") await s.getByRole("button").click();
    else if (skip !== "none") await p.keyboard.press(skip);
    await gone(p);
    await mapReady(p);
    const marks = await mark(p);
    assert.ok(
      marks.some(
        ([n]) => n === "wf-intro-exit-" + (skip === "none" ? "ready" : "skip"),
      ),
    );
    if (width === 1440) {
      await p
        .getByRole("link", { name: "数据配置", exact: true })
        .first()
        .click();
      await p
        .getByRole("heading", { name: "数据接入与配置", exact: true })
        .waitFor();
      await p
        .getByRole("link", { name: "地图工作台", exact: true })
        .first()
        .click();
      await mapReady(p);
      assert.equal(await p.evaluate(() => window.startupProbe.overlays), 1);
      const paths = [];
      p.on("request", (r) => paths.push(new URL(r.url()).pathname));
      await p.reload({ waitUntil: "commit" });
      await mapReady(p);
      assert.equal(await p.evaluate(() => window.startupProbe.overlays), 0);
      assert.ok(!paths.some((x) => x.includes("/startup/")));
      await check("内部切页、返回、同标签刷新均未重播");
    }
    await check("视口 " + width + "，" + skip, { count, marks });
    await c.close();
  }
  {
    const { c, p } = await create(390, 844, { reducedMotion: "reduce" });
    await p.route("**/geo/regions.geojson", async (r) => {
      await new Promise((ok) => setTimeout(ok, 750));
      await r.continue();
    });
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    await p.waitForSelector("#freight-intro");
    assert.equal(await p.locator("#freight-intro canvas").count(), 0);
    await gone(p);
    await mapReady(p);
    await check("减少动态效果直接显示静态品牌", { marks: await mark(p) });
    await c.close();
  }
  {
    const { p, c } = await create();
    await p.route("**/geo/regions.geojson", (r) => r.abort());
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    await p.locator(".global-error").waitFor();
    await gone(p);
    assert.ok((await mark(p)).some(([n]) => n === "wf-intro-exit-error"));
    await check("初始化失败后可直接操作原有重试按钮");
    await c.close();
  }
  if (v2) {
    const { c, p } = await create();
    await p.route("**/startup/freight-intro-v2.js", (r) => r.abort());
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    await mapReady(p);
    await gone(p);
    await p.locator(play).click();
    await p.locator('[aria-label="暂停回放"]').waitFor();
    assert.equal(
      await p.evaluate(() => document.getElementById("root").inert),
      false,
    );
    await check("动效脚本请求失败后仍可播放");
    await c.close();
  }
  await visibilityCheck();
  for (const mode of ["slow", "early-skip", "timeout"]) {
    const { p, c } = await create();
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    await p.route("**/geo/regions.geojson", async (r) => {
      await gate;
      await r.continue().catch(() => {});
    });
    await p.goto(urls.after + "/workspace", { waitUntil: "commit" });
    if (mode === "early-skip") {
      await p.waitForSelector("#freight-intro canvas");
      await p.keyboard.press("Enter");
      assert.equal(await p.locator("#freight-intro canvas").count(), 0);
    } else
      await p.waitForFunction(
        () => performance.getEntriesByName("wf-intro-film-end").length > 0,
      );
    assert.equal(await p.locator("#freight-intro").count(), 1);
    if (mode !== "timeout") release();
    await gone(p);
    release();
    await mapReady(p);
    const marks = await mark(p);
    const reason =
      mode === "early-skip" ? "skip" : mode === "slow" ? "ready" : "timeout";
    assert.ok(marks.some(([n]) => n === "wf-intro-exit-" + reason));
    await check("回放延迟 " + mode, { marks });
    await c.close();
  }
}
try {
  if (process.argv.includes("--film")) {
    await capture();
  } else if (process.argv.includes("--visibility")) {
    await visibilityCheck();
  } else {
    if (!process.argv.includes("--checks")) {
      for (const kind of ["before", "after"]) await paired(kind, 0);
      for (let round = 1; round <= 5; round++)
        for (const kind of round % 2
          ? ["before", "after"]
          : ["after", "before"])
          await paired(kind, round);
    }
    if (!process.argv.includes("--timings")) {
      await capture();
      await behavior();
    }
  }
} finally {
  await save();
  await browser.close();
  await Promise.all(servers.map((s) => s.close()));
}
