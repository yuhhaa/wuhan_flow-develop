import {open,ready,jump,shot,save} from './browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const districts=JSON.parse(readFileSync('../docs/3d-city-sandbox/city-procedural/sites.json'));
const run=await open(),{p}=run,report={districts:[],traffic:[],errors:run.errors};
const cur=p.getByLabel('回放游标',{exact:true});
try{
 await p.getByLabel('切换二维/三维',{exact:true}).click();
 for(const d of districts){
  await jump(p,[...d.center,15,45,0]);await ready(p);
  await p.waitForFunction(()=>{const m=window.siteMap;return !m.getLayer('d3-elevation-warmup')&&m.isSourceLoaded('nature-relief')&&(!m.getTerrain()||m.isSourceLoaded(m.getTerrain().source));});
  report.districts.push({name:d.name,center:d.center,...await p.evaluate(()=>{const m=window.siteMap;return {source:m.getTerrain()?.source??'planar',alt:m.queryTerrainElevation(m.getCenter()),raster:m.style.tileManagers['nature-relief'].getRenderableIds().length};})});
  save('field-check.json',report);
 }
 await cur.fill('29950');await jump(p,[114.283,30.552,14.9,45,-38]);await ready(p);
 const target=await p.evaluate(()=>{
  const d=window.siteMap._controls.find(x=>x._deck)._deck.props.layers.flat(Infinity).find(l=>l.id==='traffic-heads');
  const data=Array.from(d.props.data);
  const car=data.find(q=>q.edgeId?.match(/osm-(28908192|455183575)/));
  if(!car)return null;
  return {edge:car.edgeId,id:car.id,pos:d.props.getPosition(car)};
 });
 report.target=target;
 if(target){
  for(const [label,pitch,bearing] of [['斜视',45,-39],['反向',45,141],['低角度',67,-39]]){
   await jump(p,[...target.pos.slice(0,2),17,pitch,bearing]);await ready(p);
   for(const time of ['29950','29953']){
    await cur.fill(time);await p.waitForTimeout(350);
    const car=await p.evaluate(edge=>{
     const layers=window.siteMap._controls.find(x=>x._deck)._deck.props.layers.flat(Infinity);
     const d=layers.find(l=>l.id==='traffic-heads'),t=layers.find(l=>l.id==='traffic-trails');
     const car=Array.from(d.props.data).find(x=>x.edgeId===edge);
     const line=Array.from(t.props.data).find(x=>x.edgeId===edge);
     return {id:car?.id,head:car&&d.props.getPosition(car),path:line&&t.props.getPath(line),bridge:window.siteScene.deref().getObjectByName('bridge')?.position.y,
      bridgeDetails:(()=>{const nodes=[];window.siteScene.deref().traverse(o=>{if(o.name==='bridge'&&o.visible){const lowers=o.children.filter(n=>n.userData.pierBottom?.length).map(n=>n.geometry.attributes.position.getY(n.userData.pierBottom[0])+o.position.y/o.scale.y);nodes.push({drawn:o.visible,piers:lowers});}});return nodes;})(),
      corridorCanopies:(()=>{const w=window.siteScene.deref().getObjectByName('/geo/city-sandbox/woodland.glb');return w?.children.map(n=>({instances:n.count??0,visible:n.visible}));})()};
    },target.edge);
    report.traffic.push({label,time,...car});
   }
   await shot(p,'桥面车流-'+label);await cur.fill('29950');
  }
 }
 assert.equal(report.districts.length,13);
 assert.equal(report.traffic.length,6,'Bridge passage must be observable in all three views');
 assert.ok(report.traffic.every(s=>s.id==='SYN-DAY-0061'&&Math.abs(s.head[2]-s.bridge-.18)<.05));
 assert.deepEqual(run.errors,[]);
}finally{save('field-check.json',report);await run.close();}
