import {createServer} from 'node:http';
import {createReadStream,readFileSync,statSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {trialServer} from '../lod1/batch2-server.mjs';

const prefix='/geo/nature/20261210-r1/',root='../tmp/nature-p1-r1'+prefix;
export function natureServer(indexRoot='../tmp/nature-p1-build'){
  const parent=trialServer('T',indexRoot).listeners('request')[0];
  const surface=JSON.parse(readFileSync(root+'surface.json')),vector=JSON.parse(readFileSync(root+'vector.json'));
  const present={vector:new Set(vector.keys),relief:new Set(surface.relief),trees:new Set(surface.trees)};
  const mime={trees:'application/json',relief:'image/png',dem:'image/png',vector:'application/vnd.mapbox-vector-tile'};
  const blanks={trees:Buffer.from('[]'),vector:gzipSync(Buffer.alloc(0)),relief:readFileSync(root+'transparent.png')};
  return createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost').pathname;
    if(!url.startsWith(prefix))return parent(req,res);
    const rel=url.slice(prefix.length);
    const tile=/^(vector|relief|dem|trees)\/(\d{1,2}\/\d{1,5}\/\d{1,5})\.(json|pbf|png)$/.exec(rel);
    const group=tile?.[1],key=tile?.[2],ext=tile?.[3];
    if(!tile&&rel!=='notice.txt'||tile&&ext!==({vector:'pbf',trees:'json',dem:'png',relief:'png'})[group]){
      res.writeHead(404).end();return;
    }
    const headers={'Content-Type':mime[group]??'text/plain;charset=utf-8','Cache-Control':'public,max-age=31536000,immutable'};
    if(group==='vector')headers['Content-Encoding']='gzip';
    if(present[group]&&!present[group].has(key)){
      const body=blanks[group];res.writeHead(200,{...headers,'Content-Length':body.length}).end(body);return;
    }
    const file=path.join(root,rel+(group==='vector'?'.gz':''));
    try{
      const bytes=statSync(file).size;res.writeHead(200,{...headers,'Content-Length':bytes});
      const stream=createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
    }catch{res.writeHead(404).end();}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  natureServer().listen(5282,'127.0.0.1',()=>console.log('http://127.0.0.1:5282/workspace'));
}
