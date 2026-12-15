import type { ActivityCommand, ActivityReply } from './activityProtocol';

const abortError = () => new DOMException('查询已取消','AbortError');
type Job = { id:number; command:ActivityCommand; resolve:(v:ActivityReply)=>void; reject:(e:Error)=>void; cleanup:()=>void };

/** One executing job. Superseded queued queries never reach the worker. */
export class ActivityClient {
  private worker = new Worker(new URL('./activity.worker.ts',import.meta.url),{type:'module'});
  private queue: Job[] = [];
  private current?: Job;
  private sequence = 0;
  private closed = false;
  constructor(){
    this.worker.onmessage = ({data})=>{
      const job=this.current;
      if(!job || data.id!==job.id)return;
      this.current=undefined;
      job.cleanup();
      if(data.error)job.reject(Error(data.error));else job.resolve(data.value);
      this.dispatch();
    };
    this.worker.onerror = e=>this.close(Error(e.message||'全天统计 Worker 失败'));
    this.worker.onmessageerror = ()=>this.close(Error('统计消息无法解码'));
  }
  get available(){return !this.closed;}
  get idle(){return !this.closed && !this.current && this.queue.length === 0;}
  request<T extends ActivityReply>(command:ActivityCommand, signal?:AbortSignal):Promise<T>{
    if(this.closed || signal?.aborted)return Promise.reject(abortError());
    return new Promise((resolve,reject)=>{
      const job:Job={id:++this.sequence,command,resolve:v=>resolve(v as T),reject,cleanup:()=>signal?.removeEventListener('abort',abort)};
      const abort=()=>{
        this.queue=this.queue.filter(j=>j!==job);
        reject(abortError());
      };
      signal?.addEventListener('abort',abort,{once:true});
      this.queue.push(job);
      this.dispatch();
    });
  }
  private dispatch(){
    if(this.closed || this.current)return;
    const job=this.queue.shift();
    if(job){this.current=job;this.worker.postMessage({id:job.id,command:job.command});}
  }
  close(reason:Error=abortError()){
    this.closed=true;
    this.worker.terminate();
    for(const job of [...this.queue,...(this.current?[this.current]:[])]){
      job.cleanup();job.reject(reason);
    }
    this.queue=[];this.current=undefined;
  }
}
