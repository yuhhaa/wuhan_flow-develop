import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {VectorTile} from '@mapbox/vector-tile';
import Pbf from 'pbf';
import inside from '@turf/boolean-point-in-polygon';
const dir='../docs/3d-city-sandbox/nature-p1/evidence/',controls=JSON.parse(readFileSync(dir+'lake-controls.json'));
const result=[];
for(const c of controls)for(const z of [10,12,14]){
  const [lng,lat]=c.xy,n=2**z,x=Math.floor((lng+180)/360*n),y=Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*n/2);
  const p='../tmp/nature-p1-r1/geo/nature/20261210-r1/vector/'+[z,x,y].join('/')+'.pbf.gz',hits=new Set();
  if(existsSync(p)){
    const layer=new VectorTile(new Pbf(gunzipSync(readFileSync(p)))).layers.water;
    for(let i=0;i<(layer?.length??0);i++){const f=layer.feature(i);if(inside(c.xy,f.toGeoJSON(x,y,z)))hits.add(f.properties.uid);}
  }
  const actual=[...hits].sort();result.push({...c,z,actual,match:JSON.stringify(actual)===JSON.stringify(c.contains)});
}
writeFileSync(dir+'lake-tile-check.json',JSON.stringify(result,null,2));
console.log(result.length,'checks;',result.filter(r=>!r.match).length,'differences');
