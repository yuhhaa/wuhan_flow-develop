import fs from 'node:fs/promises';
const file=process.argv[2]||'../docs/screenshots/citywide-traffic/independent-window-384/browser-report.json';
const report=JSON.parse(await fs.readFile(file,'utf8'));
console.log(JSON.stringify({completed:report.completed,fleet:report.fleet,errors:report.errors,
  initial:report.initial&&{indexReady:report.initial.indexReady,status:report.initial.status,fullSegments:report.initial.fullSegments,windowSegments:report.initial.windowSegments,vehicles:report.initial.metrics.vehicles},
  frames:report.frames?.map(f=>({time:f.time,indexReady:f.indexReady,heads:f.heads.length,window:f.window})),
  movementPairs:report.movements?.length,movingPairs:report.movements?.filter(m=>m.pixels>.1).length,maxPixels:Math.max(0,...(report.movements||[]).map(m=>m.pixels)),
  afterIndex:report.afterIndex&&{time:report.afterIndex.time,indexReady:report.afterIndex.indexReady,vehicles:report.afterIndex.metrics.vehicles,fullSegments:report.afterIndex.fullSegments},
  dates:report.dates?.map(d=>({date:d.date,origin:d.origin,time:d.time,vehicles:d.metrics.vehicles.value})),checks:report.checks,failure:report.failure},null,2));
