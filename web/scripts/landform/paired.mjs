import {spawnSync} from 'node:child_process';
for(const [round,order] of [['1',['baseline','trial']],['2',['trial','baseline']],['3',['baseline','trial']]]){
 for(const name of order){
  console.log('Round',round,name);
  const child=spawnSync(process.execPath,['scripts/landform/edge.mjs',name,round,'--release'],{stdio:'inherit'});
  if(child.status!==0)process.exit(child.status??1);
 }
}
