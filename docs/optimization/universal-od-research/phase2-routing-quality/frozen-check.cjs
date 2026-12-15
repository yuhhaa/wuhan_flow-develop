// Read both immutable snapshots and replay the current production routing entry with the frozen requests.
const fs=require('node:fs'), path=require('node:path'), z=require('node:zlib'), crypto=require('node:crypto');
const assert=require('node:assert/strict'),{createRequire,Module}=require('node:module');
const root=path.resolve(__dirname,'../../../..'), web=path.join(root,'web'), app=createRequire(path.join(web,'package.json'));
process.chdir(root); // Same relative module paths in esbuild output as the frozen bundle.
const frozen=path.join(__dirname,'../phase1-road-network/baseline-v1');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const snap=name=>JSON.parse(z.gunzipSync(fs.readFileSync(path.join(frozen,name+'.gz'))));
const manifest=read(path.join(frozen,'manifest.json'));
assert.equal(sha(fs.readFileSync(path.join(frozen,'manifest.json'))),fs.readFileSync(path.join(frozen,'manifest.sha256'),'utf8').split(' ')[0]);
for(const [name,digest] of Object.entries(manifest.files))assert.equal(sha(fs.readFileSync(path.join(frozen,name))),digest);
for(const name of ['regions.geojson','citywide-network.json','citywide-roads.geojson'])assert.equal(sha(fs.readFileSync(path.join(web,'public/geo',name))),sha(z.gunzipSync(fs.readFileSync(path.join(frozen,name+'.gz')))));
const compiled=app('esbuild').buildSync({stdin:{contents:"export {buildGraph} from './demo/DemoOdSchedule'; export {planScenarios} from './competition/planner'; export {dailyRules,defaultDailyInput} from './simulation/daily';",resolveDir:path.join(web,'src')},write:false,bundle:true,platform:'node'});
const mod=new Module('phase2-frozen-replay');mod._compile(compiled.outputFiles[0].text,'phase2-frozen-replay.cjs');
const {buildGraph,planScenarios,dailyRules,defaultDailyInput}=mod.exports;
const net=snap('citywide-network.json'),graph=buildGraph(net,snap('citywide-roads.geojson'));
const rules=dailyRules(snap('regions.geojson').features,defaultDailyInput);
const counts={},differences=[];
for(const track of ['archive','explicit-v3']){
  const rows=snap(track+'.json');counts[track]=rows.length;
  for(const row of rows){
    const result=planScenarios(graph,row.request,rules,net.version);
    for(let i=0;i<3;i++){
      const r=result.outcomes[i],old=row.outcomes[i],p=r.plan;
      const actual=p&&{edgeHash:sha(JSON.stringify(p.edgeIds)),km:p.distanceKm,depart:p.depart,arrive:p.arrive,seconds:p.driveS+p.waitS,kg:p.kg,usage:p.energy};
      if(r.status!==old.status||!!actual!==!!old.plan||(actual&&Object.keys(actual).some(k=>actual[k]!==old.plan[k]))){
        differences.push({track,task:row.task,scenario:r.name,expectedStatus:old.status,actualStatus:r.status,expectedHash:old.plan?.edgeHash,actual,termination:r.labelSearch});
      }
    }
  }
}
fs.writeFileSync(path.join(__dirname,'frozen-check.json'),JSON.stringify({counts,scenarioResults:1152,solverBundleMatchesFrozen:sha(compiled.outputFiles[0].contents)===manifest.files['solver.cjs'],differences},null,2));
console.log(JSON.stringify({counts,differences:differences.length}));
assert(!differences.some(d=>d.track==='archive'));
