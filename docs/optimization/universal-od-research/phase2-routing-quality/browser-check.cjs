const {chromium}=require('node:module').createRequire(require('node:path').resolve(__dirname,'../../../../web/package.json'))('@playwright/test');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const gallery=path.join(__dirname,'route-comparison-gallery');
async function main(){
  fs.mkdirSync(gallery,{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
    const errors=[],timings=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:5392/routing');
    const view=page.frameLocator('iframe'), by=id=>view.locator('#'+id);
    await by('origin').getByRole('button',{name:'确认起点方向'}).waitFor();
    await by('origin').getByRole('button',{name:'确认起点方向'}).click();
    assert(await by('plan').isDisabled());
    await by('destination').getByRole('button',{name:'确认终点方向'}).click();
    const calc=async()=>{
      const before=performance.now();
      await by('plan').click();
      await by('tabs').getByText('S2',{exact:true}).waitFor();
      return performance.now()-before;
    };
    timings.push(await calc());
    const normalized=async()=>JSON.parse(await view.locator('#rulejson').inputValue());
    const records={};
    for(const scenario of ['S0','S1','S2']){
      await by('tabs').getByText(scenario,{exact:true}).click();
      records[scenario]=await by('result').innerText();
      assert.match(records[scenario],scenario==='S1'?/285.34/:/190.13/);
      await by('edge-0').click();assert.match(await by('edge-detail').innerText(),/way\//);
      if(scenario==='S1'){
        // Same fixed viewport as the gallery. Pick the midpoint of the east diversion on the map.
        await view.locator('.maplibregl-canvas').click({position:{x:584,y:305}});
        assert(!await by('edge-0').evaluate(e=>e.classList.contains('focus')),'map pick must select another verified edge');
        const event=page.waitForEvent('download');
        await by('result').getByRole('button',{name:'导出本次核验证据'}).click();
        const download=await event;
        const certificate=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
        assert.equal(certificate.scenarios.S1.routes.length,1);
        assert.match(certificate.scenarios.S1.routes[0].witnessSha256,/^[a-f0-9]{64}$/);
        assert.equal(certificate.request.origin.sid,228913);
        await by('edge-0').click();
      }
      await by('report').evaluate(e=>{e.scrollTop=0;});
      await view.locator('aside').evaluate(e=>{e.scrollTop=0;});
      await page.waitForTimeout(250);
      await page.screenshot({path:path.join(gallery,scenario+'.png')});
    }
    for(let i=0;i<29;i++)timings.push(await calc());
    await by('energy').selectOption('electric');assert.equal(await by('tabs').getByRole('button').count(),0);
    let intercepted=false;
    await page.route('**/phase2/plan',async route=>{
      const response=await route.fetch();intercepted=true;
      await new Promise(resolve=>setTimeout(resolve,400));await route.fulfill({response});
    });
    await by('plan').click();await by('date').fill('2026-10-26');await page.waitForTimeout(1000);
    assert(intercepted);assert.equal(await by('tabs').getByRole('button').count(),0);
    await by('preset').selectOption({label:'新洲 · 权限待核'});await by('load').click();
    await by('origin').locator('p').filter({hasText:'明确准入 0'}).waitFor();
    assert(await by('plan').isDisabled());
    await view.locator('aside').evaluate(e=>{e.scrollTop=0;});await page.screenshot({path:path.join(gallery,'xinzhou.png')});
    await page.getByRole('link',{name:'道路覆盖工作台'}).click();await by('mapTitle').getByText('武汉道路覆盖').waitFor();
    await by('district').selectOption({label:'新洲区'});await by('layer').selectOption('unknown');
    await page.waitForTimeout(400);await page.screenshot({path:path.join(gallery,'coverage.png')});
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(gallery,'edge-check.json'),JSON.stringify({browser:browser.version(),size:[1440,900],dpr:1,records,errors,checks:['explicit endpoint confirmations','S0/S1/S2 displayed distances','click directed edge','energy invalidation','late response ignored','Xinzhou permission gate','district map'],browserMs:timings,ruleIds:(await normalized()).map(r=>r.id)},null,2));
    console.log('Edge OK',browser.version(),timings.length);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
