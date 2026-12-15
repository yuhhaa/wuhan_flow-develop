import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
const require = createRequire(import.meta.url);
const { PNG } = require(
  path.join(
    path.dirname(require.resolve("playwright-core/package.json")),
    "lib/utilsBundle.js",
  ),
);
const root = path.resolve(import.meta.dirname, "../..");
const out = process.env.CHECK_OUT || path.join(root, "docs/competition-upgrade/customer-integration");
await fs.mkdir(out, { recursive: true });
const archived = JSON.parse(
  await fs.readFile(
    path.join(root, "docs/competition-upgrade/round2/cohort.json"),
  ),
);
const origin = process.env.CHECK_URL || "http://127.0.0.1:5264";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const result = {
  at: new Date().toISOString(),
  origin,
  browser: browser.version(),
  runs: [],
  errors: [],
};
const options = { timeout: 90000 };
try {
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1920, 1080],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      acceptDownloads: true,
    });
    try {
      const run = { width, height, checks: [], shots: [] };
      result.runs.push(run);
      const page = await ctx.newPage();
      await page.routeWebSocket("**/*", (ws) => ws.close());
      await page.addInitScript(() =>
        localStorage.setItem(
          "wuhan-flow-replay-date-v1",
          JSON.stringify({
            schema: 1,
            source_kind: "synthetic",
            input: {
              date: "2026-10-18",
              fleet: 384,
              seed: 20261018,
              policyStart: 7,
              policyEnd: 19,
              restriction: "occupancy",
            },
          }),
        ),
      );
      page.on("pageerror", (e) => result.errors.push(e.message));
      const nav = page.getByRole("navigation", { name: "主导航" });
      const shot = async (label) => {
        const name = width + "-" + label + ".png";
        await page.screenshot({ path: path.join(out, name) });
        run.shots.push(name);
      };
      await page.goto(origin + "/routing");
      await expect(nav.getByRole("link")).toHaveCount(5);
      await nav.getByRole("link", { name: "环境与情景" }).click();
      await page
        .getByRole("button", { name: "节能减排评估", exact: true })
        .click();
      await expect(page.getByLabel("共同可行任务排放变化")).toContainText(
        "增加 42.81",
        options,
      );
      await expect(page.getByLabel("共同可行任务排放变化")).toContainText(
        "减少 20.07",
      );
      await page.getByLabel("实验假设").selectOption("idleUse");
      await page.getByLabel("实验任务").selectOption("0/medium/fuel/67500");
      await page.reload();
      await expect(page.getByLabel("实验假设")).toHaveValue("idleUse", options);
      await expect(page.getByLabel("实验任务")).toHaveValue(
        "0/medium/fuel/67500",
      );
      await expect(page.getByLabel("共同可行任务排放变化")).toContainText(
        "减少 14.77",
      );
      await page.locator("summary").filter({hasText:"实验技术信息与溯源"}).click();
      const evaluationDownload = page.waitForEvent("download");
      await page.getByRole("button", { name: "导出评估 JSON" }).click();
      const evaluation = JSON.parse(
        await fs.readFile(await (await evaluationDownload).path()),
      );
      expect(evaluation.totalTasks).toBe(192);
      expect(evaluation.variant).toBe("idleUse");
      expect(evaluation.pairedChanges["S2-S1"].paired).toBe(183);
      await shot("assessment");
      run.checks.push("导航、分母、敏感性、评估刷新");
      await page.getByRole("link", { name: /查看任务路线/ }).click();
      const ready = page.getByText(/已按归档参数复算/);
      await expect(ready).toBeVisible(options);
      await page.getByRole("button", { name: "可行 · 查看 S2 路线", exact: true }).click();
      await page.reload();
      await expect(ready).toBeVisible(options);
      await expect(
        page.getByRole("button", { name: "可行 · 查看 S2 路线", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      const map = page.getByLabel("武汉路网与推演方案地图");
      await map.scrollIntoViewIfNeeded();
      // Use rendered policy-line pixels to operate the actual GL canvas, without changing its DOM or state.
      let target;
      await expect
        .poll(async () => {
          const png = PNG.sync.read(await map.screenshot());
          const pixels = png.data,
            orange = (i) =>
              Math.abs(pixels[i] - 255) < 5 &&
              Math.abs(pixels[i + 1] - 189) < 5 &&
              Math.abs(pixels[i + 2] - 114) < 5;
          let best = 0;
          for (let y = 20; y < png.height - 30; y++)
            for (let x = 65; x < png.width - 20; x++) {
              if (!orange((y * png.width + x) * 4)) continue;
              let score = 0,
                overlap = false;
              for (let dy = -6; dy <= 6; dy++)
                for (let dx = -6; dx <= 6; dx++) {
                  const i = ((y + dy) * png.width + x + dx) * 4;
                  if (pixels[i + 1] > 165 && pixels[i] < 145) overlap = true;
                  if (orange(i)) score += 1 / (1 + dx * dx + dy * dy);
                }
              if (!overlap && score > best) {
                best = score;
                target = { x: x + 0.5, y: y + 0.5 };
              }
            }
          return best > 0;
        }, options)
        .toBe(true);
      await map.click({ position: target });
      await expect(
        page.getByRole("button", { name: "可行 · 查看 S1 路线", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "播放路线", exact: true }).click();
      const slider = page.getByLabel("路线回放进度");
      const t = +(await slider.inputValue());
      await expect
        .poll(async () => +(await slider.inputValue()), options)
        .toBeGreaterThan(t + 4);
      await page.getByRole("button", { name: "暂停路线", exact: true }).click();
      await shot("routes");
      await page.locator("summary").filter({hasText:"实验技术信息与溯源"}).click();
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: "导出本次实验 JSON" }).click();
      const download = await pending;
      const exported = JSON.parse(await fs.readFile(await download.path()));
      const row = archived.rows.find(
        (r) => r.variant === "idleUse" && r.task === "0/medium/fuel/67500",
      );
      expect(exported.archive.verified).toBe(true);
      expect(exported.request).toEqual(row.request);
      exported.outcomes.forEach((entry, i) => {
        expect(entry.plan.kg).toBeCloseTo(row.outcomes[i].kg, 7);
        expect(entry.plan.edgeIds.length).toBeGreaterThan(0);
      });
      run.checks.push(
        "三线同图、点击真实线条、回放推进、刷新恢复 S2、导出对照原始记录",
      );
      await page.getByRole("link", { name: "在工作台叠加此路线" }).click();
      const focus = page.getByRole("button", { name: "定位路线" });
      await focus.click(options);
      await page.reload();
      await focus.click(options);
      await page.waitForFunction(() =>
        document
          .querySelector(".map-canvas")
          ?.__wuhanMap?.getLayer("competition-synthetic-route"),
      );
      if (width === 1440) {
        await page.getByRole("link", { name: "查看路线能耗" }).click();
        await expect(ready).toBeVisible(options);
        await expect(
          page.getByRole("button", { name: "可行 · 查看 S1 路线", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await page.getByRole("link", { name: "在工作台叠加此路线" }).click();
      }
      const card = page.getByLabel("碳减排效益", { exact: true });
      await expect(card).toHaveAttribute(
        "data-result-kg",
        "unavailable",
        options,
      );
      await page.waitForFunction(
        () =>
          document.querySelector(".map-canvas")?.__wuhanApp?.getState().snapshot
            ?.activity_index_status === "ready",
        null,
        { timeout: 90000 },
      );
      await expect(
        card.getByRole("link", { name: /节能减排评估/ }),
      ).toBeVisible();
      await shot("workspace-pending");
      await card.getByRole("button", { name: "加载配对估算" }).click();
      await expect(card).not.toHaveAttribute(
        "data-result-kg",
        "unavailable",
        options,
      );
      run.replayDifferenceKg = Number(
        await card.getAttribute("data-result-kg"),
      );
      expect(Number.isFinite(run.replayDifferenceKg)).toBe(true);
      await card.getByRole("button", { name: "查看详情与口径" }).click();
      await expect(
        card.getByText("假设基准", { exact: false }).first(),
      ).toBeVisible();
      await shot("workspace-accounting");
      await card.getByRole("link", { name: /节能减排评估/ }).click();
      await expect(page.getByLabel("实验假设")).toHaveValue("reference");
      run.checks.push(
        "工作台叠加刷新、回放配对加载、基准与政策口径、独立评估入口",
      );
      if (width === 1440) {
        await page.getByLabel("实验任务").selectOption("3/heavy/fuel/32400");
        await page.getByRole("link", { name: /查看任务路线/ }).click();
        await expect(ready).toBeVisible(options);
        await expect(page.locator(".lab-results tbody")).toContainText("0 / 1");
        await nav.getByRole("link", { name: "路径规划" }).click();
        await page
          .getByRole("combobox", { name: "起点", exact: true })
          .selectOption("1230843748");
        await page
          .getByRole("combobox", { name: "终点", exact: true })
          .selectOption("1877156670");
        await page.getByLabel("动力类型", { exact: true }).selectOption("electric");
        await page
          .getByRole("combobox", { name: "车辆类型", exact: true })
          .selectOption("light");
        await page.getByLabel("计划发车时间（上海）").fill("06:50");
        await page.locator("summary").filter({hasText:"高级规划设置"}).click();
        await page.getByLabel("路由算法").selectOption("dijkstra");
        await page.getByLabel("规划目标（原始与实施政策方案）").selectOption("time");
        await page.getByRole("button", { name: "计算路径" }).click();
        await expect(
          page.getByRole("button", { name: "可行 · 查看 S0 路线", exact: true }),
        ).toBeVisible(options);
        await page.reload();
        await expect(
          page.getByRole("button", { name: "可行 · 查看 S0 路线", exact: true }),
        ).toBeVisible(options);
        await expect(page.getByLabel("路由算法")).toHaveValue("dijkstra");
        await expect(
          page.getByRole("combobox", { name: "终点", exact: true }),
        ).toHaveValue("1877156670");
        await nav.getByRole("link", { name: "环境与情景" }).click();
        await page
          .getByRole("button", { name: "交通情景", exact: true })
          .click();
        await page.reload();
        await expect(
          page.getByRole("heading", { name: "情景参数" }),
        ).toBeVisible(options);
        await page
          .getByRole("button", { name: "环境分析", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "核算参数" }),
        ).toBeVisible();
        await nav.getByRole("link", { name: "数据配置" }).click();
        await page.getByRole("button", { name: "打开 GPS 处理" }).click();
        await expect(
          page.getByText("固定合成 GPS 实验", { exact: true }),
        ).toBeVisible(options);
        await nav.getByRole("link", { name: "对比分析" }).click();
        await expect(
          page.getByRole("heading", { name: "对比分析", exact: true }),
        ).toBeVisible();
        await nav.getByRole("link", { name: "地图工作台" }).click();
        await page.getByRole("button", { name: "清除路线" }).click();
        await page.getByLabel("回放游标", { exact: true }).fill("28860");
        await page
          .getByRole("button", { name: "播放回放", exact: true })
          .click();
        await expect
          .poll(
            async () =>
              +(await page
                .getByLabel("回放游标", { exact: true })
                .inputValue()),
          )
          .toBeGreaterThan(28860);
        await page
          .getByRole("button", { name: "暂停回放", exact: true })
          .click();
        run.checks.push(
          "不可行任务、自选两端、Dijkstra 最短时间、原有环境/交通、GPS、对比及车流播放",
        );
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    } finally {
      await ctx.close();
    }
  }
  expect(result.errors).toEqual([]);
  result.pass = true;
} catch (e) {
  result.failure = String(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "browser.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
}
