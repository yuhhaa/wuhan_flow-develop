import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

// Hold one genuine solver reply at the browser delivery boundary. Trigger it
// explicitly after a newer request completes, even if its Worker was terminated.
const site = process.env.D4_URL || "http://127.0.0.1:5316";
const out = process.env.D4_OUTPUT || "../docs/optimization/d4/ordinary";
const browser = await chromium.launch({channel:"msedge"});
try {
  const page = await browser.newPage();
  await page.addInitScript(()=>{
    const Native = window.Worker;
    window.Worker = class extends Native {
      set onmessage(handler){
        super.onmessage = event=>{
          if(window.holdNextSolve && event.data?.result) {
            window.holdNextSolve=false;
            window.deliverOld=()=>handler.call(this,event);
          } else handler.call(this,event);
        };
      }
    };
    window.holdNextSolve=true;
  });
  await page.goto(site+"/routing");
  await page.waitForFunction(()=>typeof window.deliverOld==="function");
  await page.getByLabel("计划发车时间（上海）").fill("09:00:23");
  await page.getByRole("button",{name:"计算路径",exact:true}).click();
  await page.locator(".route-reading").waitFor();
  await page.getByText("实验技术信息与溯源",{exact:true}).click();
  async function exported(){
    const result=page.waitForEvent("download");
    await page.getByRole("button",{name:"导出本次实验 JSON",exact:true}).click();
    const chunks=[];for await(const chunk of await (await result).createReadStream())chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks));
  }
  const before=await exported();
  assert.equal(before.request.departure,32423);
  await page.evaluate(()=>window.deliverOld());
  const after=await exported();
  assert.deepEqual(after,before);
  await page.evaluate(()=>{window.deliverOld=null;window.holdNextSolve=true;});
  await page.getByLabel("计划发车时间（上海）").fill("09:00:24");
  await page.getByRole("button",{name:"计算路径",exact:true}).click();
  await page.waitForFunction(()=>typeof window.deliverOld==="function");
  const compute=page.getByRole("button",{name:"正在计算…",exact:true});
  assert.ok(await compute.isDisabled());
  await page.getByRole("button",{name:"取消计算",exact:true}).click();
  await page.evaluate(()=>window.deliverOld());
  await page.getByRole("button",{name:"计算路径",exact:true}).waitFor();
  assert.equal(await page.locator(".route-reading").count(),0);
  assert.equal(await page.getByRole("button",{name:"导出本次实验 JSON",exact:true}).count(),0);
  await writeFile(out+"/late-result.json",JSON.stringify({method:"Real solver; delayed replies delivered after replacement and explicit cancellation",browser:browser.version(),retainedDeparture:after.request.departure,allExportedFieldsEqual:true,cancelledResultHidden:true,duplicateSubmitDisabled:true},null,2));
} finally {await browser.close();}
