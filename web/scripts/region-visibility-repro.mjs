import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve('../docs/screenshots/overview-motion-date-region/before-region');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({channel:'msedge', headless:true, args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page = await browser.newPage({viewport:{width:1440,height:900}});
const report = {errors:[], selections:[]};
page.on('pageerror', error => report.errors.push(error.message));
try {
  await page.goto(process.env.CHECK_URL || 'http://127.0.0.1:5192/workspace');
  await page.waitForFunction(() => document.querySelector('.map-canvas')?.__wuhanApp?.getState().snapshot?.odSchedule?.daily, {timeout:180000});
  await page.waitForFunction(() => document.querySelector('.map-canvas').__wuhanMap?.getLayer('selected-line'));
  for (const code of ['LT-01','LT-02']) {
    await page.evaluate(code => {
      const e=document.querySelector('.map-canvas');
      e.__wuhanClock.pause();
      e.__wuhanApp.getState().setStyle({regions:false,roadLightingMode:'manual'});
      e.__wuhanApp.getState().setFilter({regions:[code]});
      e.__wuhanApp.getState().focus(code);
    }, code);
    await page.waitForFunction(() => ['ready','partial','empty'].includes(document.querySelector('.map-canvas').__wuhanApp.getState().status));
    await page.waitForTimeout(1800);
    report.selections.push(await page.evaluate(() => {
      const e=document.querySelector('.map-canvas'), m=e.__wuhanMap, s=e.__wuhanApp.getState();
      const ids=m.getStyle().layers.map(l=>l.id);
      return {selected:s.filter.regions,query:s.snapshot.query_id,fill:m.getPaintProperty('selected-fill','fill-opacity'),line: {color:m.getPaintProperty('selected-line','line-color'),width:m.getPaintProperty('selected-line','line-width'),opacity:m.getPaintProperty('selected-line','line-opacity'),dash:m.getPaintProperty('selected-line','line-dasharray')},fillOrder:ids.indexOf('selected-fill'),lineOrder:ids.indexOf('selected-line'),buildingOrder:ids.indexOf('buildings'),reference:m.getLayoutProperty('region-boundary','visibility'),zoom:m.getZoom(),pitch:m.getPitch()};
    }));
    await page.screenshot({path:path.join(out,code+'.png')});
  }
  expect(report.selections).toHaveLength(2);
} finally {
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
