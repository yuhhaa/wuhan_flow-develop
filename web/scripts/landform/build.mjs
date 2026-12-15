Object.assign(process.env,{VITE_LANDFORM_PILOT:'1',VITE_NATURE_MEMORY:'1',VITE_NATURE_CONTEXT:'1',VITE_NATURE_P1:'1',VITE_LOD1_BATCH2:'1',VITE_LOD1_MEMORY_TRIAL:'sparse',VITE_VISUAL_PILOT:'0'});
const {build}=await import('vite');
await build({build:{outDir:'../tmp/landform-build',copyPublicDir:false,emptyOutDir:true}});
