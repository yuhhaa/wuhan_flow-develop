// From web/. Keep the frozen P1 and 2A distribution trees intact.
process.env.VITE_NATURE_P1='1';
process.env.VITE_LOD1_BATCH2='1';
process.env.VITE_LOD1_MEMORY_TRIAL='sparse';
const {build}=await import('vite');
await build({build:{outDir:'../tmp/nature-p1-build',copyPublicDir:false}});
