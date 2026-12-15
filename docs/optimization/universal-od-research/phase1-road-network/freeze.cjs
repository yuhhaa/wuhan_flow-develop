// Writes a new snapshot only. An existing snapshot is never opened for writing.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const z = require('node:zlib');
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const root = path.resolve(__dirname,'../../../..');
const web = path.join(root,'web');
const app = createRequire(path.join(web,'package.json'));
const dest = path.resolve(process.argv[2] || path.join(__dirname,'baseline-v1'));
fs.mkdirSync(dest);
const files = {};
const digest = bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function put(file,bytes) {
  fs.writeFileSync(path.join(dest,file),bytes,{flag:'wx'});
  files[file]=digest(bytes);
}
function input(file){
  const bytes=fs.readFileSync(path.join(root,file));
  put(path.basename(file)+'.gz',z.gzipSync(bytes));
  return JSON.parse(bytes);
}
const net=input('web/public/geo/citywide-network.json');
const roads=input('web/public/geo/citywide-roads.geojson');
const regions=input('web/public/geo/regions.geojson');
const archive=input('docs/algorithm-correction/evidence/experiment.json');
const compiled=app('esbuild').buildSync({stdin:{contents:
  "export {buildGraph} from './demo/DemoOdSchedule'; export {planScenarios} from './competition/planner'; export {dailyRules,defaultDailyInput} from './simulation/daily';",resolveDir:path.join(web,'src')},
  write:false,bundle:true,platform:'node',metafile:true});
put('solver.cjs',compiled.outputFiles[0].contents);
const {buildGraph,planScenarios,dailyRules,defaultDailyInput}=require(path.join(dest,'solver.cjs'));
const rules=dailyRules(regions.features,defaultDailyInput);
put('policy.json.gz',z.gzipSync(JSON.stringify(rules)));
const graph=buildGraph(net,roads);
assert.equal(archive.records.length,192);
for (const track of ['archive','explicit-v3']){
  const records=archive.records.map(({task,input,baseline})=>{
    const q=track==='explicit-v3'?{...input,searchVersion:'event-label-v3'}:input;
    const result=planScenarios(graph,q,rules,net.version);
    return {task,request:q,method:result.method,outcomes:result.outcomes.map(({name,status,plan,labelSearch},i)=>{
      const compact=plan?{edgeHash:digest(JSON.stringify(plan.edgeIds)),km:plan.distanceKm,
        depart:plan.depart,arrive:plan.arrive,seconds:plan.driveS+plan.waitS,kg:plan.kg,usage:plan.energy}:null;
      if(track==='archive'){
        assert.equal(!!compact,!!baseline[i]);
        if(compact) for(const k of Object.keys(compact)) assert.equal(compact[k],baseline[i][k]);
      }
      return {name,status,labelSearch,plan:plan&&{...compact,edgeIds:plan.edgeIds,timestamps:plan.timestamps,driveS:plan.driveS,waitS:plan.waitS}};
    })};
  });
  put(track+'.json.gz',z.gzipSync(JSON.stringify(records)));
}
put('manifest.json',JSON.stringify({schema:'wuhan-double-baseline-v1',network:net.version,
  cpu:os.cpus()[0].model,node:process.version,platform:os.platform(),snapshotUTC:new Date().toISOString(),
  policy:'dailyRules(regions.features, defaultDailyInput), as in reliability-frozen.test.ts',
  speed:'estimatedRoadSpeed by highway, encoded in solver.cjs',cost:'per-request factors in request; exact implementation in frozen bundle',
  objective:'S0/S1 requested time or distance; S2 estimated kg; ties within 1e-9 prefer earlier arrival',
  budget:'explicit v3 <=48 arcs: 100000 transitions/1800ms, else 5000/120ms; depot offsets, wall clock termination and traversal order from bundle',
  files:{...files}},null,2));
fs.writeFileSync(path.join(dest,'manifest.sha256'),files['manifest.json']+'  manifest.json\n',{flag:'wx'});
for (const name of fs.readdirSync(dest)) fs.chmodSync(path.join(dest,name),0o444);
console.log('frozen',dest,files['manifest.json']);
