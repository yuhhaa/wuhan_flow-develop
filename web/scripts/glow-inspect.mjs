import { chromium, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(
  new URL("../../docs/screenshots/road-glow/", import.meta.url),
);
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const base = process.argv[2] || "http://127.0.0.1:5180",
    label = process.argv[2] ? "production" : "first";
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 30000,
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: dir + "/" + label + "-overview.png" });
  await page.getByRole("button", { name: "街区细览", exact: true }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: dir + "/" + label + "-detail.png" });
  expect(errors).toEqual([]);
  await expect(page.locator(".carbon-card")).toContainText("演示估算");
  if (process.argv[2])
    expect(
      await page.locator(".map-canvas").getAttribute("data-road-activity"),
    ).toBeNull();
  console.log(
    JSON.stringify(
      {
        errors,
        road: await page
          .locator(".map-canvas")
          .getAttribute("data-road-activity"),
        carbon: await page.locator(".carbon-card").innerText(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
