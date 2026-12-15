import fs from 'node:fs';
/** OSM heights are metres unless an explicit imperial unit is present. Invalid
 * or nonpositive values get a distinct estimate label, never a zero extrusion. */
export function heightMeters(value) {
  const match=String(value??'').trim().match(/^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|')?$/i);
  if(!match)return null;
  const n=Number(match[1])*(/^(ft|feet|')$/i.test(match[2]||'')?0.3048:1);
  return n>0&&n<=500?n:null;
}
export function buildingProperties(tags) {
  const actual=heightMeters(tags.height), levels=Number(tags['building:levels']);
  const validLevels=Number.isFinite(levels)&&levels>0&&levels<=60;
  const estimated=validLevels?levels*3:18;
  return {height:actual??estimated,base:Math.min(actual??estimated,heightMeters(tags.min_height)??0),height_source:actual!==null?'OSM height':validLevels?'OSM levels × 3m':tags.height?'无效高度 · 示意 18m':'示意高度 18m',height_status:actual!==null?'source_height':tags.height?'invalid_estimated':'missing_estimated',height_unit:'m'};
}
if(process.argv.includes('--write')) {
  const source=JSON.parse(fs.readFileSync('../tools/geo-source/osm-ways.json','utf8').replace(/^\uFEFF/,''));
  const features=source.filter(w=>w.tags.building&&w.coordinates.length>=4&&JSON.stringify(w.coordinates[0])===JSON.stringify(w.coordinates.at(-1))).map(w=>({type:'Feature',geometry:{type:'Polygon',coordinates:[w.coordinates]},properties:buildingProperties(w.tags)}));
  fs.writeFileSync('public/geo/buildings.geojson',JSON.stringify({type:'FeatureCollection',features}));
  console.log({buildings:features.length,sources:features.reduce((counts,f)=>({...counts,[f.properties.height_source]:(counts[f.properties.height_source]||0)+1}),{})});
}
