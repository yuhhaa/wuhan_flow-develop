import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium, expect } from "@playwright/test";
const root = path.resolve(
    import.meta.dirname,
    "../../docs/competition-upgrade",
  ),
  terminology = process.argv.includes("--terminology"),
  studio = process.argv.includes("--studio") || terminology,
  out = process.argv.includes("--correction") ? path.resolve(root,"../algorithm-correction/screenshots") : process.env.WF_AUDIT_EVIDENCE ? path.resolve(root, "../algorithm-audit/evidence", process.env.WF_AUDIT_EVIDENCE) : path.join(root, terminology ? "../user-terminology/flows" : studio ? "spatial-studio/acceptance" : "product-ui");
await fs.mkdir(out, { recursive: true });
const before = process.argv.includes("--before"),
  server = process.env.CHECK_URL || (terminology ? "http://127.0.0.1:5281" : "http://127.0.0.1:5268");
const archive = JSON.parse(
  await fs.readFile(path.join(root, "custom-policy/batch.json"), "utf8"),
);
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(90000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const btn = (name) => page.getByRole("button", { name, exact: true });
const shot = (name) => page.screenshot({ path: path.join(out, name + ".png"), animations:"disabled" });
async function download(button) {
  const wait = page.waitForEvent("download");
  await button.click();
  return JSON.parse(await fs.readFile(await (await wait).path(), "utf8"));
}
const hash = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const requests = [
  archive.variants[0].rows[0].request,
  archive.variants[0].rows.at(-1).request,
  { ...archive.variants[0].rows[0].request, deadline: 1 },
];
try {
  const results = [];
  for (const [i, q] of requests.entries()) {
    await page.goto(
      server +
        "/routing?" +
        new URLSearchParams({ request: JSON.stringify(q) }),
    );
    if (!before)
      await page
        .getByText("实验技术信息与溯源", { exact: true })
        .first()
        .click();
    const r = await download(btn("导出本次实验 JSON"));
    results.push({
      request: r.request,
      policy: r.policyVersion,
      network: r.networkVersion,
      model: r.method,
      outcomes: r.outcomes.map(({ name, plan, reasons }) => ({
        name,
        reasons,
        plan: plan && {
          edges: hash(plan.edgeIds),
          geometry: hash(plan.path),
          clock: hash(plan.timestamps),
          depart: plan.depart,
          arrive: plan.arrive,
          waitS: plan.waitS,
          driveS: plan.driveS,
          energy: plan.energy,
          waitEnergy: plan.waitEnergy,
          kg: plan.kg,
          distanceKm: plan.distanceKm,
        },
      })),
    });
    if (i === 0 && before) {
      await page.locator(".lab-results").scrollIntoViewIfNeeded();
      await shot("before-routes");
    }
  }
  if (before) {
    await page.goto(server + "/routing");
    await btn("政策设置").waitFor();
    await shot("before-demand");
    await btn("政策设置").click();
    await shot("before-policy");
    await page.goto(server + "/scenarios?view=custom");
    await page
      .getByLabel("载入实验以复算")
      .setInputFiles(path.join(root, "custom-policy/batch.json"));
    await page
      .getByText("已载入配置，请计算以核对指纹", { exact: true })
      .waitFor();
    await btn("计算自定义实验").click();
    await page.getByText("复算指纹一致", { exact: true }).waitFor();
    const batch = await download(btn(before?"导出实验与复现配置":"导出完整复现文件（JSON）"));
    assert.equal(batch.fingerprint, archive.fingerprint);
    await fs.writeFile(
      path.join(out, "before.json"),
      JSON.stringify({ results, batch: batch.fingerprint }, null, 2),
    );
  } else {
    const baseline = JSON.parse(
      await fs.readFile(path.join(root, "product-ui/before.json"), "utf8"),
    );
    assert.deepEqual(results, baseline.results);
    const details = async (name) => {
      const el = page.locator("summary").filter({ hasText: name });
      await el.click();
    };
    const fits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "页面超出可视宽度",
      );
    const position = async (el) =>
      el.evaluate((node) =>
        node.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(server + "/routing");
      await page.getByLabel("运输场景").waitFor();
      await expect(page.getByLabel("路由算法")).not.toBeVisible();
      await fits();
      if (studio) {await btn("可行 · 查看 S1 路线").waitFor(); await page.locator(".route-map canvas").waitFor();}
      await shot(width + "-demand");
      await btn("政策设置").click();
      await expect(btn("应用政策并重新计算")).toBeInViewport();
      await shot(width + "-policy");
      await btn("添加规则").click();
      const second = page.locator(".policy-rule").nth(1);
      await second.getByLabel("范围类型").selectOption("way");
      await second.getByLabel("登记道路").selectOption("osm-27402443");
      await second.getByLabel("通行限制方式").selectOption("entry");
      await second.getByLabel("重复日期").selectOption("周末");
      await second.getByLabel("重复日期").selectOption("自定义");
      await second.getByLabel("周一", { exact: true }).check();
      await second.getByLabel("每日开始").fill("23:00");
      await second.getByLabel("每日结束", { exact: true }).fill("02:00");
      await expect(second.locator(".policy-preview")).toContainText(
        "次日 02:00",
      );
      await details("保存、加载与高级配置");
      await btn("保存配置").click();
      const policy = await download(btn("导出配置"));
      assert.deepEqual(policy.rules[1].weekdays, [6, 0, 1]);
      assert.equal(policy.rules[1].target, "osm-27402443");
      await btn("恢复默认").click();
      await page
        .getByLabel("导入配置")
        .setInputFiles({
          name: "policy.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(policy)),
        });
      await expect(page.locator(".policy-rule")).toHaveCount(2);
      await expect(btn("应用政策并重新计算")).toBeInViewport();
      await btn("应用政策并重新计算").click();
      await btn("可行 · 查看 S2 路线").click();
      await btn("播放路线").click();
      const slider = page.getByLabel("路线回放进度");
      const old = +(await slider.inputValue());
      await expect
        .poll(async () => +(await slider.inputValue()))
        .toBeGreaterThan(old);
      await btn("暂停路线").click();
      await page
        .locator("#route-results")
        .evaluate((n) =>
          n.scrollIntoView({ block: "start", behavior: "instant" }),
        );
      await fits();
      await shot(width + "-routes");
      if (width === 1440) {
        await page.reload();
        await expect(btn("可行 · 查看 S2 路线")).toHaveAttribute(
          "aria-pressed",
          "true",
          { timeout: 90000 },
        );
        await page.getByRole("link", { name: "在工作台叠加此路线" }).click();
        await btn("定位路线").click();
        await page.getByRole("link", { name: "查看路线能耗" }).click();
        await expect(btn("可行 · 查看 S2 路线")).toHaveAttribute(
          "aria-pressed",
          "true",
          { timeout: 90000 },
        );
      }
      await page.goto(server + "/scenarios?view=custom");
      await btn("开始分析").waitFor();
      await fits();
      await shot(width + "-batch-form");
      await details("高级计算设置");
      const idle = page.getByLabel(/场站等待用量（/);
      await idle.fill("1.35");
      await page.getByLabel("行驶用量方案").selectOption("high");
      await expect(idle).toHaveValue("1.35");
      await details("高级计算设置");
      await details("高级计算设置");
      await expect(idle).toHaveValue("1.35");
      await details("高级计算设置");
      await page.getByLabel("新增发车时间").fill("09:01");
      await btn("添加时间").click();
      await btn("移除 09:01").click();
      await details("保存与打开实验");
      await page
        .getByLabel("打开已保存实验")
        .setInputFiles(path.join(root, "custom-policy/batch.json"));
      await page
        .getByText("已载入配置，请计算以核对指纹", { exact: true })
        .waitFor();
      await btn("开始分析").click();
      await page.getByText("复算指纹一致", { exact: true }).waitFor();
      const batch = await download(btn(before?"导出实验与复现配置":"导出完整复现文件（JSON）"));
      assert.deepEqual(batch, archive);
      if(terminology){const simple=await download(btn("下载实验结果"));assert.equal(simple.任务数,archive.variants[0].rows.length);assert.deepEqual(simple.完成数,archive.variants[0].summary.completed);}
      await page.reload();
      await page.getByText("已恢复上次完成的实验", { exact: true }).waitFor();
      await page.getByLabel("比较用量假设").selectOption("1");
      await position(page.getByLabel("共同可行任务排放变化"));
      await fits();
      await shot(width + "-batch-results");
      await details("详细数据");
      await expect(
        page.getByRole("cell", { name: "-7.637", exact: true }),
      ).toBeVisible();
      await page.goto(server + "/scenarios?view=energy");
      await page.getByLabel("实验任务").waitFor();
      if (studio) await page.locator(".page").evaluate(n=>n.scrollTop=0);
      else await position(page.getByLabel("共同可行任务排放变化"));
      await fits();
      await shot(width + "-assessment");
      await details("实验技术信息与溯源");
      const frozen = await download(btn("导出评估 JSON"));
      assert.equal(frozen.totalTasks, 192);
      assert.equal(frozen.scenarioOrder[0], "S0 基准");
      if(process.argv.includes('--correction') || process.env.WF_AUDIT_EVIDENCE==='final-browser'){
        for(const pair of frozen.accountingCoverage){assert.equal(pair.common,183);assert.equal(pair.bothEstimated,183);assert.equal(pair.shareOfAll,183/192);}
      }
    }
    await fs.writeFile(
      path.join(out, "after.json"),
      JSON.stringify(
        {
          results,
          batch: archive.fingerprint,
          browser: browser.version(),
          at: new Date().toISOString(),
          sizes: ["1920×1080", "1440×900", "1366×768"],
          errors,
        },
        null,
        2,
      ),
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
