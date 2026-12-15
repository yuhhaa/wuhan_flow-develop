// Run from web/. Reuse the frozen trial's built UI and static server on a separate loopback port.
import {createServer} from "node:http";
import {createReadStream, readFileSync, statSync} from "node:fs";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {trialServer} from "../../../web/scripts/lod1/batch2-server.mjs";
const dir=path.dirname(fileURLToPath(import.meta.url)), data=path.resolve(dir,"../../../tmp/terrain-water-audit");
export function auditServer() {
  const fallback=trialServer("T").listeners("request")[0];
  const page=readFileSync("../tmp/lod1-batch2-grid-ui/index.html","utf8").replace("<head>",'<head><script src="/trial-config.js"></script><script type="module" src="/audit/controls.js"></script>');
  return createServer((req,res)=>{
    const u=new URL(req.url,"http://localhost").pathname;
    if(u==="/workspace"||u==="/"){
      res.writeHead(200,{"Content-Type":"text/html;charset=utf-8","Content-Security-Policy":"connect-src 'self' data: blob:"}).end(page);return;
    }
    if(!u.startsWith("/audit/"))return fallback(req,res);
    const key=u.slice(7);
    if(!/^(notice\.txt|controls\.js|views\/[a-z]+\.(json|png)|tiles\/(10|11|12)\/\d+\/\d+\.png)$/.test(key)){res.writeHead(404).end();return;}
    const file=["controls.js","notice.txt"].includes(key)?path.join(dir,key):path.join(data,key);
    try{
      res.writeHead(200,{"Content-Type":key.endsWith(".js")?"text/javascript":key.endsWith(".png")?"image/png":key.endsWith(".txt")?"text/plain;charset=utf-8":"application/json","Content-Length":statSync(file).size});
      const s=createReadStream(file);s.on("error",()=>res.destroy());res.on("close",()=>s.destroy());s.pipe(res);
    }catch{res.writeHead(404).end();}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)
  auditServer().listen(5281,"127.0.0.1",()=>console.log("http://127.0.0.1:5281/workspace"));
