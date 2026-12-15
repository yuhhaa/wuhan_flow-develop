// Each observation has its own Edge process. Never run the gallery concurrently.
import {spawnSync} from 'node:child_process';
for(const [tag,order] of [['forward',['P1','T','N']],['reverse',['N','T','P1']]]){
  for(const variant of order){
    console.log('Measuring',tag,variant);
    const result=spawnSync(process.execPath,['scripts/nature/acceptance.mjs',variant,'--tag='+tag],{stdio:'inherit'});
    if(result.status!==0)process.exit(result.status??1);
  }
}
