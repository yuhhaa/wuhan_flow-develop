import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createServer} from 'vite';
const fleet=Number(process.argv[2]||384),catalog=JSON.parse(fs.readFileSync('src/simulation/prebuiltCatalog.json','utf8'));
const entry=catalog.manifests.find(m=>m.input.fleet===fleet);
if(!entry)throw Error('没有已登记的数据包');
const manifest=JSON.parse(fs.readFileSync('public'+entry.url,'utf8'));
const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'error'});
try{
  const {generateDailyPair}=await vite.ssrLoadModule('/src/simulation/daily.ts');
  const {decodeIndex}=await vite.ssrLoadModule('/src/simulation/prebuiltCodec.ts');
  const read=file=>JSON.parse(fs.readFileSync('public/geo/'+file,'utf8'));
  const start=performance.now(),pair=generateDailyPair(read('citywide-network.json'),read('citywide-roads.geojson'),[],read('regions.geojson').features,manifest.input);
  const checks={};
  for(const scenario of ['baseline','policy']){
    const index=decodeIndex(JSON.parse(gunzipSync(fs.readFileSync('public'+manifest.scenarios[scenario].index.url))));
    checks[scenario]={trips:JSON.stringify(index.daily.trips)===JSON.stringify(pair[scenario].daily.trips),
      demands:JSON.stringify(index.daily.demands)===JSON.stringify(pair[scenario].daily.demands),
      segments:index.segments.length===pair[scenario].segments.length};
  }
  const report={fleet,elapsedMs:performance.now()-start,checks};
  fs.writeFileSync(`../docs/screenshots/citywide-traffic/reproducibility-${fleet}.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
  if(Object.values(checks).some(v=>Object.values(v).some(ok=>!ok)))process.exitCode=1;
}finally{await vite.close();}
