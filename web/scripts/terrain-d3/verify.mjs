import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const steps=process.argv.slice(2);
const runs=[];
for(const [i,step] of steps.entries()){
 const [script,...args]=step.split(':');
 const start=new Date().toISOString();
 const result=spawnSync(process.execPath,['scripts/terrain-d3/'+script+'.mjs',...args],{encoding:'utf8',windowsHide:true,timeout:1800000,maxBuffer:2000000});
 runs.push({script,args,start,end:new Date().toISOString(),status:result.status,output:(result.stdout??'')+(result.stderr??''),error:result.error?.message});
 writeFileSync('../docs/3d-city-sandbox/terrain-d3/validation-'+steps[0].split(':')[0]+'.json',JSON.stringify(runs,null,2));
 console.log(i+1,step,result.status,runs.at(-1).output.slice(-1200));
}
process.exitCode=runs.some(r=>r.status!==0)?1:0;
