// Run from web/. The source archive retains the complete, unclipped tags and geometry.
import fs from "node:fs";
import path from "node:path";
import {gunzipSync,gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {GeoJSONVT} from "@maplibre/geojson-vt";
import {fromGeojsonVt} from "@maplibre/vt-pbf";
import {VectorTile} from "@mapbox/vector-tile";
import Pbf from "pbf";
const input="../tmp/terrain-water-audit/",root="../tmp/nature-p1-r1/geo/nature/20261210-r1";
const archive=fs.readFileSync(input+"osm.geojson.gz");
assert.equal(createHash("sha256").update(archive).digest("hex"),"535d22e9a1889b220092386d5b35014f1b525f93026f4e3efb22e6640edcdeaa");
const fc=JSON.parse(gunzipSync(archive));
const totals={},seen=new Set(),sourceIds=new Set();
for(const f of fc.features){
  const p=f.properties,group=p.class, id=p.uid;
  assert(["wood","green","park","water","channel"].includes(group));
  const name=p["name:zh"]||p.name;
  const kind=p.water||p.waterway||p.natural||p.landuse||p.leisure;
  const variable=p.intermittent==="yes"||p.landuse==="basin"||Boolean(p.seasonal&&p.seasonal!=="no");
  const buried=Boolean((p.tunnel&&p.tunnel!=="no")||Number(p.layer)<0);
  f.properties={uid:id,v:p.v,k:kind,group,...(name?{name}:{}),...(variable?{variable:1}:{}),...(buried?{buried:1}:{})};
  totals[group]=(totals[group]||0)+1;sourceIds.add(group+":"+id);
}
const index=new GeoJSONVT(fc,{maxZoom:14,tolerance:1,extent:8192,buffer:64,indexMaxZoom:6});
const x=(lon,z)=>Math.floor((lon+180)/360*2**z);
const y=(lat,z)=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*2**(z-1));
const keys=[],sizes=[],rawSizes=[],levels={};
for(let z=7;z<=14;z++){
  const ids=new Set();let rings=0;
  for(let tx=x(113.69,z);tx<=x(115.09,z);tx++)for(let ty=y(31.37,z);ty<=y(29.96,z);ty++){
    const tile=index.getTile(z,tx,ty);
    if(!tile?.features.length)continue;
    const layers={};
    for(const f of tile.features)(layers[f.tags.group]??={features:[]}).features.push(f);
    const raw=fromGeojsonVt(layers,{extent:8192,version:2});
    const zipped=gzipSync(raw,{level:9});const key=[z,tx,ty].join("/");
    const dest=path.join(root,"vector",key+".pbf.gz");
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,zipped);
    const decoded=new VectorTile(new Pbf(gunzipSync(fs.readFileSync(dest))));
    for(const [group,l] of Object.entries(decoded.layers)){
      assert.equal(l.length,layers[group].features.length);
      for(let i=0;i<l.length;i++){
        const f=l.feature(i),orig=layers[group].features[i],id=group+":"+f.properties.uid;
        assert(sourceIds.has(id)); assert.deepEqual(f.properties,{...orig.tags});
        const geometry=f.loadGeometry();assert.equal(geometry.length,orig.geometry.length);
        for(let k=0;k<geometry.length;k++){
          assert.equal(geometry[k].length,orig.geometry[k].length);
          for(let j=0;j<geometry[k].length;j++)assert(geometry[k][j].x===orig.geometry[k][j][0]&&geometry[k][j].y===orig.geometry[k][j][1]);
        }
        if(f.type===3)rings+=geometry.length;
        ids.add(id);if(z===14)seen.add(id);
      }
    }
    keys.push(key);sizes.push(zipped.length);rawSizes.push(raw.length);
  }
  levels[z]={subjects:ids.size,rings,tiles:keys.filter(k=>k.startsWith(z+"/")).length};
}
const sorted=sizes.toSorted((a,b)=>a-b);
const missing=[...sourceIds].filter(k=>!seen.has(k));
assert.deepEqual(missing,[],"Maximum data zoom must retain every classified source ID");
fs.writeFileSync(root+"/vector.json",JSON.stringify({keys,totals,levels,missing,
  bytes:sizes.reduce((a,b)=>a+b,0),rawBytes:rawSizes.reduce((a,b)=>a+b,0),
  p95:sorted[Math.ceil(sorted.length*.95)-1],rawP95:rawSizes.toSorted((a,b)=>a-b)[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)}));
console.log(totals,levels,"missing",missing.length,"P95",sorted[Math.ceil(sorted.length*.95)-1]);
