// Run in web/. Synthetic archive inputs only. No change to production limits.
import { createServer } from "vite";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { cpus, release } from "node:os";
import assert from "node:assert/strict";

const dir = "../docs/optimization/round2";
mkdirSync(dir, {recursive:true});
const read = p => JSON.parse(readFileSync(p, "utf8"));
const save = (p,v) => writeFileSync(dir+"/"+p, JSON.stringify(v,null,2));
const hash = v => createHash("sha256").update(v).digest("hex");
const archive = "../docs/algorithm-correction/evidence/experiment.json";
const ref = read(archive);
const server = await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true},appType:"custom"});
try {
  const {planScenarios} = await server.ssrLoadModule("/src/competition/planner.ts");
  const {buildGraph} = await server.ssrLoadModule("/src/demo/DemoOdSchedule.ts");
  const {dailyRules,defaultDailyInput} = await server.ssrLoadModule("/src/simulation/daily.ts");
  const net = read("public/geo/citywide-network.json"), roads = read("public/geo/citywide-roads.geojson");
  const regions = read("public/geo/regions.geojson").features;
  assert.equal(net.sourceSha256,ref.sourceSha256);
  assert.equal(ref.records.length,192);
  const contexts = [2,3].map(()=>({graph:buildGraph(net,roads),rules:dailyRules(regions,defaultDailyInput)}));
  const routes = {};
  function run(q, v, study) {
    const {graph,rules} = contexts[v-2];
    const r = planScenarios(graph,{...q,searchVersion:"event-label-v"+v},rules,net.version,study);
    return {ms:r.searchMs, cacheHit:r.cacheHit, policy:r.policyVersion, method:r.method,
      departures:r.searchScope.departureOffsetsSeconds, candidates:r.candidates, timing:r.timingEvidence,
      outcomes:r.outcomes.map(({plan:p,status,reasons,labelSearch})=>{
        const route = p && hash(JSON.stringify(p.edgeIds));
        if (p) routes[route] = p.edgeIds;
        return {status,reasons,search:labelSearch,plan:p && {route,km:p.distanceKm,depart:p.depart,
          arrive:p.arrive,drive:p.driveS,wait:p.waitS,usage:p.energy,kg:p.kg}};
      })};
  }
  const records = ref.records.map(({task,input,od},i)=>{
    const results = {};
    for (const v of i%2 ? [3,2] : [2,3]) results["v"+v]=run(input,v);
    return {task,input,od,...results};
  });
  const metadata = {network:net.version,sourceSha256:net.sourceSha256,archiveSha256:hash(readFileSync(archive)),
    assets:Object.fromEntries(["citywide-network.json","citywide-roads.geojson","regions.geojson"].map(f=>[f,hash(readFileSync("public/geo/"+f))])),
    node:process.version, cpu:cpus()[0].model, os:release(),seed:ref.seed,
    largeLimits:{transitions:5000,milliseconds:120}, order:"alternating versions, separate graph/rule caches, serial tasks"};
  save("runs.json",{metadata,records});
  const pair = ref.records.find(r=>r.task==="0/medium/fuel/67500");
  save("margins.json",[0,30,60,120].map(releaseMarginS=>{
    const input = {...pair.input,releaseMarginS};
    return {input,od:pair.od,result:run(input,3)};
  }));
  const trials=[];
  for (const task of [pair.task,"1/medium/fuel/67500","2/medium/fuel/67500","3/medium/fuel/32400"]) {
    const {input,od} = ref.records.find(r=>r.task===task);
    for (const transitions of [1000,5000,20000]) {
      const limits={transitions,milliseconds:3000};
      const samples=Array.from({length:3},()=>run(input,3,limits));
      const nodes=new Map(), states=new Set();
      let visits=0, departureKey="";
      const rejected={};
      const profiled=run(input,3,{...limits,onDeparture(name,time){departureKey=name+"/"+time;},
        onReject(reason){rejected[reason]=(rejected[reason]??0)+1;}, onExpand(node,arc,time,meters){
        visits++;nodes.set(node,(nodes.get(node)??0)+1);states.add([departureKey,arc,time,meters].join("/"));
      }});
      trials.push({task,input,od,limits,samples,profiled,profile:{visits,uniqueNodes:nodes.size,
        rejected,uniqueScopedIncomingTimeMeters:states.size,topNodes:[...nodes].sort((a,b)=>b[1]-a[1]).slice(0,5)}});
    }
  }
  save("budgets.json",trials);
  save("routes.json",routes);
  console.log(records.length,"task pairs,",Object.keys(routes).length,"distinct directed routes,",trials.length,"budget cells");
} finally { await server.close(); }
