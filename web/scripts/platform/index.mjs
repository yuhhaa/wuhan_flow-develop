import {existsSync,readFileSync} from 'node:fs'
import {createServer,build,preview} from 'vite'
import {assets} from './assets.mjs'
import {attachRouting} from './routing.mjs'
const action=process.argv[2]
const port=Number(process.env.WF_PLATFORM_PORT||5256)
const local={host:'127.0.0.1',port,strictPort:true,cors:false}
const asset=assets()
const flags=['TERRAIN_D3','CITY_BLOCKS','FACTORY_YARD','FACTORY_LOD2','LANDFORM_PILOT','NATURE_MEMORY','NATURE_CONTEXT','NATURE_P1','LOD1_BATCH2']
function install(server){
  attachRouting(server)
  if(asset)server.middlewares.use(asset)
  server.middlewares.use('/api/platform/status',(_,res)=>res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({city:!!asset,engines:['event-label-v3','phase2.4-local-v2']})))
}
function hasRoutingDatabase(){
  const root=new URL('../../../docs/optimization/universal-od-research/phase2-3/road-network-v2/',import.meta.url)
  try {
    const {version}=JSON.parse(readFileSync(new URL('input-manifest.json',root),'utf8'))
    return existsSync(new URL('candidate/'+version+'.sqlite',root))
  } catch { return false }
}
const config={
  cacheDir:'node_modules/.vite-platform',
  define:{'import.meta.env.VITE_ROUTING_V24':JSON.stringify(hasRoutingDatabase()?'1':'0'),
    'import.meta.env.VITE_UNIFIED':'"1"','import.meta.env.VITE_LOD1_MEMORY_TRIAL':'"sparse"',
    ...Object.fromEntries(flags.map(k=>['import.meta.env.VITE_'+k,JSON.stringify(asset?'1':'0')]))},
  server:local,preview:local,build:{outDir:'../tmp/wf-platform-25',emptyOutDir:false},
  plugins:[{name:'wuhan-unified',configureServer:install,configurePreviewServer:install,
    transformIndexHtml(){return asset?[{tag:'script',attrs:{src:'/trial-config.js'},injectTo:'head-prepend'}]:[]}}]
}
if(action==='build')await build(config)
else{
  const server=action==='preview'?await preview(config):await createServer(config)
  if(action!=='preview')await server.listen()
  server.printUrls()
}
