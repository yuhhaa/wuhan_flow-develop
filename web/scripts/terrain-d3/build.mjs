Object.assign(process.env,{VITE_TERRAIN_D3:'1',VITE_CITY_BLOCKS:'1',VITE_FACTORY_YARD:'1',VITE_FACTORY_LOD2:'1',VITE_LANDFORM_PILOT:'1',VITE_NATURE_MEMORY:'1',VITE_NATURE_CONTEXT:'1',VITE_NATURE_P1:'1',VITE_LOD1_BATCH2:'1',VITE_LOD1_MEMORY_TRIAL:'sparse',VITE_VISUAL_PILOT:'0'});
import {writeFileSync} from 'node:fs';
const {build}=await import('vite');
const outDir=process.env.D4_SHARED==='1'?'../tmp/d4-d3-build':'../tmp/terrain-d3-build';
const result=await build({plugins:[{name:'city-preview-entry',transformIndexHtml(){return [{tag:'script',injectTo:'head-prepend',children:"if(location.hash==='#city')document.documentElement.dataset.cityTour='open'"}];}}],build:{outDir,copyPublicDir:false,emptyOutDir:false}});

const outputs=(Array.isArray(result)?result:[result]).flatMap(r=>r.output.map(f=>f.fileName));
writeFileSync(outDir+'/runtime-files.json',JSON.stringify([...new Set(['index.html',...outputs])].sort(),null,2));
