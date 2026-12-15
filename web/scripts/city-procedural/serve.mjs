import {createServer} from 'node:http';
import {createReadStream,readFileSync,statSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {candidateServer} from '../landform/serve.mjs';
import {yardServer} from '../industrial-d2/serve.mjs';
const blank=gzipSync(Buffer.alloc(0));
export function cityServer(indexRoot='../tmp/city-procedural-build'){
 const active=new Set(JSON.parse(readFileSync('../tmp/city-procedural-assets/active-tiles.json','utf8')));
 const app=candidateServer(indexRoot).listeners('request')[0],yard=yardServer().listeners('request')[0];
 return createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/review/')){
   let rel;try{rel=decodeURIComponent(path.slice(8))||'gallery.html';}catch{return res.writeHead(400).end();}
   if(!/^(?:gallery\.html|武汉街区漫游\.mp4|screenshots\/[\p{L}\p{N}-]+\.png)$/u.test(rel))return res.writeHead(404).end();
   const file='../docs/3d-city-sandbox/city-procedural/'+rel;
   try{
    const {size}=statSync(file),type=rel.endsWith('.html')?'text/html; charset=utf-8':rel.endsWith('.mp4')?'video/mp4':'image/png';
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??''),start=range?Number(range[1]):0,end=range&&range[2]?Math.min(Number(range[2]),size-1):size-1;
    if(start>end)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end();
    res.writeHead(range?206:200,{'Content-Type':type,'Accept-Ranges':'bytes','Content-Length':end-start+1,...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});
    if(req.method==='HEAD')return res.end();
    const stream=createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
   }catch{res.writeHead(404).end();}
  }else if(path.startsWith('/geo/city-v1/')){
   const tile=/^\/geo\/city-v1\/((?:land|road|real|sim)\/\d{1,2}\/\d{1,5}\/\d{1,5}\.pbf)$/.exec(path);
   if(!tile)return res.writeHead(404).end();
   const file='../tmp/city-procedural-assets/tiles/'+tile[1]+'.gz',headers={'Content-Type':'application/vnd.mapbox-vector-tile','Content-Encoding':'gzip','Cache-Control':'public,max-age=3600'};
   if(!active.has(tile[1]))return res.writeHead(200,headers).end(blank);
   try{const {size}=statSync(file);res.writeHead(200,{...headers,'Content-Length':size});const stream=createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);}
   catch{res.writeHead(503).end();}
  }else if(path.startsWith('/geo/industrial-')||path==='/geo/landform-r1/detail/outer.glb')yard(req,res);
  else app(req,res);
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)cityServer().listen(5314,'127.0.0.1',()=>console.log('http://127.0.0.1:5314/workspace#city'));
