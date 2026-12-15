import fs from 'node:fs';
import path from 'node:path';
const filename='scripts/citywide-acceptance.mjs';
let source=fs.readFileSync(filename,'utf8');source=source.replaceAll('a.active.dailyPair.input','a.active.odSchedule.daily.input').replaceAll('getState().active.dailyPair.input','getState().active.odSchedule.daily.input');fs.writeFileSync(filename,source);
const workspace=path.resolve('..');const archive=path.join(workspace,'tmp','citywide-early-packages');fs.mkdirSync(archive,{recursive:true});
for(const name of ['citywide-v2-24','citywide-v2-384','citywide-v2-2000']){
 const from=path.resolve('public/demo',name),to=path.join(archive,name);
 if(!from.startsWith(workspace+path.sep)||!to.startsWith(workspace+path.sep))throw Error('Unexpected workspace path');
 if(fs.existsSync(from)&&!fs.existsSync(to)){fs.renameSync(from,to);console.log('Archived earlier generated package',name);}
}
// Only the parent day indices are referenced by the current independent-window
// manifest. Keep earlier full-window packages recoverable outside public/dist.
for(const name of fs.readdirSync('public/demo').filter(n=>n.startsWith('daily-v2.0.2-citywide-independent-demand-'))){
 const parent=path.resolve('public/demo',name);
 if(!fs.existsSync(path.join(parent,'independent-windows-v1','manifest.json')))continue;
 const destination=path.join(archive,name);fs.mkdirSync(destination,{recursive:true});
 for(const filename of fs.readdirSync(parent).filter(n=>/^(baseline|policy)-\d{2}\.json\.gz$/.test(n)||n==='manifest.json')){
  const from=path.join(parent,filename),to=path.join(destination,filename);
  if(!from.startsWith(workspace+path.sep)||!to.startsWith(workspace+path.sep))throw Error('Unexpected archive path');
  if(!fs.existsSync(to))fs.renameSync(from,to);
 }
 console.log('Archived superseded full-window files',name);
}
