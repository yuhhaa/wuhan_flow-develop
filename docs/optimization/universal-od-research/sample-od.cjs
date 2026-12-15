// Run from any directory with the repository's web dependencies installed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../..');
const app = createRequire(path.join(root, 'web/package.json'));
const inside = app('@turf/boolean-point-in-polygon').booleanPointInPolygon;
const bundle = fs.mkdtempSync(path.join(os.tmpdir(), 'wuhan-od-'));
const graphCode = path.join(bundle, 'graph.cjs');
app('esbuild').buildSync({stdin:{contents:"export {buildGraph} from './demo/DemoOdSchedule'; export {nearbyRoads} from './competition/mapAccess'",resolveDir:path.join(root,'web/src')},bundle:true,platform:'node',outfile:graphCode});
const {buildGraph,nearbyRoads} = require(graphCode);
fs.unlinkSync(graphCode);
fs.rmdirSync(bundle);
const files = {};
function read(name, file) {
  const bytes = fs.readFileSync(path.resolve(root,file));
  files[name] = crypto.createHash('sha256').update(bytes).digest('hex');
  return JSON.parse(bytes);
}
const net = read('network','web/public/geo/citywide-network.json');
const graph = buildGraph(net,read('roads','web/public/geo/citywide-roads.geojson'));
const districts = read('districts','tmp/terrain-water-audit/districts.json');
const zones = read('zones','web/public/geo/regions.geojson').features.filter(f=>['MultiPolygon','Polygon'].includes(f.geometry.type));
const old = read('historical',process.argv[2] || 'D:/school/车流/论文/research/policy_tdsp/benchmarks/wuhan_graph.json');
const areas = Object.keys(districts).sort();
function framed(g) {
  const coords = g.coordinates.flat(g.type==='MultiPolygon'?2:1);
  return {type:'Feature',geometry:g,properties:{},bbox:[
    Math.min(...coords.map(p=>p[0])), Math.min(...coords.map(p=>p[1])),
    Math.max(...coords.map(p=>p[0])), Math.max(...coords.map(p=>p[1]))]};
}
const polygons = areas.map(k=>framed(districts[k]));
const district = p=>areas[polygons.findIndex(g=>inside(p,g))];
let seed=20261211;
function pick(xs) {
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  return xs[Math.floor(seed/4294967296*xs.length)];
}
const tags = new Map(net.ways.map(w=>[w.id,w.tags]));
const parent=new Map();
function component(v) {
  if (!parent.has(v)) parent.set(v,v);
  while (v!==parent.get(v)) {
    parent.set(v,parent.get(parent.get(v)));
    v=parent.get(v);
  }
  return v;
}
for(const e of graph.arcs) parent.set(component(e.from),component(e.to));
const sizes={};
for(const n of parent.keys()) { const c=component(n); sizes[c]=(sizes[c]||0)+1; }
const usedWay=new Set(graph.arcs.map(e=>e.way));
const pool=Object.fromEntries(areas.map(k=>[k,[]]));
const all=[];
for(const e of graph.arcs){
  if(e.reverse && !e.oneway) continue;
  const p=e.a.map((x,i)=>(x+e.b[i])/2), d=district(p);
  if(!d) continue;
  const t=tags.get(e.way);
  const f={id:e.id,p,d,level:e.level,source:'production',component:component(e.from),oneway:e.oneway,
    bridge:!!t.bridge&&t.bridge!=='no',tunnel:!!t.tunnel&&t.tunnel!=='no',ramp:e.level.endsWith('_link'),name:t.name||''};
  all.push(f); pool[d].push(f);
}
const ref=Object.fromEntries(areas.map(d=>[d,[]]));
const seen=new Set();
for(const e of old.edges){
  if(seen.has(e.u)) continue;
  seen.add(e.u);
  const v=old.nodes[e.u],p=[v.x,v.y],d=district(p);
  if(d) ref[d].push({p,d,id:e.u,level:String(e.highway),source:'research-node'});
}
const rows=[];
const times=[0,25199,25200,28800,43200,67500,68399,68400,68401,82799,86399];
function add(a,b,kind,control) {
  if(!a||!b||a.id===b.id) throw Error('invalid pair '+kind);
  const pair=1+rows.length/2;
  for(const [o,d,reverse] of [[a,b,0],[b,a,1]]) rows.push({
    id:'OD'+String(rows.length+1).padStart(4,'0'),pair,reverse,stratum:kind,
    originDistrict:o.d,originLon:o.p[0].toFixed(7),originLat:o.p[1].toFixed(7),originRef:o.id,originSource:o.source,originClass:o.level,
    destinationDistrict:d.d,destinationLon:d.p[0].toFixed(7),destinationLat:d.p[1].toFixed(7),destinationRef:d.id,destinationSource:d.source,destinationClass:d.level,
    date:['2026-10-24','2026-10-25','2026-10-26'][Math.floor(pair/7)%3],departureS:times[pair%times.length],
    vehicleClass:['light','medium','heavy'][pair%3],energy:['fuel','electric'][Math.floor(pair/3)%2],
    policy:pair%4<2?'daily-all':'daily-heavy',windowMin:30,deadlineMin:90,maxDetourPct:60,control
  });
}
for(const [di,d] of areas.entries()){
  for(let j=0;j<40;j++){
    const dest=j<20?d:areas[(di+1+(j-20)%(areas.length-1))%areas.length];
    const source=(j%4===0&&ref[d].length)||!pool[d].length?ref[d]:pool[d];
    const target=(j%4===0&&ref[dest].length)||!pool[dest].length?ref[dest]:pool[dest];
    if(!source.length||!target.length) throw Error('no road sample: '+d+' / '+dest);
    const a=pick(source);
    let choices=target;
    if(j<10) choices=target.filter(b=>Math.hypot((a.p[0]-b.p[0])*96,(a.p[1]-b.p[1])*111)<=5 && a.id!==b.id);
    if(!choices.length) choices=target;
    let b=pick(choices);
    while(b.id===a.id) b=pick(target);
    add(a,b,j<10?'local-nearest-5km-if-available':j<20?'intradistrict':'interdistrict','verify-snap-and-path');
  }
}
const testZone=zones.find(f=>f.properties.code==='LT-01');
const special={
  oneway:all.filter(e=>e.oneway),bridge:all.filter(e=>e.bridge),tunnel:all.filter(e=>e.tunnel),
  residential:all.filter(e=>e.level==='residential'),service:all.filter(e=>e.level==='service'),
  primary:all.filter(e=>e.level==='primary'),motorway:all.filter(e=>e.level==='motorway'),
  interchangeRamp:all.filter(e=>e.ramp),yangtzeStructure:all.filter(e=>/长江/.test(e.name)&&(e.bridge||e.tunnel)),
  elevated:all.filter(e=>Number(tags.get(e.id.split(':')[0]).layer)>0),
  zoneInterior:all.filter(e=>inside(e.p,testZone)),
};
for(const [k,v] of Object.entries(special)){
  if(!v.length) throw Error('no tagged example: '+k);
  for(let i=0;i<4;i++){const a=pick(v);add(a,pick(pool[a.d].filter(b=>a.id!==b.id)),k,'verify-snap-and-path');}
}
for(let i=0;i<8;i++){
  const a=pick(all);const b=pick(all.filter(b=>b.component!==a.component));
  add(a,b,'disconnected','unreachable-if-both-directed-segments-confirmed');
}
for(const [x,y] of testZone.geometry.coordinates[0].filter((_,i)=>i%3===0).slice(0,4)){
  const d=district([x,y]);if(!d) continue;
  add({id:'LT-01-vertex-'+x,p:[x,y],d,source:'zone-boundary',level:'unknown'},pick(pool[d]),'boundary-click','verify-snap-before-geometry');
}
const groups=[['江岸区','武昌区'],['江汉区','汉阳区'],['汉阳区','武昌区']];
for(const [d,e] of groups) for(let i=0;i<6;i++) add(pick(pool[d]),pick(pool[e]),'three-towns-cross-bank','verify-crossing-structure-on-witness');
const csvValue=v=>'"'+String(v).replaceAll('"','""')+'"';
const csv=[Object.keys(rows[0]).join(','),...rows.map(r=>Object.values(r).map(csvValue).join(','))].join('\n')+'\n';
const xinzhouSnaps=[];
const inspected=new Set();
for(const r of rows){
  if(r.originDistrict!=='新洲区'||inspected.has(r.originRef)) continue;
  inspected.add(r.originRef);
  const choices=nearbyRoads(graph,net,[Number(r.originLon),Number(r.originLat)]);
  xinzhouSnaps.push({input:r.id,originRef:r.originRef,choiceCount:choices.length,nearestMeters:choices[0]?.meters??null});
}
const snapshot={seed:20261211,files,network:net.version,upstream:net.sourceSha256,
  xinzhouSnaps,
  inputWays:net.ways.length,allowedWays:usedWay.size,arcs:graph.arcs.length,nodes:parent.size,turnRelations:net.restrictions.length,
  rejectionLogCount:graph.rejected.length,weakComponents:Object.keys(sizes).length,largestWeakNodes:Math.max(...Object.values(sizes)),
  districts:Object.fromEntries(areas.map(d=>[d,{segmentMidpoints:pool[d].length,referenceOrigins:ref[d].length}])),
  rows:rows.length,distinctDirectedClicks:new Set(rows.map(r=>[r.originLon,r.originLat,r.destinationLon,r.destinationLat].join('|'))).size,
  strata:Object.fromEntries([...new Set(rows.map(r=>r.stratum))].map(k=>[k,rows.filter(r=>r.stratum===k).length])),
  csvSHA256:crypto.createHash('sha256').update(csv).digest('hex')};
fs.writeFileSync(path.join(__dirname,'od-inputs.csv'),csv);
fs.writeFileSync(path.join(__dirname,'snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
console.log(JSON.stringify(snapshot,null,2));
