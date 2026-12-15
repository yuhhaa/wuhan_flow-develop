import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const server = process.env.D4_URL ? null : await preview({ preview: { host: "127.0.0.1", port: 0 } });
const site = process.env.D4_URL || "http://127.0.0.1:" + server.httpServer.address().port;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  // Local resources only; this measures the synthetic workspace in offline basemap mode.
  await page.route(/^https?:\/\//, (r) =>
    new URL(r.request().url()).hostname === "127.0.0.1"
      ? r.continue()
      : r.abort(),
  );
  const cdp = await page.context().newCDPSession(page);
  const results = {
    browser: browser.version(),
    site,
    startup: [],
    samples: [],
    switches: [],
  };
  const workers=[], requests=[];
  page.on("worker",w=>workers.push(new URL(w.url()).pathname));
  page.on("request",r=>requests.push(new URL(r.url()).pathname));
  const sample = async () => ({
    heapMiB: (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576,
    workers: page.workers().length,
    canvases: await page.locator("canvas").count(),
    clock: await page
      .getByTestId("replay-time")
      .textContent({ timeout: 500 })
      .catch(() => null),
  });
  const startupOnly = process.argv.includes("--startup-only");
  const returnOnly = process.argv.includes("--returns");
  const save = () =>
    writeFile(
      (process.env.D4_OUTPUT || "../docs/optimization/round4") + "/" +
        (returnOnly ? "map-returns" : startupOnly ? "map-startup" : "map-performance") +
        ".json",
      JSON.stringify(results, null, 2),
    );
  const url = site + "/workspace";
  for (const kind of ["cold", "repeat"]) {
    const firstRequest=requests.length;
    const start = performance.now();
    await page.goto(url, { waitUntil: "commit" });
    const statsReady = page
      .getByTestId("vehicles")
      .first()
      .filter({ hasText: "2,000" })
      .waitFor({ timeout: 180000 })
      .then(() => performance.now() - start);
    await page
      .getByRole("button", { name: "播放回放", exact: true })
      .waitFor({ timeout: 180000 });
    const initial = await page
      .getByLabel("回放游标", { exact: true })
      .inputValue();
    const interactiveMs = performance.now() - start;
    const beforePlay=requests.slice(firstRequest);
    const clickAt = performance.now();
    await page.getByRole("button", { name: "播放回放", exact: true }).click();
    await page.waitForFunction(
      (t) =>
        document.querySelector("[aria-label=暂停回放]") &&
        document.querySelector("[aria-label=回放游标]")?.value !== t,
      initial,
      { timeout: 180000 },
    );
    const playableMs = performance.now() - start;
    results.startup.push({
      kind,
      early3d:beforePlay.filter(path=>/\.(glb|gltf)$|\/geo\/(terrain-d3|lod1\/|city-v1\/)/.test(path)),
      playableMs, interactiveMs, clickToClockMs: performance.now()-clickAt,
      statsObservedMs: await statsReady,
    });
    await save();
  }
  if (!startupOnly) {
    await page.getByLabel("回放游标", { exact: true }).fill("32400");
    if (
      await page.getByRole("button", { name: "播放回放", exact: true }).count()
    )
      await page.getByRole("button", { name: "播放回放", exact: true }).click();
    const start = performance.now();
    for (let i = 0; !returnOnly && i <= 10; i++) {
      if (i)
        await page.waitForTimeout(
          Math.max(0, start + i * 60000 - performance.now()),
        );
      results.samples.push({
        elapsedMs: performance.now() - start,
        ...(await sample()),
      });
      await save();
    }
    if (!returnOnly) assert.notEqual(results.samples[0].clock, results.samples.at(-1).clock);
    for (let i = 0; i < 3; i++) {
      await page
        .getByRole("link", { name: "数据配置", exact: true })
        .first()
        .click();
      await page.getByRole("heading", {name:"数据接入与配置",exact:true}).waitFor();
      await cdp.send("HeapProfiler.collectGarbage");
      results.switches.push({ page: "datasets", ...(await sample()) });
      const returnStart = performance.now();
      const priorWorkers=workers.length, priorRequests=requests.length;
      await page
        .getByRole("link", { name: "地图工作台", exact: true })
        .first()
        .click();
      await page
        .getByRole("button", { name: "播放回放", exact: true })
        .waitFor({ timeout: 180000 });
      await page
        .getByTestId("vehicles")
        .first()
        .filter({ hasText: "2,000" })
        .waitFor({ timeout: 180000 });
      const returnMs = performance.now()-returnStart;
      await cdp.send("HeapProfiler.collectGarbage");
      results.switches.push({ page: "workspace", returnMs, createdWorkers:workers.slice(priorWorkers), indexRequests:requests.slice(priorRequests).filter(path=>path.endsWith("-index.json.gz")), ...(await sample()) });
      await save();
    }
    console.log(
      returnOnly ? "PASS: 2000 synthetic vehicles, startup and three route cycles" : "PASS: 2000 synthetic vehicles, cold/repeat startup, ten minutes and three route cycles",
    );
  }
} finally {
  await browser.close();
  await server?.close();
}
