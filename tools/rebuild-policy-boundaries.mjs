import fs from 'node:fs';
import {readOsm} from './read-osm.mjs';
import {definitions,policy} from './policy-definitions.mjs';
import {singleRoadHighlight} from '../web/src/map/SingleRoadHighlight.ts';
const dir='tools/geo-source/policy',all=new Map();
if(fs.existsSync('tmp/policy-road-cache.json'))for(const way of JSON.parse(fs.readFileSync('tmp/policy-road-cache.json','utf8')))all.set(way.id,way);
else for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.osm')))for(const way of readOsm(dir+'/'+file).ways) if(way.tags.highway)all.set(way.id,way);
const allWays=[...all.values()];
const xy=p=>[p[0]*95700,p[1]*111200],key=p=>p.map(v=>v.toFixed(9)).join(',');
const distance=(a,b)=>Math.hypot((a[0]-b[0])*95700,(a[1]-b[1])*111200);
// OSM name:zh is an alias, not an instruction to discard the main name.
// Huangpu Street is stored as name=黄浦大街, name:zh=黄浦路 in this source.
const hasName=(w,names)=>names.some(name=>[w.tags.name,w.tags['name:zh'],w.tags.alt_name,w.tags.old_name]
 .filter(Boolean).flatMap(n=>n.split(';')).some(n=>n===name||n===name+'高架'||n===name+'辅路'||n===name+'地面层'));
