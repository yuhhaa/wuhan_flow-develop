import fs from 'node:fs';
import {createHash} from 'node:crypto';
// Existing acquired OSM primitives only. This is a display resource, never a
// new vehicle-routing graph or a source of synthetic passage events.
const ways=JSON.parse(fs.readFileSync('tmp/policy-road-cache.json','utf8'))
 .filter(w=>/^(motorway|trunk|primary|secondary)(_link)?$/.test(w.tags.highway));
const roads={type:'FeatureCollection',features:ways.map(w=>({type:'Feature',properties:{
 edge_id:w.id,name:w.tags['name:zh']||w.tags.name||'',highway:w.tags.highway,
 oneway:w.tags.oneway||(w.tags.highway==='motorway'?'yes':'no'),
 length:w.coordinates.slice(1).reduce((s,p,i)=>s+Math.hypot((p[0]-w.coordinates[i][0])*95700,(p[1]-w.coordinates[i][1])*111200),0),
 layer:w.tags.layer||'0',bridge:w.tags.bridge||'no',tunnel:w.tags.tunnel||'no',region_ids:[]},
 geometry:{type:'LineString',coordinates:w.coordinates}}))};
const tags=['name','name:zh','highway','oneway','layer','bridge','tunnel'];
const network={version:'osm-acquired-policy-major-20261011-display-only',sourceSha256:createHash('sha256').update(JSON.stringify(ways)).digest('hex'),
 restrictionCoverage:'display geometry only; not used to route vehicles',restrictions:[],
 ways:ways.map(w=>({...w,tags:Object.fromEntries(tags.filter(k=>w.tags[k]).map(k=>[k,w.tags[k]]))}))};
fs.writeFileSync('web/public/geo/major-road-structure.json',JSON.stringify({roads,network}));
console.log({sourceWays:ways.length,bytes:fs.statSync('web/public/geo/major-road-structure.json').size});
