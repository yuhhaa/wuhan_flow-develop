import {build} from 'esbuild';
import path from 'node:path';
const entry=path.join(import.meta.dirname,'competition-cohort.ts');
const result=await build({entryPoints:[entry],platform:'node',format:'esm',bundle:true,write:false,target:'node22'});
await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
