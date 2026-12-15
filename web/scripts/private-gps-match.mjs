import {build} from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';
const root=path.resolve(import.meta.dirname,'../..'),folder=fs.realpathSync(process.argv[2]);
const relative=path.relative(fs.realpathSync(path.join(root,'private/competition')),folder);
if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('仅允许受控运行目录');
const output=await build({entryPoints:[path.join(root,'tools/competition/match.ts')],format:'esm',target:'node22',platform:'node',bundle:true,write:false});
const mod=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].contents).toString('base64'));
mod.run(root,folder,process.argv.includes('--sparse'));
