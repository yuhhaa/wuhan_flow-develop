import { chromium } from "@playwright/test";
import fs from "node:fs";
import assert from "node:assert/strict";
const output = "../docs/screenshots/overview-motion-date-region";
fs.mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(180000);
await page.routeWebSocket("**", (ws) => ws.close());
const records = [];
const record = async (label) => {
  const state = await page.evaluate(() => {
    const canvas = document.querySelector(".map-canvas"),
      input = document.querySelector('[aria-label="回放日期"]');
    const app = canvas.__wuhanApp.getState(),
      replay = input.__wuhanReplayDate.getState(),
      map = canvas.__wuhanMap,
      clock = canvas.__wuhanClock;
    return {
      input: document.querySelector('[aria-label="回放日期"]')?.value,
      disabled: document.querySelector('[aria-label="回放日期"]')?.disabled,
      ...replay,
      activeDate: app.active?.dailyPair?.input.date,
      manifestDate: new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Shanghai",
      }).format(app.manifest.time_origin_ms),
      origin: app.manifest.time_origin_ms,
      query: app.snapshot?.query_id,
      datasetVersion: app.manifest.data_version,
      filter: app.filter,
      focusVersion: app.focusVersion,
      clock: {
        time: clock.time,
        playing: clock.playing,
        start: clock.start,
        end: clock.end,
      },
      camera: map
        ? {
            center: map.getCenter(),
            zoom: map.getZoom(),
            pitch: map.getPitch(),
            bearing: map.getBearing(),
          }
        : null,
      timeline: document.querySelector(".replay-time small")?.textContent,
    };
  });
  records.push({ label, ...state });
  console.log(JSON.stringify(records.at(-1)));
  return records.at(-1);
};
const waitDate = async (date) => {
  await page.waitForFunction(
    (date) => {
      const canvas = document.querySelector(".map-canvas"),
        input = document.querySelector('[aria-label="回放日期"]');
      return (
        input?.__wuhanReplayDate?.getState().status === "idle" &&
        canvas?.__wuhanApp?.getState().active?.dailyPair?.input.date === date
      );
    },
    date,
    { timeout: 180000 },
  );
};
try {
  await page.goto("http://127.0.0.1:5192/workspace");
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas")?.__wuhanApp?.getState().snapshot
        ?.odSchedule?.daily,
    { timeout: 180000 },
  );
  await page.waitForTimeout(1500);
  await record("initial");
  for (const [date, delta] of [
    ["2026-10-19", 1],
    ["2026-10-24", 5],
    ["2026-10-18", -6],
    ["2026-10-19", 1],
    ["2026-10-18", -1],
  ]) {
    const field = page.getByLabel("回放日期", { exact: true }),
      bounds = await field.boundingBox();
    await field.click({
      position: { x: bounds.width - 15, y: bounds.height / 2 },
    });
    await page.waitForTimeout(150);
    for (let i = 0; i < Math.abs(delta); i++)
      await page.keyboard.press(delta > 0 ? "ArrowRight" : "ArrowLeft");
    await page.keyboard.press("Enter");
    const pending = await record("calendar-picked-" + date);
    assert.equal(
      pending.input,
      date,
      "native calendar accepted new date immediately",
    );
    assert.equal(pending.disabled, false);
    await waitDate(date);
    await page.getByRole("button", { name: "播放回放", exact: true }).click();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "暂停回放", exact: true }).click();
    await page.getByLabel("回放游标", { exact: true }).fill("28860");
    await record("active-" + date);
  }
  await page.screenshot({
    path: output + "/date-five-calendar-selections.png",
  });
  for (const date of ["2026-10-19", "2026-10-24", "2026-10-18"]) {
    await page.getByLabel("回放日期", { exact: true }).fill(date);
    await record("rapid-" + date);
  }
  await waitDate("2026-10-18");
  await record("rapid-final");
  await page.getByLabel("回放日期", { exact: true }).fill("2026-10-24");
  await page.getByRole("button", { name: "取消日期加载", exact: true }).click();
  assert.equal((await record("cancelled")).activeDate, "2026-10-18");
  await page.evaluate(() => {
    const Original = window.Worker;
    window.__originalWorker = Original;
    window.Worker = class extends Original {
      postMessage(data, ...rest) {
        if (data.daily?.date === "2026-10-24") {
          queueMicrotask(() =>
            this.onerror?.(
              new ErrorEvent("error", {
                message: "deliberate browser failure",
              }),
            ),
          );
          return;
        }
        super.postMessage(data, ...rest);
      }
    };
  });
  await page.getByLabel("回放日期", { exact: true }).fill("2026-10-24");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="回放日期"]')
        .__wuhanReplayDate.getState().status === "failed",
  );
  assert.equal((await record("simulated-failure")).activeDate, "2026-10-18");
  await page.evaluate(() => {
    window.Worker = window.__originalWorker;
  });
  await page.getByRole("button", { name: "重试日期加载", exact: true }).click();
  await waitDate("2026-10-24");
  await record("retry-completed");
  await page.screenshot({ path: output + "/date-retry-success.png" });
  await page.reload();
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas")?.__wuhanApp?.getState().snapshot
        ?.odSchedule?.daily,
    { timeout: 180000 },
  );
  await waitDate("2026-10-24");
  assert.equal((await record("refresh-restored")).activeDate, "2026-10-24");
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await page.getByRole("link", { name: "地图工作台", exact: true }).click();
  await page.waitForSelector(".map-canvas");
  assert.equal((await record("navigation-restored")).activeDate, "2026-10-24");
  await page.screenshot({ path: output + "/date-refresh-and-navigation.png" });
  fs.writeFileSync(
    output + "/date-verification.json",
    JSON.stringify({ browser: browser.version(), records }, null, 2),
  );
} finally {
  fs.writeFileSync(
    output + "/date-verification.partial.json",
    JSON.stringify(records, null, 2),
  );
  await browser.close();
}
