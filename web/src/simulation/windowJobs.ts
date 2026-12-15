// A plan is local to one verified manifest + one clock subscription.
// Keep the current hour and at most two useful successors in the existing LRU.
export interface TimeSlot {start:number; end:number}
interface Cursor extends TimeSlot {time:number; speed:number; loop:boolean; playing:boolean}

export function successors<T extends TimeSlot>(windows:T[], current:T, clock:Cursor):T[] {
  if (!clock.playing || clock.time < clock.start || clock.time >= clock.end) return []
  const future:T[] = []
  const horizon = Math.max(120, clock.speed * 12)
  const limit = clock.speed >= 300 ? 2 : 1
  let cursor = current, distance = Math.min(clock.end, current.end) - clock.time
  while (future.length < limit && distance <= horizon) {
    const wrap = cursor.end >= clock.end
    if (wrap && !clock.loop) break
    const next = wrap
      ? windows.find(w => w.start <= clock.start && clock.start < w.end)
      : windows[windows.indexOf(cursor)+1]
    if (!next || next === current || future.includes(next)) break
    future.push(next)
    cursor = next
    distance += Math.min(next.end, clock.end) - Math.max(next.start, clock.start)
  }
  return future
}

type Work<T> = { controller:AbortController; promise:Promise<T> }

// The same promise survives promotion from speculation to foreground. Aborted
// readers do not invalidate a newer request for the same slot.
export class WindowJobs<T> {
  private readonly running = new Map<number,Work<T>>()
  read(start:number, load:(signal:AbortSignal)=>Promise<T>) {
    const existing=this.running.get(start)
    if(existing) return existing.promise
    const controller=new AbortController()
    const promise=load(controller.signal).finally(()=>{
      if(this.running.get(start)?.controller===controller) this.running.delete(start)
    })
    this.running.set(start,{controller,promise})
    return promise
  }
  retain(starts:number[]) {
    for(const [start,job] of this.running) {
      if(starts.includes(start)) continue
      this.running.delete(start)
      job.controller.abort()
    }
  }
}

// One download/inflate/digest task at a time. Cancellation can interrupt fetch,
// but an already running gzip or WebCrypto operation must drain before the next.
export class DecodeLane {
  private tail=Promise.resolve()
  run<T>(signal:AbortSignal, read:()=>Promise<T>) {
    const promise=this.tail.then(()=>{
      signal.throwIfAborted()
      return read()
    })
    this.tail=promise.then(()=>{},()=>{})
    return promise
  }
}
