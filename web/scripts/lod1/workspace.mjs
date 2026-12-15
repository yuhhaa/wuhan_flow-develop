// From web/: production-only Edge run, identical traffic package, no remote tiles.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { chromium } from "@playwright/test";
import { serve } from "../phase3-p0-server.mjs";
import { mapProbe, locateSite } from "../hanyang-probe.mjs";
import {trialServer,trials,assetRoot} from "./batch2-server.mjs";

const study = process.argv.find(s => s.startsWith("--study="))?.slice(8);
const resident = process.argv.includes("--resident");
if (resident && (!study || !process.argv.includes("--profile"))) throw new Error("Use --resident with a separate profile series");
if (study && !/^[a-z0-9-]+$/.test(study)) throw new Error("Invalid series name");
if ((["C","D","E","F"].includes(process.argv[2]) || Object.hasOwn(trials, process.argv[2])) && !study)
  throw new Error("Use --study=<new-series> for an isolated benchmark");
const dir = study ? "../docs/3d-city-sandbox/lod1-memory/" + study + "/" : "../docs/3d-city-sandbox/lod1-release/evidence/";
if (study) await mkdir(dir, {recursive:true});
const blocks = JSON.parse(
  await readFile("src/map/sandbox/districts.json", "utf8"),
);
const name = "wuhan-lod1-first",
  layers = ["-far", "-near", "-review"].map((s) => name + s);
const views = [
  ["overview", 114.31, 30.53, 10.4, 0, 48],
  ["core", 114.295, 30.569, 13.35, 20, 45],
  ["hanyang", 114.2775, 30.5572, 17.8, 20, 55],
  ["tower", 114.2970471, 30.54707765, 17.4, 80, 55],
  ["bridge", 114.285, 30.5518, 16.5, 45, 55],
  ["dunkou", 114.16, 30.463, 14, 15, 48],
  ["yangluo", 114.565, 30.651, 14, 30, 48],
  ["zhifang", 114.318, 30.359, 13.5, 20, 48],
];
if (process.argv.includes("--gallery")) views.splice(0,views.length,
  ["city",114.345,30.55,9.05,0,12],
  ["core",114.295,30.569,13.35,20,45],
  ["hongshan",114.408,30.460,14.3,12,50],
  ["guanggu",114.458,30.485,14,18,50],
  ["hannan",114.071,30.310,14.4,-18,48],
  ["periphery",114.318,30.359,13.5,20,45],
  ["bridge",114.285,30.5518,16.5,45,55]);
if(process.argv.includes("--municipal")) views.splice(1,0,["municipal",114.386793,30.67,8.38,0,0]);
const quantile = (xs, q) =>
  xs.length ? xs.toSorted((a, b) => a - b)[Math.ceil(xs.length * q) - 1] : null;

