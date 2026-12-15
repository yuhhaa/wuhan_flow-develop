// Run from web/. A serves the frozen JS/CSS, both variants use the same public traffic package.
import assert from "node:assert/strict";
import { serve } from "./phase3-p0-server.mjs";

import { writeFile, mkdir, readFile } from "node:fs/promises";
import {mapProbe,locateSite} from "./hanyang-probe.mjs";

import { chromium } from "@playwright/test";

const lod1 = process.argv.includes("--lod1");
const hanyang = !lod1 && process.argv.includes("--hanyang");
const sampleTiles=hanyang?JSON.parse(await readFile("src/map/sandbox/districts.json","utf8")):[];
const dir = "../docs/3d-city-sandbox/" + (lod1 ? "lod1-release/evidence" : hanyang ? "evidence-p1" : "evidence-p0");

const pilot = process.argv.includes("--pilot");
await mkdir(dir, { recursive: true });
function measureInPage() {
  const marks = (window.p0 = {}),
    now = () => performance.now();
  new MutationObserver(() => {
    const slider = document.querySelector('[aria-label="回放游标"]');
    if (
      marks.controls === undefined &&
      slider &&
      document.querySelector('[aria-label="播放回放"]:not(:disabled)')
    ) {
      marks.controls = now();
      marks.initial = slider.value;
    }
    if (marks.click && !marks.move && slider?.value !== marks.initial)
      marks.move = now();
    if (
      !marks.stats &&
      document
        .querySelector('[data-testid="vehicles"]')
        ?.textContent.includes("2,000")
    )
      marks.stats = now();
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["value", "aria-label", "disabled"],
  });
  document.addEventListener(
    "click",
    (e) => {
      if (e.target.closest?.('[aria-label="播放回放"]')) marks.click = now();
    },
    true,
  );
  // Compare pixels either side of the scatterplot draw in the uncovered central
  // map area. Position lists alone cannot show whether any heads passed depth/alpha.
  const gl = WebGL2RenderingContext.prototype,
    shaders = new WeakSet(),
    programs = new WeakSet();
  const shader = gl.shaderSource,
    attach = gl.attachShader;
  gl.shaderSource = function (s, code) {
    if (/scatterplot/i.test(code)) shaders.add(s);
    return shader.call(this, s, code);
  };
  gl.attachShader = function (p, s) {
    if (shaders.has(s)) programs.add(p);
    return attach.call(this, p, s);
  };
  for (const method of ["drawArraysInstanced", "drawElementsInstanced"]) {
    const draw = gl[method];
    gl[method] = function (...args) {
      if (
        marks.visible ||
        !args.at(-1) ||
        !programs.has(this.getParameter(this.CURRENT_PROGRAM))
      )
        return draw.apply(this, args);
      const w = Math.floor(this.drawingBufferWidth * 0.48),
        h = Math.floor(this.drawingBufferHeight * 0.48);
      const x = Math.floor(this.drawingBufferWidth * 0.25),
        y = Math.floor(this.drawingBufferHeight * 0.24);
      const pixels = () => {
        const a = new Uint8Array(w * h * 4);
        this.readPixels(x, y, w, h, this.RGBA, this.UNSIGNED_BYTE, a);
        return a;
      };
      const previous = pixels();
      const result = draw.apply(this, args);
      const next = pixels();
      if (next.some((v, i) => Math.abs(v - previous[i]) >= 3))
        marks.visible = now();
      return result;
    };
  }
}
const servers = { A: serve(lod1 ? "B" : hanyang ? "p1-before" : "A"), B: serve(lod1 ? "lod1-first" : "B") };
for (const s of Object.values(servers))
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
const rows = [];
async function trial(browser, variant, mode, i) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const url = "http://127.0.0.1:" + servers[variant].address().port;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page
    .context()
    .route(/^https?:/, (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    );
  await page.addInitScript(measureInPage);
  if(hanyang)await page.addInitScript(mapProbe);
  try {
    await page.goto(url + "/workspace", { waitUntil: "commit" });
    await page.getByLabel("回放游标", { exact: true }).inputValue();
    await page.getByRole("button", { name: "播放回放", exact: true }).click();
    await page.waitForFunction(
      () => window.p0.move && window.p0.stats && window.p0.visible,
      null,
      { timeout: 60000 },
    );
    const m = await page.evaluate(() => window.p0);
    const row = {
      variant,
      mode,
      i,
      button: m.controls,
      clickToMove: m.move - m.click,
      visible: m.visible,
      statistics: m.stats,
      firstMove: m.move,
      workers: page
        .workers()
        .map((w) => new URL(w.url()).pathname.split("/").pop()),
    };
    if (i === 0 && mode === "new-process")
      await page.screenshot({ path: dir + "/" + variant + "-workspace.png" });
    if (hanyang) {
      row.initialGLBs = await page.evaluate(()=>performance.getEntriesByType("resource").filter(e=>e.name.includes(".glb")).length);
      assert.equal(row.initialGLBs,0);
      await page.getByLabel("暂停回放",{exact:true}).click();
      await page.evaluate(locateSite,sampleTiles);
      const start=performance.now();
      await page.getByLabel("切换二维/三维",{exact:true}).click();
      await page.waitForFunction(()=>window.siteRenderer?.deref()?.info.render.triangles>0);
      row.firstThreeFrame=performance.now()-start;
      await page.waitForFunction(()=>window.siteReady());
      row.districtReady=performance.now()-start;
    }
    assert.deepEqual(errors, []);
    rows.push(row);
    console.log(
      variant,
      mode,
      i + 1,
      Math.round(row.firstMove),
      Math.round(row.statistics),
    );
  } catch (err) {
    console.error(
      await page.evaluate(() => window.p0),
      errors,
      await page
        .locator("main")
        .innerText()
        .catch(() => ""),
    );
    throw err;
  } finally {
    await page.context().close();
  }
}
let shared;
try {
  for (const mode of ["new-process", "new-context"]) {
    if (mode === "new-context")
      shared = await chromium.launch({ channel: "msedge" });
    for (let i = 0; i < (pilot ? 1 : 20); i++) {
      for (const variant of i % 2 ? ["B", "A"] : ["A", "B"]) {
        const browser =
          shared || (await chromium.launch({ channel: "msedge" }));
        try {
          await trial(browser, variant, mode, i);
        } finally {
          if (!shared) await browser.close();
        }
        await writeFile(
          dir + (pilot ? "/pilot.json" : lod1 ? "/startup-final.json" : "/startup.json"),
          JSON.stringify(
            {
              browser: browser.version(),
              viewport: [1440, 900],
              fleet: 2000,
              rows,
            },
            null,
            2,
          ),
        );
      }
    }
  }
} finally {
  await shared?.close();
  for (const s of Object.values(servers)) s.close();
}
