import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { successors, DecodeLane, WindowJobs } from '../src/simulation/windowJobs'
import { WindowReader, type WindowCommand, type WindowMessage } from '../src/simulation/windowReader'
import { verifiedBytes } from '../src/simulation/resourceCache'
import { PlaybackClock } from '../src/timeline/clock'
import { frameTime } from '../src/traffic/continuity'

const slots=Array.from({length:24},(_,i)=>({start:i*3600,end:(i+1)*3600,url:'/windows/policy-'+i+'.json.gz',sha256:'a'.repeat(64)}))
const cursor={time:44500,start:0,end:86400,speed:900,playing:true,loop:false}
afterEach(()=>vi.unstubAllGlobals())

describe('Round 8 — planning from the active clock',()=>{
  it('retains the 3-window limit even when a 3D frame jumps into the next hour',()=>{
    expect(successors(slots,slots[12],cursor)).toEqual([slots[13],slots[14]])
    expect(successors(slots,slots[13],{...cursor,time:47900})).toEqual([slots[14],slots[15]])
  })
  it('does not warm the next file on startup or while paused',()=>{
    expect(successors(slots,slots[12],{...cursor,playing:false})).toEqual([])
    expect(successors(slots,slots[12],{...cursor,speed:1})).toEqual([])
    expect(successors(slots,slots[12],{...cursor,speed:1,time:46700})).toEqual([slots[13]])
  })
  it('does not fetch across a finite query end; a loop wraps to its own start',()=>{
    const range={...cursor,start:41700,end:48000}
    expect(successors(slots,slots[12],range)).toEqual([slots[13]])
    expect(successors(slots,slots[12],{...range,loop:true})).toEqual([slots[13],slots[11]])
    expect(successors(slots,slots[23],{...cursor,time:86399,loop:true})).toEqual([slots[0],slots[1]])
    expect(successors(slots,slots[12],{...cursor,start:44000,end:45000,loop:true})).toEqual([])
  })
  it('preserves the clock across pause and resume during a retained 3D frame',()=>{
    const c=new PlaybackClock()
    c.range(0,86400);c.seek(46700);c.speed=900;c.play();c.tick(0);c.tick(2000)
    const held={start:43200,end:46800,lastTime:46700}
    expect(c.time).toBe(48500)
    expect(frameTime(c.time,held)).toBe(46700)
    c.pause();c.play();c.tick(90000)
    expect(c.time).toBe(48500)
    expect(frameTime(c.time)).toBe(48500)
  })
  it('samples a long 900× loop with 2D/3D frame delays without inventing intermediate slots',()=>{
    const c=new PlaybackClock()
    c.range(0,86400);c.speed=900;c.seek(0);c.play();c.tick(0)
    let ms=0,loops=0
    while(ms<610000){
      const t=c.time
      ms+=ms%20000<8000?2100:160
      c.tick(ms)
      if(c.time<t)loops++
      const current=slots[Math.floor(c.time/3600)]
      const planned=successors(slots,current,c)
      expect(new Set([current,...planned]).size).toBe(3)
      expect(planned[0].start).toBe(current.end%86400)
    }
    expect(loops).toBe(6)
  })
})

describe('Round 8 — window ownership and decoding',()=>{
  it('promotes the same in-flight work instead of downloading or parsing twice',async()=>{
    const jobs=new WindowJobs<string>()
    const read=vi.fn(async()=>'ready')
    const first=jobs.read(2,read)
    jobs.retain([2,3,4])
    expect(jobs.read(2,read)).toBe(first)
    await expect(first).resolves.toBe('ready')
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('cancels an expired hour and does not release a newer request with the same key',async()=>{
    const jobs=new WindowJobs<number>()
    let finish!:()=>void
    let oldSignal!:AbortSignal
    const old=jobs.read(12,s=>new Promise(resolve=>{oldSignal=s;finish=()=>resolve(12)}))
    jobs.retain([15,16,17])
    expect(oldSignal.aborted).toBe(true)
    const next=jobs.read(12,s=>new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason))))
    finish();await old
    expect(jobs.read(12,async()=>0)).toBe(next)
    jobs.retain([])
    await expect(next).rejects.toMatchObject({name:'AbortError'})
  })
  it('serializes gzip under a slow tile load, discards queued stale work and drains a failed job',async()=>{
    const lane=new DecodeLane(),dead=new AbortController(),live=new AbortController()
    const order:string[]=[]
    let finish!:()=>void
    const a=lane.run(live.signal,()=>new Promise<void>(resolve=>{order.push('first');finish=resolve}))
    const b=lane.run(dead.signal,async()=>order.push('stale')).catch(e=>e.name)
    const fail=lane.run(live.signal,async()=>{order.push('failed');throw Error('corrupt')}).catch(e=>e.message)
    const last=lane.run(live.signal,async()=>order.push('current'))
    await Promise.resolve();dead.abort()
    expect(order).toEqual(['first'])
    finish();await a
    expect(await b).toBe('AbortError')
    expect(await fail).toBe('corrupt')
    await last
    expect(order).toEqual(['first','failed','current'])
  })
  it('validates the decoded digest on raw and encoded transports, including failure',async()=>{
    const text='{"start":0}',h=createHash('sha256').update(text).digest('hex')
    for(const raw of [Buffer.from(text),gzipSync(text)]){
      const data=new Uint8Array(raw).buffer
      const x=await verifiedBytes(data,h,new AbortController().signal,'/windows/q')
      expect(new TextDecoder().decode(x)).toBe(text)
      await expect(verifiedBytes(data,'b'.repeat(64),new AbortController().signal,'/windows/q')).rejects.toThrow(/摘要/)
    }
  })
  it('rejects path substitution before dispatch to the worker',()=>{
    expect(()=>new WindowReader().read({...slots[0],url:'/../input'},new AbortController().signal,true)).toThrow(/路径/)
  })
  it('ignores a delayed worker reply on reverse seek and releases the single worker on teardown',async()=>{
    const sent:WindowCommand[]=[]
    const terminated=vi.fn()
    let reply!:(id:number,start:number)=>void
    class SimulatedWorker {
      onmessage!:(msg:{data:WindowMessage})=>void
      constructor(){
        reply=(id,start)=>this.onmessage({data:{id,times:{},buffer:new TextEncoder().encode(JSON.stringify({start})).buffer}})
      }
      postMessage(job:WindowCommand){sent.push(job)}
      terminate=terminated
    }
    vi.stubGlobal('Worker',SimulatedWorker)
    const reader=new WindowReader()
    const from=new AbortController()
    const stale=reader.read(slots[22],from.signal,true)
    from.abort()
    const target=reader.read(slots[5],new AbortController().signal,false)
    reply(1,79200);reply(2,18000)
    await expect(stale).rejects.toMatchObject({name:'AbortError'})
    await expect(target).resolves.toEqual({start:18000})
    expect(sent[1]).toEqual({id:1,cancel:true})
    const pending=reader.read(slots[6],new AbortController().signal,true)
    reader.close()
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(terminated).toHaveBeenCalledTimes(1)
  })
})
