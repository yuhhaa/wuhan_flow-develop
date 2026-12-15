import fs from 'node:fs';
import {createHash} from 'node:crypto';
const fleet=Number(process.argv[2]||384),source=`public/demo/citywide-v2-${fleet}`;
const manifest=JSON.parse(fs.readFileSync(source+'/manifest.json','utf8'));
const destination=`public/demo/${manifest.simulationVersion}-${fleet}`;
if(fs.existsSync(destination))throw Error('Immutable version directory already exists; refusing overwrite');
fs.cpSync(source,destination,{recursive:true,errorOnExist:true});
const oldPrefix=`/demo/citywide-v2-${fleet}/`,newPrefix=`/demo/${manifest.simulationVersion}-${fleet}/`;
for(const scenario of Object.values(manifest.scenarios))for(const reference of [scenario.index,...scenario.windows])reference.url=reference.url.replace(oldPrefix,newPrefix);
const bytes=Buffer.from(JSON.stringify(manifest,null,2));fs.writeFileSync(destination+'/manifest.json',bytes);
const file='src/simulation/prebuiltCatalog.json',catalog=JSON.parse(fs.readFileSync(file,'utf8'));
for(const entry of catalog.manifests)if(entry.input.fleet===fleet){entry.url=newPrefix+'manifest.json';entry.sha256=createHash('sha256').update(bytes).digest('hex');}
fs.writeFileSync(file,JSON.stringify(catalog,null,2)+'\n');
console.log(JSON.stringify({fleet,destination,preservedSource:source}));
