import fs from "node:fs/promises";
import os from "node:os";
import { chromium } from "@playwright/test";
const mode = process.argv[2],
  url = process.env.CHECK_URL ?? "http://127.0.0.1:5293";
if (!["startup", "soak"].includes(mode)) throw Error("Use startup or soak");
const dir = "../docs/algorithm-audit/evidence";
const browser = await chromium.launch({
  channel: "msedge",
  args: ["--enable-precise-memory-info"],
});
const report = {
  mode,
  url,
  started: new Date().toISOString(),
  cpu: os.cpus()[0]?.model,
  memoryGiB: os.totalmem() / 2 ** 30,
  browser: browser.version(),
  rows: [],
  errors: [],
};
const suffix = ["after", "final"].includes(process.argv[3])
  ? "-" + process.argv[3]
  : "";
const save = () =>
  fs.writeFile(
    dir + "/" + mode + suffix + ".json",
    JSON.stringify(report, null, 2),
  );
try {
  for (const [width, height] of mode === "soak"
    ? [[1440, 900]]
    : [
        [1920, 1080],
        [1440, 900],
        [1366, 768],
      ]) {
    for (let run = 1; run <= (mode === "soak" ? 1 : 3); run++) {
      const ctx = await browser.newContext({ viewport: { width, height } });
      const p = await ctx.newPage();
      p.on("pageerror", (e) => report.errors.push(e.message));
      for (const cache of mode === "soak" ? ["cold"] : ["cold", "warm"]) {
        const start = performance.now();
        await p.goto(url + "/workspace", { waitUntil: "commit" });
        await p.locator(".topbar").waitFor();
        const shellMs = performance.now() - start;
        await p.getByLabel("回放游标", { exact: true }).waitFor();
        const windowMs = performance.now() - start;
        await p
          .getByTestId("vehicles")
          .first()
          .filter({ hasText: "2,000" })
          .waitFor({ state: "attached", timeout: 120000 });
        const statsMs = performance.now() - start;
        await p.getByLabel("回放游标", { exact: true }).fill("32400");
        await p.getByRole("button", { name: "播放回放", exact: true }).click();
        await p.waitForFunction(() => {
          const t = document.querySelector('[data-testid="replay-time"]');
          return t && t.textContent !== "09:00:00";
        });
        report.rows.push({
          width,
          height,
          run,
          cache,
          shellMs,
          windowMs,
          statsMs,
          playingMs: performance.now() - start,
          external: await p.evaluate(() =>
            performance
              .getEntriesByType("resource")
              .filter((e) => e.name.startsWith("https:"))
              .map((e) => ({
                host: new URL(e.name).hostname,
                durationMs: e.duration,
              })),
          ),
        });
        if (mode === "soak") {
          report.samples = [];
          const begin = performance.now();
          for (let i = 0; i <= 60; i++) {
            if (i)
              await p.waitForTimeout(
                Math.max(0, begin + i * 10000 - performance.now()),
              );
            report.samples.push({
              elapsedS: (performance.now() - begin) / 1000,
              workers: p.workers().length,
              ...(await p.evaluate(() => ({
                heap: performance.memory.usedJSHeapSize,
                canvases: document.querySelectorAll("canvas").length,
                maps: document.querySelectorAll(".map-canvas").length,
                time: document.querySelector('[data-testid="replay-time"]')
                  .textContent,
                playing: !!document.querySelector('[aria-label="暂停回放"]'),
              }))),
            });
            await save();
          }
        }
        await save();
      }
      await ctx.close();
    }
  }
  if (report.errors.length) throw Error("Browser errors");
} finally {
  await save();
  await browser.close();
}
