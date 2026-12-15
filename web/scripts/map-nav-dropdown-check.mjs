import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(
  new URL("../../docs/screenshots/map-nav-dropdown/", import.meta.url),
);
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [],
  tiles = [],
  checks = [],
  cameras = {},
  rectangles = {};
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.url().includes("openfreemap.org")) tiles.push(r.status());
});
const base = process.env.CHECK_URL || "http://127.0.0.1:5180";
const click = async (name) =>
  page.getByRole("button", { name, exact: true }).click();
const shot = async (name) =>
  page.screenshot({ path: dir + "/" + name + ".png" });
const camera = async () =>
  JSON.parse(await page.locator(".map-canvas").getAttribute("data-camera"));
const waitMap = async () => {
  await expect(page.locator(".map-canvas")).toHaveAttribute(
    "data-camera",
    /zoom/,
    { timeout: 30000 },
  );
  await expect(page.locator(".map-error")).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(1500);
};
const popupRects = async (name) => {
  const r = await page.locator(".region-menu").evaluate((el) => {
    const rect = (s) => el.querySelector(s)?.getBoundingClientRect().toJSON();
    return {
      search: rect(".region-search"),
      input: rect("input"),
      list: rect("[role=listbox]"),
      first: rect("[role=option]"),
      footer: rect("footer"),
      menu: el.getBoundingClientRect().toJSON(),
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
    };
  });
  expect(r.search.bottom).toBeLessThanOrEqual(r.list.top);
  expect(r.list.bottom).toBeLessThanOrEqual(r.footer.top);
  expect(r.input.bottom + 4).toBeLessThanOrEqual(r.list.top);
  expect(r.menu.bottom).toBeLessThanOrEqual(r.viewport[1] - 8);
  rectangles[name] = r;
};
try {
  await page.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await waitMap();
  await expect(page.locator(".map-status")).toContainText("在线地理底图", {
    timeout: 20000,
  });
  cameras.default = await camera();
  cameras.intent = JSON.parse(
    await page.locator(".map-canvas").getAttribute("data-camera-intent"),
  );
  await shot("overview-1440");
  await expect(page.locator("nav a")).toHaveCount(4);
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  await shot("environment-1440");
  await click("交通情景");
  await expect(page.getByRole("heading", { name: "情景参数" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "运行计算 · blocked" }),
  ).toBeDisabled();
  await shot("scenarios-1440");
  await page.goto(base + "/scenarios");
  await page.reload();
  await expect(page).toHaveURL(/scenarios$/);
  await expect(page.getByRole("heading", { name: "核算参数" })).toBeVisible();
  checks.push("原环境/情景页面、点击、直接访问和刷新");
  await page.getByRole("link", { name: "地图工作台", exact: true }).click();
  await waitMap();
  await click("街区细览");
  await page.waitForTimeout(1500);
  cameras.detail = await camera();
  await shot("detail-1440");
  await click("片区总览");
  await page.waitForTimeout(1500);
  cameras.back = await camera();
  await shot("overview-return-1440");
  expect(cameras.back.zoom).toBeCloseTo(cameras.default.zoom, 3);
  expect(cameras.detail.zoom - cameras.back.zoom).toBeGreaterThan(1);
  await click("街区细览");
  await page.waitForTimeout(1000);
  await click("播放回放");
  await page.waitForTimeout(1000);
  const playing = await camera();
  await click("暂停回放");
  expect((await camera()).zoom).toBe(playing.zoom);
  checks.push("总览/细览/返回不累积 padding，播放不改相机");
  await click("分析范围");
  await popupRects("open-1440");
  await shot("dropdown-open-1440");
  const startCamera = await camera();
  await page.locator(".region-menu [role=listbox]").hover();
  await page.mouse.wheel(0, 440);
  await page.waitForTimeout(400);
  await popupRects("scroll-1440");
  await shot("dropdown-scroll-1440");
  expect((await camera()).zoom).toBe(startCamera.zoom);
  await page.getByLabel("搜索分析范围").fill("三阳");
  await popupRects("search-1440");
  await shot("dropdown-search-1440");
  await expect(page.locator(".region-menu [role=option]")).toHaveCount(1);
  await page.getByLabel("搜索分析范围").fill("找不到");
  await expect(page.getByText("没有匹配的研究范围")).toBeVisible();
  await shot("dropdown-empty");
  await page.keyboard.press("Escape");
  await expect(page.locator(".region-menu")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "分析范围", exact: true }),
  ).toBeFocused();
  await click("分析范围");
  await page.getByLabel("搜索分析范围").fill("三阳");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".region-menu")).toHaveCount(0);
  await expect(page.getByTestId("vehicles")).not.toHaveText("2,400");
  await click("分析范围");
  await page.getByRole("option", { name: /当前数据覆盖范围/ }).click();
  await expect(page.getByTestId("vehicles")).toHaveText("2,400");
  await click("分析范围");
  await page.mouse.click(920, 150);
  await expect(page.locator(".region-menu")).toHaveCount(0);
  checks.push("弹层三分区、滚动、搜索、空结果、键盘、外部关闭、范围联动");
  await page.evaluate(() =>
    localStorage.setItem(
      "wuhan-flow-camera",
      JSON.stringify({ center: [114.4, 30.6], zoom: 10, pitch: 0, bearing: 0 }),
    ),
  );
  await page.reload();
  await waitMap();
  cameras.oldStorage = await camera();
  expect(cameras.oldStorage.zoom).toBeCloseTo(cameras.default.zoom, 3);
  await click("演示布局");
  await page.waitForTimeout(600);
  expect((await camera()).zoom).toBe(cameras.oldStorage.zoom);
  await click("退出演示");
  checks.push("旧相机迁移、演示面板开合不拉远");
  await page.setViewportSize({ width: 1366, height: 768 });
  await click("片区总览");
  await page.waitForTimeout(1400);
  cameras.small = await camera();
  await shot("overview-1366");
  await expect(
    page.getByRole("link", { name: "环境与情景", exact: true }),
  ).toBeVisible();
  await click("分析范围");
  await popupRects("open-1366");
  await shot("dropdown-open-1366");
  await click("关闭选择器");
  await page.getByRole("link", { name: "环境与情景", exact: true }).click();
  await shot("environment-1366");
  await click("交通情景");
  await shot("scenarios-1366");
  checks.push("1366×768 地图、四项导航、两 Tab、弹层");
  const broken = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await broken.route("**/tiles.openfreemap.org/**", (r) => r.abort());
  await broken.goto(base + "/workspace?dataset=demo_wuhan_v1");
  await expect(broken.locator(".map-status")).toContainText("简化降级", {
    timeout: 25000,
  });
  await expect(broken.getByTestId("vehicles")).toHaveText("2,400");
  await expect(broken.locator(".map-error")).toHaveCount(0);
  await broken.waitForTimeout(1500);
  await broken.screenshot({ path: dir + "/basemap-failure.png" });
  await broken.close();
  checks.push("在线瓦片失败有本地可操作降级");
  expect(errors).toEqual([]);
  expect(tiles.filter((s) => s === 200).length).toBeGreaterThan(0);
} finally {
  fs.writeFileSync(
    dir + "/after.json",
    JSON.stringify(
      {
        checks,
        errors,
        cameras,
        rectangles,
        tiles,
        browser: browser.version(),
        date: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks, errors, tiles: tiles.length }, null, 2));
  await browser.close();
}
