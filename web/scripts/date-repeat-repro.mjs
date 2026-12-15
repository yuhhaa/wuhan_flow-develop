import { chromium } from "@playwright/test";
import fs from "node:fs";
if (process.argv.includes("--card")) {
  await import("./date-camera-card-check.mjs");
  process.exit(0);
}
if (process.argv.includes("--verify")) {
  await import("./date-repeat-check.mjs");
  process.exit(0);
}
const output = "../docs/screenshots/overview-motion-date-region";
fs.mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const records = [];
const record = async (label) => {
  const state = await page.evaluate(async () => {
    const { useApp } = await import("/src/stores/app.ts");
    const { useSimulation } = await import("/src/simulation/store.ts");
    const app = useApp.getState(),
      sim = useSimulation.getState();
    return {
      input: document.querySelector('[aria-label="回放日期"]')?.value,
      disabled: document.querySelector('[aria-label="回放日期"]')?.disabled,
      status: sim.status,
      error: sim.error,
      pendingDate: sim.pendingDate,
      activeDate: app.active?.dailyPair?.input.date,
      manifestDate: new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Shanghai",
      }).format(app.manifest.time_origin_ms),
      origin: app.manifest.time_origin_ms,
      query: app.snapshot?.query_id,
      filter: app.filter,
      focusVersion: app.focusVersion,
    };
  });
  records.push({ label, ...state });
  console.log(JSON.stringify(records.at(-1)));
};
try {
  await page.goto("http://127.0.0.1:5192/workspace");
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas")?.__wuhanApp?.getState().snapshot
        ?.odSchedule?.daily,
    { timeout: 180000 },
  );
  await record("initial");
  for (const date of ["2026-10-19", "2026-10-24", "2026-10-18"]) {
    const field = page.getByLabel("回放日期", { exact: true });
    if (await field.isDisabled()) {
      await record("blocked-" + date);
      break;
    }
    await field.fill(date);
    await record("change-" + date);
    await page.waitForTimeout(2500);
    await record("during-" + date);
    await page.waitForFunction(
      async () => {
        const { useSimulation } = await import("/src/simulation/store.ts");
        return !["running", "validating"].includes(
          useSimulation.getState().status,
        );
      },
      { timeout: 180000 },
    );
    await record("after-" + date);
  }
  await page.screenshot({ path: output + "/date-before.png" });
  fs.writeFileSync(
    output + "/date-repro.json",
    JSON.stringify(records, null, 2),
  );
} finally {
  await browser.close();
}
