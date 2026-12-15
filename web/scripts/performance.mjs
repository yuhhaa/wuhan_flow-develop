import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
const reports = [];
for (const mode of ["hardware", "software"]) {
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args:
      mode === "software"
        ? [
            "--enable-webgl",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
          ]
        : ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.goto("http://127.0.0.1:5173/workspace?dataset=demo_wuhan_v1");
    await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "播放回放", exact: true }).click();
    await page.waitForTimeout(700);
    const result = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const gl = document
            .querySelector(".maplibregl-canvas")
            .getContext("webgl2");
          const extension = gl.getExtension("WEBGL_debug_renderer_info");
          const renderer = extension
            ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER);
          const start = performance.now(),
            intervals = [];
          let last = start;
          function frame(now) {
            intervals.push(now - last);
            last = now;
            if (now - start > 5000)
              resolve({
                renderer,
                rafFps: (intervals.length * 1000) / (now - start),
                frames: intervals.length,
                elapsedMs: now - start,
              });
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        }),
    );
    reports.push({ mode, ...result });
  } catch (e) {
    reports.push({ mode, error: e.message.slice(0, 300) });
  } finally {
    await browser.close();
  }
}
fs.writeFileSync(
  new URL("../../docs/performance.json", import.meta.url),
  JSON.stringify(reports, null, 2),
);
console.log(reports);
