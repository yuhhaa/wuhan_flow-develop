import { DecodeLane } from './windowJobs'
import { verifiedBytes } from './resourceCache'
import type { WindowCommand, WindowMessage } from './windowReader'

const lane = new DecodeLane()
const tasks = new Map<number,AbortController>()
const send = (message:WindowMessage) =>
  self.postMessage(message, {transfer:message.buffer ? [message.buffer] : []})

self.onmessage = ({data}:MessageEvent<WindowCommand>)=>{
  const {id}=data
  if ('cancel' in data) {
    tasks.get(id)?.abort()
    return
  }
  const controller=new AbortController()
  tasks.set(id,controller)
  const {signal}=controller
  const now=()=>performance.timeOrigin+performance.now()
  const times:Record<string,number>={queued:now()}
  void lane.run(signal,async()=>{
    times.request=now()
    const response=await fetch(data.url,{signal,priority:data.prefetch?'low':'high'})
    times.headers=now()
    if(!response.ok) throw Error('演示资源读取失败（'+response.status+'）')
    const raw=await response.arrayBuffer()
    times.download=now()
    times.rawBytes=raw.byteLength
    const buffer=await verifiedBytes(raw,data.sha256,signal,data.url,times)
    return buffer
  }).then(buffer=>{
    signal.throwIfAborted()
    times.transfer=now()
    send({id,buffer,times})
  }).catch((e:unknown)=>{
    send({id,error:signal.aborted?'cancelled':e instanceof Error?e.message:'回放读取失败',times})
  }).finally(()=>tasks.delete(id))
}
