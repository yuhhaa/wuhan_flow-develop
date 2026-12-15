import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { preview } from "vite";
const dir = "../docs/algorithm-correction/evidence",
  server = await preview({
    preview: { host: "127.0.0.1", port: 5348, strictPort: true },
    logLevel: "error",
  });
const url = "http://127.0.0.1:5348";
async function run(n) {
  const browser = await chromium.launch({
    channel: "msedge",
    args: ["--enable-precise-memory-info"],
  });
  const bcdp = await browser.newBrowserCDPSession(),
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }),
    p = await ctx.newPage(),
    cdp = await ctx.newCDPSession(p);
  const report = {
    run: n,
    version: browser.version(),
    started: new Date().toISOString(),
    samples: [],
    startup: [],
    errors: [],
  };
  const save = () =>
    fs.writeFile(
      dir + "/process-" + n + ".json",
      JSON.stringify(report, null, 2),
    );
  const requests = new Set();
  let fetched = 0,
    layers = null;
  p.on("request", (r) => {
    requests.add(r);
    fetched++;
  });
  p.on("requestfinished", (r) => requests.delete(r));
  p.on("requestfailed", (r) => requests.delete(r));
  p.on("pageerror", (e) => report.errors.push(e.message));
  cdp.on("LayerTree.layerTreeDidChange", (v) => {
    layers = v.layers?.length ?? null;
  });
  await cdp.send("LayerTree.enable");
  async function sample() {
    const heap = await cdp.send("Runtime.getHeapUsage"),
      dom = await cdp.send("Memory.getDOMCounters");
    return {
      at: Date.now(),
      heap,
      dom,
      compositorLayers: layers,
      workers: p.workers().length,
      fetched,
      pending: requests.size,
      ...(await p.evaluate(() => ({
        canvases: document.querySelectorAll("canvas").length,
        clock: document.querySelector("[data-testid=replay-time]")?.textContent,
        playing: !!document.querySelector("[aria-label=暂停回放]"),
      }))),
    };
  }
  async function osCounters() {
    const { processInfo } = await bcdp.send("SystemInfo.getProcessInfo");
    const ids = processInfo
      .map((x) => Number(x.id))
      .filter(Number.isSafeInteger);
    let rss = null;
    try {
      rss = Number(
        execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            "(Get-Process -Id " +
              ids.join(",") +
              " -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum",
          ],
          { windowsHide: true },
        )
          .toString()
          .trim(),
      );
    } catch {
      /* OS counter unavailable */
    }
    return {
      rssSum: rss,
      gpu: processInfo.filter((x) => x.type.toLowerCase().includes("gpu"))
        .length,
      processes: ids.length,
    };
  }
  try {
    for (const kind of ["cold", "warm"]) {
      const start = performance.now();
      await p.goto(url + "/workspace", { waitUntil: "commit" });
      await p.locator(".topbar").waitFor();
      const shell = performance.now() - start;
      await p.getByLabel("回放游标", { exact: true }).waitFor();
      const firstWindow = performance.now() - start;
      await p
        .getByTestId("vehicles")
        .first()
        .filter({ hasText: "2,000" })
        .waitFor({ state: "attached", timeout: 180000 });
      report.startup.push({
        kind,
        shell,
        firstWindow,
        stats: performance.now() - start,
      });
      await save();
    }
    await cdp.send("HeapProfiler.collectGarbage");
    report.initialGC = await sample();
    report.initialOS = await osCounters();
    await cdp.send("HeapProfiler.startSampling", {
      samplingInterval: 512 * 1024,
    });
    await p.getByLabel("回放游标", { exact: true }).fill("32400");
    await p.getByRole("button", { name: "播放回放", exact: true }).click();
    const start = performance.now();
    for (let i = 0; i <= 90; i++) {
      if (i)
        await p.waitForTimeout(
          Math.max(0, start + i * 10000 - performance.now()),
        );
      report.samples.push({
        ...(await sample()),
        elapsedMs: performance.now() - start,
      });
      await save();
    }
    report.endOS = await osCounters();
    await cdp.send("HeapProfiler.collectGarbage");
    report.finalGC = await sample();
    const { profile } = await cdp.send("HeapProfiler.stopSampling");
    const alloc = [];
    function walk(node) {
      if (node.selfSize)
        alloc.push({
          function: node.callFrame.functionName,
          source: node.callFrame.url.split("/").pop()?.slice(0, 90),
          bytes: node.selfSize,
        });
      for (const child of node.children) walk(child);
    }
    walk(profile.head);
    report.largestSampledSites = alloc
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 20);
    await p.getByRole("link", { name: "数据配置", exact: true }).click();
    await p.getByText("选择文件", { exact: true }).first().waitFor();
    report.away = await sample();
    await p.getByRole("link", { name: "地图工作台", exact: true }).click();
    await p.getByLabel("回放游标", { exact: true }).waitFor();
    report.back = await sample();
    if (n === 1) {
      // Fresh, isolated routing document for a bounded full heap graph; the 2000-car heap above is allocation sampled.
      await p.goto(url + "/routing");
      await p.getByRole("button", { name: "可行 · 查看 S1 路线" }).waitFor();
      await cdp.send("HeapProfiler.collectGarbage");
      const chunks = [];
      cdp.on("HeapProfiler.addHeapSnapshotChunk", (e) => chunks.push(e.chunk));
      await cdp.send("HeapProfiler.takeHeapSnapshot", {
        reportProgress: false,
      });
      const snapshot = JSON.parse(chunks.join("")),
        meta = snapshot.snapshot.meta,
        nodes = snapshot.nodes,
        fields = meta.node_fields,
        byType = {};
      for (let j = 0; j < nodes.length; j += fields.length) {
        const type = meta.node_types[0][nodes[j]],
          name = snapshot.strings[nodes[j + fields.indexOf("name")]],
          key =
            /ArrayBuffer|TypedArray|Float32Array|Worker|HTMLCanvasElement/.test(
              name,
            )
              ? name.slice(0, 50)
              : type;
        if (!byType[key]) byType[key] = { nodes: 0, selfBytes: 0 };
        byType[key].nodes++;
        byType[key].selfBytes += nodes[j + fields.indexOf("self_size")];
      }
      report.routingSnapshot = {
        nodes: snapshot.snapshot.node_count,
        edges: snapshot.snapshot.edge_count,
        largest: Object.entries(byType)
          .sort((a, b) => b[1].selfBytes - a[1].selfBytes)
          .slice(0, 24),
      };
    }
  } catch (e) {
    report.errors.push(e.message);
    throw e;
  } finally {
    await save();
    await browser.close();
  }
}
try {
  const runs = await Promise.allSettled([1, 2, 3].map(run));
  for (const r of runs) if (r.status === "rejected") throw r.reason;
} finally {
  await server.close();
}
