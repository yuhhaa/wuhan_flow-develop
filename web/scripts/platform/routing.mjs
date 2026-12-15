import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
const path=fileURLToPath(new URL('./route_bridge.py',import.meta.url))
const methods=new Set(['case','config','pick','roads','plan','comparison'])
export function attachRouting(server){
  let worker
  const unavailable='研究服务不可用，请核对本地 Python、只读路网和 2.4 验收文件。'
  function start(){
    const proc=spawn(process.env.WF_PYTHON || 'python',['-B','-X','utf8',path],{windowsHide:true,stdio:['pipe','pipe','ignore']})
    const pending=[]
    function close(){
      if(worker?.proc===proc)worker=undefined
      for(const request of pending.splice(0))request({ok:false,error:unavailable},503)
      if(proc.exitCode===null&&!proc.killed)proc.kill()
    }
    proc.on('error',close).on('exit',close)
    proc.stdin.on('error',close)
    createInterface({input:proc.stdout,crlfDelay:Infinity}).on('line',line=>{
      try{
        const prefix='{"ok":true,"value":'
        if(line.startsWith(prefix)&&line.endsWith('}'))pending.shift()?.(line.slice(prefix.length,-1),200)
        else pending.shift()?.(JSON.parse(line),422)
      }catch{close()}
    })
    return {proc,close,pending}
  }
  const cleanup=()=>worker?.close()
  server.httpServer?.once('close',cleanup)
  process.once('exit',cleanup)
  server.middlewares.use('/api/routing/v24',async(req,res)=>{
    const op=req.url.slice(1)
    function send(body,status){
      if(res.destroyed||res.writableEnded)return
      res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}).end(status===200?body:JSON.stringify(body))
    }
    if(!methods.has(op)||req.method!=='POST')return send({error:'未知的操作'},404)
    if((req.headers.origin && req.headers.origin!=='http://'+req.headers.host)||!/^application\/json\b/i.test(req.headers['content-type']||''))return send({error:'仅支持本机同源 JSON 请求'},403)
    try{
      let length=0
      const chunks=[]
      for await (const part of req){
        length+=part.length
        if(length>500000)return send({error:'请求内容过大'},413)
        chunks.push(part)
      }
      const body=Buffer.concat(chunks).toString()
      JSON.parse(body)
      worker??=start()
      const w=worker
      if(w.pending.length>=12)return send({error:'请求排队中，请稍后重试'},429)
      const timeout=setTimeout(w.close,180000)
      w.pending.push((reply,status)=>{clearTimeout(timeout);send(status===200?reply:{error:reply.error},status)})
      // Preserve decimal spellings in the Python evidence contract.
      w.proc.stdin.write('{"op":'+JSON.stringify(op)+',"body":'+body.replace(/[\r\n]/g,' ')+'}\n')
    }catch{send({error:'请求格式无效'},400)}
  })
}
