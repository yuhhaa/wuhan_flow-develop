import {build} from 'esbuild';
import path from 'node:path';
const r=await build({entryPoints:[path.join(import.meta.dirname,'algorithm-experiment.ts')],bundle:true,write:false,format:'esm',platform:'node',target:'node22'});
await import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));
