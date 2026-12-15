// Ordinary platform, synthetic data only. Run after starting npm run platform.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://127.0.0.1:5285";
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch({
  channel: "msedge",
  args: [
    "--disable-background-networking",
    "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: "block",
});
await page.routeWebSocket("**", () => {});
await page.route("**/*", (r) =>
  new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
);
await page.addInitScript(() =>
  sessionStorage.setItem("wf.freight-intro.v2", "1"),
);
const btn = (name) => page.getByRole("button", { name, exact: true });
const nav = (name) =>
  page.getByRole("link", { name, exact: true }).first().click();
const map = page.locator(".map-canvas");
const label = (name) => page.getByLabel(name, { exact: true });
const shot = async (name) => {
  if (process.argv[3])
    await page.screenshot({ path: process.argv[3] + "/" + name + ".png" });
};
const source = (id) =>
  map.evaluate((el, id) => el.__wuhanMap.getSource(id).getData(), id);
const pass = (name) => console.log("PASS", name);
let errors = 0;
page.on("pageerror", () => errors++);
try {
  await page.goto(base + "/workspace", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas")?.__wuhanWindow?.getState().schedule
        ?.vehicles.length === 2000,
    null,
    { timeout: 60000 },
  );
  pass("default 2000");
  await label("播放倍速").selectOption("60");
  await btn("播放回放").click();
  await page.waitForFunction(() => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    return c.playing && c.time > c.start + 5;
  });
  await btn("暂停回放").click();
  const t = await map.evaluate((el) => el.__wuhanClock.time);
  pass("city play pause 60x");
  await nav("协同调度");
  const follow = page.getByRole("button", { name: /^跟拍 / }).first();
  await follow.waitFor();
  const dispatchId = "wf-dispatch-carbon";
  await page.waitForFunction(
    (id) =>
      document
        .querySelector(".map-canvas")
        .__wuhanMap.getSource(id + "-cursor"),
    dispatchId,
  );
  const paths = (await source(dispatchId)).features;
  assert(
    paths.length > 1 &&
      paths.every(
        (f) =>
          f.geometry.coordinates.length > 2 &&
          f.properties.geometryKind === "simulated-road-path",
      ),
  );
  const pin = async () => (await source(dispatchId + "-cursor")).coordinates;
  const start = await pin();
  const scrub = label("调度回放时间");
  await scrub.press("Home");
  await scrub.press("PageUp");
  await page.waitForFunction(
    async ([id, p]) =>
      JSON.stringify(
        (
          await document
            .querySelector(".map-canvas")
            .__wuhanMap.getSource(id + "-cursor")
            .getData()
        ).coordinates,
      ) !== JSON.stringify(p),
    [dispatchId, start],
  );
  const onRoad = ([x, y]) =>
    paths.some(({ geometry: { coordinates: path } }) =>
      path.some(([a, b], i) => {
        if (!i) return false;
        const [c, d] = path[i - 1];
        const u = Math.min(
          1,
          Math.max(
            0,
            ((x - a) * (c - a) + (y - b) * (d - b)) /
              ((c - a) ** 2 + (d - b) ** 2),
          ),
        );
        return Math.hypot(x - a - (c - a) * u, y - b - (d - b) * u) < 1e-8;
      }),
    );
  assert(onRoad(await pin()));
  await page.waitForFunction(
    (id) => {
      const m = document.querySelector(".map-canvas").__wuhanMap;
      return [id, id + "-cursor"].every(
        (layer) => m.queryRenderedFeatures({ layers: [layer] }).length > 0,
      );
    },
    dispatchId,
    { timeout: 12000 },
  );
  await shot("dispatch");
  pass("road geometry and manual scrub");
  await follow.click();
  await page
    .getByText(/正在跟拍/)
    .first()
    .waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector(".map-canvas");
    return el.__wuhanClock.playing && el.__wuhanClock.speed === 60;
  });
  assert(onRoad(await pin()));
  await btn("停止跟拍").click();
  await nav("地图工作台");
  await label("回放游标").waitFor();
  assert(
    await map.evaluate(
      (el, at) =>
        !el.__wuhanClock.playing && Math.abs(el.__wuhanClock.time - at) < 0.001,
      t,
    ),
  );
  pass("dispatch follow and clock restore");
  await btn("碳流").click();
  await page.getByTestId("city-flow").waitFor({ timeout: 60000 });
  await page.waitForFunction(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.getLayer("wf-network-flow"),
  );
  const roads = await map.evaluate(
    async (el) =>
      (await el.__wuhanMap.getSource("wf-network-flow").getData()).features
        .length,
  );
  assert(roads > 0);
  console.log("PASS urban flow roads", roads);
  const study = "wf-network-flow-study";
  const sw = (name) => page.getByRole("switch", { name, exact: true });
  const rendered = async (suffix) =>
    page.waitForFunction(
      (id) => {
        const m = document.querySelector(".map-canvas").__wuhanMap;
        return (
          m.getLayoutProperty(id, "visibility") === "visible" &&
          m.queryRenderedFeatures({ layers: [id] }).length > 0
        );
      },
      study + "-" + suffix,
    );
  const items = async (kind) =>
    (await source(study)).features.filter((f) => f.properties.kind === kind);
  assert.equal((await items("track")).length, 0);
  const heads = () =>
    map.evaluate((el) => {
      const layers = el.__wuhanOverlay._deck.props.layers;
      const h = layers.find((l) => l.id === "traffic-heads").props;
      const pts = h.data;
      return {
        count: pts.length,
        unique: new Set(pts.map((p) => p.vehicleId)).size,
        moving: pts.every(
          (p) => p.speed > 0 && p.weight === 1 && !p.representativeId,
        ),
        positions: pts.map((p) => [p.vehicleId, h.getPosition(p)]),
        trails: layers.find((l) => l.id === "traffic-trails").props.data.length,
        scenario: el.__wuhanWindow.getState().schedule.daily.scenario,
      };
    });
  const seek = async (t) => {
    await label("回放游标").evaluate((el, t) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, "" + t);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, t);
    await page.waitForFunction((t) => {
      const el = document.querySelector(".map-canvas");
      return (
        Math.abs(el.__wuhanClock.time - t) < 1 &&
        el.__wuhanWindow.getState().status === "ready"
      );
    }, t);
  };
  await seek(0);
  await sw("车辆轨迹").click();
  const midnight = await heads();
  await page
    .getByText(
      midnight.count ? "白点 · 当前行驶车辆" : "当前视野暂无行驶车辆",
      { exact: true },
    )
    .waitFor();
  await btn("从早高峰 08:30 播放").click();
  await page.waitForFunction(() => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    return c.playing && c.time >= 30600;
  });
  await btn("暂停回放").click();
  await sw("车辆轨迹").click();
  pass("midnight hint and morning shortcut");
  await seek(30600);
  const day = await page.getByTestId("flow-total").innerText();
  assert.equal((await heads()).count, 0);
  await sw("车辆轨迹").click();
  await page.waitForFunction(
    () =>
      document
        .querySelector(".map-canvas")
        .__wuhanOverlay._deck.props.layers.find((l) => l.id === "traffic-heads")
        .props.data.length > 0,
  );
  await page.getByText("白点 · 当前行驶车辆", { exact: true }).waitFor();
  const first = await heads();
  console.log(
    "moving points",
    first.count,
    first.scenario,
    await label("碳流运输方案").inputValue(),
    day,
  );
  assert(
    first.count > 12 &&
      first.unique === first.count &&
      first.moving &&
      first.trails === 0,
  );
  assert.equal(
    (await items("track")).length + (await items("sample")).length,
    0,
  );
  assert.equal(await label("碳流运输方案").inputValue(), "POLICY");
  await seek(30605);
  const next = await heads();
  assert(
    first.positions.some(([id, p]) =>
      next.positions.some(
        ([key, q]) => key === id && Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6,
      ),
    ),
  );
  await shot("points");
  assert.equal(await page.getByTestId("flow-total").innerText(), day);
  const rolling = page.getByTestId("flow-period");
  await label("碳流运输方案").selectOption("BASE");
  await page.getByText(/与当前碳流情景或批次不同/).waitFor();
  assert.equal((await heads()).scenario, first.scenario);
  await btn("碳流跟随回放 · 近 5 分钟").click();
  assert.equal(await label("碳流运输方案").inputValue(), "POLICY");
  await rolling.filter({ hasText: "08:25–08:30" }).waitFor();
  const waitForRoads = (period) =>
    page.waitForFunction(async (period) => {
      const m = document.querySelector(".map-canvas").__wuhanMap;
      const data = await m.getSource("wf-network-flow").getData();
      return (
        data.features.length > 0 &&
        data.features.every((f) => f.properties.period === period) &&
        m.isSourceLoaded("wf-network-flow") &&
        m.queryRenderedFeatures({ layers: ["wf-network-flow"] }).length > 0
      );
    }, period);
  await waitForRoads("30300-30600");
  // Two fixed links in the bundled synthetic policy scenario. Traffic volume
  // and per-km emissions can move together, or diverge when the fleet changes.
  const roadValues = () =>
    map.evaluate(async (el) => {
      const { features } = await el.__wuhanMap
        .getSource("wf-network-flow")
        .getData();
      return ["osm-457309856:9:f", "osm-175731118:0:f"].map((key) => {
        const { count, v } = features.find(
          (f) => f.properties.key === key,
        ).properties;
        return [count, Number(v.toFixed(2))];
      });
    });
  assert.deepEqual(await roadValues(), [
    [3, 0.96],
    [1, 1.05],
  ]);
  const mass = await page.getByTestId("flow-total").innerText();
  assert.notEqual(mass, day);
  await shot("recent");
  await btn("播放回放").click();
  await rolling.filter({ hasText: "08:26–08:31" }).waitFor({ timeout: 10000 });
  await btn("暂停回放").click();
  assert.notEqual(await page.getByTestId("flow-total").innerText(), mass);
  await seek(30660);
  await waitForRoads("30360-30660");
  assert.deepEqual(await roadValues(), [
    [4, 1.28],
    [2, 0.44],
  ]);
  pass("road counts and emission intensities in consecutive windows");
  await seek(30600);
  await waitForRoads("30300-30600");
  assert.equal(await page.getByTestId("flow-total").innerText(), mass);
  await sw("车辆轨迹").click();
  assert.equal((await heads()).count, 0);
  assert.equal(await page.getByTestId("flow-total").innerText(), mass);
  await sw("车辆轨迹").click();
  await label("碳流时间范围").selectOption("全天");
  await waitForRoads("0-86400");
  assert.equal(await page.getByTestId("flow-total").innerText(), day);
  pass(
    "individual vehicle positions, no extra lines, fixed and rolling totals, play, pause and seek",
  );
  await sw("限行区域").click();
  await rendered("boundary");
  await rendered("place");
  const zones = await items("zone");
  assert.equal(new Set(zones.map((f) => f.properties.code)).size, 14);
  assert.deepEqual(
    ["区域", "道路", "位置"].map(
      (g) => zones.filter((f) => f.properties.group === g).length,
    ),
    [8, 4, 2],
  );
  await shot("zones");
  await page.getByText("选择限行范围", { exact: false }).first().click();
  await btn("清空").click();
  assert.equal((await items("zone")).length, 0);
  const check = (code) =>
    page.getByRole("checkbox", { name: new RegExp("^" + code + " ") });
  await check("LT-02").check();
  await check("LS-04").check();
  assert.deepEqual(
    (await items("zone")).map((f) => f.properties.code),
    ["LT-02", "LS-04"],
  );
  await check("LS-04").uncheck();
  await check("LT-01").check();
  await check("LT-01").scrollIntoViewIfNeeded();
  await page.waitForFunction((id) => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    const codes = new Set(
      m
        .queryRenderedFeatures({ layers: [id + "-zone"] })
        .map((f) => f.properties.code),
    );
    const flows = m.queryRenderedFeatures({ layers: ["wf-network-flow"] });
    return (
      codes.size === 2 &&
      codes.has("LT-02") &&
      codes.has("LT-01") &&
      flows.length > 0 &&
      flows.every((f) => f.properties.period === "0-86400")
    );
  }, study);
  await shot("multi");
  await sw("限行区域").click();
  await sw("限行区域").click();
  assert.equal((await items("zone")).length, 2);
  await page.getByText("选择限行范围", { exact: false }).first().click();
  await check("LT-01").uncheck();
  await btn("定位LT-02").click();
  await page.waitForFunction(() => {
    const m = document.querySelector(".map-canvas").__wuhanMap;
    return !m.isMoving() && m.getZoom() > 11;
  });
  assert.deepEqual(
    (await items("zone")).map((f) => f.properties.code),
    ["LT-02"],
  );
  await shot("zone-detail");
  await btn("仅区域").click();
  assert.equal((await items("zone")).length, 8);
  await btn("全选").click();
  assert.equal((await items("zone")).length, 14);
  await sw("限行区域").click();
  await sw("车辆轨迹").click();
  assert.equal((await items("track")).length, 0);
  await btn("关闭碳流").click();
  await page.waitForFunction(
    (id) => !document.querySelector(".map-canvas").__wuhanMap.getSource(id),
    study,
  );
  pass(
    "8 areas, 4 road groups, 2 points, multi-select, zoom, hide and restore",
  );
  await label("切换二维/三维").click();
  await page.waitForFunction(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.getLayer("wuhan-city-landmarks"),
  );
  await label("切换二维/三维").click();
  await page.waitForFunction(
    () =>
      !document
        .querySelector(".map-canvas")
        .__wuhanMap.getLayer("wuhan-city-landmarks"),
  );
  pass("2D to 3D and back");
  await nav("运输规划");
  const status = page
    .locator(".wf-desk footer [role=status]")
    .filter({ hasText: "核对" });
  await status.waitFor();
  assert.equal(await label("起点坐标").inputValue(), "");
  await shot("plan");
  await btn("试用模拟路线").click();
  await btn("规划模拟路线").waitFor();
  await status.waitFor();
  assert(await btn("规划模拟路线").isDisabled());
  await page.waitForFunction(
    () =>
      document
        .querySelector(".map-canvas")
        .__wuhanMap.queryRenderedFeatures({ layers: ["wf-stops"] }).length >= 2,
  );
  await shot("sample");
  await btn("确认起点方向").click();
  await btn("确认终点方向").click();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url() === base + "/api/routing/v24/plan", {
      timeout: 90000,
    }),
    btn("规划模拟路线").click(),
  ]);
  assert.equal(response.status(), 200);
  const result = await response.json();
  await page.locator(".wf-results").waitFor();
  const lines = await map.evaluate(
    async (el) =>
      (await el.__wuhanMap.getSource("wf-current").getData()).features.length,
  );
  assert(lines > 0 && result.scenarios.S1.routes.length);
  console.log("PASS routing OD1154", lines);
  assert.equal(errors, 0);
  pass("no page errors");
} catch (e) {
  await shot("failure");
  console.log(
    "FAIL",
    e.message.slice(0, 400),
    e.name,
    e.stack?.match(/round14-city\.mjs:\d+/g),
    errors,
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}
