import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';

const fleet = Number(process.argv.find(a=>a.startsWith('--fleet='))?.split('=')[1] || 2000);
let output;
const read = name => JSON.parse(fs.readFileSync('public/geo/'+name,'utf8'));
const vite = await createServer({ server:{middlewareMode:true}, appType:'custom', logLevel:'error' });
try {
  const { generateDailyPair, defaultDailyInput, SIMULATION_VERSION } = await vite.ssrLoadModule('/src/simulation/daily.ts');
  output = `public/demo/${SIMULATION_VERSION}-${fleet}`;
  if(fs.existsSync(output+'/manifest.json'))throw Error('已发布版本目录不可覆盖；请变更生成版本后重新构建。');
  const { encodeIndex, encodeWindow } = await vite.ssrLoadModule('/src/simulation/prebuiltCodec.ts');
  const { stateAt } = await vite.ssrLoadModule('/src/demo/DemoOdSchedule.ts');
  const input = { ...defaultDailyInput, fleet }, regions = read('regions.geojson').features;
  const network = read('citywide-network.json'), roads = read('citywide-roads.geojson');
  const start = performance.now();
  console.log(JSON.stringify({phase:'start',fleet,sourceWays:network.ways.length,time:new Date().toISOString()}));
  const pair = generateDailyPair(network, roads, [], regions, input, progress=>console.log(JSON.stringify({phase:'routing',...progress,elapsedMs:performance.now()-start})));
  console.log(JSON.stringify({phase:'generated',fleet,ms:performance.now()-start,segments:pair.policy.segments.length,trips:pair.policy.daily.trips.length}));
  fs.mkdirSync(output,{recursive:true});
  const hash = bytes=>createHash('sha256').update(bytes).digest('hex');
  const write = (name,value) => {
    const content = Buffer.from(JSON.stringify(value));
    const bytes = gzipSync(content,{level:9});
    fs.writeFileSync(path.join(output,name+'.json.gz'),bytes);
    return { url:`/${output.slice('public/'.length)}/${name}.json.gz`,sha256:hash(content),bytes:bytes.length };
  };
  const scenarios = {};
  for (const scenario of ['baseline','policy']) {
    const schedule = pair[scenario], index = write(scenario+'-index',encodeIndex(schedule));
    console.log(JSON.stringify({phase:'index',scenario,...index}));
    const windows = [];
    for (let hour=0;hour<24;hour++) {
      const start=hour*3600,end=(hour+1)*3600;
      windows.push({start,end,...write(`${scenario}-${String(hour).padStart(2,'0')}`,encodeWindow(schedule,start,end))});
    }
    scenarios[scenario]={index,windows};
  }
  const manifest = { schema:1,source_kind:'synthetic',input,originMs:pair.policy.daily.originMs,
    simulationVersion:SIMULATION_VERSION,networkVersion:network.version,policyVersion:pair.rules[0].policyVersion,
    seed:input.seed,fleet,networkCoverage:'Previously acquired Wuhan-area OSM responses only; 24,263 source ways before access/direction checks. Components remain disconnected where no source connection exists. Basemap coverage is independent of routing coverage.',
    scenarios };
  const bytes = Buffer.from(JSON.stringify(manifest,null,2)); fs.writeFileSync(output+'/manifest.json',bytes);
  const catalogFile='src/simulation/prebuiltCatalog.json';
  const previous=fs.existsSync(catalogFile)?JSON.parse(fs.readFileSync(catalogFile,'utf8')):{schema:1,manifests:[]};
  const {date:_date,...matchingInput}=input; void _date;
  previous.manifests=(previous.manifests || []).filter(m=>m.input.fleet!==fleet && m.input.fleet>=384);
  previous.manifests.push({url:`/${output.slice('public/'.length)}/manifest.json`,sha256:hash(bytes),input:matchingInput});
  delete previous.manifest; fs.writeFileSync(catalogFile,JSON.stringify(previous,null,2)+'\n');
  const samples=[0,19800,28860,28890,28920,43200,57600,72000,86100,86399].map(time=>{
    const states=pair.policy.vehicles.map(v=>stateAt(v,time));
    return {time,vehicles:states.filter(Boolean).length,moving:states.filter(s=>s&&s.speed>.5).length,
      outsideRegions:states.filter(s=>s&&!s.segment.region_ids.length&&s.speed>.5).length};
  });
  const report={input,elapsedMs:performance.now()-start,networkVersion:network.version,arcs:pair.policy.diagnostics.arcs,
    diagnostics:pair.policy.diagnostics,demands:pair.policy.daily.demands.length,trips:pair.policy.daily.trips.length,
    completed:pair.policy.daily.trips.filter(t=>t.status==='completed').length,segments:pair.policy.segments.length,samples,
    assets:Object.fromEntries(Object.entries(scenarios).map(([name,s])=>[name,{indexBytes:s.index.bytes,windowBytes:s.windows.map(w=>w.bytes)}]))};
  fs.mkdirSync('../docs/screenshots/citywide-traffic',{recursive:true});
  fs.writeFileSync(`../docs/screenshots/citywide-traffic/prebuilt-${fleet}.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify({phase:'complete',...report}));
} finally { await vite.close(); }
