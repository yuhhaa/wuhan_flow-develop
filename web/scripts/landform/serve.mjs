import {createServer} from 'node:http';
import {createReadStream,existsSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {natureServer} from '../nature/server.mjs';
export function candidateServer(indexRoot='../tmp/landform-build'){
 const parent=natureServer(indexRoot).listeners('request')[0];
 return createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost').pathname;
  const relief=/^\/geo\/landform-r1\/(relief\/\d+\/\d+\/\d+\.png)$/.exec(url);
  const regional=/^\/geo\/landform-r1\/(dem\/\d+\/\d+\/\d+\.png|detail\/(hankou|outer)\.glb)$/.exec(url);
  const file=path.join('../tmp/landform-assets',relief?.[1]??regional?.[1]??'');
  if((relief||regional)&&existsSync(file)){
   res.writeHead(200,{'Content-Type':file.endsWith('.png')?'image/png':'model/gltf-binary','Cache-Control':'public, max-age=3600'});const s=createReadStream(file);s.on('error',()=>res.destroy());res.on('close',()=>s.destroy());s.pipe(res);
  }else if(regional){res.writeHead(404).end();}else{
   if(relief)req.url='/geo/nature/20261210-r1/'+relief[1];
   parent(req,res);
  }
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)candidateServer().listen(5301,'127.0.0.1',()=>console.log('http://127.0.0.1:5301/workspace'));
