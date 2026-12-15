import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {transform} from 'esbuild';
const root=path.resolve(import.meta.dirname,'../..'),dir=path.join(root,'private/application-snapshots/competition-r2-before');
const codec='web/src/simulation/prebuiltCodec.ts',source=path.join(root,'web/public/demo/daily-v2.0.2-citywide-independent-demand-2000/policy-index.json.gz');
const sha=v=>createHash('sha256').update(v).digest('hex');
if(process.argv.includes('--measure')){
 const version=process.argv.at(-1);
 const text=version==='before'?spawnSync('python',['-c','import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))',path.join(dir,'application.zip'),codec],{encoding:'utf8'}).stdout:fs.readFileSync(path.join(root,codec),'utf8');
 if(version==='before'&&sha(text)!==JSON.parse(fs.readFileSync(path.join(dir,'files.json'),'utf8'))[codec])throw Error('基线代码摘要不符');
 const js=await transform(text,{loader:'ts',format:'esm',target:'node22'});
 const {decodeIndex}=await import('data:text/javascript;base64,'+Buffer.from(js.code).toString('base64'));
 const bytes=fs.readFileSync(source),hash=sha(bytes);
 let packed=JSON.parse(gunzipSync(bytes).toString('utf8'));global.gc();
 const start=performance.now(),decoded=decodeIndex(packed),ms=performance.now()-start;
 packed=null;global.gc();
 const heap=process.memoryUsage().heapUsed,peakRssKiB=process.resourceUsage().maxRSS;
 const digest=createHash('sha256');
 for(const row of decoded.segments)digest.update(JSON.stringify(row,Object.keys(row).sort())+'\n');
 console.log(JSON.stringify({version,inputSha256:hash,codecSha256:sha(text),rows:decoded.segments.length,rowDigest:digest.digest('hex'),ms,heap,peakRssKiB}));
}else{
 const rows=[];
 for(const version of ['before','after','after','before','before','after']){
  const r=spawnSync(process.execPath,['--expose-gc','--max-old-space-size=6144',import.meta.filename,'--measure',version],{encoding:'utf8',windowsHide:true});
  if(r.status!==0)throw Error('解码测试失败 '+r.stderr.slice(-1200));
  rows.push(JSON.parse(r.stdout));
  fs.writeFileSync(path.join(root,'docs/competition-upgrade/round2/decode-benchmark.json'),JSON.stringify(rows,null,2));
 }
 if(new Set(rows.map(r=>r.rowDigest)).size!==1)throw Error('全量活动内容不一致');
 console.log('六次完整解码内容一致');
}
