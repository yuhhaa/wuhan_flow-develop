import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {industrialServer} from '../industrial/serve.mjs';
import {candidateServer} from '../landform/serve.mjs';

export function yardServer(){
  const older=industrialServer().listeners('request')[0];
  const app=candidateServer('../tmp/industrial-d2-build').listeners('request')[0];
  const assets=new Map();
  for(const file of ['ground.webp','surfaces.geojson']){
    try{
      const bytes=readFileSync('../tmp/industrial-d2-assets/'+file);
      const json=file.endsWith('.geojson');
      assets.set('/geo/industrial-d2/'+file,{bytes:json?gzipSync(bytes):bytes,json});
    }catch(error){if(error.code!=='ENOENT')throw error;}
  }
  return createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    res.setHeader('Content-Security-Policy',"connect-src 'self' blob: data:");
    if(path.startsWith('/geo/industrial-d2/')){
      const item=assets.get(path);
      if(!item)return res.writeHead(503).end();
      res.writeHead(200,{'Content-Type':item.json?'application/geo+json':'image/webp',...(item.json?{'Content-Encoding':'gzip'}:{}),'Content-Length':item.bytes.length,'Cache-Control':'public,max-age=0,must-revalidate'}).end(item.bytes);
    }else if(path==='/geo/industrial-d1/factories.glb'||path==='/geo/landform-r1/detail/outer.glb')older(req,res);
    else app(req,res);
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  yardServer().listen(5313,'127.0.0.1',()=>console.log('http://127.0.0.1:5313/workspace'));
