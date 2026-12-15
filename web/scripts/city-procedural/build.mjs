Object.assign(process.env,{VITE_CITY_BLOCKS:'1',VITE_FACTORY_YARD:'1',VITE_FACTORY_LOD2:'1',VITE_LANDFORM_PILOT:'1',VITE_NATURE_MEMORY:'1',VITE_NATURE_CONTEXT:'1',VITE_NATURE_P1:'1',VITE_LOD1_BATCH2:'1',VITE_LOD1_MEMORY_TRIAL:'sparse',VITE_VISUAL_PILOT:'0'});
const {build}=await import('vite');
await build({plugins:[{name:'city-preview-entry',transformIndexHtml(){return [{tag:'script',injectTo:'head-prepend',children:"if(location.hash==='#city')document.documentElement.dataset.cityTour='open'"}];}}],build:{outDir:'../tmp/city-procedural-build',copyPublicDir:false,emptyOutDir:true}});