const intersects=(a,b,c,d)=>{const dx=b[0]-a[0],dy=b[1]-a[1],ex=d[0]-c[0],ey=d[1]-c[1],det=dx*ey-dy*ex;if(Math.abs(det)<1e-18)return null;const t=((c[0]-a[0])*ey-(c[1]-a[1])*ex)/det,u=((c[0]-a[0])*dy-(c[1]-a[1])*dx)/det;return t>=-1e-9&&t<=1+1e-9&&u>=-1e-9&&u<=1+1e-9?{t:Math.max(0,Math.min(1,t)),u:Math.max(0,Math.min(1,u)),p:[a[0]+t*dx,a[1]+t*dy]}:null;};
function reconstruct(def,ways){
 const groups=def.roads.map(r=>{const names=Array.isArray(r)?r:[r];return ways.filter(w=>hasName(w,names)).flatMap(w=>w.coordinates.slice(1).map((b,i)=>({a:w.coordinates[i],b,way:w.id,cuts:[{t:0,p:w.coordinates[i]},{t:1,p:b}]})));});
 // Source-continuous unnamed junction/bridge chains were previously tested one
 // way at a time. A chain of several ways must be followed through its actual
 // nodes, never replaced by a straight endpoint chord. Boundary traversal is
 // cartographic (not a vehicle route or a claim that an overpass is turnable).
 const unnamed=allWays.filter(w=>!w.tags.name&&!w.tags['name:zh']&&
  /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(w.tags.highway)&&
  w.coordinates.some(p=>p[0]>=def.bbox[0]&&p[0]<=def.bbox[2]&&p[1]>=def.bbox[1]&&p[1]<=def.bbox[3]));
 const ug=new Map();
 for(const w of unnamed)for(let i=1;i<w.coordinates.length;i++)for(const [a,b] of [[w.coordinates[i-1],w.coordinates[i]],[w.coordinates[i],w.coordinates[i-1]]]){
  const k=key(a);ug.set(k,[...(ug.get(k)||[]),{a,b,way:w.id,to:key(b),d:distance(a,b)}]);
 }
 const bridges=(from,to)=>{
  const found=[];
  for(const start of from){
   if(!ug.has(start))continue;
   const queue=[{node:start,cost:0,path:[]}],best=new Map([[start,0]]);
   while(queue.length){queue.sort((a,b)=>b.cost-a.cost);const v=queue.pop();
    if(v.cost>800||v.cost>best.get(v.node))continue;
    if(v.cost>0&&to.has(v.node)&&v.node!==start){found.push(v.path);continue;}
    for(const arc of ug.get(v.node)||[]){const cost=v.cost+arc.d;if(cost>= (best.get(arc.to)??Infinity))continue;best.set(arc.to,cost);queue.push({node:arc.to,cost,path:[...v.path,arc]});}
   }
  }return found.flat();
 };
 const nodes=g=>new Set(g.flatMap(s=>[key(s.a),key(s.b)]));
 const add=(g,arcs)=>{const ids=new Set(g.map(s=>s.way+key(s.a)+key(s.b)));for(const s of arcs)if(!ids.has(s.way+key(s.a)+key(s.b))){ids.add(s.way+key(s.a)+key(s.b));g.push({...s,cuts:[{t:0,p:s.a},{t:1,p:s.b}]});}};
 for(let i=0;i<groups.length;i++){
  if(!groups[i].length) add(groups[i],bridges(nodes(groups[(i+groups.length-1)%groups.length]),nodes(groups[(i+1)%groups.length])));
  else add(groups[i],bridges(nodes(groups[i]),nodes(groups[i])));
 }
 // Policy outlines may pass through a real junction whose OSM connector has no
 // name. Use only source-node-connected major links, with a 300 m total bound;
 // never join merely nearby endpoints or create a chord across missing data.
 const namedNodes=groups.map(g=>new Set(g.flatMap(s=>[key(s.a),key(s.b)])));
 const connectors=allWays.filter(w=>!w.tags.name && (/_link$/.test(w.tags.highway)||['primary','secondary'].includes(w.tags.highway)) &&
   w.coordinates.slice(1).reduce((s,p,i)=>s+distance(p,w.coordinates[i]),0)<=200);
 const cg=new Map();
 for(const w of connectors)for(let i=1;i<w.coordinates.length;i++)for(const [a,b] of [[w.coordinates[i-1],w.coordinates[i]],[w.coordinates[i],w.coordinates[i-1]]]) {
   const k=key(a);cg.set(k,[...(cg.get(k)||[]),{a,b,to:key(b),way:w.id,d:distance(a,b)}]);
 }
 for(let i=0;i<groups.length;i++){
   const next=(i+1)%groups.length,used=new Map();
   for(const start of namedNodes[i]){
     if(!cg.has(start)||namedNodes[next].has(start))continue;
     const queue=[{node:start,cost:0,path:[]}],best=new Map([[start,0]]);
     while(queue.length){
       queue.sort((a,b)=>b.cost-a.cost);const v=queue.pop();
       if(v.cost>300||v.cost>best.get(v.node))continue;
       if(namedNodes[next].has(v.node)) {for(const arc of v.path)used.set(arc.way+key(arc.a)+key(arc.b),arc);break;}
       for(const arc of cg.get(v.node)||[]){const cost=v.cost+arc.d;if(cost>300||cost>=(best.get(arc.to)??Infinity))continue;best.set(arc.to,cost);queue.push({node:arc.to,cost,path:[...v.path,arc]});}
     }
   }
   for(const arc of used.values())for(const g of [groups[i],groups[next]])g.push({...arc,cuts:[{t:0,p:arc.a},{t:1,p:arc.b}]});
 }
 const junctions=groups.map(()=>new Map());
 for(let i=0;i<groups.length;i++){
  const next=(i+1)%groups.length;
  for(const a of groups[i])for(const b of groups[next]){
   if(a.way===b.way)continue;
   const hit=intersects(a.a,a.b,b.a,b.b);if(!hit)continue;
   junctions[i].set(key(hit.p),hit.p);a.cuts.push({t:hit.t,p:hit.p});b.cuts.push({t:hit.u,p:hit.p});
  }
 }
 const graphs=groups.map(segments=>{const graph=new Map();for(const segment of segments){const cuts=[...new Map(segment.cuts.map(c=>[c.t,c])).values()].sort((a,b)=>a.t-b.t);for(let i=1;i<cuts.length;i++){const a=cuts[i-1].p,b=cuts[i].p,d=distance(a,b);if(d<.0001)continue;for(const [from,to] of [[a,b],[b,a]]){const k=key(from);graph.set(k,[...(graph.get(k)||[]),{to:key(to),a:from,b:to,d,way:segment.way}]);}}}return graph;});
 // Include actual short source junction connectors only where their endpoints
 // attach to this named corridor. No geometric snapping or invented gap edge.
 graphs.forEach(graph=>{
   for(const w of allWays.filter(w=>!w.tags.name && (/_link$/.test(w.tags.highway)||['primary','secondary'].includes(w.tags.highway)))){
     const length=w.coordinates.slice(1).reduce((s,p,i)=>s+distance(p,w.coordinates[i]),0);
     if(length>200 || !graph.has(key(w.coordinates[0])) || !graph.has(key(w.coordinates.at(-1))))continue;
     for(let i=1;i<w.coordinates.length;i++) for(const [a,b] of [[w.coordinates[i-1],w.coordinates[i]],[w.coordinates[i],w.coordinates[i-1]]]){
       const k=key(a);graph.set(k,[...(graph.get(k)||[]),{to:key(b),a,b,d:distance(a,b),way:w.id}]);
     }
   }
 });
 const componentSizes=graphs.map(graph=>{
   const seen=new Set(),sizes=[];for(const node of graph.keys()){if(seen.has(node))continue;const stack=[node];let count=0;seen.add(node);while(stack.length){const n=stack.pop();count++;for(const arc of graph.get(n)||[])if(!seen.has(arc.to)){seen.add(arc.to);stack.push(arc.to);}}sizes.push(count);}return sizes.sort((a,b)=>b-a).slice(0,8);
 });
 const paths=graphs.map(()=>new Map());
 const route=(group,from,to)=>{
  const cache=paths[group],ck=from+'>'+to;if(cache.has(ck))return cache.get(ck);
  const graph=graphs[group],queue=[{node:from,cost:0,path:[]}],best=new Map([[from,0]]);
  while(queue.length){queue.sort((a,b)=>b.cost-a.cost);const v=queue.pop();if(v.cost>best.get(v.node))continue;if(v.node===to){cache.set(ck,v);return v;}for(const arc of graph.get(v.node)||[]){const cost=v.cost+arc.d;if(cost>50000||cost>=(best.get(arc.to)??Infinity))continue;best.set(arc.to,cost);queue.push({node:arc.to,cost,path:[...v.path,arc]});}}
  cache.set(ck,null);return null;
 };
 let solution=null;
 if(groups.length>1&&junctions.every(j=>j.size)) for(const [start] of junctions.at(-1)){
  let states=new Map([[start,{cost:0,path:[]}]]);
  for(let i=0;i<groups.length;i++){
   const next=new Map();for(const [from,state] of states)for(const [to] of junctions[i]){
    const r=route(i,from,to);if(!r||r.cost<10)continue;const cost=state.cost+r.cost;
    if(cost<(next.get(to)?.cost??Infinity))next.set(to,{cost,path:[...state.path,...r.path]});
   }states=next;
  }
  const candidate=states.get(start);if(candidate&&(!solution||candidate.cost<solution.cost))solution=candidate;
 }
 if(solution){const coordinates=[solution.path[0].a,...solution.path.map(a=>a.b)];coordinates[coordinates.length-1]=coordinates[0];return{geometry:{type:'Polygon',coordinates:[coordinates]},ways:[...new Set(solution.path.map(a=>a.way))],status:'policy_reconstructed',junctions:junctions.map(j=>j.size)};}
 return {geometry:{type:'MultiLineString',coordinates:ways.map(w=>w.coordinates)},ways:ways.map(w=>w.id),status:def.linear?'policy_road_segments':'policy_roads_partial',missing:def.roads.filter((r,i)=>!groups[i].length),junctions:junctions.map(j=>j.size),componentSizes};
}
const features=[],report=[];
const displayLines=ways=>singleRoadHighlight({type:'FeatureCollection',features:ways.map(w=>({type:'Feature',
 properties:{edge_id:w.id,name:w.tags['name:zh']||w.tags.name||'',highway:w.tags.highway,oneway:w.tags.oneway||'no',
 length:w.coordinates.slice(1).reduce((s,p,i)=>s+distance(p,w.coordinates[i]),0),region_ids:[],layer:w.tags.layer||'0',bridge:w.tags.bridge||'no',tunnel:w.tags.tunnel||'no'},
 geometry:{type:'LineString',coordinates:w.coordinates}}))}).features.map(f=>f.geometry.coordinates);
