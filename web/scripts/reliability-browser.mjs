import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const dir = "../docs/reliability-and-ux/evidence",
  url = "http://127.0.0.1:5378";
const browser = await chromium.launch({
  channel: "msedge",
  args: ["--enable-precise-memory-info"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(90000);
const errors = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: dir + "/" + name + ".png" });
const button = (name) => page.getByRole("button", { name, exact: true });
try {
  if (process.argv.includes("--play")) {
    await page.goto(url + "/workspace");
    await page
      .getByTestId("vehicles")
      .first()
      .filter({ hasText: "2,000" })
      .waitFor({ state: "attached", timeout: 180000 });
    const slider = page.getByLabel("回放游标", { exact: true });
    await slider.fill("32400");
    const cdp = await page.context().newCDPSession(page);
    const samples = [];
    await page.locator(".map-canvas").evaluate(el=>{
      const clock=el.__wuhanClock;
      const intervals=[];
      let previousTime,previousWall;
      const unsubscribe=clock.subscribe(time=>{
        if(clock.playing && time>previousTime && previousWall)intervals.push(performance.now()-previousWall);
        previousTime=time;
        previousWall=performance.now();
      });
      el.finishSampling=()=>{unsubscribe();return intervals;};
    });
    for (const speed of [1, 10, 60]) {
      await page.getByLabel("播放倍速").selectOption(String(speed));
      await button("播放回放").click();
      for (let i = 0; i < (speed === 60 ? 36 : 12); i++) {
        await page.waitForTimeout(2000);
        const frame = await page
          .locator("[data-particles]")
          .evaluate((el) => JSON.parse(el.dataset.particles));
        const heap = await cdp.send("Runtime.getHeapUsage");
        samples.push({
          speed,
          wall: Date.now(),
          time: frame.time,
          visible: frame.visible,
          represented: frame.represented,
          heapMiB: heap.usedSize / 1048576,
          positions: frame.motion.map((p) => ({
            id: p.id,
            position: p.position,
          })),
          canvases: await page.locator("canvas").count(),
          workers: page.workers().length,
        });
      }
      await button("暂停回放").click();
    }
    const ticks=await page.locator(".map-canvas").evaluate(el=>{const data=el.finishSampling();delete el.finishSampling;return data;});
    ticks.sort((a,b)=>a-b);
    const cadence={samples:ticks.length,p50Ms:ticks[Math.floor(ticks.length*.5)],p95Ms:ticks[Math.floor(ticks.length*.95)]};
    await cdp.send("HeapProfiler.collectGarbage");
    const pausedHeapMiB=(await cdp.send("Runtime.getHeapUsage")).usedSize/1048576;
    await fs.writeFile(
      dir + "/playback.json",
      JSON.stringify({ fleet: 2000, samples, cadence, pausedHeapMiB, errors }, null, 2),
    );
    await shot("workspace-2000");
    const capture = () =>
      page.locator(".map-canvas").evaluate((el) => ({
        time: el.__wuhanClock.time,
        world: el.__wuhanApp.getState().worldSnapshot.query_id,
        count: el.__wuhanApp.getState().worldSnapshot.stats.vehicles.value,
        same: el.__wuhanWindow.getState().schedule === el.testSchedule,
      }));
    await page.locator(".map-canvas").evaluate((el) => {
      el.testSchedule = el.__wuhanWindow.getState().schedule;
    });
    const before = await capture();
    await button("分析范围").click();
    await page.getByLabel("搜索分析范围", { exact: true }).fill("LT-01");
    await page.locator(".region-menu [role=option]").click();
    await page.waitForFunction(() =>
      document
        .querySelector(".map-canvas")
        .__wuhanApp.getState()
        .snapshot.filter.regions.includes("LT-01"),
    );
    await page
      .locator(".map-canvas")
      .evaluate((el) => el.__wuhanMap.jumpTo({ zoom: 16.6 }));
    assert.deepEqual(await capture(), before);
    assert.equal(before.count, 2000);
    await page.locator(".map-canvas").evaluate((el) => {
      delete el.testSchedule;
    });
    await shot("region-detail");
    checks.push(
      "same schedule, citywide count and clock after region change and zoom",
    );
    checks.push("2000 simulated vehicles, 1x/10x/60x");
    await slider.fill("86399");
    await page.waitForTimeout(600);
    await slider.fill("1");
    const date = page.getByLabel("回放日期", { exact: true });
    await date.fill("2026-10-19");
    await page.waitForFunction(
      () => {
        const el = document.querySelector("[data-particles]");
        return (
          el &&
          JSON.parse(el.dataset.particles).time_origin ===
            Date.parse("2026-10-19T00:00:00+08:00")
        );
      },
      null,
      { timeout: 120000 },
    );
    checks.push("next-day synthetic clock");
    checks.push("seek to last and first seconds");
  } else {
    await page.goto(url + "/routing");
    await button("可行 · 查看 S1 路线").waitFor();
    for (const [w, h] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 2,
        ),
      );
      await shot("route-" + w);
      checks.push("route " + w);
    }
    await button("可行 · 查看 S2 路线").click();
    await button("播放路线").click();
    await page.waitForTimeout(350);
    await button("暂停路线").click();
    await page.getByLabel("终点", { exact: true }).selectOption("4513931652");
    await button("计算路径").click();
    await page
      .getByText(/两端都已接入/)
      .first()
      .waitFor();
    await shot("disconnected");
    checks.push("reported OD coverage diagnosis");
    await page.getByLabel("运输场景").selectOption("2");
    await button("计算路径").click();
    await button("可行 · 查看 S0 路线").waitFor();
    await button("地图选起点").click();
    const marker = page.locator(".route-endpoint").first();
    await marker.waitFor();
    const b = await marker.boundingBox();
    await page.mouse.click(b.x - 12 + 1, b.y + b.height / 2 + 6);
    await page.getByLabel("吸附道路").waitFor();
    await shot("snap-preview");
    await button("使用此位置").click();
    await button("计算路径").click();
    await button("可行 · 查看 S0 路线").waitFor();
    checks.push("confirmed road snap and solved");
    await page.reload();
    await button("可行 · 查看 S0 路线").waitFor();
    await button("政策设置").click();
    await page
      .getByRole("checkbox", { name: "启用", exact: true })
      .first()
      .uncheck();
    await button("应用政策并重新计算").click();
    await button("可行 · 查看 S1 路线").waitFor();
    checks.push("disabled hypothetical restriction and recomputed");
    await page.goto(url + "/scenarios?view=energy&variant=reference");
    await page.getByText("政策影响与优化结果", { exact: true }).waitFor();
    assert.ok(page.url().includes("/assessment?view=energy&variant=reference"));
    await shot("assessment");
    await button("自定义批量评估").click();
    await button("开始分析").click();
    await page.getByText("计算完成", { exact: true }).waitFor();
    await shot("batch");
    checks.push("legacy assessment redirect and batch");
    await page.locator("summary").filter({hasText:"保存与打开实验"}).click();
    const downloading=page.waitForEvent("download");
    await button("导出完整复现文件（JSON）").click();
    await page.getByLabel("打开已保存实验").setInputFiles({name:"public-synthetic.json",mimeType:"application/json",buffer:await fs.readFile(await (await downloading).path())});
    await button("开始分析").click();await page.getByText("复算指纹一致",{exact:true}).waitFor();checks.push("batch export/import fingerprint reproduced");
    await page.goto(url+"/compare");await button("加载基准与政策对比").click();
    await page.getByText(/56\.4%/).first().waitFor();await shot("comparison");checks.push("paired full-day traffic and emissions");
    await page.goto(url + "/datasets");
    await page.getByText("选择文件", { exact: true }).first().waitFor();
    await page.getByRole("link", { name: "高级数据处理", exact: true }).click();
    await button("打开 GPS 处理").click();
    await page.getByRole("heading", { name: "固定合成 GPS 实验" }).waitFor();
    await shot("gps");
    checks.push("GPS advanced processing");
  }
  assert.deepEqual(errors, []);
} finally {
  await fs.writeFile(
    dir +
      (process.argv.includes("--play")
        ? "/play-checks.json"
        : "/browser-checks.json"),
    JSON.stringify(
      { browser: browser.version(), checks, errors, url: page.url() },
      null,
      2,
    ),
  );
  await browser.close();
}
