import fs from 'node:fs';
import {readOsm} from './read-osm.mjs';
const all=new Map();
for(const file of fs.readdirSync('tools/geo-source/policy').filter(f=>f.endsWith('.osm')))
 for(const w of readOsm('tools/geo-source/policy/'+file).ways)if(w.tags.highway)all.set(w.id,w);
fs.writeFileSync('tmp/policy-road-cache.json',JSON.stringify([...all.values()]));
for(const box of [[114.36,30.584,114.38,30.601],[114.325,30.538,114.345,30.554]]){
 const ways=[...all.values()].filter(w=>w.coordinates.some(p=>p[0]>box[0]&&p[0]<box[2]&&p[1]>box[1]&&p[1]<box[3]));
 console.log(box,[...new Set(ways.map(w=>JSON.stringify(w.tags)))].filter(s=>s.includes('name')).join('\n'));
}
