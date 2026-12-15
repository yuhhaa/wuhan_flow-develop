import fs from 'node:fs';
import crypto from 'node:crypto';
const source=JSON.parse(fs.readFileSync('public/packages/sample-T.json','utf8'));
const rows=source.segments.slice(0,40).map((s)=>({vehicleId:s.vehicle_token,start_time:s.start,end_time:s.end,path:s.path,times:s.timestamps,energyType:s.energy,vehicleClass:s.vehicle_class,mode:s.operation,speed:s.speed,edge_id:s.edge_id}));
// Keep each segment a separate synthetic identity to avoid implying linked OD
// continuity in the old independent-edge sample.
rows.forEach((r,i)=>r.vehicleId='SYN-T'+(i+1));
const keys=Object.keys(rows[0]);
const csv=[keys.join(','),...rows.map((r)=>keys.map((k)=>'"'+String(typeof r[k]==='object'?JSON.stringify(r[k]):r[k]).replaceAll('"','""')+'"').join(','))].join('\r\n')+'\r\n';
const assets={'sample-import.csv':csv,'sample-import.json':JSON.stringify({records:rows}),'sample-import.geojson':JSON.stringify({type:'FeatureCollection',features:rows.map(({path,...properties})=>({type:'Feature',properties,geometry:{type:'LineString',coordinates:path}}))})};
const catalog=JSON.parse(fs.readFileSync('src/datasets/trusted-assets.json','utf8')).filter((a)=>!a.file.includes('sample-import.'));
for(const [name,text]of Object.entries(assets)) {fs.writeFileSync('public/packages/'+name,text);catalog.push({file:'/packages/'+name,digest:crypto.createHash('sha256').update(text).digest('hex'),kind:'trajectory',name:'登记合成跨格式样例'});}
fs.writeFileSync('src/datasets/trusted-assets.json',JSON.stringify(catalog,null,2)+'\n');
console.log('Origin for explicit mapping confirmation:',new Date(source.manifest.time_origin_ms+8*3600000).toISOString().slice(0,16));
