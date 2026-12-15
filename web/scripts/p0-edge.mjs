import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const label = process.argv[2] || "after";
const original = new URL(
  "../../docs/optimization/p0-continuity/original/",
  import.meta.url,
);
const names = new Set([
  "competition/RouteMap.tsx",
  "competition/WorkspaceRoute.tsx",
  "competition/PlannerPage.tsx",
  "competition/planner.ts",
  "simulation/policy.ts",
  "simulation/prebuiltReplay.ts",
  "map/TrafficMap.tsx",
  "traffic/zoomTraffic.ts",
]);
const restore = {
  name: "p0-readonly-baseline",
  enforce: "pre",
  load(id) {
    const name = id.split("/web/src/")[1]?.split("?")[0];
    if (names.has(name)) return readFile(new URL(name, original), "utf8");
  },
};
const server =
  label === "before" && !process.env.P0_URL
    ? await createServer({
        plugins: [restore],
        server: {
          host: "127.0.0.1",
          port: 5336,
          strictPort: true,
          hmr: false,
          watch: null,
        },
      })
    : null;
await server?.listen();
const site =
  process.env.P0_URL || "http://127.0.0.1:" + (server ? "5336" : "5323");
const out = "../docs/optimization/p0-continuity/evidence/" + label + "-";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:/, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== site) return route.abort();
    if (url.pathname.endsWith("/policy-09.json.gz"))
      await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.goto(site + "/routing");
  await page.locator('.route-reading[data-scenario="1"]').waitFor();
  await page.locator("#freight-intro").waitFor({ state: "detached" });
  await page.locator(".route-viewport").scrollIntoViewIfNeeded();
  await page.waitForTimeout(750);
  await page.screenshot({ path: out + "route.png" });
  await page.getByText("实验技术信息与溯源", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出本次实验 JSON" }).click();
  await (await download).saveAs(out + "route.json");
  await page.goto(site + "/workspace");
  await page
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor();
  const seek = (t) =>
    page.evaluate(
      (t) => document.querySelector(".maplibregl-map").__wuhanClock.seek(t),
      t,
    );
  await seek(32399);
  await page.waitForFunction(
    () =>
      document.querySelector(".maplibregl-map")?.__wuhanWindow?.getState()
        .start === 28800 &&
      document.querySelector(".maplibregl-map").__wuhanWindow.getState()
        .status === "ready",
  );
  const state = () =>
    page.evaluate(() => {
      const m = document.querySelector(".maplibregl-map"),
        w = m.__wuhanWindow.getState();
      const heads = m.__wuhanOverlay._props.layers.find(
        (l) => l.id === "traffic-heads",
      );
      return {
        time: m.__wuhanClock.time,
        status: w.status,
        schedule: !!w.schedule,
        heads: heads.props.data.map((h) => [h.id, h.position]),
      };
    });
  const previous = await state();
  const cdp = await page.context().newCDPSession(page),
    frames = [];
  cdp.on("Page.screencastFrame", (event) => {
    frames.push({ t: event.metadata.timestamp * 1000, data: event.data });
    void cdp
      .send("Page.screencastFrameAck", { sessionId: event.sessionId })
      .catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 76,
    maxWidth: 960,
    maxHeight: 600,
  });
  await seek(32400);
  await page.waitForTimeout(350);
  const loading = await state();
  await page.screenshot({ path: out + "boundary.png" });
  await page.waitForFunction(
    () =>
      document.querySelector(".maplibregl-map").__wuhanWindow.getState()
        .status === "ready",
  );
  const published = await state();
  await page.getByRole("button", { name: "播放回放", exact: true }).click();
  await page.waitForTimeout(1700);
  await page.getByRole("button", { name: "暂停回放", exact: true }).click();
  const ready = await state();
  await cdp.send("Page.stopScreencast");
  await writeFile(
    out + "boundary.json",
    JSON.stringify({
      browser: browser.version(),
      previous,
      loading,
      published,
      ready,
      errors,
    }),
  );
  const encoding = await browser.newPage();
  const movie = await encoding.evaluate(async (frames) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(24);
    const rec = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8",
    });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((resolve) => {
      rec.onstop = () => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(new Blob(chunks));
      };
    });
    const images = await Promise.all(
      frames.map(async (frame) => {
        const img = new Image();
        img.src = "data:image/jpeg;base64," + frame.data;
        await img.decode();
        return img;
      }),
    );
    rec.start();
    const start = performance.now();
    for (let i = 0; i < frames.length; i++) {
      await new Promise((r) =>
        setTimeout(
          r,
          Math.max(0, frames[i].t - frames[0].t - (performance.now() - start)),
        ),
      );
      ctx.drawImage(images[i], 0, 0, 960, 600);
    }
    rec.stop();
    return done;
  }, frames);
  await writeFile(out + "boundary.webm", Buffer.from(movie, "base64"));
  assert.deepEqual(errors, []);
  console.log(
    label,
    previous.heads.length,
    loading.status,
    loading.heads.length,
    ready.heads.length,
  );
} finally {
  await browser.close();
  await server?.close();
}
