import assert from "node:assert/strict";

export function runScenarios({planScenarios,newRequest,graph,net,regions,dailyRules,defaultDailyInput,nearbyRoads,missingRoadReason}) {
  // Entire directed segment inside LT-01. Both endpoints are published OSM node IDs.
  const from = "1880395955", to = "1880395953";
  const cases = [
    ["local",from,to,{departure:72000}],
    ["long-cross-district","4739304773","1230843737",{}],
    ["yangtze-bridge","316974432","1230843737",{}],
    ["wrong-direction-neighbours","1214508990","316974432",{departure:72000}],
    ["only-right-turn","12204915466","2401209671",{}],
    ["disconnected","4739304773","4513931652",{}],
    ["long-tight-deadline","4739304773","1230843737",{deadline:1}],
    ["before-start-occupancy",from,to,{departure:25199,window:0}],
    ["before-start-entry",from,to,{departure:25199,window:0},"entry"],
    ["at-start",from,to,{departure:25200,window:0}],
    ["after-start",from,to,{departure:25201,window:0}],
    ["before-release",from,to,{departure:68399}],
    ["at-release",from,to,{departure:68400}],
    ["after-release",from,to,{departure:68401}],
    ["last-day-midnight",from,to,{departure:86399,startHour:23,endHour:2,window:2}],
    ["next-day-release",from,to,{departure:86399,startHour:23,endHour:1,window:61}],
    ["heavy-diesel",from,to,{departure:36000,applicability:"heavy",vehicleClass:"heavy",baseRate:34}],
    ["light-exempt",from,to,{departure:36000,applicability:"heavy",vehicleClass:"light",baseRate:14}],
    ["heavy-electric",from,to,{departure:36000,vehicleClass:"heavy",energy:"electric",baseRate:112,carbonFactor:0.55}],
  ];
  const records = cases.map(([id,origin,destination,options,mode="occupancy"])=>{
    const q={...newRequest(),window:2,origin:"node:"+origin,destination:"node:"+destination,...options};
    const rules=dailyRules(regions,{...defaultDailyInput,policyStart:q.startHour,policyEnd:q.endHour,restriction:mode,date:q.date});
    if(q.applicability==="heavy") rules[0].vehicleClass=["heavy"];
    const result=planScenarios(graph,q,rules,net.version);
    return {id,origin,destination,mode,q,outcomes:result.outcomes.map(({status,plan:p,labelSearch})=>({
      status,stop:labelSearch?.stopped,plan:p && {km:p.distanceKm,depart:p.depart,arrive:p.arrive,usage:p.energy,kg:p.kg,edges:p.edgeIds}
    }))};
  });
  const point=[115,32];
  const snap={point,choices:nearbyRoads(graph,net,point),reason:missingRoadReason(net,point)};
  assert.equal(snap.choices.length,0);
  assert.match(snap.reason,/未覆盖/);
  return {network:net.version,records,snap};
}
