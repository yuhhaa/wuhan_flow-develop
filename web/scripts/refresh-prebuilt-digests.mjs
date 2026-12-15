import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const catalogFile='src/simulation/prebuiltCatalog.json';
const catalog=JSON.parse(fs.readFileSync(catalogFile,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const entry of catalog.manifests || []){
  const file='public'+entry.url;
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  for(const scenario of Object.values(manifest.scenarios))for(const resource of [scenario.index,...scenario.windows])
    resource.sha256=hash(gunzipSync(fs.readFileSync('public'+resource.url)));
  const bytes=Buffer.from(JSON.stringify(manifest,null,2));fs.writeFileSync(file,bytes);
  entry.sha256=hash(bytes);
}
fs.writeFileSync(catalogFile,JSON.stringify(catalog,null,2)+'\n');
console.log(JSON.stringify({refreshed:catalog.manifests.map(m=>m.input.fleet),digestBoundary:'Uncompressed UTF-8 JSON response content; gzip is transport encoding.'}));
