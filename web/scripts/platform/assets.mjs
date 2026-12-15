import {cityServer} from '../city-procedural/serve.mjs'
import {readFileSync,existsSync,createReadStream} from 'node:fs'
import {pipeline} from 'node:stream'
import {resolve} from 'node:path'
const root='../tmp/terrain-d3-assets-v2/'
const read=path=>JSON.parse(readFileSync(path,'utf8'))
// Only mount the asset handlers. No inherited HTML, controllers or review files.
export function assets(){
  const paths=/^\/geo\/(?:landform-r1|nature|industrial-d[12]|city-v1|lod1\/city-2a)\//
  try{
    const legacy=cityServer('../tmp/terrain-d3-build').listeners('request')[0]
    const keys=read(root+'keys.json')
    const use={dem:new Set(keys.dem),surface:new Set(keys.surface),roads:new Set(read('./scripts/terrain-d3/roads-index.json').tiles)}
    const blanks={dem:readFileSync(root+'flat.png'),surface:readFileSync(root+'empty.png'),roads:Buffer.from('[]')}
    return function asset(req,res,next){
      const path=req.url.split('?')[0]
      if(!['GET','HEAD'].includes(req.method))return next()
      if(path==='/trial-config.js'||paths.test(path))return legacy(req,res)
      if(!path.startsWith('/geo/terrain-d3/'))return next()
      const m=/^\/geo\/terrain-d3\/(?:(dem|surface)\/(\d{1,2}\/\d{1,5}\/\d{1,5})\.png|roads\/(\d{1,5}\/\d{1,5})\.json)$/.exec(path)
      if(!m)return res.writeHead(404).end()
      const kind=m[1]??'roads',key=m[2]??m[3]
      const file=resolve(root,kind==='dem'?'joined':kind,key+(kind==='roads'?'.json':'.png'))
      if(use[kind].has(key)&&!existsSync(file))return res.writeHead(503,{'cache-control':'no-store'}).end()
      res.writeHead(200,{'content-type':kind==='roads'?'application/json':'image/png','cache-control':'public,max-age=3600'})
      if(!use[kind].has(key)||req.method==='HEAD')return res.end(blanks[kind])
      pipeline(createReadStream(file),res,()=>{})
    }
  }catch{
    console.warn('三维资产索引未齐，保留二维工作台。')
    return null
  }
}
