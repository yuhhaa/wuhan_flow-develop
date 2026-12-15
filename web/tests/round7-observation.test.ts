import { afterEach, expect, it, vi } from 'vitest'
import { standardMapping } from '../src/datasets/configuration'
import { validateLocalObservations } from '../src/datasets/localObservations'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// Generated locally, using the import format only. Never read a GPS file.
async function read(seconds:number[], useOffset=false, jump=false) {
  vi.stubEnv('VITE_LOCAL_GPS_TEST','1')
  const observations=seconds.map((t,i)=>{
    const ms=Date.parse('2025-01-01T00:00:00Z')+1000*t
    return {vehicle_token:'REAL-T007',observed_at:useOffset&&i===1?'2025-01-01T08:00:00+08:00':new Date(ms).toISOString(),
      t_us:1000*ms,longitude:114+i*(jump?1:0.00001),latitude:30,analysis_speed_kmh:null}
  })
  const a=observations[0],b=observations.at(-1)!
  const records=[{vehicle_token:a.vehicle_token,start:a.observed_at,end:b.observed_at,
    path:[[a.longitude,30],[b.longitude,30]],timestamps:[a.observed_at,b.observed_at],speed:1}]
  const text=JSON.stringify({format:'wuhan-flow-local-observations-v1',origin:'2025-01-01T00:00:00+08:00',crs:'unknown',observations,records,gaps:[]})
  vi.stubGlobal('fetch',async (_:string,init:RequestInit)=>Response.json({
    sha256:JSON.parse(String(init.body)).sha256,authorized:true,crs:'unknown',vehicles:1,points:seconds.length,
  }))
  return validateLocalObservations(text,records,standardMapping,{
    origin:'2025-01-01T00:00',timeUnit:'formatted',speedUnit:'kmh',crsConfirmed:true,
  },new AbortController().signal)
}

it('rejects equal timestamps encoded with two different offsets',async()=>{
  await expect(read([0,0],true)).rejects.toThrow(/重复/)
})
it('rejects out-of-order observations instead of silently re-sorting',async()=>{
  await expect(read([0,10,5])).rejects.toThrow(/倒序/)
})
it('rejects an interval that skips the middle observation',async()=>{
  await expect(read([0,5,10])).rejects.toThrow(/跳过/)
})
it('does not take a small speed field as proof that a displacement is plausible',async()=>{
  await expect(read([0,5],false,true)).rejects.toThrow(/位移速度/)
})
