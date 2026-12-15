import { chromium } from "@playwright/test";
import fs from "node:fs";
import assert from "node:assert/strict";
const output = "../docs/screenshots/overview-motion-date-region";
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(180000);
await page.routeWebSocket("**", (ws) => ws.close());
const records = [];
const ready = async () => {
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas")?.__wuhanApp?.getState().snapshot
        ?.odSchedule?.daily,
    { timeout: 180000 },
  );
  await page
    .getByText("正在载入武汉地理图层…", { exact: true })
    .waitFor({ state: "hidden", timeout: 120000 });
};
const record = async (label) => {
  const data = await page.evaluate(() => {
    const app = window.__dateCheckApp.getState(),
      map = document.querySelector(".map-canvas")?.__wuhanMap;
    return {
      date: app.active?.dailyPair?.input.date,
      manifest: app.manifest,
      dataset: app.active?.id,
      query: app.snapshot?.query_id,
      filter: app.filter,
      focusVersion: app.focusVersion,
      clock: {
        start: window.__dateCheckClock.start,
        end: window.__dateCheckClock.end,
        time: window.__dateCheckClock.time,
      },
      camera: map
        ? {
            center: map.getCenter().toArray(),
            zoom: map.getZoom(),
            bearing: map.getBearing(),
            pitch: map.getPitch(),
          }
        : null,
      card: document.querySelector(".carbon-card")?.textContent,
      environment: document.querySelector(".environment-results")?.textContent,
      body:
        location.pathname === "/scenarios"
          ? document.body.innerText.slice(-1300)
          : undefined,
    };
  });
  records.push({ label, ...data });
  console.log(JSON.stringify(records.at(-1)));
  return data;
};
const assertCamera = (a, b) => {
  for (const key of ["zoom", "bearing", "pitch"])
    assert.ok(Math.abs(a[key] - b[key]) < 1e-6, `${key} retained`);
  for (let i = 0; i < 2; i++)
    assert.ok(
      Math.abs(a.center[i] - b.center[i]) < 1e-6,
      "camera center retained",
    );
};
try {
  await page.goto("http://127.0.0.1:5192/workspace");
  await ready();
  await page.evaluate(() => {
    const canvas = document.querySelector(".map-canvas");
    window.__dateCheckApp = canvas.__wuhanApp;
    window.__dateCheckClock = canvas.__wuhanClock;
    window.__dateCheckApp.getState().setFilter({ regions: ["LT-01"] });
  });
  await page.waitForFunction(
    () => window.__dateCheckApp.getState().status !== "loading",
  );
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await page.getByRole("button", { name: "运行计算", exact: true }).click();
  await page.locator(".environment-results").waitFor();
  const original = await record("environment-calculated-18");
  assert.equal(original.date, "2026-10-18");
  await page.getByRole("link", { name: "地图工作台", exact: true }).click();
  await ready();
  await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.jumpTo({
        center: [114.298, 30.6],
        zoom: 13.6,
        bearing: 24,
        pitch: 46,
      }),
  );
  const before = await record("before-date-change-camera");
  await page.getByLabel("回放日期", { exact: true }).fill("2026-10-24");
  await page.waitForFunction(
    () => {
      const app = window.__dateCheckApp.getState(),
        replay = document
          .querySelector('[aria-label="回放日期"]')
          .__wuhanReplayDate.getState();
      return (
        app.active?.dailyPair?.input.date === "2026-10-24" &&
        replay.status === "idle"
      );
    },
    { timeout: 180000 },
  );
  const changed = await record("changed-date-card-24");
  assert.equal(
    changed.manifest.time_origin_ms,
    Date.parse("2026-10-24T00:00:00+08:00"),
  );
  assert.equal(changed.filter.end, 86400);
  assert.equal(changed.clock.end, 86400);
  assert.deepEqual(changed.filter, before.filter);
  assertCamera(changed.camera, before.camera);
  assert.match(changed.card, /2026\/10\/24 00:00–24:00/);
  await page.screenshot({ path: output + "/date-new-card-24.png" });
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await page.getByText("输入已变化，请重新计算", { exact: true }).waitFor();
  assert.equal(await page.locator(".environment-results").count(), 0);
  await record("old-environment-result-invalid-for-24");
  await page.screenshot({
    path: output + "/date-old-environment-result-invalid.png",
  });
  await page.getByRole("link", { name: "地图工作台", exact: true }).click();
  await ready();
  const returned = await record("same-session-camera-return");
  assertCamera(returned.camera, changed.camera);
  await page.screenshot({ path: output + "/date-camera-return-card-24.png" });
  fs.writeFileSync(
    output + "/date-environment-camera.json",
    JSON.stringify({ browser: browser.version(), records }, null, 2),
  );
} finally {
  fs.writeFileSync(
    output + "/date-environment-camera.partial.json",
    JSON.stringify(records, null, 2),
  );
  await browser.close();
}
