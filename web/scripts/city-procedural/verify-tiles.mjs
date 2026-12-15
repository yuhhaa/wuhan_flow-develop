import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {VectorTile} from '@mapbox/vector-tile';
import Pbf from 'pbf';
import assert from 'node:assert/strict';
const root='../tmp/city-procedural-assets',report={};
for(const group of ['sim','real']){
 const seen=new Map(),cells=new Map();let across=0,pieces=0;
 for(const x of fs.readdirSync(root+'/tiles/'+group+'/14'))for(const y of fs.readdirSync(root+'/tiles/'+group+'/14/'+x)){
  const file=path.join(root,'tiles',group,'14',x,y),tile=new VectorTile(new Pbf(gunzipSync(fs.readFileSync(file)))).layers.main;
  for(let i=0;i<tile.length;i++){
   const {properties:p}=tile.feature(i);const signature=JSON.stringify([p.h,p.b,p.c,p.d,p.k,p.total,p.src]);
   if(seen.has(p.uid)){assert.equal(seen.get(p.uid),signature);if(cells.get(p.uid)!==file)across++;}
   seen.set(p.uid,signature);cells.set(p.uid,file);pieces++;
  }
 }
 const expected=new Set(fs.readFileSync(root+'/'+group+'.ndjson','utf8').trim().split('\n').map(l=>JSON.parse(l).properties.uid));
 report[group]={canonical:expected.size,decodedIds:seen.size,fragments:pieces,additionalTileFragments:across,missing:[...expected].filter(k=>!seen.has(k)),unexpected:[...seen.keys()].filter(k=>!expected.has(k))};
}
fs.writeFileSync('../docs/3d-city-sandbox/city-procedural/decoded-tiles.json',JSON.stringify(report,null,2));console.log(report);
