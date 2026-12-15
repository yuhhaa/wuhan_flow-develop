import { createServer } from "vite";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
const dir = "../docs/3d-city-sandbox/lod1-release/evidence/";
const server = await createServer({
  server: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
await server.listen();
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [],
    requests = new Set();
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname === "/isolated.html")
      return r.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><style>*{margin:0}#map{height:100vh}</style><div id="map"></div><script type="module" src="/scripts/lod1/isolated-entry.mjs"></script>',
      });
    if (u.pathname.endsWith(".pbf")) requests.add(u.pathname);
    return r.continue();
  });
  await page.addInitScript(() => (window.mapErrors = []));
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  page.on("requestfailed", (r) => console.error(r.url(), r.failure()));
  await page.goto(origin + "/isolated.html");
  await page
    .waitForFunction(
      () =>
        window.initialized &&
        window.m.getPaintProperty(
          window.buildingLayers[1],
          "fill-extrusion-opacity",
        ) > 0,
    )
    .catch(async (e) => {
      console.error(
        await page.evaluate(() => ({
          init: window.initialized,
          errors: window.mapErrors,
          failure: window.failure,
        })),
      );
      throw e;
    });
  const results = [];
  for (const [name, center, z] of [
    ["core", [114.296, 30.565], 13],
    ["dunkou", [114.16, 30.47], 14],
    ["yangluo", [114.564, 30.652], 14],
    ["zhifang", [114.319, 30.358], 13],
  ]) {
    await page.evaluate(
      async ({ center, z }) => {
        const m = window.m;
        const idle = new Promise((r) => m.once("idle", r));
        m.jumpTo({ center, zoom: z });
        await idle;
      },
      { center, z },
    );
    const n = await page.evaluate(
      () =>
        new Set(
          window.m
            .queryRenderedFeatures({ layers: window.buildingLayers })
            .map((f) => f.properties.uid),
        ).size,
    );
    assert.ok(n > 0, name);
    results.push({ name, visible: n });
    await page.screenshot({ path: dir + "isolated-" + name + ".png" });
  }
  await page.evaluate(() => {
    window.filters.minHeight = 1000;
    window.layer.sync();
  });
  await page.waitForFunction(
    () =>
      window.m.queryRenderedFeatures({ layers: window.buildingLayers })
        .length === 0,
  );
  await page.evaluate(() => window.layer.remove());
  assert.equal(
    await page.evaluate(() =>
      Boolean(window.m.getSource(window.buildingSource)),
    ),
    false,
  );
  const mapErrors = await page.evaluate(() => window.mapErrors);
  assert.deepEqual(errors, []);
  assert.deepEqual(mapErrors, []);
  // Replay a duplicate basemap layer from the same real Wuhan polygons. This
  // exercises the mask without relying on a remote provider's current tiles.
  await page.evaluate(() => {
    const m = window.m;
    window.filters.minHeight = 0;
    m.addSource("base-replay", {
      type: "vector",
      url: new URL("/geo/lod1/20261201-r2/tiles.json", location.href).href,
    });
    m.addLayer({
      id: "base-buildings",
      type: "fill-extrusion",
      source: "base-replay",
      "source-layer": "buildings",
      paint: {
        "fill-extrusion-height": ["get", "h"],
        "fill-extrusion-color": "#778899",
      },
    });
    m.jumpTo({ center: [114.32, 30.36], zoom: 14 });
    window.start();
  });
  await page.waitForFunction(
    () =>
      window.m.getPaintProperty(
        window.buildingLayers[1],
        "fill-extrusion-opacity",
      ) > 0 &&
      window.m.queryRenderedFeatures({ layers: window.buildingLayers }).length >
        0 &&
      window.m.isSourceLoaded("base-replay") &&
      !window.m.queryRenderedFeatures({ layers: ["base-buildings"] }).length,
  );
  await page.evaluate(() => window.layer.remove());
  await page.waitForFunction(
    () =>
      window.m.queryRenderedFeatures({ layers: ["base-buildings"] }).length > 0,
  );
  await page.route("**/*.pbf", (r) =>
    r.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.evaluate(() => window.start());
  await page.waitForFunction(() => window.failure);
  await page.waitForFunction(
    () =>
      window.m.queryRenderedFeatures({ layers: ["base-buildings"] }).length > 0,
  );
  await page.unroute("**/*.pbf");
  await page.evaluate(() => {
    window.layer.remove();
    window.failure = "";
  });
  await page.route("**/tiles.json", (r) =>
    r.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.evaluate(() => window.start());
  await page.waitForFunction(() => window.failure);
  assert.equal(
    await page.evaluate(() =>
      window.m.getLayoutProperty(window.buildingLayers[1], "visibility"),
    ),
    "none",
  );
  await writeFile(
    dir + "isolated.json",
    JSON.stringify(
      {
        results,
        requests: requests.size,
        errors,
        mapErrors,
        duplicateBasemapMasked: true,
        restoredAfterRemoval: true,
        individualTile503Fallback: true,
        failedSourceFallback: true,
        browser: browser.version(),
      },
      null,
      2,
    ),
  );
  console.log(results);
} finally {
  await browser.close();
  await server.close();
}