async function workers(sys) {
  const targets = (await sys.send("Target.getTargets")).targetInfos.filter(
    (t) => t.type === "worker",
  );
  const result = [];
  for (const target of targets) {
    const { sessionId } = await sys.send("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: false,
    });
    try {
      const reply = new Promise((resolve) => {
        const match = (event) => {
          if (
            event.sessionId !== sessionId ||
            JSON.parse(event.message).id !== 1
          )
            return;
          sys.off("Target.receivedMessageFromTarget", match);
          resolve(event);
        };
        sys.on("Target.receivedMessageFromTarget", match);
      });
      await sys.send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({ id: 1, method: "Runtime.getHeapUsage" }),
      });
      const msg = JSON.parse((await reply).message);
      assert.ok(msg.result, "worker heap");
      const sample={ target: target.url.split("/").pop(), ...msg.result };
      if (study?.startsWith("batch2-") && sample.target.includes("maplibre")) {
        const cacheReply=new Promise(resolve=>{
          const match=event=>{
            const reply=JSON.parse(event.message);
            if(event.sessionId!==sessionId || reply.id!==2) return;
            sys.off("Target.receivedMessageFromTarget",match);
            resolve(reply);
          };
          sys.on("Target.receivedMessageFromTarget",match);
        });
        await sys.send("Target.sendMessageToTarget",{sessionId,message:JSON.stringify({id:2,method:"Runtime.evaluate",
          params:{returnByValue:true,expression:"("+workerCache.toString()+")()"}})});
        const value=await cacheReply;
        assert.ok(!value.result.exceptionDetails);
        sample.buildingCache=value.result.result.value;
      }
      result.push(sample);
    } finally {
      await sys.send("Target.detachFromTarget", { sessionId });
    }
  }
  return result;
}
function workerCache() {
  const sources=Object.values(self.worker.workerSources).map(s=>s.vector?.["wuhan-lod1-first"]).filter(Boolean);
  let loaded=0, pending=0, parsing=0, overzoom=0,bytes=0;
  const backing=new Set(),levels={};
  for(const s of sources) {
    overzoom+=s.overzoomedTileResultCache.map.size;
    pending+=Object.keys(s.tileState.loading).length;
    parsing+=Object.keys(s.tileState.parsing).length;
    for(const tile of Object.values(s.tileState.loaded)) {
      loaded++;const z=tile.tileID.canonical.z;
      levels[z]=(levels[z]??0)+1;
      for(const l of Object.values(tile.vectorTile?.layers??{})) {
        const buffer=l._pbf?.buf?.buffer;
        if(buffer && !backing.has(buffer)) {backing.add(buffer);bytes+=buffer.byteLength;}
      }
    }
  }
  return {loaded,pending,parsing,overzoom,levels,observableBackingBytes:bytes,observedBuffers:backing.size};
}
async function memory(page, sys, main) {
  const procs = (await sys.send("SystemInfo.getProcessInfo")).processInfo;
  const ids = (type) =>
    procs.filter((p) => p.type.toLowerCase() === type).map((p) => Number(p.id));
  const sum = (type) =>
    "(Get-Process -Id " +
    ids(type).join(",") +
    " | Measure-Object PrivateMemorySize64 -Sum).Sum";
  const os = JSON.parse(
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$w=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue | Where-Object {$_.Name -match '^pid_(" +
          ids("gpu").join("|") +
          ")_'}); @{renderer=" +
          sum("renderer") +
          ";gpu=" +
          sum("gpu") +
          ";adapters=$w.Count;dedicated=($w|Measure-Object DedicatedUsage -Sum).Sum;shared=($w|Measure-Object SharedUsage -Sum).Sum}|ConvertTo-Json -Compress",
      ],
      { encoding: "utf8", windowsHide: true },
    ),
  );
  return {
    os,
    main: await main.send("Runtime.getHeapUsage"),
    workers: await workers(sys),
    resources: await page.evaluate(() => ({
      gl: { ...window.siteGL },
      three: window.siteRenderer?.deref()?.info.memory,
    })),
  };
}
// Deliberately restricted to a separate diagnostic run: GPU readback stalls the renderer.
function tileCensus(source) {
  const m=window.siteMap, manager=m.style.tileManagers[source], gl=m.painter.context.gl;
  const result=new Map(), saved=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
  try {
    for(const id of manager.getIds()) {
      const tile=manager.getTileByID(id);
      for(const b of new Set(Object.values(tile.buckets??{}))) {
        if(!b.uploaded || !b.centroidVertexBuffer) continue;
        const map=b.programConfigurations._featureMap, owner=new Float64Array(b.layoutVertexBuffer.length);
        for(let i=0;i<map.ids.length;i++) {
          const k=map.ids[i],start=map.positions[3*i+1],end=map.positions[3*i+2];
          if(start===end) continue;
          let counts=result.get(k);
          if(!counts) result.set(k,counts=[0,0,0]);
          counts[0]+=end-start; counts[2]++;
          owner.fill(k,start,end);
        }
        const ix=new Uint16Array(b.indexArray.length*3);
        gl.bindBuffer(gl.COPY_READ_BUFFER,b.indexBuffer.buffer);
        gl.getBufferSubData(gl.COPY_READ_BUFFER,0,ix);
        for(const s of b.segments.segments) {
          for(let j=s.primitiveOffset*3;j<(s.primitiveOffset+s.primitiveLength)*3;j+=3) {
            const k=owner[s.vertexOffset+ix[j]];
            if(!k || k!==owner[s.vertexOffset+ix[j+1]] || k!==owner[s.vertexOffset+ix[j+2]]) throw Error("Invalid primitive ownership");
            result.get(k)[1]+=3;
          }
        }
      }
    }
  } finally {gl.bindBuffer(gl.COPY_READ_BUFFER,saved);}
  return [...result].sort(([a],[b])=>a-b).map(([k,c])=>[(k%2?"relation/":"way/")+Math.floor(k/2),...c]);
}
// Compare the five semantic components consumed by the solid shader (two positions,
// three normals including the top bit), plus the actual GPU triangle stream.
async function vertexFingerprints(source) {
  const m=window.siteMap, manager=m.style.tileManagers[source],gl=m.painter.context.gl;
  const prior=gl.getParameter(gl.COPY_READ_BUFFER_BINDING), jobs=[];
  for(const key of manager.getIds()) {
    const t=manager.getTileByID(key);
    for(const b of new Set(Object.values(t.buckets??{}))) {
      if(!b.uploaded || !b.centroidVertexBuffer)continue;
      const layout=b.layoutVertexBuffer;
      const raw=new Int16Array(layout.length*layout.itemSize/2);
      const indices=new Uint16Array(b.indexArray.length*3);
      gl.bindBuffer(gl.COPY_READ_BUFFER,layout.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,raw);
      gl.bindBuffer(gl.COPY_READ_BUFFER,b.indexBuffer.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,indices);
      const values=new Int16Array(layout.length*5);
      for(let i=0;i<layout.length;i++)for(let j=0;j<5;j++) values[i*5+j]=raw[i*layout.itemSize/2+j];
      const name=[t.tileID.canonical.z,t.tileID.canonical.x,t.tileID.canonical.y,...b.layerIds].join("/");
      const arrays=[values,indices];
      for(const conf of Object.values(b.programConfigurations.programConfigurations))
        for(const [,binder] of Object.entries(conf.binders).sort(([a],[b])=>a.localeCompare(b))) {
          const v=binder.paintVertexBuffer;
          if(!v)continue;
          const kind=v.attributes[0].type,Type={Float32:Float32Array,Uint8:Uint8Array,Uint16:Uint16Array}[kind];
          if(!Type)throw Error("Unexpected solid paint attribute type: "+kind);
          const bytes=new Type(v.length*v.itemSize/Type.BYTES_PER_ELEMENT);
          gl.bindBuffer(gl.COPY_READ_BUFFER,v.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,bytes);
          arrays.push(new Float32Array(bytes));
        }
      jobs.push(Promise.all(arrays.map(v=>crypto.subtle.digest("SHA-256",v))).then(h=>[name,...h.map(
        a=>Array.from(new Uint8Array(a),v=>v.toString(16).padStart(2,"0")).join(""))]));
    }
  }
  gl.bindBuffer(gl.COPY_READ_BUFFER,prior);
  return (await Promise.all(jobs)).sort((a,b)=>a[0].localeCompare(b[0]));
}
async function run(variant) {
  const endurance = process.argv.includes("--endurance");
  const outputName = (endurance ? "playback-" : process.argv.includes("--smoke") ? "smoke-" : "workspace-") + variant + ".json";
  if (study && existsSync(dir+outputName)) throw new Error("Study output exists; choose a new --study name");
  const local = variant !== "A",
    server = trials[variant] ? trialServer(variant) : serve(local ? "lod1-first" : "B", variant === "C" ? {indexRoot:"../tmp/lod1-memory-production"} :
      variant === "D" ? {indexRoot:"../tmp/lod1-memory-queued"} :
      variant === "E" ? {indexRoot:"../tmp/lod1-memory-coalesce"} :
      variant === "F" ? {indexRoot:"../tmp/lod1-memory-sparse"} : {});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = "http://127.0.0.1:" + server.address().port,
    browser = await chromium.launch({
      channel: "msedge",
      args: [
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      ],
    });
  const wire = [];
  server.prependListener("request", (req, res) => {
    if (/^\/geo\/lod1\/[\w/-]+\.pbf$/.test(req.url))
      res.once("finish", () =>
        wire.push({
          url: req.url,
          bytes:
            res.statusCode === 200
              ? statSync((trials[variant]?assetRoot:"../tmp/lod1-release-r2") + req.url).size
              : 0,
        }),
      );
  });
  const record = {
    variant,
    residentMeasurement: resident,
    release: trials[variant] ?? (local ? "20261201-r2" : "P1"),
    browser: browser.version(),
    viewport: [1440, 900],
    views: [],
    stages: {},
    errors: [],
    failed: [],
  };
  const save = () =>
    writeFile(
      dir + outputName,
      JSON.stringify(record, null, 2),
    );
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(45000);
    const sys = await browser.newBrowserCDPSession(),
      main = await page.context().newCDPSession(page);
    await main.send("Network.enable");
    await main.send("Network.setBlockedURLs", { urls: ["https://*"] });
    page.on("pageerror", (e) => record.errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().includes("/lod1/") && !r.ok())
        record.failed.push([r.status(), r.url()]);
    });
    await page.addInitScript(mapProbe);
    const go = async () => {
      await page.goto(root + "/workspace", { waitUntil: "commit" });
      await page
        .getByTestId("vehicles")
        .filter({ hasText: "2,000" })
        .first()
        .waitFor({ timeout: 90000 });
      await page.evaluate(locateSite, blocks);
      if(process.argv.includes("--municipal")) await page.evaluate(()=>window.siteMap.setMinZoom(7));
      await page.evaluate(() => {
        window.siteMap.jumpTo({
          center: [114.3, 30.567],
          zoom: 12.5,
          pitch: 0,
        });
      });
    };
    const toggle = page.getByLabel("切换二维/三维", { exact: true });
    const metric = async () =>
      page.locator(".metrics strong").allTextContents();
    const cursor = page.getByLabel("回放游标", { exact: true });
    const ready = () =>
      page.waitForFunction(
        ({ local, name }) =>
          window.siteMap.getLayer("wuhan-city-landmarks") &&
          (!local ||
            (window.siteMap.getLayer(name + "-far") &&
              window.siteMap.isSourceLoaded(name) &&
              window.siteMap.getPaintProperty(
                name + "-far",
                "fill-extrusion-opacity",
              ) > 0)),
        { local, name },
      );
    const stage = async (label) => {
      record.stages[label] = await memory(page, sys, main);
      if (study) record.stages[label].tiles = await page.evaluate((name) => {
        const manager = window.siteMap.style.tileManagers[name];
        if (!manager) return null;
        const inspect = tiles => {
          const zooms = {}, buffers = new Set(), buckets = new Set();
          let rawBytes = 0, sameIndexBuffer = 0;
          for (const t of tiles) {
            const z = t.tileID.canonical.z;
            zooms[z] = 1 + (zooms[z] || 0);
            const raw = t.latestRawTileData;
            if (raw && !buffers.has(raw)) { buffers.add(raw); rawBytes += raw.byteLength; }
            if (raw && raw === t.latestFeatureIndex?.rawTileData) sameIndexBuffer++;
            for (const b of Object.values(t.buckets || {})) buckets.add(b);
          }
          let meshBytes = 0, paintBytes = 0, vertices=0, indices=0, fragments=0;
          const channels={};
          for (const b of buckets) {
            if (!b.uploaded || !b.centroidVertexBuffer) continue;
            vertices+=b.layoutVertexBuffer.length;
            indices+=b.indexArray.length*3;
            fragments+=b.programConfigurations._featureMap.ids.length;
            for (const key of ["layoutVertexBuffer","centroidVertexBuffer"]) {
              const v = b[key];
              if(!v.lod1Deferred) meshBytes += v.itemSize * v.length;
            }
            meshBytes += b.indexArray.length * b.indexArray.bytesPerElement;
            const paints = new Set(Object.values(b.programConfigurations.programConfigurations)
              .flatMap(p => p.getPaintVertexBuffers()));
            for (const v of paints) paintBytes += v.itemSize * v.length;
            for(const conf of Object.values(b.programConfigurations.programConfigurations))
              for(const [k,binder] of Object.entries(conf.binders)) {
                const v=binder.paintVertexBuffer;
                if(v) channels[k]=(channels[k]??0)+v.length*v.itemSize;
              }
          }
          return {count:tiles.length, zooms, rawBytes, buckets:buckets.size, sameIndexBuffer,
            extrusionMeshBytes:meshBytes, extrusionPaintBytes:paintBytes,vertices,indices,fragments,channels};
        };
        return {cacheLimit:manager._outOfViewCache.max, active:inspect(manager.getIds().map(id=>manager.getTileByID(id))),
          retired:inspect(Object.values(manager._outOfViewCache.data).flat().map(e=>e.value))};
      }, name);
      await save();
      if (["C","E","F"].includes(variant) && record.stages[label].tiles)
        assert.equal(record.stages[label].tiles.retired.count, 0, label);
    };
    await go();
    await stage("initial2d");
    assert.equal(
      await page.evaluate(
        () =>
          performance
            .getEntriesByType("resource")
            .filter((e) => e.name.includes("/lod1/")).length,
      ),
      0,
    );
    if (study && process.argv.includes("--fail-once")) {
      const metadata = "**/geo/lod1/"+record.release+"/tiles.json";
      await page.route(metadata, route => route.fulfill({status:503,body:"unavailable"}));
      await toggle.click();
      await page.getByText(/首批建筑瓦片加载失败/).first().waitFor();
      record.fallback = await page.evaluate(name => {
        const m = window.siteMap;
        return {local:m.getLayoutProperty(name+"-far","visibility"),
          original:Boolean(m.getLayer("buildings")), landmarks:Boolean(m.getLayer("wuhan-city-landmarks")),
          layerCount:m.getStyle().layers.length};
      },name);
      assert.equal(record.fallback.local,"none");
      assert.ok(record.fallback.original && record.fallback.landmarks);
      const before = await cursor.inputValue();
      await page.getByLabel("播放回放",{exact:true}).click();
      await page.waitForFunction(value => document.querySelector('[aria-label="回放游标"]').value !== value, before);
      await page.getByLabel("暂停回放",{exact:true}).click();
      await toggle.click();
      await page.unroute(metadata);
      await toggle.click();
      await ready();
      await stage("recovered");
      assert.deepEqual(record.errors,[]);
      assert.ok(record.failed.some(([status]) => status === 503));
      record.complete = true;
      return;
    }
    if (local && !resident)
      await page.evaluate(
        ({ name }) => {
          const m = window.siteMap;
          let start;
          document.addEventListener(
            "click",
            (e) => {
              if (e.target.closest('[aria-label="切换二维/三维"]'))
                start ??= performance.now();
            },
            true,
          );
          const painter = m.painter,
            original = painter.renderLayer,
            gl = painter.context.gl;
          // Sample just this layer's draw, after all lower layers, in the uncovered
          // central window. Remove readback instrumentation after the first change.
          painter.renderLayer = function (...args) {
            if (
              !start ||
              !args[2]?.id.startsWith(name + "-far") ||
              !args[3]?.length ||
              m.getPaintProperty(name + "-far", "fill-extrusion-opacity") <= 0
            )
              return original.apply(this, args);
            const w = 160,
              h = 110,
              x = Math.floor((gl.drawingBufferWidth - w) / 2),
              y = Math.floor((gl.drawingBufferHeight - h) / 2);
            const sample = () => {
              const a = new Uint8Array(w * h * 4);
              gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
              return a;
            };
            const a = sample(),
              result = original.apply(this, args),
              b = sample();
            if (b.some((v, i) => Math.abs(v - a[i]) > 2)) {
              window.firstLod1PixelsMs = performance.now() - start;
              painter.renderLayer = original;
            }
            return result;
          };
          const observe = () => {
            if (
              !start ||
              !m.getLayer(name + "-far") ||
              m.getPaintProperty(name + "-far", "fill-extrusion-opacity") <= 0
            )
              return;
            const visibleLayers=m.getStyle().layers.filter(l=>l.id.startsWith(name+"-far")).map(l=>l.id);
            if (!m.queryRenderedFeatures({layers:visibleLayers}).length)
              return;
            window.firstBuildingRenderMs = performance.now() - start;
            m.off("render", observe);
          };
          m.on("render", observe);
        },
        { name },
      );
    const entering = performance.now();
    await toggle.click();
    await ready();
    if(trials[variant]) {
      const actual=await page.evaluate(name=>window.siteMap.getStyle().layers.filter(l=>l.source===name).map(l=>l.id),name);
      layers.splice(0,layers.length,...actual);
    }
    record.firstViewportReadyFromClickActionMs = performance.now() - entering;
    if (local && !resident) {
      await page.waitForFunction(() => window.firstBuildingRenderMs);
      record.firstQueryableFrameMs = await page.evaluate(
        () => window.firstBuildingRenderMs,
      );
      record.firstVisiblePixelsMs = await page.evaluate(
        () => window.firstLod1PixelsMs ?? null,
      );
    }
    await cursor.fill("2136");
    await page.getByLabel("播放回放", { exact: true }).click();
    if (endurance) {
      record.tilesAtStart=wire.slice();
      await page.evaluate(() => {
        window.frameGaps = [];
        let last;
        window.siteMap.on("render", () => {
          const t = performance.now();
          if (last) window.frameGaps.push(t - last);
          last = t;
        });
      });
      const start = performance.now();
      for (let minute = 1; minute <= 10; minute++) {
        await page.waitForTimeout(
          Math.max(0, start + minute * 60000 - performance.now()),
        );
        await stage("minute-" + minute);
        record.stages["minute-" + minute].clock = await cursor.inputValue();
        await save();
      }
      const gaps = await page.evaluate(() => window.frameGaps);
      record.playback = {
        durationMs: performance.now() - start,
        frames: gaps.length,
        p50: quantile(gaps, 0.5),
        p95: quantile(gaps, 0.95),
        over50: gaps.filter((t) => t > 50).length,
        stats: await metric(),
      };
      await page.getByLabel("暂停回放", { exact: true }).click();
      await toggle.click();
      await stage("return2d");
      assert.deepEqual(record.errors, []);
      record.complete = true;
      return;
    }
    for (const [id, x, y, z, bearing, pitch] of views) {
      const cityControl=id==="city" && ["city-2a","flat-2a"].includes(trials[variant]);
      if(cityControl) {
        await page.getByText(/建筑 · 取景与筛选/).click();
        await page.getByLabel("制作窗口").selectOption("武汉全市（13区）");
        await page.getByText(/建筑 · 取景与筛选/).click();
        await page.waitForFunction(()=>!window.siteMap.isMoving() && window.siteMap.getZoom()<9);
      }
      const intervals = cityControl ? [] : await page.evaluate(
        ({ x, y, z, bearing, pitch }) =>
          new Promise((resolve) => {
            const m = window.siteMap,
              gaps = [];
            let last;
            const frame = () => {
              const t = performance.now();
              if (last) gaps.push(t - last);
              last = t;
            };
            m.on("render", frame);
            m.once("moveend", () => {
              m.off("render", frame);
              resolve(gaps);
            });
            m.easeTo({
              center: [x, y],
              zoom: z,
              bearing,
              pitch,
              duration: 2000,
              essential: true,
            });
          }),
        { x, y, z, bearing, pitch },
      );
      await ready();
      await page.waitForTimeout(300);
      const counts = resident ? {} : await page.evaluate(
        async ({ local, layers, name, fingerprint, keepIds }) => {
          const m = window.siteMap;
          const old = m
            .queryRenderedFeatures({ layers: ["buildings"] })
            .filter((f) => f.properties.osm_id);
          const fs = local ? m.queryRenderedFeatures({ layers }) : [],
            uid = new Set([
              ...fs.map((f) => f.properties.uid),
              ...old.map(
                (f) => f.properties.osm_type + "/" + f.properties.osm_id,
              ),
            ]);
          const rr = performance
            .getEntriesByType("resource")
            .filter(
              (e) =>
                new URL(e.name).pathname.includes("/lod1/") &&
                new URL(e.name).pathname.endsWith(".pbf"),
            );
          const hex = buffer => Array.from(new Uint8Array(buffer), v => v.toString(16).padStart(2,"0")).join("");
          return {
            ...(keepIds ? {ids:[...uid].sort()} : {}),
            ...(fingerprint ? {visibleUidSha256:hex(await crypto.subtle.digest("SHA-256",
              new TextEncoder().encode([...uid].sort().join("\n"))))} : {}),
            visibleUnique: uid.size,
            visibleMvt: new Set(fs.map((f) => f.properties.uid)).size,
            visible2A: new Set(fs.filter(f=>f.properties.wave==="2A").map(f=>f.properties.uid)).size,
            decodedTileFragments: local
              ? [...new Set(m.getStyle().layers.filter(l=>l.source===name).map(l=>l["source-layer"]))].reduce(
                (sum,sourceLayer)=>sum+m.querySourceFeatures(name,{sourceLayer}).length,0)
              : 0,
            tileRequestsCumulative: rr.length,
            encodedBytesCumulative: rr.reduce(
              (s, e) => s + e.encodedBodySize,
              0,
            ),
            transferBytesCumulative: rr.reduce((s, e) => s + e.transferSize, 0),
            cacheWithBody: rr.filter(
              (e) => !e.transferSize && e.encodedBodySize,
            ).length,
          };
        },
        { local, layers, name, fingerprint:Boolean(study),keepIds:process.argv.includes("--census") },
      );
      if(counts.ids) {
        await writeFile(dir+variant+"-"+id+"-visible.txt",counts.ids.join("\n"));
        delete counts.ids;
      }
      record.views.push({
        id,
        camera:await page.evaluate(()=>({zoom:window.siteMap.getZoom(),bounds:window.siteMap.getBounds().toArray()})),
        ...counts,
        wireRequests: wire.length,
        wireBytes: wire.reduce((n, r) => n + r.bytes, 0),
        p50: quantile(intervals, 0.5),
        p95: quantile(intervals, 0.95),
        over50: intervals.filter((t) => t > 50).length,
        intervals,
      });
      if (!resident) await page.screenshot({
        path: dir + (study ? variant + "-" : local ? "workspace-" : "baseline-") + id + ".png",
      });
      if(id==="hongshan" && process.argv.includes("--gallery")) {
        const hit=await page.evaluate(layers=>{
          const m=window.siteMap,r=m.getCanvas().getBoundingClientRect();
          for(let y=0.36;y<0.72;y+=0.025) for(let x=0.36;x<0.65;x+=0.018) {
            const p=[r.width*x,r.height*y],f=m.queryRenderedFeatures(p,{layers})[0]?.properties;
            if(f?.wave==="2A" && !f.review && f.district==="洪山区" && f.h>=12 &&
              document.elementFromPoint(r.left+p[0],r.top+p[1])===m.getCanvas())
              return {x:r.left+p[0],y:r.top+p[1],uid:f.uid,kind:f.kind,h:f.h,district:f.district};
          }
        },layers);
        assert.ok(hit,"pickable Hongshan 2A feature");
        await page.mouse.click(hit.x,hit.y);
        const datum=page.locator(".city-datum").filter({hasText:hit.uid});
        await datum.waitFor();
        record.addedPick={...hit,label:await datum.innerText()};
        await page.getByText(/建筑 · 取景与筛选/).click();
        await page.getByLabel("行政区").selectOption(hit.district);
        await page.getByLabel("建筑用途").selectOption(hit.kind);
        await page.getByLabel("最低高度").selectOption("12");
        await page.waitForFunction(({layers,hit})=>{
          const features=window.siteMap.queryRenderedFeatures({layers}).map(f=>f.properties);
          return features.some(p=>p.uid===hit.uid) && features.every(p=>p.kind===hit.kind && p.district===hit.district && p.h>=12);
        },{layers,hit});
        await page.getByLabel("行政区").selectOption("");
        await page.getByLabel("建筑用途").selectOption("");
        await page.getByLabel("最低高度").selectOption("0");
        await page.getByText(/建筑 · 取景与筛选/).click();
        record.combinedFilter=true;
      }
      if(process.argv.includes("--census") && ["overview","core"].includes(id)) {
        const rows=await page.evaluate(tileCensus,name);
        await writeFile(dir+variant+"-"+id+"-mesh.csv","uid,vertices,indices,fragments\n"+rows.map(r=>r.join(",")).join("\n"));
        if(process.argv.includes("--gpu-hash"))
          await writeFile(dir+variant+"-"+id+"-gpu.json",JSON.stringify(await page.evaluate(vertexFingerprints,name)));
      }
      if (["core", "hanyang"].includes(id) || (study && ["overview","city","municipal"].includes(id))) await stage(id);
      if (id === "hanyang" && process.argv.includes("--profile")) {
        record.complete = true;
        return;
      }
      await save();
    }
    await page.getByLabel("暂停回放", { exact: true }).click();
    if (local) {
      await page.getByText(/建筑 · 取景与筛选/).click();
      await page.getByLabel("制作窗口").selectOption("沌口");
      await page.waitForFunction(
        () => Math.abs(window.siteMap.getCenter().lng - 114.165) < 0.025,
      );
      await page.getByLabel("行政区").selectOption("新洲区");
      await page.waitForFunction(
        ({ layers }) =>
          !window.siteMap.queryRenderedFeatures({ layers }).length,
        { layers },
      );
      await page.getByLabel("行政区").selectOption("");
      await page.waitForFunction(
        ({ layers }) =>
          window.siteMap.queryRenderedFeatures({ layers }).length > 0,
        { layers },
      );
      await page.getByText(/建筑 · 取景与筛选/).click();
      record.windowAndFilter = true;
      const point = [114.17197051981078, 30.48036355];
      await page.evaluate(
        (p) =>
          window.siteMap.jumpTo({ center: p, zoom: 18, pitch: 0, bearing: 0 }),
        point,
      );
      await ready();
      const at = await page.waitForFunction(
        ({ p, layers }) => {
          const m = window.siteMap,
            xy = m.project(p),
            rect = m.getCanvas().getBoundingClientRect();
          if (
            m.queryRenderedFeatures(xy, { layers })[0]?.properties.uid ===
            "way/143496285"
          )
            return [xy.x + rect.left, xy.y + rect.top];
        },
        { p: point, layers },
      );
      await page.mouse.click(...(await at.jsonValue()));
      const datum = page
        .locator(".city-datum")
        .filter({ hasText: "way/143496285" });
      await datum.waitFor();
      record.identification = await datum.innerText();
      assert.ok(record.identification.includes("OSM 登记高度 5 m"));
      await page.screenshot({ path: dir + (study ? variant + "-" : "workspace-") + "inspect.png" });
    }
    const state = { stats: await metric(), clock: await cursor.inputValue() };
    assert.ok(+state.clock > 2136);
    await toggle.click();
    const requestsBeforeRepeats = wire.length;
    for (let i = 0; i < (local ? 10 : 1); i++) {
      await toggle.click();
      await ready();
      await toggle.click();
      await page.waitForFunction(
        ({ name }) =>
          !window.siteMap.getSource(name) &&
          !window.siteMap.getLayer("wuhan-city-landmarks"),
        { name },
      );
    }
    record.extraTileHttpRequestsOnRepeats = wire.length - requestsBeforeRepeats;
    assert.deepEqual(await metric(), state.stats);
    assert.equal(await cursor.inputValue(), state.clock);
    record.switches = local ? 10 : 1;
    record.sameClockAndStatistics = state;
    await stage("return2d");
    if (local) {
      await toggle.click();
      await ready();
      for (let i = 0; i < 4; i++) {
        await page.getByRole("link", { name: "数据配置", exact: true }).click();
        await page.waitForSelector(".map-canvas", { state: "hidden" });
        await page.waitForFunction(
          ({ name }) => !window.siteMap.getSource(name),
          { name },
        );
        await page
          .getByRole("link", { name: "地图工作台", exact: true })
          .click();
        await page
          .getByTestId("vehicles")
          .filter({ hasText: "2,000" })
          .first()
          .waitFor();
        await ready();
      }
      record.pageReturns = 4;
      await toggle.click();
      await stage("reentry");
    }
    assert.deepEqual(record.errors, []);
    assert.deepEqual(record.failed, []);
    record.complete = true;
  } catch (error) {
    if (study) record.failure = error.message;
    throw error;
  } finally {
    await save();
    await browser.close();
    server.close();
  }
}
for (const which of process.argv[2] ? [process.argv[2]] : ["A", "B"])
  await run(which);
