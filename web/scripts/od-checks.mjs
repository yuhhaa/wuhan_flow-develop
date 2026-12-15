import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=path.resolve(import.meta.dirname,'../..');
const web=path.join(root,'web'),out=path.join(root,process.argv.includes('--correction')?'docs/algorithm-correction/evidence/checks':process.argv.includes('--algorithm-audit')?'docs/algorithm-audit/evidence/checks':process.argv.includes('--terminology')?'docs/user-terminology/checks':process.argv.includes('--spatial-studio')?'docs/competition-upgrade/spatial-studio/checks':process.argv.includes('--product-ui')?'docs/competition-upgrade/product-ui/checks':process.argv.includes('--custom-policy')?'docs/competition-upgrade/custom-policy/checks':process.argv.includes('--integration')?'docs/competition-upgrade/customer-integration/checks':process.argv.includes('--round2')?'docs/competition-upgrade/round2/checks':process.argv.includes('--competition')?'docs/competition-upgrade/checks':'docs/screenshots/od-route/checks');
fs.mkdirSync(out,{recursive:true});
// An existing historical unit test writes this diagnostic outside tests.
// Preserve its exact pre-check bytes instead of repeating the prior audit side effect.
const historical=path.join(root,'docs/screenshots/aerial-od/schedule-report.json');
const before=fs.existsSync(historical)?fs.readFileSync(historical):null;
const run=command=>new Promise(resolve=>{
  const start=performance.now(),name=command.split(' ').at(-1);
  const p=spawn(process.env.ComSpec||'cmd.exe',['/d','/s','/c',command],{cwd:web,windowsHide:true});
  let output='';p.stdout.on('data',c=>output+=c);p.stderr.on('data',c=>output+=c);
  p.on('error',e=>{output+=e.message;});
  p.on('close',code=>{fs.writeFileSync(path.join(out,`${name}.log`),output);resolve({command,exitCode:code,milliseconds:performance.now()-start,log:`${name}.log`});});
});
let checks;
try{
  const commands=['npm run typecheck','npm run lint','npm run test','npm run build'];
  if(process.argv.includes('--correction')||process.argv.includes('--algorithm-audit')||process.argv.includes('--terminology')||process.argv.includes('--spatial-studio')||process.argv.includes('--product-ui')||process.argv.includes('--custom-policy')||process.argv.includes('--competition')||process.argv.includes('--round2')||process.argv.includes('--integration')){checks=[];for(const cmd of commands)checks.push(await run(cmd));}
  else checks=await Promise.all(commands.map(run));
}finally{
  if(before)fs.writeFileSync(historical,before);
}
const report={at:new Date().toISOString(),checks,historicalDiagnosticRestored:before?fs.readFileSync(historical).equals(before):null,
  historicalDiagnosticSha256:before?createHash('sha256').update(before).digest('hex'):null};
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(checks.some(x=>x.exitCode!==0))process.exitCode=1;
