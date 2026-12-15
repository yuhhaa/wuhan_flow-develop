// Read-only site measurement. Run from web/ so Vite uses the existing project.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(resolve("package.json"));
const { chromium } = require("@playwright/test");
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const server = await createServer({server:{host:"127.0.0.1",port:0,open:false},logLevel:"error"});
await server.listen();
let browser;
try {
  browser = await chromium.launch({channel:"msedge"});
  const page = await browser.newPage({viewport:{width:1440,height:900}, serviceWorkers:"block"});
  const root = "http://127.0.0.1:"+server.httpServer.address().port;
  await page.route(/^https?:/, r=>new URL(r.request().url()).origin===root?r.continue():r.abort());
  const cdp=await page.context().newCDPSession(page), sys=await browser.newBrowserCDPSession();
  const data={browser:browser.version(),build:"Vite development; local synthetic policy dataset",viewport:[1440,900],errors:[],stages:[]};
  page.on("pageerror", e=>data.errors.push(e.message));
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    window.__siteGL={};
    for(const kind of ["Texture","Buffer","Program"]){
      const live=new WeakSet(), make=gl["create"+kind], del=gl["delete"+kind];
      window.__siteGL[kind]=0;
      gl["create"+kind]=function(...args){const o=make.apply(this,args);if(o){live.add(o);window.__siteGL[kind]++;}return o;};
      gl["delete"+kind]=function(o){if(o&&live.delete(o))window.__siteGL[kind]--;return del.call(this,o);};
    }
  });
  const stage=async name=>{
    const state=await page.evaluate(()=>{
      const el=document.querySelector(".map-canvas"),three=el.__sandboxResources;
      return {three:three?{geometry:three.geometries,textures:three.textures,triangles:three.triangles,drawCalls:three.drawCalls,failed:three.failed}:null,
        gl:{...window.__siteGL},time:el.__wuhanClock.time,playing:el.__wuhanClock.playing,
        vehicles:el.__wuhanApp.getState().worldSnapshot?.stats.vehicles.value,
        glbRequests:performance.getEntriesByType("resource").filter(r=>r.name.endsWith(".glb")).length};
    });
    const {processInfo}=await sys.send("SystemInfo.getProcessInfo");
    const ids=type=>processInfo.filter(p=>p.type.toLowerCase()===type).map(p=>p.id);
    const memory=type=>{
      const pids=ids(type);assert.ok(pids.length);
      return Number(execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
        "(Get-Process -Id "+pids.join(",")+" | Measure-Object PrivateMemorySize64 -Sum).Sum"],{encoding:"utf8",windowsHide:true}).trim());
    };
    data.stages.push({name,...state,pageUsedBytes:(await cdp.send("Runtime.getHeapUsage")).usedSize,
      rendererPrivateBytes:memory("renderer"),gpuProcessPrivateBytes:memory("gpu")});
  };
  const toggle=page.getByLabel("切换二维/三维",{exact:true});
  const ready=()=>page.waitForFunction(()=>{
    const r=document.querySelector(".map-canvas")?.__sandboxResources;
    return r?.geometries>0 && r.pending===0 && r.urls.some(u=>/4799[567]-1283[34]-faces/.test(u));
  },null,{timeout:45000});
  const t=performance.now();
  await page.goto(root+"/workspace",{waitUntil:"commit"});
  await page.getByLabel("播放回放",{exact:true}).waitFor();
  data.interactiveMs=performance.now()-t;
  await page.getByTestId("vehicles").filter({hasText:"2,000"}).first().waitFor({timeout:120000});
  data.statsMs=performance.now()-t;
  await page.evaluate(()=>document.querySelector(".map-canvas").__wuhanMap.jumpTo({center:[114.2775,30.5572],zoom:17.8,bearing:20}));
  await stage("2d-ready");
  const start3d=performance.now();
  await toggle.click();await ready();
  data.firstVisibleDistrictReadyMs=performance.now()-start3d;
  await stage("first-3d");
  await page.getByLabel("回放游标",{exact:true}).fill("2136");
  await page.getByLabel("播放回放",{exact:true}).click();
  const view=async(center,bearing,pitch)=>page.evaluate(({center,bearing,pitch})=>new Promise(done=>{
    const map=document.querySelector(".map-canvas").__wuhanMap, gaps=[];
    let prev;const frame=()=>{const now=performance.now();if(prev!==undefined)gaps.push(now-prev);prev=now;};
    map.on("render",frame);map.once("moveend",()=>{map.off("render",frame);done(gaps);});
    map.easeTo({center,bearing,pitch,zoom:17.8,duration:4200,essential:true});
  }),{center,bearing,pitch});
  data.frameGapsMs=[await view([114.2790,30.5586],150,60),await view([114.2762,30.5556],-30,45)];
  await ready();await stage("roam-playback");
  await page.getByLabel("暂停回放",{exact:true}).click();
  const back=async()=>{await toggle.click();await page.waitForFunction(()=>!document.querySelector(".map-canvas").__sandboxResources);};
  await back();await stage("return-2d");
  for(let i=1;i<=10;i++){
    await toggle.click();await ready();await back();await page.waitForTimeout(350);
    await stage("cycle-"+i);
  }
  await cdp.send("HeapProfiler.collectGarbage");await page.waitForTimeout(800);await stage("post-page-gc");
  assert.deepEqual(data.errors,[]);
  assert.ok(data.stages.every(s=>s.vehicles===2000 && !s.three?.failed.length));
  assert.ok(data.stages[2].time>2136 && data.stages[2].playing);
  await writeFile(new URL("p1-site-baseline.json",import.meta.url),JSON.stringify(data,null,2));
} finally {
  await browser?.close();
  await server.close();
}
