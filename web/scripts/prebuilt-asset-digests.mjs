import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
const catalog=JSON.parse(await fs.readFile('src/simulation/prebuiltCatalog.json','utf8'));
const base=process.env.WUHAN_BASE_URL||'http://127.0.0.1:5196';
const hash=data=>createHash('sha256').update(data).digest('hex');
for(const entry of catalog.manifests.filter(item=>item.input.fleet===384)){
  const manifestText=await fs.readFile(`public${entry.url}`);
  const manifest=JSON.parse(manifestText.toString());
  for(const resource of [entry,manifest.scenarios.baseline.index,manifest.scenarios.policy.index,manifest.scenarios.policy.windows[0]]){
    const disk=await fs.readFile(`public${resource.url}`);
    const response=await fetch(`${base}${resource.url}`);
    const data=Buffer.from(await response.arrayBuffer());
    const decoded=value=>value[0]===0x1f&&value[1]===0x8b?gunzipSync(value):value;
    console.log(JSON.stringify({url:resource.url,status:response.status,headers:Object.fromEntries(response.headers),expectedDecodedSha256:resource.sha256,diskContentSha256:hash(decoded(disk)),diskFileSha256:hash(disk),diskBytes:disk.length,responseContentSha256:hash(decoded(data)),responseBytes:data.length,firstBytes:[...data.subarray(0,8)]}));
  }
}
