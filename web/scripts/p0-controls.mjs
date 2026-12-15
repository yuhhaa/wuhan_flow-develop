import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const out = "../docs/optimization/p0-continuity/evidence/";
const site = process.env.P0_URL || "http://127.0.0.1:5323";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(60000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const link = (name) => page.getByRole("link", { name, exact: true }).first();
  const cursor = page.getByLabel("回放游标", { exact: true });
  const errors = [],
    report = { browser: browser.version(), errors };
  page.on("pageerror", (e) => errors.push(e.message));
  let failOnce = true;
  await page.route(/^https?:/, (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== site) return r.abort();
    if (failOnce && u.pathname.endsWith("/policy-18.json.gz")) {
      failOnce = false;
      return r.fulfill({ status: 503, body: "P0 test: unavailable hour" });
    }
    return r.continue();
  });
  const ready = (hour) =>
    page.waitForFunction((hour) => {
      const w = document.querySelector(".map-canvas")?.__wuhanWindow.getState();
      return (
        w?.status === "ready" &&
        (!Number.isInteger(hour) || w.start === 3600 * hour)
      );
    }, hour);
  await page.goto(site + "/workspace");
  await page
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor();
  await cursor.fill("32398");
  await ready(8);
  report.geoJsonSource = await page.evaluate(() => {
    const map = document.querySelector(".map-canvas").__wuhanMap;
    const name = Object.entries(map.getStyle().sources).find(
      ([, s]) => s.type === "geojson",
    )[0];
    const proto = Object.getPrototypeOf(map.getSource(name));
    const original = proto.setData;
    proto.setData = function (data, ...rest) {
      if (
        this.id === "route" &&
        data.features?.some((f) => Number.isInteger(f.properties.scenario))
      )
        window.p0RouteData = data.features.filter((f) =>
          Number.isInteger(f.properties.scenario),
        );
      return original.call(this, data, ...rest);
    };
    return name;
  });
  await link("路径规划").click();
  await page.waitForFunction(() => window.p0RouteData?.length === 3);
  const exported = JSON.parse(await readFile(out + "after-route.json", "utf8"));
  const drawn = await page.evaluate(() => window.p0RouteData);
  drawn.forEach((f) =>
    assert.deepEqual(
      f.geometry.coordinates,
      exported.outcomes[f.properties.scenario].plan.path,
    ),
  );
  report.routePointCounts = drawn.map((f) => f.geometry.coordinates.length);
  await link("在工作台叠加此路线").click();
  await link("查看路线能耗").waitFor();
  await page.waitForFunction(() =>
    document
      .querySelector(".map-canvas")
      ?.__wuhanMap?.getSource("competition-synthetic-route"),
  );
  const overlay = await page.evaluate(() =>
    document
      .querySelector(".map-canvas")
      .__wuhanMap.getSource("competition-synthetic-route")
      .getData(),
  );
  assert.deepEqual(
    overlay.geometry.coordinates,
    exported.outcomes[1].plan.path,
  );
  await link("查看路线能耗").click();
  await button("政策设置").click();
  await page.getByLabel("每日结束", { exact: true }).fill("20:00");
  await button("应用政策并重新计算").click();
  await page.waitForFunction(
    () =>
      JSON.parse(
        sessionStorage.getItem("wuhan-flow-synthetic-planner-overlay-v1"),
      ).state.route === null,
  );
  await page.getByText("实验技术信息与溯源", { exact: true }).click();
  const dl = page.waitForEvent("download");
  await button("导出本次实验 JSON").click();
  await (await dl).saveAs(out + "changed-policy.json");
  const changed = JSON.parse(
    await readFile(out + "changed-policy.json", "utf8"),
  );
  assert.equal(changed.request.customPolicy.rules[0].end, 1200);
  assert.notEqual(changed.policyVersion, exported.policyVersion);
  report.changedPolicy = changed.outcomes.map((o) => o.status);
  await link("地图工作台").click();
  await ready();
  await cursor.fill("64800");
  await page
    .getByRole("alert")
    .filter({ hasText: "回放时段加载失败" })
    .waitFor();
  report.failure = await page.evaluate(() => {
    const w = document.querySelector(".map-canvas").__wuhanWindow.getState();
    return { status: w.status, retained: !!w.schedule, error: w.error };
  });
  assert.ok(report.failure.retained);
  await button("重试").click();
  await ready(18);
  await cursor.fill("32398");
  await ready(8);
  const playback = await page.evaluate(async () => {
    const m = document.querySelector(".map-canvas"),
      clock = m.__wuhanClock;
    const { stateAt } = await import("/src/demo/DemoOdSchedule.ts");
    const vehicles = m.__wuhanWindow.getState().schedule.vehicles;
    const probe = vehicles
      .map((v) => stateAt(v, clock.time))
      .find((s) => s && s.speed > 20);
    m.__wuhanMap.jumpTo({ center: probe.position, zoom: 17 });
    const frame = () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const rows = [];
    for (let i = 0; i <= 40; i++) {
      const t = 32398 + i / 10;
      clock.seek(t);
      await frame();
      const el = m.__wuhanOverlay._props.layers.find(
        (l) => l.id === "traffic-heads",
      );
      const head = el.props.data.find((h) => h.id === probe.id);
      const v = m.__wuhanWindow
        .getState()
        .schedule.vehicles.find((v) => v.id === probe.id);
      const source = stateAt(v, t);
      rows.push({
        t,
        id: probe.id,
        edge: source?.segment.edge_id,
        source: source?.position,
        visible: !!head,
        position: head ? el.props.getPosition(head) : null,
      });
    }
    return rows;
  });
  report.streetFrames = playback;
  assert.ok(
    playback.every(
      (s) =>
        s.visible && JSON.stringify(s.position) === JSON.stringify(s.source),
    ),
  );
  for (const name of ["能源类型", "车辆类别"]) {
    const chips = page
      .locator(".control-section")
      .filter({ has: page.getByText(name, { exact: false }) })
      .locator(".chips button");
    await chips.first().click();
    await page.waitForFunction(() => {
      const s = document.querySelector(".map-canvas").__wuhanApp.getState();
      return (
        s.snapshot &&
        s.snapshot.stats.vehicles.value > 0 &&
        s.snapshot.stats.vehicles.value < 2000
      );
    });
    await chips.first().click();
    await page
      .getByTestId("vehicles")
      .first()
      .filter({ hasText: "2,000" })
      .waitFor();
  }
  for (let i = 0; i < 2; i++) {
    const paused = await cursor.inputValue();
    await link("数据配置").click();
    await link("地图工作台").click();
    await ready();
    assert.equal(await cursor.inputValue(), paused);
  }
  await cursor.fill("86399");
  await ready(23);
  await button("播放回放").click();
  await page.waitForFunction(
    () => !document.querySelector(".map-canvas").__wuhanClock.playing,
  );
  const date = page.getByLabel("回放日期", { exact: true });
  const old = await date.inputValue();
  const next = new Date(Date.parse(old + "T12:00:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
  await date.fill(next);
  await page.waitForFunction(
    (d) =>
      document.querySelector(".map-canvas")?.__wuhanApp.getState().active
        ?.odSchedule?.daily?.input.date === d,
    next,
  );
  await button("重新演示").click();
  await ready(0);
  await page
    .getByTestId("vehicles")
    .first()
    .filter({ hasText: "2,000" })
    .waitFor();
  report.nextDay = {
    old,
    next,
    time: await cursor.inputValue(),
    vehicles: await page.getByTestId("vehicles").first().innerText(),
  };
  assert.equal(Number(report.nextDay.time), 0);
  assert.deepEqual(errors, []);
  await writeFile(out + "controls.json", JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
