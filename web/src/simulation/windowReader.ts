import type { CompactWindow, WindowReference } from './prebuiltCodec'
import { validResource } from './resourceCache'

export type WindowCommand = {id:number;cancel:true} | {id:number;url:string;sha256:string;prefetch:boolean}
export type WindowMessage = {id:number;buffer?:ArrayBuffer;error?:string;times:Record<string,number>}

export function markWindow(kind:string, start:number, times?:Record<string,number>) {
  if(!import.meta.env.DEV) return
  const diagnostics = globalThis as typeof globalThis & {
    __wfReplayMark?:(kind:string,start:number,times?:Record<string,number>)=>void
  }
  diagnostics.__wfReplayMark?.(kind,start,times)
}

type Pending={finish:(data:WindowMessage)=>void; fail:(e:Error)=>void}
const cancelled=()=>new DOMException('窗口已取消','AbortError')

// Only verified synthetic windows enter this lane. The worker owns the full
// response pipeline until SHA-256 passes. Transfer bytes instead of structured
// cloning a second 2,000-vehicle object graph back to the renderer.
export class WindowReader {
  private worker?:Worker
  private disabled=false
  private sequence=0
  private requests=new Map<number,Pending>()
  read(item:WindowReference,signal:AbortSignal,prefetch:boolean) {
    signal.throwIfAborted()
    if(!validResource(item.url,item.sha256)) throw Error('演示资源路径或校验摘要无效')
    if(this.disabled || typeof Worker==='undefined') return undefined
    if(!this.worker) {
      try {
        this.worker=new Worker(new URL('./window.worker.ts',import.meta.url),{type:'module'})
        this.worker.onmessage=({data}:MessageEvent<WindowMessage>)=>this.requests.get(data.id)?.finish(data)
        this.worker.onerror=this.worker.onmessageerror=()=>this.close(Error('窗口后台读取不可用，请重试'))
      } catch {
        this.disabled=true
        return undefined
      }
    }
    const worker=this.worker, id=++this.sequence
    return new Promise<CompactWindow>((resolve,reject)=>{
      const clear=()=>{
        signal.removeEventListener('abort',abort)
        this.requests.delete(id)
      }
      const abort=()=>{
        markWindow('cancel',item.start)
        worker.postMessage({id,cancel:true} satisfies WindowCommand)
        clear()
        reject(cancelled())
      }
      const fail=(error:Error)=>{clear();reject(error)}
      const finish=({buffer,times,error}:WindowMessage)=>{
        clear()
        if (import.meta.env.DEV) times.uiOrigin=performance.timeOrigin
        markWindow('worker',item.start,times)
        if(signal.aborted) return reject(cancelled())
        if(error||!buffer) return reject(Error(error||'回放数据不完整'))
        try {
          markWindow('text',item.start)
          const text=new TextDecoder().decode(buffer)
          markWindow('parse',item.start)
          const value=JSON.parse(text) as CompactWindow
          markWindow('parsed',item.start)
          resolve(value)
        } catch(e) {reject(e)}
      }
      this.requests.set(id,{finish,fail})
      signal.addEventListener('abort',abort,{once:true})
      markWindow(prefetch?'prefetch':'current',item.start)
      try {
        worker.postMessage({id,url:item.url,sha256:item.sha256,prefetch} satisfies WindowCommand)
      } catch {
        this.close(Error('窗口后台读取不可用，请重试'))
      }
    })
  }
  close(error:Error=cancelled()) {
    this.disabled=true
    this.worker?.terminate()
    this.worker=undefined
    for(const request of this.requests.values()) request.fail(error)
  }
}
