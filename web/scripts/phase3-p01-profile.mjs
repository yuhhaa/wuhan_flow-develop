// Production-stage probe. Only public synthetic inputs. CPU/GPU/OS counters have distinct units.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { serve } from "./phase3-p0-server.mjs";
import {locateSite} from "./hanyang-probe.mjs";

const [label = "trial", ...variants] = process.argv.slice(2);
const out = "../docs/3d-city-sandbox/"+(label==="hanyang"?"evidence-p1":"evidence-p01")+"/";
assert.equal(
  new Set(variants).size,
  variants.length,
  "Use separate trial labels for repeats",
);
assert.ok(
  /^[\w-]+$/.test(label) &&
    variants.length &&
    variants.every((x) => ["A", "P0", "C"].includes(x)),
);
function probe() {
  const events = (globalThis.__memEvents = []);
  const mark = (phase, bytes = 0) =>
    events.push({
      epoch: performance.timeOrigin + performance.now(),
      phase,
      bytes,
      jsEstimate: performance.memory?.usedJSHeapSize,
    });
  const ab = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const b = await ab.call(this);
    if (b.byteLength > 1e6) mark("response-buffer", b.byteLength);
    return b;
  };
  const td = TextDecoder.prototype.decode;
  TextDecoder.prototype.decode = function (input, ...args) {
    if (input?.byteLength > 1e6) mark("utf8-start", input.byteLength);
    const s = td.call(this, input, ...args);
    if (s.length > 1e6) mark("utf8-end", s.length);
    return s;
  };
  const parse = JSON.parse;
  JSON.parse = function (s, ...args) {
    if (s.length > 1e6) mark("json-start", s.length);
    const o = parse.call(this, s, ...args);
    if (s.length > 1e6) mark("json-end", s.length);
    return o;
  };
  if (typeof document === "undefined") {
    const post = self.postMessage;
    self.postMessage = function (value, ...args) {
      if (value?.id)
        mark(
          value.value?.coverage && !value.value?.stats
            ? "open-response"
            : "query-response",
        );
      return post.call(this, value, ...args);
    };
  } else {
    const counts = (globalThis.__glCounts = {});
    for (const kind of [
      "Buffer",
      "Texture",
      "Program",
      "VertexArray",
      "Framebuffer",
    ]) {
      const known = new WeakSet(),
        count = (counts[kind] = { create: 0, del: 0 });
      const gl = WebGL2RenderingContext.prototype,
        make = gl["create" + kind],
        del = gl["delete" + kind];
      gl["create" + kind] = function (...args) {
        const obj = make.apply(this, args);
        if (obj) {
          known.add(obj);
          count.create++;
        }
        return obj;
      };
      gl["delete" + kind] = function (obj) {
        if (obj && known.delete(obj)) count.del++;
        return del.call(this, obj);
      };
    }
  }
}
const monitorScript = `
[Console]::WriteLine('ready')
while (($line=[Console]::ReadLine()) -ne $null) {
 $ids=$line.Split(',')|ForEach-Object {[int]$_}
 $rows=Get-Process -Id $ids -ErrorAction SilentlyContinue
 [Console]::WriteLine((@($rows|ForEach-Object {@($_.Id,$_.PrivateMemorySize64,$_.WorkingSet64) -join ','}) -join '|'))
}`;
async function run(variant) {
  const indexRoot =
    variant === "P0"
      ? "../private/phase3-p01-before/web/dist"
      : label.startsWith("intl-") && variant === "C"
        ? "../private/phase3-p01-before/pre-intl-dist"
        : undefined;
  const server = serve(label==="hanyang" && variant==="A" ? "p1-before" : variant, {
    indexRoot,
    workerProbe: "(" + probe.toString() + ")();",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let browser,
    ps,
    active = true,
    poll;
  try {
    browser = await chromium.launch({
      channel: "msedge",
      args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const root = "http://127.0.0.1:" + server.address().port;
    await page
      .context()
      .route(/^https?:/, (r) =>
        new URL(r.request().url()).origin === root ? r.continue() : r.abort(),
      );
    await page.addInitScript(probe);
    if (label.startsWith("intl-"))
      await page.addInitScript((share) => {
        const counts = (globalThis.__intlCount = {
          requests: 0,
          constructed: 0,
        });
        let lastZone, formatter;
        Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
          construct(target, args) {
            const [locale, opts] = args;
            if (
              locale !== "zh-CN" ||
              !opts ||
              Object.keys(opts).length !== 5 ||
              opts.hour !== "2-digit" ||
              opts.minute !== "2-digit" ||
              opts.second !== "2-digit" ||
              opts.hour12 !== false
            )
              return Reflect.construct(target, args);
            counts.requests++;
            if (share && lastZone === opts.timeZone && formatter)
              return formatter;
            counts.constructed++;
            lastZone = opts.timeZone;
            formatter = Reflect.construct(target, args);
            return formatter;
          },
        });
      }, label === "intl-share");
    const main = await page.context().newCDPSession(page),
      cdp = await browser.newBrowserCDPSession();
    let id = 0;
    const waiters = new Map();
    cdp.on("Target.receivedMessageFromTarget", ({ message }) => {
      const m = JSON.parse(message);
      if (waiters.has(m.id)) {
        waiters.get(m.id)(m);
        waiters.delete(m.id);
      }
    });
    async function workerHeaps() {
      const { targetInfos } = await cdp.send("Target.getTargets"),
        heaps = [];
      for (const target of targetInfos.filter((t) => t.type === "worker")) {
        const { sessionId } = await cdp.send("Target.attachToTarget", {
          targetId: target.targetId,
          flatten: false,
        });
        try {
          const requestId = ++id;
          const response = new Promise((resolve) =>
            waiters.set(requestId, resolve),
          );
          await cdp.send("Target.sendMessageToTarget", {
            sessionId,
            message: JSON.stringify({
              id: requestId,
              method: "Runtime.getHeapUsage",
            }),
          });
          const msg = await response;
          assert.ok(msg.result);
          heaps.push({ target: target.url.split("/").pop(), ...msg.result });
        } finally {
          await cdp.send("Target.detachFromTarget", { sessionId });
        }
      }
      return heaps;
    }
    ps = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(monitorScript, "utf16le").toString("base64"),
      ],
      { windowsHide: true },
    );
    const lines = createInterface({ input: ps.stdout })[Symbol.asyncIterator]();
    assert.equal((await lines.next()).value, "ready");
    const start = Date.now(),
      samples = [],
      stages = [],
      windows = [],
      workerLogs = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let phase = "cold";
    poll = (async () => {
      while (active) {
        const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
        const types = new Map(
          processInfo.map((p) => [p.id, p.type.toLowerCase()]),
        );
        ps.stdin.write([...types.keys()].join(",") + "\n");
        const rows = (await lines.next()).value
          .split("|")
          .map((r) => r.split(",").map(Number));
        const total = (type, ix) =>
          rows.reduce(
            (s, r) => s + (!type || types.get(r[0]) === type ? r[ix] : 0),
            0,
          );
        samples.push({
          t: Date.now() - start,
          phase,
          renderer: total("renderer", 1),
          rendererWS: total("renderer", 2),
          gpuProcess: total("gpu", 1),
          family: total(null, 1),
        });
        await sleep(160);
      }
    })();
    const checkpoint = async (name) => {
      const t = Date.now() - start;
      stages.push({
        name,
        t,
        main: await main.send("Runtime.getHeapUsage"),
        workers: await workerHeaps(),
        gl: await page.evaluate(() => globalThis.__glCounts),
        intl: await page.evaluate(() => globalThis.__intlCount),
        os: samples.at(-1),
      });
    };
    const flush = async () => {
      for (const w of page
        .workers()
        .filter((w) => w.url().includes("activity.worker"))) {
        const marks = await w.evaluate(
          () => globalThis.__memEvents?.splice(0) || [],
        );
        workerLogs.push(...marks);
      }
    };
    await page.goto(root + "/workspace", { waitUntil: "commit" });
    const playable = page.getByLabel("播放回放", { exact: true }),
      stats = page.getByTestId("vehicles").filter({ hasText: "2,000" }).first();
    await playable.waitFor();
    const firstHourMs = Date.now() - start;
    phase = "index";
    await playable.click();
    await stats.waitFor({ timeout: 90000 });
    const statsMs = Date.now() - start;
    await checkpoint("first-statistics");
    await flush();
    phase = "play";
    if (label === "continuous") {
      await page.getByLabel("播放倍速", {exact:true}).selectOption("60");
      const cursor = page.getByLabel("回放游标", {exact:true});
      const initial = Number(await cursor.inputValue());
      for (let i = 1; i <= 5; i++) {
        await sleep(15000);
        await checkpoint("playing-" + i);
        stages.at(-1).cursor = Number(await cursor.inputValue());
      }
      assert.ok(stages.at(-1).cursor - initial > 3600, "playback crossed an hour boundary");
    } else {
      await sleep(4000);
    }
    await page.getByLabel("暂停回放", { exact: true }).click();
    await checkpoint("continuous-play");
    for (let i = 0; i < 8; i++) {
      phase = "date-" + (i + 1);
      const date = "2026-10-" + (i % 2 ? 18 : 19);
      const t = Date.now();
      await page.getByLabel("回放日期").fill(date);
      await page.waitForFunction(
        (d) =>
          document.querySelector(".replay-time small")?.textContent.includes(d),
        date,
      );
      await stats.waitFor({ timeout: 90000 });
      await sleep(800);
      await flush();
      windows.push({ date, ms: Date.now() - t, living: page.workers().length });
      await checkpoint(phase);
    }
    for (let i = 1; i <= 2; i++) {
      phase = "3d-" + i;
      await page.getByLabel("切换二维/三维", { exact: true }).click();
      if(label==="hanyang"){
        await page.evaluate(locateSite,[]);
        await page.evaluate(()=>window.siteMap.jumpTo({pitch:55}));
      }else await page.getByRole("button", { name: "沿江街区", exact: true }).click();
      await page.waitForFunction(() =>
        performance
          .getEntriesByType("resource")
          .some((e) => e.name.includes("tower.glb")),
      );
      await sleep(1700);
      await checkpoint(phase);
      if (i === 1)
        await page.screenshot({
          path: out + label + "-" + variant + "-3d.png",
        });
      phase = "2d-" + i;
      await page.getByLabel("切换二维/三维", { exact: true }).click();
      await sleep(600);
      await checkpoint(phase);
    }
    phase = "leave";
    await page.getByRole("link", { name: "对比分析", exact: true }).click();
    await page
      .getByRole("heading", { name: "对比分析", exact: true })
      .waitFor();
    await sleep(500);
    await checkpoint(phase);
    phase = "return";
    await page.getByRole("link", { name: "地图工作台", exact: true }).click();
    await playable.waitFor();
    await stats.waitFor();
    await sleep(600);
    await checkpoint(phase);
    phase = "gc";
    for (let i = 0; i < 2; i++) {
      await Promise.all([
        page.evaluate(() => globalThis.gc()),
        ...page.workers().map((w) => w.evaluate(() => globalThis.gc())),
      ]);
      await sleep(700);
    }
    await checkpoint("post-gc");
    await page.screenshot({ path: out + label + "-" + variant + "-2d.png" });
    await flush();
    const pageLogs = await page.evaluate(() => globalThis.__memEvents);
    const data = {
      variant,
      label,
      browser: browser.version(),
      start,
      firstHourMs,
      statsMs,
      windows,
      stages,
      samples,
      pageLogs,
      workerLogs,
      errors,
    };
    assert.deepEqual(errors, []);
    await writeFile(
      out + label + "-" + variant + ".json",
      JSON.stringify(data, null, 2),
    );
    console.log(
      variant,
      firstHourMs,
      statsMs,
      Math.round(Math.max(...samples.map((s) => s.renderer)) / 2 ** 20),
      "MiB",
    );
  } finally {
    active = false;
    await poll?.catch(() => {});
    ps?.stdin.end();
    await browser?.close();
    server.close();
  }
}
for (const v of variants) await run(v);
