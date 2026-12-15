import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { serve } from "./phase3-p0-server.mjs";
const repeat = process.argv.includes("--repeat");
const audit = process.argv.includes("--p01");
const hanyang = process.argv.includes("--hanyang");
const output = (hanyang ? "../docs/3d-city-sandbox/evidence-p1/" : audit ? "../docs/3d-city-sandbox/evidence-p01/" : "../docs/3d-city-sandbox/evidence-p0/") + (repeat ? "memory-repeat.json" : "memory.json");
const variants = {};
// The page renderer and its dedicated workers share process memory. Query the OS from outside
// the renderer so a busy JSON.parse cannot suppress sampling of the biggest allocations.
const powershell = `
[Console]::WriteLine("READY")
while (($line=[Console]::ReadLine()) -ne $null) {
  $ids=$line.Split(',') | ForEach-Object { [int]$_ }
  $processes=Get-Process -Id $ids -ErrorAction SilentlyContinue
  $result=@($processes | ForEach-Object { @($_.Id,$_.PrivateMemorySize64,$_.WorkingSet64) -join ',' }) -join '|'
  [Console]::WriteLine($result)
}`;
for (const variant of (hanyang ? ["p1-before","B"] : audit ? ["P0","C"] : ["A", "B"])) {
  const server = serve(variant, {indexRoot:variant==="P0"?"../private/phase3-p01-before/web/dist":undefined});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let browser,
    monitor,
    running = false,
    loop;
  try {
    browser = await chromium.launch({ channel: "msedge" });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route(/^https?:/, (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    const cdp = await browser.newBrowserCDPSession(),
      main = await page.context().newCDPSession(page);
    monitor = spawn(
      "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(powershell, "utf16le").toString("base64"),
      ],
      { windowsHide: true },
    );
    const lines = createInterface({ input: monitor.stdout })[
      Symbol.asyncIterator
    ]();
    assert.equal((await lines.next()).value, "READY");
    const samples = [],
      start = performance.now();
    running = true;
    loop = (async () => {
      while (running) {
        const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
        const renderIds = new Set(
          processInfo
            .filter((p) => p.type.toLowerCase() === "renderer")
            .map((p) => p.id),
        );
        monitor.stdin.write(processInfo.map((p) => p.id).join(",") + "\n");
        const raw = (await lines.next()).value,
          rows = raw.split("|").map((s) => s.split(",").map(Number));
        const renderer = rows.filter((row) => renderIds.has(row[0]));
        samples.push({
          t: Math.round(performance.now() - start),
          rendererPrivate: renderer.reduce((a, r) => a + r[1], 0),
          rendererWorkingSet: renderer.reduce((a, r) => a + r[2], 0),
          browserFamilyPrivate: rows.reduce((a, r) => a + r[1], 0),
        });
        await sleep(200);
      }
    })();
    await page.goto(origin + "/workspace", { waitUntil: "commit" });
    await page.getByLabel("播放回放", { exact: true }).click();
    await page
      .getByTestId("vehicles")
      .filter({ hasText: "2,000" })
      .first()
      .waitFor({ timeout: 120000 });
    const statsMs = Math.round(performance.now() - start);
    await sleep(4000);
    await page.getByLabel("暂停回放", { exact: true }).click();
    const jsBeforeGc = await main.send("Runtime.getHeapUsage");
    const startupSamples=samples.slice(),cycles=[];
    if(repeat && variant!=="A"){
      for(let i=0;i<8;i++){
        const date="2026-10-"+(i%2?18:19);
        const oldWorker=page.workers().find(w=>w.url().includes("activity.worker"));
        assert.ok(oldWorker);
        let oldWorkerClosed=false;
        const onClose=()=>{oldWorkerClosed=true;};
        oldWorker.once("close",onClose);
        await page.getByLabel("回放日期").fill(date);
        await page.waitForFunction(date=>document.querySelector(".replay-time small")?.textContent.includes(date),date);
        await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:90000});
        await sleep(800);
        const live=page.workers().filter(w=>w.url().includes("activity.worker"));
        assert.equal(live.length,1);
        oldWorker.off("close",onClose);
        assert.ok(oldWorkerClosed || oldWorker===live[0]);
        cycles.push({date,oldWorkerClosed,reused:oldWorker===live[0],liveActivity:live.length,...samples.at(-1)});
      }
    }
    running = false;
    await loop;
    const max = (key) => Math.max(...startupSamples.map((s) => s[key]));
    variants[variant] = {
      statsMs,
      sampleCount: startupSamples.length,
      rendererPrivatePeak: max("rendererPrivate"),
      rendererWorkingSetPeak: max("rendererWorkingSet"),
      browserFamilyPrivatePeak: max("browserFamilyPrivate"),
      mainHeapAtPause: jsBeforeGc,
      cycles,
      samples,
    };
    await writeFile(
      output,
      JSON.stringify(
        { browser: browser.version(), unit: "bytes", variants },
        null,
        2,
      ),
    );
    console.log(variant, statsMs, variants[variant].rendererPrivatePeak);
  } finally {
    running = false;
    await loop?.catch(() => {});
    monitor?.stdin.end();
    await browser?.close();
    server.close();
  }
}
