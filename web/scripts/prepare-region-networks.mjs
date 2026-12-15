import fs from 'node:fs';
import crypto from 'node:crypto';
import {readOsm} from '../../tools/read-osm.mjs';
const areas=[['LT-03',114.305,30.615],['LS-03',114.423,30.609],['LS-04',114.397,30.643],['LS-05',114.133,30.626],['LS-06',114.476,30.497],['LS-07',114.320,30.354],['LS-08',114.373,30.877],['LS-09',114.421,30.651],['LT-02',114.347,30.551],['LS-02',114.385,30.509]];
const dir='../tools/geo-source/policy',roads=new Map(),networks=[];
const drivable=new Set(['motorway','trunk','primary','secondary','tertiary','unclassified','residential','living_street','service','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link']);
for(const [code,x,y] of areas){
 const file=dir+'/'+code+'.osm',data=readOsm(file),sha=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 const ways=data.ways.filter(w=>drivable.has(w.tags.highway));
 for(const w of ways){
  const c=w.coordinates,t=w.tags;
  const length=c.slice(1).reduce((s,p,i)=>s+Math.hypot((p[0]-c[i][0])*95700,(p[1]-c[i][1])*111200),0);
  roads.set(w.id,{type:'Feature',properties:{edge_id:w.id,name:t['name:zh']||t.name||'',highway:t.highway,oneway:t.oneway||'no',length,region_ids:[],layer:t.layer||'0',bridge:t.bridge||'no',tunnel:t.tunnel||'no'},geometry:{type:'LineString',coordinates:c}});
 }
 const network={version:'osm-regions-20261010-'+code,sourceSha256:sha,restrictionCoverage:'OSM relations included by map response; not a complete legal-access dataset',ways,restrictions:data.restrictions};
 networks.push({code,bbox:[x-.014,y-.012,x+.014,y+.012],network});
}
fs.writeFileSync('public/geo/demo-region-networks.json',JSON.stringify(networks));
fs.writeFileSync('public/geo/demo-region-roads.geojson',JSON.stringify({type:'FeatureCollection',features:[...roads.values()]}));
console.log({areas:networks.length,roads:roads.size,restrictions:networks.reduce((n,a)=>n+a.network.restrictions.length,0)});
