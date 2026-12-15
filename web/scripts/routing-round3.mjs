import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { createServer } from "vite";

const [version, trial] = process.argv.slice(2);
assert.ok(["before","after"].includes(version) && /^(1|2|3|profile|scenarios)$/.test(trial));
const output = "../docs/optimization/round3";
const resultsDir = process.argv.includes("--lod1") ? "../docs/3d-city-sandbox/lod1-release/evidence" : process.argv.includes("--hanyang") ? "../docs/3d-city-sandbox/evidence-p1" : process.argv.includes("--p01") ? "../docs/3d-city-sandbox/evidence-p01" : output;
const read = p => JSON.parse(readFileSync(p, "utf8"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const sources = ["competition/planner.ts","competition/departureEvents.ts","simulation/policy.ts"];
const code = Object.fromEntries(sources.map(f => ["/src/"+f, readFileSync(version === "before"
  ? output+"/before-source/"+f.split("/").pop()+".txt" : "src/"+f,"utf8")]));
const server = await createServer({configFile:false,envFile:false,appType:"custom",
  server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},
  plugins:[{name:"replay-v3",enforce:"pre",load(id) {
    return Object.entries(code).find(([path]) => id.replaceAll("\\","/").endsWith(path))?.[1];
  }}]});
try {
  const {planScenarios,newRequest} = await server.ssrLoadModule("/src/competition/planner.ts");
  const {buildGraph} = await server.ssrLoadModule("/src/demo/DemoOdSchedule.ts");
  const {dailyRules,defaultDailyInput} = await server.ssrLoadModule("/src/simulation/daily.ts");
  const net=read("public/geo/citywide-network.json");
  const graph=buildGraph(net,read("public/geo/citywide-roads.geojson"));
  const regions=read("public/geo/regions.geojson").features;
  const rules=dailyRules(regions,defaultDailyInput);
  if (trial === "scenarios") {
    const {runScenarios} = await import("./routing-round3-scenarios.mjs");
    const {nearbyRoads,missingRoadReason} = await server.ssrLoadModule("/src/competition/mapAccess.ts");
    const result=runScenarios({planScenarios,newRequest,graph,net,regions,dailyRules,defaultDailyInput,nearbyRoads,missingRoadReason});
    writeFileSync(output+"/"+version+"-scenarios.json",JSON.stringify(result));
  } else {
    const reference=read("../docs/optimization/round2/runs.json");
    if (process.argv.includes("--p01")) {
      const archive="../docs/algorithm-correction/evidence/experiment.json";
      assert.equal(hash(readFileSync(archive)),reference.metadata.archiveSha256);
      assert.equal(reference.records.length,192);
      assert.deepEqual(read(archive).records.map(r=>[r.task,r.input]),reference.records.map(r=>[r.task,r.input]));
    }
    const records=[];
    const ms=[];
    for (const {task,input,v3} of reference.records) {
      let popped=0, repeated=0, scoped=new Set();
      const study=trial==="profile" ? {transitions:5000,milliseconds:5000,
        onDeparture(){scoped=new Set();},
        onExpand(node,arc,time,meters){popped++;const key=JSON.stringify([node,arc,time,meters]);
          if(scoped.has(key)) repeated++; else scoped.add(key);}
      } : undefined;
      const r=planScenarios(graph,{...input,searchVersion:"event-label-v3"},rules,net.version,study);
      const plans=r.outcomes.map(({status,plan:p})=>({status,plan:p && {route:hash(JSON.stringify(p.edgeIds)),
        km:p.distanceKm,depart:p.depart,arrive:p.arrive,drive:p.driveS,wait:p.waitS,usage:p.energy,kg:p.kg}}));
      assert.deepEqual(plans,v3.outcomes.map(({status,plan})=>({status,plan})),task);
      ms.push(r.searchMs);
      records.push({task,ms:r.searchMs,solutionDigest:hash(JSON.stringify(plans)),
        feasible:plans.filter(x=>x.plan).length,search:r.outcomes.slice(1).map(o=>o.labelSearch),
        ...(study?{popped,repeated}:{})});
    }
    ms.sort((a,b)=>a-b);
    const search=records.flatMap(r=>r.search);
    const sum=(key)=>records.reduce((n,r)=>n+r[key],0);
    const summary={version,trial,node:process.version,cpu:cpus()[0].model,os:release(),
      sha256:Object.fromEntries(Object.entries(code).map(([k,v])=>[k,hash(v)])),tasks:records.length,
      successes:sum("feasible"),msP50:(ms[95]+ms[96])/2,msP95:ms[Math.ceil(ms.length*.95)-1],totalMs:sum("ms"),
      searches:search.length,reused:search.filter(x=>x.reusedZeroDeparture).length,
      budgets:search.filter(x=>x.stopped==="budget").length,timeouts:search.filter(x=>x.stopped==="timeout").length,
      ...(trial==="profile"?{popped:sum("popped"),repeated:sum("repeated")}:{})};
    writeFileSync(resultsDir+"/"+version+"-"+trial+".json",JSON.stringify({summary,records}));
    console.log(summary);
  }
} finally {await server.close();}
