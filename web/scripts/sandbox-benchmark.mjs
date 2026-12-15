import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const label = process.argv[2];
assert(["before", "after", "phase1-control", "phase2", "phase2-repeat"].includes(label));
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({ channel: "msedge" });
const compareMemory = label === "phase1-control" || label.startsWith("phase2");
const dir = compareMemory
  ? "../docs/3d-city-sandbox/evidence-phase2/"
  : "../docs/3d-city-sandbox/evidence/";
const results = {
  browser: browser.version(),
  viewport: [1440, 900],
  startup: [],
  cycles: [],
};
try {
  for (let i = 0; i < 3; i++) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const assets = [];
    await page.route(/^https?:/, (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1"
        ? r.continue()
        : r.abort(),
    );
    page.on("request", (r) => {
      if (/\.glb($|\?)/.test(r.url())) assets.push(r.url());
    });
    const start = performance.now();
    await page.goto(
      "http://127.0.0.1:" + server.httpServer.address().port + "/workspace",
      { waitUntil: "commit" },
    );
    const stats = page
      .getByTestId("vehicles")
      .first()
      .filter({ hasText: "2,000" })
      .waitFor({ timeout: 180000 })
      .then(() => performance.now() - start);
    const slider = page.getByLabel("回放游标", { exact: true });
    const initial = await slider.inputValue({ timeout: 120000 });
    await page.getByRole("button", { name: "播放回放", exact: true }).click();
    await page.waitForFunction(
      (t) =>
        document.querySelector("[aria-label=暂停回放]") &&
        document.querySelector("[aria-label=回放游标]")?.value !== t,
      initial,
      { timeout: 120000 },
    );
    results.startup.push({
      playableMs: performance.now() - start,
      statsMs: await stats,
      glbRequests: assets.length,
    });
    await page.close();
  }
  if (compareMemory) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const cdp = await page.context().newCDPSession(page);
    await page.route(/^https?:/, (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1"
        ? r.continue()
        : r.abort(),
    );
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype,
        counts = {};
      for (const kind of ["Texture", "Buffer", "Program"]) {
        const original = gl["create" + kind],
          del = gl["delete" + kind],
          live = new WeakSet();
        counts[kind] = 0;
        gl["create" + kind] = function (...args) {
          const obj = original.apply(this, args);
          if (obj) {
            live.add(obj);
            counts[kind]++;
          }
          return obj;
        };
        gl["delete" + kind] = function (obj) {
          if (obj && live.delete(obj)) counts[kind]--;
          return del.call(this, obj);
        };
      }
      window.benchmarkGl = counts;
    });
    const measure = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return {
        heapMiB: (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576,
        gl: await page.evaluate(() => ({ ...window.benchmarkGl })),
        workers: page.workers().length,
        canvases: await page.locator("canvas").count(),
      };
    };
    await page.goto(
      "http://127.0.0.1:" + server.httpServer.address().port + "/workspace",
      { waitUntil: "domcontentloaded" },
    );
    await page
      .getByTestId("vehicles")
      .first()
      .filter({ hasText: "2,000" })
      .waitFor({ timeout: 180000 });
    const toggle = page.getByRole("button", {
      name: "切换二维/三维",
      exact: true,
    });
    await toggle.click();
    await page.getByRole("button", { name: "黄鹤楼", exact: true }).click();
    await page.waitForTimeout(1300);
    results.nearTower = await measure();
    await toggle.click();
    await page.waitForTimeout(500);
    results.reference2D = await measure();
    for (let i = 0; i < 10; i++) {
      await toggle.click();
      await page.waitForTimeout(700);
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      await toggle.click();
      await page.waitForTimeout(500);
      results.cycles.push(await measure());
    }
    await page.close();
  }
} finally {
  await writeFile(dir + label + ".json", JSON.stringify(results, null, 2));
  await browser.close();
  await server.close();
}
