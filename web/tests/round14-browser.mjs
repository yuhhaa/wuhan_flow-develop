// Run against a loopback npm run platform service. Optional argv[3] is the original authorized package directory.
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const site = process.argv[2] ?? "http://127.0.0.1:5284",
  root = process.argv[3];
assert.match(site, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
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
page.setDefaultTimeout(30000);
const checks = [];
let errors = 0,
  external = 0,
  badPosts = 0,
  grants = 0,
  cameraLogs = 0,
  phase = "start";
const check = (value, name) => {
  if (!value) throw Error(name);
  checks.push(name);
  console.log("PASS", name);
};
const phaseAt = (name) => {
  phase = name;
  console.log("STEP", phase);
};
const button = (name) => page.getByRole("button", { name, exact: true });
const label = (name) => page.getByLabel(name, { exact: true });
const click = async (name) => button(name).click();
const tab = page.locator(".tabular-import");
const map = page.locator(".map-canvas");
await page.routeWebSocket("**", () => {});
await page.route("**/*", async (route) => {
  const request = route.request(),
    url = new URL(request.url());
  if (url.origin !== site) {
    external++;
    return route.abort();
  }
  if (request.method() === "POST") {
    if (
      url.pathname === "/api/local-observations" &&
      /^\{"sha256":"[0-9a-f]{64}"\}$/.test(request.postData() ?? "")
    )
      grants++;
    else {
      badPosts++;
      return route.abort();
    }
  }
  return route.continue();
});
page.on("pageerror", () => errors++);
page.on("console", (m) => {
  if (m.text().includes("[map-camera]") && root) cameraLogs++;
});
await page.addInitScript(() =>
  sessionStorage.setItem("wf.freight-intro.v2", "1"),
);
const navigate = async (name) =>
  page.getByRole("link", { name, exact: true }).first().click();
async function choose(file) {
  if (!page.url().includes("/datasets")) await navigate("数据管理");
  await tab.waitFor();
  if (!(await tab.evaluate((el) => el.open)))
    await tab.locator("summary").click();
  await label("跨格式文件").setInputFiles(file);
  await label("确认坐标时间与速度约定").waitFor();
}
async function validate() {
  await label("确认坐标时间与速度约定").check();
  await click("校验跨格式草稿");
  await tab.locator('table[aria-label="有效轨迹预览"]').waitFor();
  await label("确认导入警告").check();
}
async function enable(file) {
  await choose(file);
  await validate();
  await click("确认启用并设为当前数据集");
  await page.waitForURL("**/workspace?dataset=*");
  await page.waitForFunction(() =>
    document
      .querySelector(".map-canvas")
      ?.__wuhanOverlay?._deck?.props?.layers?.some(
        (l) => l.id === "traffic-heads",
      ),
  );
  await page.waitForFunction(
    () => !document.querySelector(".map-canvas").__wuhanMap.isMoving(),
  );
}
async function seek(offset) {
  await label("回放游标").evaluate((el, amount) => {
    const v = String(+el.min + amount);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, offset);
  await page.waitForFunction((x) => {
    const c = document.querySelector(".map-canvas").__wuhanClock;
    return Math.abs(c.time - c.start - x) < 0.002;
  }, offset);
}
async function read() {
  return map.evaluate(async (el) => {
    const app = el.__wuhanApp.getState(),
      c = el.__wuhanClock,
      m = el.__wuhanMap;
    const layers = el.__wuhanOverlay._deck.props.layers;
    const find = (id) => layers.find((l) => l.id === id)?.props;
    const h = find("traffic-heads"),
      t = find("traffic-trails");
    const heads = h?.data ?? [];
    const local = app.active.localObservations;
    const src = m.getSource("local-observations");
    const raw = src ? (await src.getData()).features : [];
    const aligned = heads.every((p) => {
      const sample = app.active.segments.find(
        (s) =>
          s.vehicle_token === p.vehicleId &&
          s.start <= c.time &&
          s.end > c.time,
      );
      if (!sample) return false;
      const f = (c.time - sample.start) / (sample.end - sample.start);
      const pos = h.getPosition(p);
      return [0, 1].every(
        (i) =>
          Math.abs(
            pos[i] - (sample.path[0][i] * (1 - f) + sample.path[1][i] * f),
          ) < 1e-7,
      );
    });
    const target = heads.find((p) => p.vehicleId === app.followToken);
    return {
      local: !!local,
      observed: app.worldSnapshot.source_kind === "observed",
      points: local?.observations.length,
      current:
        app.active.manifest.dataset_id === app.worldSnapshot.dataset_id &&
        app.worldSnapshot.data_version === app.active.manifest.data_version &&
        new URL(location.href).searchParams.get("dataset") ===
          app.worldSnapshot.dataset_id,
      n: heads.length,
      unique: new Set(heads.map((p) => p.vehicleId)).size,
      aligned,
      originMatch: c.start === app.filter.start && c.end === app.filter.end,
      offset: c.time - c.start,
      playing: c.playing,
      hidden:
        !el.dataset.particles && !el.dataset.camera && !el.dataset.cameraIntent,
      lines: raw.filter((f) => f.properties.kind === "line").length,
      staticPoints: raw.filter((f) => f.properties.kind === "point").length,
      synced: t?.currentTime === c.time,
      trail: t?.data?.length ?? 0,
      following:
        !!target &&
        m
          .getCenter()
          .toArray()
          .every((v, i) => Math.abs(v - h.getPosition(target)[i]) < 0.00001),
      daily: !!app.active.odSchedule?.daily,
      fleet: el.__wuhanWindow.getState().schedule?.vehicles?.length,
      leaks: Object.values(localStorage).some((s) =>
        /REAL-T\d|local_real_gps_|observed_at|vehicle_token.*GPS-/.test(s),
      ),
    };
  });
}
async function dimension() {
  const b = button("切换二维/三维");
  for (const expected of ["true", "false"]) {
    await b.click();
    await page.waitForFunction(
      (value) =>
        document
          .querySelector('[aria-label="切换二维/三维"]')
          .getAttribute("aria-pressed") === value &&
        !document.querySelector(".map-canvas").__wuhanMap.isMoving(),
      expected,
    );
    const f = await read();
    check(
      f.current && f.n > 0 && f.synced,
      expected === "true" ? "3D frame" : "2D frame",
    );
  }
}
async function selectSource(value) {
  await label("回放数据源").selectOption(value);
  await page.waitForFunction(
    (v) => {
      const el = document.querySelector(".map-canvas"),
        a = el.__wuhanApp.getState().active;
      return (
        (v === "city" ? a.odSchedule?.daily : a.id === v) &&
        a.manifest.dataset_id ===
          new URL(location.href).searchParams.get("dataset") &&
        el.__wuhanWindow.getState().configId === a.id
      );
    },
    value,
    { timeout: 65000 },
  );
}
const points = "public/packages/sample-points.csv";
try {
  console.log("Edge", browser.version());
  await page.goto(site + "/datasets", { waitUntil: "domcontentloaded" });
  phaseAt("original trajectory JSON wizard");
  await label("选择轨迹文件").setInputFiles("public/packages/sample-A.json");
  await click("下一步：核对字段");
  await click("校验当前草稿");
  await click("下一步：确认启用");
  await click("设为当前并前往地图");
  await page.waitForURL("**/workspace?dataset=*");
  await label("回放游标").waitFor();
  check(true, "standard JSON wizard to shared timeline");
  phaseAt("existing CSV and cancel");
  await choose("public/packages/sample-import.csv");
  await validate();
  await tab.getByRole("button", { name: "取消导入", exact: true }).click();
  check(!(await tab.locator("table").count()), "cancel invalidates preview");
  await label("跨格式文件").setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(""),
  });
  await tab.getByText(/解析失败/).waitFor();
  check(!(await label("确认导入警告").count()), "empty file blocked");
  await enable("public/packages/sample-import.csv");
  check((await read()).current, "registered legacy CSV to map");
  phaseAt("synthetic mixed rates");
  await enable(points);
  const pointId = await label("回放数据源").inputValue();
  check(
    await map.evaluate((el) => {
      const heads = el.__wuhanOverlay._deck.props.layers.find(
        (l) => l.id === "traffic-heads",
      ).props;
      return (
        heads.data.length === 3 &&
        heads.data.every((p) => heads.getFillColor(p)[3] > 0)
      );
    }),
    "first sample visible without fading",
  );
  await seek(3);
  let f = await read();
  check(
    f.n === 3 &&
      f.unique === 3 &&
      f.aligned &&
      f.synced &&
      f.trail > 0 &&
      f.current &&
      !f.observed &&
      f.originMatch,
    "mixed-rate heads and trails",
  );
  await click("GPS-0001");
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas").__wuhanApp.getState().worldSnapshot
        .stats.vehicles.value === 1,
  );
  f = await read();
  check(
    f.n === 1 && f.lines === 3 && f.staticPoints === 5,
    "single vehicle and static geometry",
  );
  await click("GPS-0002");
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas").__wuhanApp.getState().worldSnapshot
        .stats.vehicles.value === 2,
  );
  f = await read();
  check(
    f.n === 2 && f.lines === 5 && f.staticPoints === 8,
    "two-vehicle filter",
  );
  await label("单车跟拍").selectOption({ index: 1 });
  await seek(12);
  await page.waitForFunction(
    () => !document.querySelector(".map-canvas").__wuhanMap.isMoving(),
  );
  f = await read();
  check(
    f.following &&
      f.aligned &&
      f.n === 2 &&
      f.synced &&
      (await page.getByTestId("replay-time").innerText()) === "00:00:02",
    "follow across midnight",
  );
  await seek(74);
  check((await read()).n === 0, "synthetic gap");
  await seek(145);
  check((await read()).following, "resume after gap");
  await click("全部车辆");
  await seek(4);
  phaseAt("synthetic dimensions");
  await dimension();
  if (root) {
    const registry = JSON.parse(
      await readFile(resolve(root, "local-manifest.json"), "utf8"),
    );
    let first;
    for (const [i, file] of [
      "real_gps_import.json",
      "real_gps_gap_import.json",
    ].entries()) {
      phaseAt(i ? "registered gap" : "registered continuous");
      const path = resolve(root, file);
      const hash = async () =>
        createHash("sha256")
          .update(await readFile(path))
          .digest("hex");
      const before = await hash();
      assert(
        [registry, ...registry.additionalFiles].some(
          (a) => a.sha256 === before,
        ),
      );
      await enable(path);
      if (!i) first = await label("回放数据源").inputValue();
      await seek(5);
      f = await read();
      check(
        f.current &&
          f.observed &&
          f.local &&
          f.points === (i ? 101 : 121) &&
          f.lines === (i ? 99 : 120) &&
          f.n === 1 &&
          f.aligned &&
          f.synced &&
          f.trail > 0 &&
          f.hidden &&
          !f.leaks,
        "authorized points, intervals and interpolated position",
      );
      if (!i) {
        await label("单车跟拍").selectOption({ index: 1 });
        await seek(25);
        check((await read()).following, "authorized follow");
        await label("播放倍速").selectOption("5");
        await click("播放回放");
        await page.waitForFunction(() => {
          const c = document.querySelector(".map-canvas").__wuhanClock;
          return c.speed === 5 && c.time - c.start > 26;
        });
        await click("暂停回放");
        f = await read();
        check(!f.playing && f.offset > 26 && f.aligned, "play speed pause");
        await dimension();
      } else {
        await seek(115);
        check((await read()).n === 0, "no head during registered gap");
        await seek(245);
        check((await read()).n === 1, "registered gap recovery");
      }
      check(before === (await hash()), "source unchanged");
    }
    await navigate("数据管理");
    const rows = page
      .locator(".saved-configurations tbody tr")
      .filter({ hasText: "本地真实GPS测试" });
    await rows.first().getByRole("button", { name: "设为当前" }).click();
    await page.waitForURL("**/workspace?dataset=*");
    check(
      (await label("回放数据源").inputValue()) === first &&
        (await read()).points === 121,
      "reactivate saved private batch",
    );
    await click("播放回放");
    await selectSource(pointId);
    f = await read();
    check(
      f.current && !f.playing && f.offset === 0 && !f.observed && f.n === 3,
      "switch batches while playing",
    );
  }
  phaseAt("city");
  await click("播放回放");
  await selectSource("city");
  await page.waitForFunction(
    () =>
      document.querySelector(".map-canvas").__wuhanWindow.getState().schedule
        ?.vehicles?.length === 2000,
    null,
    { timeout: 65000 },
  );
  f = await read();
  check(
    !f.playing &&
      f.current &&
      f.daily &&
      !f.local &&
      !f.staticPoints &&
      !f.leaks &&
      f.fleet === 2000,
    "city 2000 isolated",
  );
  await seek(30600);
  await page.waitForFunction(() => {
    const el = document.querySelector(".map-canvas");
    return (
      el.__wuhanWindow.getState().status === "ready" &&
      el.__wuhanOverlay._deck.props.layers.find((l) => l.id === "traffic-heads")
        .props.data.length > 0
    );
  });
  await dimension();
  await click("碳流");
  await page.getByTestId("city-flow").waitFor({ timeout: 65000 });
  await label("道路着色图例").waitFor();
  check(
    await map.evaluate(
      async (el) =>
        !!el.__wuhanMap.getLayer("wf-network-flow") &&
        (await el.__wuhanMap.getSource("wf-network-flow").getData()).features
          .length > 0,
    ),
    "city carbon layer and legend",
  );
  await click("关闭碳流");
  await click("播放回放");
  await selectSource(pointId);
  f = await read();
  check(
    f.current && f.n === 3 && !f.playing && !f.daily && f.offset === 0,
    "city to batch during playback",
  );
  await navigate("数据管理");
  const entries = page.locator(".saved-configurations tbody tr");
  phaseAt("remove saved batch");
  await entries.first().waitFor();
  const count = await entries.count();
  await (
    root
      ? entries.filter({ hasText: "本地真实GPS测试" }).first()
      : entries.first()
  )
    .getByRole("button", { name: /移除/ })
    .click();
  await click("确认移除");
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll(".saved-configurations tbody tr").length === n,
    count - 1,
  );
  check((await entries.count()) === count - 1, "remove inactive batch");
  await page.reload({ waitUntil: "domcontentloaded" });
  await tab.waitFor();
  check(
    !(await page
      .locator(".saved-configurations tbody")
      .getByText(/本地真实GPS测试|逐点合成测试数据/)
      .count()),
    "private sessions absent after reload",
  );
  check(
    !badPosts && !cameraLogs && !errors && (!root || grants === 2),
    "no raw POST, private camera logs or page errors",
  );
  console.log("TOTAL", checks.length);
} catch (e) {
  console.error(
    "FAILED",
    phase,
    e.name,
    checks.length,
    e.stack?.match(/round14-browser\.mjs:\d+/g),
  );
  process.exitCode = 1;
} finally {
  console.log(
    JSON.stringify({
      externalBlocked: external,
      badPosts,
      grants,
      errors,
      cameraLogs,
    }),
  );
  await browser.close();
}