for(const def of definitions){
 const names=def.roads.flat();const b=def.bbox;
 const ways=allWays.filter(w=>hasName(w,names)&&w.coordinates.some(p=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]));
 const result=reconstruct(def,ways);
 const original_control_geometry=structuredClone(result.geometry);
 const referenceFile=dir+'/map-reference-'+def.code+'.json';
 if(result.geometry.type!=='Polygon'&&!def.linear&&fs.existsSync(referenceFile)){
  const reference=JSON.parse(fs.readFileSync(referenceFile,'utf8'));
  result.geometry=reference.geometry;result.status=reference.boundary_status;
  result.geometry_source=reference.geometry_source;result.accuracy_note=reference.accuracy_note;
  result.registration_file=referenceFile;
 }
 if(result.geometry.type==='MultiLineString') result.geometry.coordinates=displayLines(ways);
 const semantic_type=result.geometry.type==='Polygon'?'area':def.linear?'corridor':'area_missing';
 // An incomplete collection of named boundary roads is not a region outline.
 // Keep it in the offline audit, and expose an honest locator while missing.
 if(semantic_type==='area_missing'){
  const points=ways.flatMap(w=>w.coordinates).filter(p=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]);
  const x=points.length?points.reduce((s,p)=>s+p[0],0)/points.length:(b[0]+b[2])/2;
  const y=points.length?points.reduce((s,p)=>s+p[1],0)/points.length:(b[1]+b[3])/2;
  result.geometry={type:'Point',coordinates:[x,y]};
  result.accuracy_note='已知合围语义，但本地列名道路未能组成可信闭环；仅定位，原控制道路保留于离线审计，不作为面筛选或官方边界';
 }
 // Never retain the old sparse polygons or close gaps with straight chords.
 if(result.geometry.coordinates.length)features.push({type:'Feature',properties:{code:def.code,parent_code:def.code,name:def.name,alias:[def.code],type:def.type,source_version:'policy-reference-geometries-20261019-v2',verification:'pending',semantic_type,...(def.linear?{corridor_half_width_m:30}:{}),boundary_status:result.status,geometry_source:result.geometry_source||'OSM原始道路折线，政策列名顺序',accuracy_note:result.accuracy_note||'政策道路重建参考，非主管部门GIS发布',policy_id:policy.id,policy_url:policy.url,boundary_roads:names,excluded_boundary_roads:def.excluded||[],source_way_ids:result.ways,reference_registration_file:result.registration_file},geometry:result.geometry});
 report.push({code:def.code,name:def.name,semantic_type,...result,original_control_geometry,geometry:undefined});
}
// Bridge and elevated-road controls are actual road lines, never invented area hulls.
const namedBridges=['武汉长江大桥','江汉桥','武汉长江二桥','长江大桥','长江二桥'];
const namedBridge=w=>[w.tags.name,w.tags['name:zh'],w.tags['bridge:name']].some(n=>namedBridges.includes(n));
const motorControl=w=>/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(w.tags.highway);
// Only show acquired metropolitan source sections.  This is deliberately not
// labelled a complete, verified third-ring legal boundary.
const metro=w=>w.coordinates.some(p=>p[0]>=114.16&&p[0]<=114.55&&p[1]>=30.43&&p[1]<=30.72);
for(const [code,name,predicate] of [
 ['SD-01','桥梁隧道控制道路',w=>motorControl(w)&&metro(w)&&((namedBridge(w)&&w.tags.bridge==='yes')||w.tags.tunnel==='yes')],
 ['SD-02','其他桥梁高架道路',w=>motorControl(w)&&metro(w)&&w.tags.bridge==='yes'&&!namedBridge(w)],
]){
 const ways=allWays.filter(predicate);
 if(ways.length)features.push({type:'Feature',properties:{code,parent_code:code,name,alias:[code],type:'适度区',source_version:'policy-source-corridors-20261019-v2',verification:'pending',semantic_type:'corridor',corridor_half_width_m:30,boundary_status:'policy_road_segments',geometry_source:'已取得OSM道路的bridge/tunnel与桥名属性；各来源way独立保存，不连接不同桥隧',accuracy_note:'部分桥隧参考通道，不是完整已核验的三环内政策范围；30m半宽为合成演示空间匹配假设，非官方控制宽度；不包含施工段、人行道或建筑通道',policy_id:policy.id,policy_url:policy.url,source_way_ids:ways.map(w=>w.id)},geometry:{type:'MultiLineString',coordinates:ways.map(w=>w.coordinates)}});
 report.push({code,name,semantic_type:'corridor',status:'policy_road_segments',ways:ways.map(w=>w.id),source_counts:{bridge:ways.filter(w=>w.tags.bridge==='yes').length,tunnel:ways.filter(w=>w.tags.tunnel==='yes').length},corridor_half_width_m:30});
}
const regional=JSON.parse(fs.readFileSync('web/public/geo/demo-region-networks.json','utf8'));
const coreNetwork=JSON.parse(fs.readFileSync('web/public/geo/demo-network.json','utf8'));
const loadedDemoIds=new Set([...coreNetwork.ways,...regional.flatMap(r=>r.network.ways)].map(w=>w.id));
for (const feature of features) feature.properties.demo_road_ids = feature.properties.code.startsWith('SD-')?
 feature.properties.source_way_ids.filter(id=>loadedDemoIds.has(id)):
  ['LT-01','LS-01'].includes(feature.properties.code) ? coreNetwork.ways.map(w=>w.id) :
  regional.find(r=>r.code===feature.properties.code)?.network.ways.map(w=>w.id)||[];
const content=JSON.stringify({type:'FeatureCollection',features});
fs.writeFileSync('web/public/geo/policy-regions.geojson',content);
fs.writeFileSync('web/public/geo/regions.geojson',content);
fs.writeFileSync(dir+'/boundary-audit.json',JSON.stringify({policy,areas:report},null,2));
const sourceIds=new Set(features.flatMap(f=>f.properties.source_way_ids));
fs.writeFileSync(dir+'/boundary-source-ways.json',JSON.stringify(allWays.filter(w=>sourceIds.has(w.id)).map(w=>({id:w.id,tags:w.tags,coordinates:w.coordinates}))));
console.log(report.map(r=>({code:r.code,status:r.status,ways:r.ways.length,junctions:r.junctions,missing:r.missing})));
