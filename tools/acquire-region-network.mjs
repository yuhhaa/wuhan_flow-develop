import fs from 'node:fs';
const dir='tools/geo-source/policy';fs.mkdirSync(dir,{recursive:true});
const regions=[
 ['LT-03',114.305,30.615],['LS-03',114.423,30.609],['LS-04',114.397,30.643],
 ['LS-05',114.133,30.626],['LS-06',114.476,30.497],['LS-07',114.320,30.354],
 ['LS-08',114.373,30.877],['LS-09',114.421,30.651],['LT-02',114.347,30.551],['LS-02',114.385,30.509],
];
for(const [code,x,y] of regions){
 const file=dir+'/'+code+'.json';if(fs.existsSync(file)){console.log('Cached',code);continue;}
 const bbox=[y-.012,x-.014,y+.012,x+.014];
 const query=`[out:json][timeout:45];(way[highway~"^(primary|secondary|tertiary|residential|unclassified|service|living_street|primary_link|secondary_link|trunk|trunk_link)$"](${bbox.join(',')});relation[type=restriction](${bbox.join(',')}););out geom;`;
 let saved=false;
 try {
  const url=`https://api.openstreetmap.org/api/0.6/map.json?bbox=${x-.014},${y-.012},${x+.014},${y+.012}`;
  const r=await fetch(url,{signal:AbortSignal.timeout(55000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const raw=await r.text(),d=JSON.parse(raw);
  if(!d.elements?.length)throw Error('empty');
  fs.writeFileSync(file,raw);console.log('Saved OSM map',code,d.elements.length);saved=true;
 }catch(e){console.log(code,'OSM map',e.message);}
 if(saved)continue;
 for(const endpoint of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter']){
 try{const r=await fetch(endpoint+'?data='+encodeURIComponent(query),{signal:AbortSignal.timeout(55000)});if(!r.ok)throw Error('HTTP '+r.status);const raw=await r.text(),d=JSON.parse(raw);if(!d.elements?.length)throw Error('empty');fs.writeFileSync(file,raw);console.log('Saved',code,d.elements.length);saved=true;break;}catch(e){console.log(code,endpoint,e.message);}}
 if(!saved){process.exitCode=1;break;}
}
