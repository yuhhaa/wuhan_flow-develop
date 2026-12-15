import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {candidateServer} from '../landform/serve.mjs';
export function industrialServer(){
  const parent=candidateServer('../tmp/industrial-d1-build').listeners('request')[0];
  function optional(file){
    try{return readFileSync('../tmp/industrial-d1-assets/'+file);}
    catch(error){if(error.code==='ENOENT')return undefined;throw error;}
  }
  const pack=optional('factories.glb.gz'),background=optional('outer-background.glb');
  return createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost').pathname;
    if(url==='/geo/industrial-d1/factories.glb'&&(!pack||!background)){res.writeHead(503).end();return;}
    if(url==='/geo/industrial-d1/factories.glb')res.writeHead(200,{'Content-Type':'model/gltf-binary','Content-Encoding':'gzip','Content-Length':pack.length,'Cache-Control':'public,max-age=3600'}).end(pack);
    else if(background&&url==='/geo/landform-r1/detail/outer.glb')res.writeHead(200,{'Content-Type':'model/gltf-binary','Content-Length':background.length}).end(background);
    else parent(req,res);
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)industrialServer().listen(5312,'127.0.0.1',()=>console.log('http://127.0.0.1:5312/workspace'));
