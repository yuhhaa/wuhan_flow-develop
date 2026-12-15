// Run from web/. Each source has a bounded index lifetime; the browser only reads XYZ.
import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {GeoJSONVT} from '@maplibre/geojson-vt';
import {fromGeojsonVt} from '@maplibre/vt-pbf';
import {classifyBlock} from '../city-sandbox/blocks.mjs';
const root='../tmp/city-procedural-assets', out='../docs/3d-city-sandbox/city-procedural';
const extent=8192;
const keyX=(x,z)=>Math.floor((x+180)/360*2**z);
const keyY=(y,z)=>Math.floor((1-Math.asinh(Math.tan(y*Math.PI/180))/Math.PI)/2*2**z);
const stats={},activeTiles=[];
function annex(f,scaleX,scaleY,base,top,color,along=0){
 const ring=f.geometry.coordinates[0],a=ring[0],u=ring[1].map((v,i)=>v-a[i]),v=ring[3].map((n,i)=>n-a[i]);
 const rect=[[0,0],[1,0],[1,1],[0,1],[0,0]].map(([x,y])=>a.map((n,i)=>n+u[i]*(.5+(x-.5)*scaleX+along)+v[i]*(.5+(y-.5)*scaleY)));
 return {type:'Feature',geometry:{type:'Polygon',coordinates:[rect]},properties:{...f.properties,b:base,h:top,c:color}};
}
for(const group of ['land','road','real','sim']){
 const features=[],accents=[];
 for await(const line of readline.createInterface({input:fs.createReadStream(root+'/'+group+'.ndjson'),crlfDelay:Infinity})){
  const f=JSON.parse(line),p=f.properties;
  if(group==='real'){
   const b=classifyBlock({osmType:p.uid.split('/')[0],id:p.uid.split('/')[1],tags:p.t});
   f.properties={uid:p.uid,d:p.d,h:b.visual_height,b:b.base,k:b.category,c:b.color,src:b.visual_source};
  }
  if(group==='sim'){
   const h=p.h;
   if(p.k==='business'){p.h=8;accents.push(annex(f,.61,.72,8,h,p.c,.07));}
   else if(p.k==='housing'){accents.push(annex(f,.78,.70,h,h+1.45,p.r));}
   else if(p.k==='town'||p.k==='street'){accents.push(annex(f,.93,.52,h,h+1.2,p.r));}
   else if(p.k==='works'){accents.push(annex(f,.78,.28,h,h+.75,p.r));}
   p.total=h+(p.k==='business'?0:p.k==='housing'?1.45:p.k==='works'?.75:1.2);
   accents.at(-1).properties.total=p.total;
  }
  features.push(f);
 }
 const index=rows=>new GeoJSONVT({type:'FeatureCollection',features:rows},{extent,buffer:64,tolerance:.7,maxZoom:14,indexMaxZoom:8,indexMaxPoints:30000});
 const primary=index(features),extra=accents.length?index(accents):null;
 const statsG=stats[group]={features:features.length,parts:accents.length,tiles:0,bytes:0};
 for(let z=8;z<=14;z++){
  for(let x=keyX(113.65,z);x<=keyX(115.12,z);x++)
   for(let y=keyY(31.38,z);y<=keyY(29.95,z);y++){
    const tile=primary.getTile(z,x,y);
    if(!tile?.features.length)continue;
    const layers={main:tile};
    if(extra){
      const detail=extra.getTile(z,x,y);
      if(detail?.features.length){
        const parts=z>=13?detail.features:detail.features.filter(f=>f.tags.k==='business');
        if(parts.length)layers.parts={features:parts};
      }
    }
    const data=gzipSync(fromGeojsonVt(layers,{extent,version:2}),{level:6});
    const dir=path.join(root,'tiles',group,String(z),String(x));fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,y+'.pbf.gz'),data);statsG.tiles++;statsG.bytes+=data.length;
    activeTiles.push(group+'/'+z+'/'+x+'/'+y+'.pbf');
   }
 }
 console.log(group,statsG);
}
fs.writeFileSync(out+'/tiles.json',JSON.stringify(stats,null,2));
// Publish the new occupancy manifest last. Retired tiles are never served.
fs.writeFileSync(root+'/active-tiles.json.next',JSON.stringify(activeTiles));
fs.renameSync(root+'/active-tiles.json.next',root+'/active-tiles.json');
