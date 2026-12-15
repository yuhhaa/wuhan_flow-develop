// Serve only the built static directory. No Vite config, middleware, worker process or Python adapter.
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
const web=path.resolve(import.meta.dirname,'..'),dist=path.join(web,'dist');
const origin='http://127.0.0.2:5256';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/json','.svg':'image/svg+xml'};
const report={origin,source:'dist-only',errors:[],requestsToPrivate:[]};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,origin).pathname;
  if(req.method!=='GET'||pathname.startsWith('/api/')){res.writeHead(404).end();return;}
  const file=path.resolve(dist,'.'+(['/workspace','/datasets','/routing','/compare','/scenarios'].includes(pathname)?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep)){res.writeHead(404).end();return;}
  const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(data);
 }catch{res.writeHead(404).end();}
});
await new Promise((resolve,reject)=>server.once('error',reject).listen(5256,'127.0.0.2',resolve));
let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>report.errors.push(e.message));page.on('request',r=>{if(r.url().includes('/private/'))report.requestsToPrivate.push('private');});
 await page.goto(origin+'/routing');await page.getByRole('button',{name:'计算三种情景'}).click();
 await expect(page.getByRole('heading',{name:'同一运输需求的方案对照'})).toBeVisible({timeout:60000});
 await page.getByText('多任务实验与参数敏感性',{exact:true}).click();
 await expect(page.getByText('192/192',{exact:true}).first()).toBeVisible();
 await page.goto(origin+'/datasets');await page.getByRole('button',{name:'打开 GPS 处理'}).click();
 await expect(page.getByText('固定合成 GPS 实验',{exact:true})).toBeVisible();
 expect(await page.getByRole('button',{name:'选择本机 GPS 文件'}).count()).toBe(0);
 expect((await page.request.post(origin+'/api/competition/gps/import')).status()).toBe(404);
 expect(report.errors).toEqual([]);expect(report.requestsToPrivate).toEqual([]);report.pass=true;
} catch(e){report.failure=String(e);process.exitCode=1;}finally{
 await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
 await fs.writeFile(path.join(web,'../docs/competition-upgrade/round2/static-check.json'),JSON.stringify(report,null,2));
}
