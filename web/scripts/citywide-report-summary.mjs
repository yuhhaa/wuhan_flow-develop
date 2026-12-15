import fs from 'node:fs';
const root='../docs/screenshots/citywide-fix/';
for(const filename of ['before-384-network.json','after-384.json','after-2000.json']){if(!fs.existsSync(root+filename))continue;const p=JSON.parse(fs.readFileSync(root+filename));console.log(filename,p.runs.map(r=>({cache:r.cache,shell:r.shellMs,slice:r.firstSliceMs,stats:r.statsMs,heapMB:Math.round(r.heap/1e6),raf:r.playback?.fps,render:r.rendering?.submittedFramesPerSecond})));}
const b=JSON.parse(fs.readFileSync(root+'business-acceptance.json'));
console.log('Business',b.checks,b.failure,'movementIDs',b.movements?.filter(m=>m.pixels>.1).length);
console.log('crossing',b.crossing&&{id:b.crossing.vehicle,times:b.crossing.times,frames:b.crossing.frames?.map(f=>({time:f.time,present:f.heads.filter(p=>p.representativeId===b.crossing.vehicle||p.id===b.crossing.vehicle).map(p=>({id:p.id,pos:p.position}))}))});
console.log('regions',b.regions?.map(r=>({selected:r.selected,global:r.globalVehicles,region:r.regionalVehicles,heads:r.heads.length,world:r.worldQuery,time:r.time})));
