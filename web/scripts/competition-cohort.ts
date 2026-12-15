// Complete predeclared factorial: emit every request including unsupported and infeasible cases.
import fs from "node:fs";
import path from "node:path";
import {buildGraph} from "../src/demo/DemoOdSchedule";
import {dailyRules,defaultDailyInput} from "../src/simulation/daily";
import {defaults,pairs,planScenarios,type Request} from "../src/competition/planner";
const root=process.cwd();
const read=(name:string)=>JSON.parse(fs.readFileSync(path.join(root,"public/geo",name),"utf8"));
const net=read("citywide-network.json"),regions=read("regions.geojson").features;
const graph=buildGraph(net,read("citywide-roads.geojson"));
const times=[6*3600+50*60,9*3600,18*3600+45*60,23*3600+50*60];
const geography=["跨区去程","跨区返程","通道","限行面内终点","东湖附近","杨春湖附近","东西湖附近","江夏纸坊附近"];
const rates={light:{fuel:14,electric:52},medium:{fuel:24,electric:100},heavy:{fuel:34,electric:148}};
const variations:Record<string,(q:Request)=>Partial<Request>>={
 reference:()=>({}),loadHigh:q=>({baseRate:q.baseRate*1.25}),factorLow:q=>({carbonFactor:q.carbonFactor*.8}),factorHigh:q=>({carbonFactor:q.carbonFactor*1.2}),
 idleUse:q=>({idleRate:q.energy==="fuel"?2:4}),flatSpeed:()=>({speedPenalty:0}),tightDelivery:()=>({deadline:25}),fixedDispatch:()=>({window:0})
};
const out=path.resolve(root,"../docs/competition-upgrade/round2");
fs.mkdirSync(out,{recursive:true});
const rows=[];
for(let pair=0;pair<pairs.length;pair++)for(const vehicleClass of ["light","medium","heavy"] as const)for(const energy of ["fuel","electric"] as const)for(const departure of times){
 const seed={...defaults,pair,vehicleClass,energy,departure,baseRate:rates[vehicleClass][energy],carbonFactor:energy==="fuel"?2.65:.55};
 for(const [variant,adjust] of Object.entries(variations)){
  const q={...seed,...adjust(seed)};
  const rules=dailyRules(regions,{...defaultDailyInput,date:q.date,policyStart:q.startHour,policyEnd:q.endHour});
  const r=planScenarios(graph,q,rules,net.version);
  rows.push({task:[pair,vehicleClass,energy,departure].join("/"),geography:geography[pair],variant,request:q,ms:r.searchMs,cache:r.cacheHit,
    outcomes:r.outcomes.map(o=>{const p=o.plan;return p?{scenario:o.name,km:p.distanceKm,driveS:p.driveS,waitS:p.waitS,totalS:p.driveS+p.waitS,
     fuelL:energy==="fuel"?p.energy:0,electricKwh:energy==="electric"?p.energy:0,kg:p.kg,waitEnergy:p.waitEnergy}:{scenario:o.name,unavailable:true,reasons:o.reasons};})});
 }
}
fs.writeFileSync(path.join(out,"cohort.json"),JSON.stringify({network:net.version,method:"finite-v2",times,rates,pairs,rows}));
console.log(rows.length+" request variants");
