import {createServer} from 'node:http';
import {readFileSync,createReadStream,statSync} from 'node:fs';
import {cityServer} from '../city-procedural/serve.mjs';
const root='../tmp/terrain-d3-assets-v2/';
const keys=JSON.parse(readFileSync(root+'keys.json'));
const known={dem:new Set(keys.dem),surface:new Set(keys.surface),roads:new Set(JSON.parse(readFileSync(new URL('./roads-index.json',import.meta.url))).tiles)};
const fallback=cityServer(process.env.D4_SHARED==='1'?'../tmp/d4-d3-build':'../tmp/terrain-d3-build').listeners('request')[0];
const empty={roads:Buffer.from('[]'),dem:readFileSync(root+'flat.png'),surface:readFileSync(root+'empty.png')};
createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path.startsWith('/d3-review/')){
   let item;
   try{item=decodeURIComponent(path.slice('/d3-review/'.length))||'gallery.html';}catch{return res.writeHead(400).end();}
   if(!/^(?:gallery\.html|东湖山水漫游\.mp4|profiles\.png|screenshots\/[\p{L}\p{N}-]+\.png)$/u.test(item))return res.writeHead(404).end();
   const file='../docs/3d-city-sandbox/terrain-d3/'+item;
   try{
     const {size}=statSync(file),range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
     const start=range?Number(range[1]):0,end=range?.[2]?Math.min(Number(range[2]),size-1):size-1;
     if(start>end)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end();
     res.writeHead(range?206:200,{'Content-Type':item.endsWith('html')?'text/html; charset=utf-8':item.endsWith('mp4')?'video/mp4':'image/png',
       'Content-Length':end-start+1,'Accept-Ranges':'bytes',...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});
     if(req.method==='HEAD')return res.end();const s=createReadStream(file,{start,end});s.on('error',()=>res.destroy());res.on('close',()=>s.destroy());s.pipe(res);
   }catch{res.writeHead(404).end();}return;
 }
 if(!path.startsWith('/geo/terrain-d3/'))return fallback(req,res);
 const tile=/^\/geo\/terrain-d3\/(?:(dem|surface)\/(\d{1,2}\/\d{1,5}\/\d{1,5})\.png|(roads)\/(\d{1,5}\/\d{1,5})\.json)$/.exec(path);
 if(!tile)return res.writeHead(404).end();
 const kind=tile[1]??tile[3],key=tile[2]??tile[4];
 const headers={'Content-Type':kind==='roads'?'application/json':'image/png','Cache-Control':'public,max-age=3600'};
 if(!known[kind].has(key))return res.writeHead(200,headers).end(empty[kind]);
 const file=root+(kind==='dem'?'joined':kind)+'/'+key+(kind==='roads'?'.json':'.png');
 try{
   const bytes=statSync(file).size;res.writeHead(200,{...headers,'Content-Length':bytes});
   const s=createReadStream(file);s.on('error',()=>res.destroy());res.on('close',()=>s.destroy());s.pipe(res);
 }catch{res.writeHead(503,{'Cache-Control':'no-store'}).end();}
}).listen(Number(process.env.D3_PORT??5315),'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port+'/workspace#city');});
