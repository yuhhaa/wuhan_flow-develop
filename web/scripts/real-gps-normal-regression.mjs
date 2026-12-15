import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "@playwright/test";
const browser=await chromium.launch({channel:"msedge"});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(90000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const button=name=>page.getByRole("button",{name,exact:true});
const checks=[];
try{
 await page.goto("http://127.0.0.1:5391/routing");
 await button("可行 · 查看 S0 路线").waitFor();
 await button("可行 · 查看 S2 路线").click();
 await button("播放路线").click();await page.waitForTimeout(300);await button("暂停路线").click();
 checks.push("ordinary S0/S1/S2 routing and route playback");
 await page.screenshot({path:"../docs/real-gps-local-test/evidence/ordinary-synthetic-route.png"});
 const response=await page.request.post("http://127.0.0.1:5391/api/local-observations",{headers:{Origin:"http://127.0.0.1:5391"},data:{sha256:"a".repeat(64)}});
 assert.notEqual(response.status(),200);
 checks.push("ordinary server does not provide local GPS authorization");
 await page.goto("http://127.0.0.1:5391/assessment?view=energy");
 await page.getByText("政策影响与优化结果",{exact:true}).waitFor();
 checks.push("archived energy assessment");
 assert.deepEqual(errors,[]);
}finally{
 await fs.writeFile("../docs/real-gps-local-test/evidence/normal-browser.json",JSON.stringify({checks,errors,browser:browser.version()},null,2));
 await browser.close();
}
