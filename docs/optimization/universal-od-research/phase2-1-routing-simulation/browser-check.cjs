const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const web=require('node:module').createRequire(path.resolve(__dirname,'../../../../web/package.json'));
const {chromium}=web('@playwright/test');
const gallery=path.join(__dirname,'gallery');
async function main(){
  fs.mkdirSync(gallery,{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1500,height:960},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    const view=page.frameLocator('iframe'), by=id=>view.locator('#'+id);
    await page.goto('http://127.0.0.1:5394/routing');
    const waitOption=side=>by(side).locator('option').nth(1).waitFor({state:'attached'});
    const confirm=async()=>{for(const side of ['origin','destination']){
      await by(side).getByRole('button',{name:side==='origin'?'确认起点方向':'确认终点方向'}).click();}};
    const plan=async()=>{
      const response=page.waitForResponse(r=>r.url().endsWith('/phase21/plan'));
      await by('plan').click();const res=await response;assert.equal(res.status(),200);
      const data=await res.json();await by('tabs').getByText('S1',{exact:true}).waitFor();
      return data;
    };
    const tab=async s=>by('tabs').getByRole('button',{name:s,exact:s!=='S2'}).click();
    const screenshot=async name=>{
      await by('report').evaluate(e=>e.scrollTop=0);
      await view.locator('aside').evaluate(e=>e.scrollTop=0);
      await page.waitForTimeout(300);
      const report=await by('report').boundingBox(),map=await by('map').boundingBox();
      assert(report.y<900 && report.y+report.height<=962 && map.height<850,`report outside viewport: ${JSON.stringify({report,map})}`);
      await page.screenshot({path:path.join(gallery,name+'.png')});
    };
    const save=(name,data)=>fs.writeFileSync(path.join(gallery,name+'.json'),JSON.stringify(data));
    await confirm();const original=await plan();
    assert.equal(original.mode,'simulation');
    assert.equal(original.scenarios.S2.routes[0].wait,72);
    assert(original.scenarios.S0.routes[0].policyConflicts.length);
    for(const s of ['S0','S1','S2']){
      await tab(s);await screenshot('wuchang-'+s);
    }
    await by('result').getByText('播放行驶过程').click();
    await by('result').getByRole('slider').fill('5');
    await by('edge-0').click();
    assert.match(await by('edge-detail').innerText(),/way\//);
    const download=page.waitForEvent('download');
    await by('result').getByText('导出本次核验证据').click();
    const file=await download;await file.saveAs(path.join(gallery,'wuchang-edges.json'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(gallery,'wuchang-edges.json'))).requestSha256,original.requestSha256);
    await by('baseline').check(); await by('baseline').uncheck();
    await by('margin').fill('30');assert.equal(await by('tabs').getByRole('button').count(),0);
    assert.equal((await plan()).scenarios.S2.routes[0].wait,102);
    await by('margin').fill('60');assert.equal((await plan()).scenarios.S2.routes[0].wait,132);
    // Click two new positions on the visible road. No coordinate entry or replay hints.
    await by('preset').selectOption({label:'汉阳 · 桃花街同段'});await by('load').click();
    await waitOption('destination');await page.waitForTimeout(250);
    const canvas=view.locator('.maplibregl-canvas'),size=await canvas.boundingBox();
    for(const [side,sign] of [['origin',-1],['destination',1]]){
      await by(side).getByRole('button',{name:'地图取点'}).click();
      await canvas.click({position:{x:Math.round(size.width/2+sign*24),y:Math.round(size.height/2+sign*7)}});
      await waitOption(side);
      const choices=by(side).locator('select option');const labels=await choices.allTextContents();
      const idx=labels.findIndex(t=>t.includes('桃花街')&&t.includes('→')&&t.includes('有准入依据'));
      assert(idx>0,labels.join('/'));await by(side).locator('select').selectOption({index:idx});
    }
    await confirm();const free=await plan();assert(free.scenarios.S1.routes.length);save('free-pick',free);
    await tab('S1');await screenshot('free-pick');
    const clicks=[free.request.origin.point,free.request.destination.point];
    await by('accessMode').selectOption('strict');await page.waitForTimeout(350);
    assert(await by('plan').isDisabled());await confirm();const strict=await plan();
    assert.equal(strict.mode,'strict');
    assert.deepEqual([strict.request.origin.point,strict.request.destination.point],clicks);
    await by('accessMode').selectOption('simulation');
    for(const id of ['OD0095','OD0602','OD0363','OD1167','OD1154']){
      await by('caseId').fill(id);await by('loadCase').click();
      await by('notice').getByText('已载入原始条件和封存方向，请确认两端。').waitFor();
      if(id==='OD0095'){
        await by('accessMode').selectOption('strict');
        await by('switchSimulation').waitFor({state:'visible'});assert(await by('plan').isDisabled());
        await by('switchSimulation').click();
        await by('notice').getByText('请重新确认两端道路与方向。').waitFor();
      }
      await confirm();const replay=await plan();
      assert(replay.scenarios.S1.routes.length);
      const archived=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(__dirname,'evidence','witnesses',id+'-simulation.json.gz'))));
      assert.equal(replay.requestSha256,archived.requestSha256);
      assert.equal(replay.scenarios.S1.routes[0].witnessSha256,archived.scenarios.S1.routes[0].witnessSha256);
      await tab('S0');await screenshot(id+'-S0');await tab('S1');await screenshot(id+'-S1');
    }
    for(const id of ['OD0287','OD0529','OD0530']){
      const archive=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(__dirname,'evidence','witnesses',id+'-simulation.json.gz'))));
      const checked=await (await page.request.post('http://127.0.0.1:5394/phase21/plan',{data:archive.request})).json();
      assert.equal(checked.scenarios.S1.status,'infeasible_in_scope');
      assert.match(checked.scenarios.S1.searchTermination,/^fixed_(origin|destination)_policy_conflict$/);
    }
    let delayed=false;
    await page.route('**/phase21/plan',async route=>{
      const response=await route.fetch();delayed=true;await new Promise(r=>setTimeout(r,450));await route.fulfill({response});
    });
    await by('plan').click();await by('date').fill('2026-10-27');await page.waitForTimeout(2200);
    assert(delayed);assert.equal(await by('tabs').getByRole('button').count(),0);
    await page.getByRole('link',{name:'道路覆盖工作台'}).click();await by('mapTitle').getByText('武汉道路覆盖').waitFor();
    await by('district').selectOption({label:'新洲区'});await by('layer').selectOption('unknown');
    assert.deepEqual(errors,[]);save('edge-check',{browser:browser.version(),viewport:[1500,960],clicks,errors,
      checks:['two actual map clicks','strict re-confirmation','S0/S1/S2','playback and edge pick','download equality','margins 0/30/60','batch and UI witness hashes','stale response rejected','district coverage']});
    console.log('Edge',browser.version(),'passed',clicks);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

