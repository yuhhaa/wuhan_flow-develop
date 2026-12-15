import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createServer} from 'vite';
const fleet=Number(process.argv[2] || 384);
const catalog=JSON.parse(fs.readFileSync('src/simulation/prebuiltCatalog.json','utf8'));
const entry=catalog.manifests.find(m=>m.input.fleet===fleet);
if(!entry)throw Error('没有登记该规模的预生成包');
const manifest=JSON.parse(fs.readFileSync('public'+entry.url,'utf8'));
const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'error'});
try{
  const {decodeIndex}=await vite.ssrLoadModule('/src/simulation/prebuiltCodec.ts');
  const {interiorIntervals}=await vite.ssrLoadModule('/src/simulation/policy.ts');
  const read=name=>JSON.parse(gunzipSync(fs.readFileSync('public'+manifest.scenarios[name].index.url)));
  const metadata=name=>{
    const packed=read(name),daily=packed.metadata.daily,demands=new Map(daily.demands.map(d=>[d.id,d]));
    return {daily:{...daily,trips:daily.trips.map((trip,i)=>({...trip,pathEdgeIds:packed.tripPaths[packed.tripPathRefs[i]],vehicle:demands.get(trip.demandId)}))}};
  };
  const baseline=metadata('baseline'),packed=read('policy');
  const demands=new Map(packed.metadata.daily.demands.map(d=>[d.id,d]));
  const wanted=new Set(packed.metadata.daily.trips.filter(trip=>{
    const vehicle=demands.get(trip.demandId);
    return trip.status==='completed'&&trip.regions.includes('LT-01')&&vehicle.energyType==='electric'&&vehicle.vehicleClass!=='unknown'&&trip.departureTime>=7*3600&&trip.departureTime<19*3600;
  }).map(trip=>trip.tripId));
  const rows=packed.rows.filter(row=>wanted.has(row[1])),used=[...new Set(rows.map(row=>row[3]))],templateIds=new Map(used.map((id,i)=>[id,i]));
  const policy=decodeIndex({...packed,templates:used.map(id=>packed.templates[id]),rows:rows.map(row=>[...row.slice(0,3),templateIds.get(row[3]),...row.slice(4)])});
  const old=new Map(baseline.daily.trips.map(t=>[t.tripId,t]));
  const detours=policy.daily.trips.filter(t=>t.status==='completed'&&old.get(t.tripId)?.status==='completed'&&t.distanceKm>old.get(t.tripId).distanceKm+.05)
    .slice(0,8).map(t=>({vehicleId:t.vehicleId,tripId:t.tripId,origin:t.originNodeId,destination:t.destinationNodeId,
      baselineKm:old.get(t.tripId).distanceKm,policyKm:t.distanceKm,waitingSeconds:t.waitingSeconds,
      requestedDeparture:t.requestedDeparture,actualDeparture:t.departureTime,baselineEdges:old.get(t.tripId).pathEdgeIds,policyEdges:t.pathEdgeIds}));
  const region=JSON.parse(fs.readFileSync('public/geo/regions.geojson')).features.find(r=>r.properties.code==='LT-01');
  const paths=new Map();
  for(const segment of policy.segments)if(segment.trip_id){const list=paths.get(segment.trip_id)||[];list.push(segment);paths.set(segment.trip_id,list);}
  const crossings=[];
  for(const trip of policy.daily.trips){
    if(trip.status!=='completed'||trip.vehicle.energyType!=='electric'||trip.vehicle.vehicleClass==='unknown'||trip.departureTime<7*3600||trip.departureTime>=19*3600)continue;
    const segments=paths.get(trip.tripId)||[];
    const events=[];
    for(const segment of segments)for(let i=1;i<segment.path.length;i++){
      for(const [lo,hi] of interiorIntervals(segment.path[i-1],segment.path[i],region.geometry)){
        const a=segment.timestamps[i-1],b=segment.timestamps[i];
        events.push({enter:a+(b-a)*lo,exit:a+(b-a)*hi,edgeId:segment.edge_id,from:segment.path[i-1],to:segment.path[i]});
      }
    }
    const first=events[0],last=events.at(-1);
    if(first&&first.enter>trip.departureTime+10&&last.exit<trip.arrivalTime-10){
      crossings.push({vehicleId:trip.vehicleId,tripId:trip.tripId,departure:trip.departureTime,arrival:trip.arrivalTime,firstEntry:first,lastExit:last,pathEdgeIds:trip.pathEdgeIds});
      if(crossings.length>=4)break;
    }
  }
  const report={fleet,simulationVersion:policy.daily.simulationVersion,policyVersion:policy.daily.policyVersion,detours,crossings,
    exactSdMembership:'Source-way IDs plus preserved bridge/tunnel tags; surface candidates from 2D buffers are excluded.'};
  fs.writeFileSync(`../docs/screenshots/citywide-traffic/route-evidence-${fleet}.json`,JSON.stringify(report,null,2));
  const firstDetour=detours[0],firstCrossing=crossings[0];
  console.log(JSON.stringify({fleet,detours:detours.length,crossings:crossings.length,
    firstDetour:firstDetour?{vehicleId:firstDetour.vehicleId,tripId:firstDetour.tripId,baselineKm:firstDetour.baselineKm,policyKm:firstDetour.policyKm,actualDeparture:firstDetour.actualDeparture}:null,
    firstCrossing:firstCrossing?{vehicleId:firstCrossing.vehicleId,tripId:firstCrossing.tripId,departure:firstCrossing.departure,arrival:firstCrossing.arrival,entry:firstCrossing.firstEntry.enter,exit:firstCrossing.lastExit.exit}:null}));
}finally{await vite.close();}
