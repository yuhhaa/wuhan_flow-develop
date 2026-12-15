process.env.VITE_NATURE_MEMORY='1';
const context=process.argv.includes('--context');
process.env.VITE_NATURE_CONTEXT=context?'1':'0';
process.env.VITE_NATURE_P1='1';
process.env.VITE_LOD1_BATCH2='1';
process.env.VITE_LOD1_MEMORY_TRIAL='sparse';
const {build}=await import('vite');
await build({build:{outDir:context?'../tmp/nature-p11-context-build':'../tmp/nature-p11-build',copyPublicDir:false,emptyOutDir:true}});
