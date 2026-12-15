import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createServer} from 'vite';
const fleet=Number(process.argv[2]||384),catalogFile='src/simulation/prebuiltCatalog.json';
const catalog=JSON.parse(fs.readFileSync(catalogFile,'utf8')),entry=catalog.manifests.find(e=>e.input.fleet===fleet);
if(!entry)throw Error('没有登记该车辆规模的源包');
const source=JSON.parse(fs.readFileSync('public'+entry.url,'utf8'));
if(source.independentWindows)throw Error('该包已包含独立窗口，拒绝覆盖');
const base=entry.url.slice(0,entry.url.lastIndexOf('/'))+'/independent-windows-v1';
const directory='public'+base;
if(fs.existsSync(directory+'/manifest.json'))throw Error('独立窗口版本已存在，拒绝覆盖');
fs.mkdirSync(directory,{recursive:true});
const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'error'});
try{
  const {windowActivityIndex}=await vite.ssrLoadModule('/src/simulation/prebuiltCodec.ts');
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const scenarios={},sizes={};
  const start=performance.now();
  for(const name of ['baseline','policy']){
    const scenario=source.scenarios[name],index=JSON.parse(gunzipSync(fs.readFileSync('public'+scenario.index.url)));
    const windows=[];
    for(const reference of scenario.windows){
      const window=JSON.parse(gunzipSync(fs.readFileSync('public'+reference.url)));
      window.activity=windowActivityIndex(index,window);
      const content=Buffer.from(JSON.stringify(window)),bytes=gzipSync(content,{level:9});
      const filename=path.basename(reference.url);fs.writeFileSync(directory+'/'+filename,bytes);
      windows.push({...reference,url:base+'/'+filename,sha256:hash(content),bytes:bytes.length});
      console.log(JSON.stringify({fleet,scenario:name,start:window.start,bytes:bytes.length,segments:window.activity.rows.length}));
    }
    scenarios[name]={...scenario,windows};sizes[name]=windows.map(w=>w.bytes);
  }
  const manifest={...source,independentWindows:true,windowActivityVersion:'independent-windows-v1',scenarios};
  const bytes=Buffer.from(JSON.stringify(manifest,null,2));fs.writeFileSync(directory+'/manifest.json',bytes);
  // Read afresh: the other fleet may finish converting concurrently.
  const current=JSON.parse(fs.readFileSync(catalogFile,'utf8'));
  const item=current.manifests.find(e=>e.input.fleet===fleet);item.url=base+'/manifest.json';item.sha256=hash(bytes);
  fs.writeFileSync(catalogFile,JSON.stringify(current,null,2)+'\n');
  const report={fleet,elapsedMs:performance.now()-start,manifest:base+'/manifest.json',sizes};
  fs.writeFileSync(`../docs/screenshots/citywide-traffic/independent-windows-${fleet}.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify({complete:true,...report}));
}finally{await vite.close();}
