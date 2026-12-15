import fs from 'node:fs';
const unescape=s=>s.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const attrs=s=>Object.fromEntries([...s.matchAll(/([\w:]+)="([^"]*)"/g)].map(m=>[m[1],unescape(m[2])]));
export function readOsm(file){
 const xml=fs.readFileSync(file,'utf8'),nodes=new Map();
 for(const match of xml.matchAll(/<node\s+([^>]*)(?:\/>|>)/g)){const a=attrs(match[1]);nodes.set(a.id,[Number(a.lon),Number(a.lat)]);}
 const ways=[];
 for(const match of xml.matchAll(/<way\s+([^>]*)>([\s\S]*?)<\/way>/g)){
  const a=attrs(match[1]),ids=[...match[2].matchAll(/<nd\s+([^>]*)\/>/g)].map(m=>attrs(m[1]).ref);
  const tags=Object.fromEntries([...match[2].matchAll(/<tag\s+([^>]*)\/>/g)].map(m=>{const a=attrs(m[1]);return[a.k,a.v];}));
  if(ids.every(id=>nodes.has(id)))ways.push({id:'osm-'+a.id,nodes:ids,coordinates:ids.map(id=>nodes.get(id)),tags});
 }
 const restrictions=[];
 for(const match of xml.matchAll(/<relation\s+([^>]*)>([\s\S]*?)<\/relation>/g)){
  const a=attrs(match[1]),tags=Object.fromEntries([...match[2].matchAll(/<tag\s+([^>]*)\/>/g)].map(m=>{const a=attrs(m[1]);return[a.k,a.v];}));
  if(tags.type==='restriction') restrictions.push({id:a.id,tags,members:[...match[2].matchAll(/<member\s+([^>]*)\/>/g)].map(m=>attrs(m[1]))});
 }
 return{ways,restrictions};
}
