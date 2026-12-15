import {spawnSync} from 'node:child_process';
function measure(...args){
  console.log(args.join(' '));
  const result=spawnSync(process.execPath,['scripts/nature/acceptance.mjs',...args,'--p11'],{stdio:'inherit'});
  if(result.status!==0)process.exit(result.status??1);
}
if(process.argv[2]==='attribution'){
  for(const variant of ['P1','T'])measure(variant,'--group=A','--tag=control');
  for(const group of ['A','B','C','D','E','F','G'])measure('N','--group='+group,'--tag=group-'+group);
}else if(process.argv[2]==='acceptance'){
  for(const [tag,order] of [['forward',['P1','T','N','M']],['reverse',['M','N','T','P1']]])
    for(const variant of order)measure(variant,'--tag='+tag);
  measure('N','--gallery');measure('M','--gallery');measure('M','--tag=continuity','--continuity','--endurance');
}else if(process.argv[2]==='context'){
  for(const [tag,order] of [['forward2',['P1','T','N','M2']],['reverse2',['M2','N','T','P1']]])
    for(const variant of order)measure(variant,'--tag='+tag);
  measure('M2','--gallery');measure('M2','--group=G','--tag=resource');
  measure('M2','--tag=mountain-switches','--continuity','--mountain-switches');
  measure('M2','--entry-only','--tag=faults','--faults');
  measure('M2','--tag=continuity','--continuity','--endurance');
}else if(process.argv[2]==='heap'){
  for(const variant of ['P1','N','M2'])measure(variant,'--retained-heap','--tag=heap');
}else throw Error('Choose attribution, acceptance, context or heap');
