// Offline only. Exact observations and candidate routes never enter an HTTP response.
import {sparseMatch} from './sparse_match';
import fs from "node:fs";
import path from "node:path";
import type { Roads } from "../../web/src/contracts";
import type { Arc, RoutingNetwork } from "../../web/src/demo/DemoOdSchedule";
import { createCandidateRouter } from "../../web/src/od/router";
import type { OdCandidate } from "../../web/src/od/contracts";
import { pathKm } from "../../web/src/emissions/DemoEmissionProvider";

type Point = [number,number];
type Track = {times:number[];observed:Point[];restored:Point[]};
type Candidate={track:number;start:number;end:number};
const scaleX=96000,scaleY=111200,cell=65;
const xy=(p:number[])=>[p[0]*scaleX,p[1]*scaleY];
function projection(p:number[],a:number[],b:number[]){
 const dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy;
 const u=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0;
 return {u,x:a[0]+u*dx,y:a[1]+u*dy};
}
export function run(root:string,folder:string, sparse=false){
 const read=(name:string)=>JSON.parse(fs.readFileSync(name,"utf8"));
 const net:RoutingNetwork=read(path.join(root,"web/public/geo/citywide-network.json"));
 const roads:Roads=read(path.join(root,"web/public/geo/citywide-roads.geojson"));
 const input:{source:string;tracks:Track[];candidates:Candidate[]}=read(path.join(folder,"tracks.json"));
 const router=createCandidateRouter(net,roads);
 const ground=new Set(net.ways.filter(w=>(!w.tags.layer||w.tags.layer==="0")&&!w.tags.level&&(!w.tags.bridge||w.tags.bridge==="no")&&(!w.tags.tunnel||w.tags.tunnel==="no")).map(w=>w.id));
 const cells=new Map<string,Arc[]>();
 for(const arc of router.graph.arcs){
  if(!ground.has(arc.way))continue;
  const a=xy(arc.a),b=xy(arc.b);
  for(let x=Math.floor((Math.min(a[0],b[0])-25)/cell);x<=Math.floor((Math.max(a[0],b[0])+25)/cell);x++)
   for(let y=Math.floor((Math.min(a[1],b[1])-25)/cell);y<=Math.floor((Math.max(a[1],b[1])+25)/cell);y++){
    const key=x+":"+y;let arr=cells.get(key);if(!arr){arr=[];cells.set(key,arr);}arr.push(arc);
   }
 }
 if(sparse){
  const candidates=(p:number[])=>{const v=xy(p);return (cells.get(Math.floor(v[0]/cell)+':'+Math.floor(v[1]/cell))??[]).map(arc=>{const pr=projection(v,xy(arc.a),xy(arc.b));return {arc,u:pr.u,distance:Math.hypot(pr.x-v[0],pr.y-v[1])};}).filter(s=>s.distance<=25).sort((a,b)=>a.distance-b.distance||a.arc.id.localeCompare(b.arc.id)).slice(0,4);};
  const windows=[];
  for(const [trackId,t] of input.tracks.entries())for(const stride of [3,6])for(let i=0;i+3*stride<t.times.length;i+=4*stride){
    const ids=[0,1,2,3].map(k=>i+k*stride);
    const result=sparseMatch(router.graph,ids.map(j=>t.observed[j]),ids.map(j=>t.times[j]),candidates,(a,b)=>pathKm([a,b])*1000);
    windows.push({trackId,start:i,stride,...result});
  }
  fs.writeFileSync(path.join(folder,'sparse-candidates.json'),JSON.stringify({source:'provisional_sparse_match',windows}));
 }
 const stats={intervals:0,matched:0,gapOrSpeed:0,shortDisplacement:0,noAlignedRoad:0,ambiguous:0,disconnected:0};
 // Accept only individually supported intervals; no concatenation across discarded observations.
 function snap(p:Point,dx:number,dy:number,len:number){
  const v=xy(p);
  const hits=[];
  for(const arc of cells.get(Math.floor(v[0]/cell)+":"+Math.floor(v[1]/cell))||[]){
   const a=xy(arc.a),b=xy(arc.b),vx=b[0]-a[0],vy=b[1]-a[1];
   if((vx*dx+vy*dy)/(Math.hypot(vx,vy)*len)<Math.cos(Math.PI/4))continue;
   const pr=projection(v,a,b),dist=Math.hypot(pr.x-v[0],pr.y-v[1]);
   if(dist<=25)hits.push({arc,u:pr.u,p:[pr.x/scaleX,pr.y/scaleY],dist});
  }
  hits.sort((a,b)=>a.dist-b.dist);
  if(!hits.length)return {reason:"noAlignedRoad" as const};
  if(hits.length>1&&hits[1].dist-hits[0].dist<5)return {reason:"ambiguous" as const};
  return {hit:hits[0]};
 }
 const matched=input.tracks.map(track=>{
  const parts=[];
  for(let i=1;i<track.observed.length;i++){
   stats.intervals++;
   const a=xy(track.observed[i-1]),b=xy(track.observed[i]),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
   const dt=(track.times[i]-track.times[i-1])/1e6;
   if(dt<=0||dt>120||len/dt*3.6>110){stats.gapOrSpeed++;continue;}
   if(len<10){stats.shortDisplacement++;continue;}
   const left=snap(track.observed[i-1],dx,dy,len),right=snap(track.observed[i],dx,dy,len);
   if(!left.hit||!right.hit){stats[left.reason??right.reason!]++;continue;}
   const s=left.hit,e=right.hit,same=s.arc.id===e.arc.id;
   if(same?e.u<=s.u:(s.arc.to!==e.arc.from||!router.graph.allowed(s.arc,e.arc))){stats.disconnected++;continue;}
   const geom=same?[s.p,e.p]:[s.p,s.arc.b,e.p];
   if(pathKm(geom)*1000>Math.min(110*dt/3.6,len*1.6+20)){stats.disconnected++;continue;}
   parts.push({from:i-1,to:i,path:geom,edges:same?[s.arc.id]:[s.arc.id,e.arc.id]});stats.matched++;
  }
  return parts;
 });
 const routes=input.candidates.map((c,i)=>{
  const t=input.tracks[c.track],origin=t.restored[c.start],destination=t.restored[c.end];
  const od:OdCandidate={candidateId:String(i),sourceKind:input.source==="synthetic_20261119"?"synthetic_test":"controlled_candidate",sourceBatch:"local-b4",
   origin,destination,departureObservedMs:t.times[c.start]/1000,arrivalObservedMs:t.times[c.end]/1000,straightLineDistanceM:pathKm([origin,destination])*1000,
   basicConnectionPass:true,blockReasons:[],rawTravelTrajectoryChecked:false};
  const r=router.route(od);
  return {...c,status:r.status,source:"routed_from_candidate_od",path:r.baselineRoute.length?[r.baselineRoute[0].path[0],...r.baselineRoute.map(e=>e.path[1])]:[]};
 });
 const outcomes:Record<string,number>={};for(const r of routes)outcomes[r.status]=(outcomes[r.status]||0)+1;
 fs.writeFileSync(path.join(folder,"roads.json"),JSON.stringify({network:net.version,source:"provisional_observation_road_match",matched,routes,stats,outcomes}));
}
