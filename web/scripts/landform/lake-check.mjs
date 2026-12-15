import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import Pbf from 'pbf';
import {VectorTile} from '@mapbox/vector-tile';
import within from '@turf/boolean-point-in-polygon';
const out='../docs/3d-city-sandbox/landform-pilot/';
const probes=JSON.parse(readFileSync('../docs/3d-city-sandbox/nature-p1/evidence/lake-controls.json'));
const rows=[];
for(const p of probes)for(const z of [10,12,14]){
 const [lon,lat]=p.xy,n=2**z,x=Math.floor((lon+180)/360*n),y=Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*n/2);
 const file='../tmp/nature-p1-r1/geo/nature/20261210-r1/vector/'+[z,x,y].join('/')+'.pbf.gz',ids=new Set();
 if(existsSync(file)){
  const water=new VectorTile(new Pbf(gunzipSync(readFileSync(file)))).layers.water;
  for(let i=0;i<(water?.length??0);i++){const feature=water.feature(i);if(within(p.xy,feature.toGeoJSON(x,y,z)))ids.add(feature.properties.uid);}
 }
 const actual=[...ids].sort();rows.push({...p,z,actual,match:JSON.stringify(actual)===JSON.stringify(p.contains)});
}
writeFileSync(out+'lake-tile-check.json',JSON.stringify(rows,null,2));
console.log(rows.length,'probes',rows.filter(p=>!p.match).length,'differences');
