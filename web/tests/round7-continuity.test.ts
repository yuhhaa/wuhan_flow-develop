import { describe, it, expect, vi, afterEach } from 'vitest'
import type { DemoSchedule, DemoVehicle } from '../src/demo/DemoOdSchedule'
import { stateAt } from '../src/demo/DemoOdSchedule'
import type { TripSegment } from '../src/contracts'
import { frameTime, trackGaps, uniqueHeads, validateWindow, verifyObservationPair } from '../src/traffic/continuity'
import { zoomTraffic, type ZoomParticle } from '../src/traffic/zoomTraffic'
import { PlaybackClock } from '../src/timeline/clock'

function sample() {
  const s = {
    vehicle_token: 'SYN-07', render_id: 'a', start: 10, end: 20,
    timestamps: [10, 12, 20], path: [[114,30],[114.0002,30],[114.0004,30]],
  } as TripSegment
  const vehicle = {id: 'SYN-07', stages: [{start:10,end:20,phase:'outbound',segments:[s]}]} as DemoVehicle
  const schedule = {vehicles:[vehicle], segments:[s]} as DemoSchedule
  return {s, vehicle, schedule}
}

describe('round 7 • handover and position evidence', () => {
  it('advances inside the actual overlap and retains the last usable frame during a failed distant load', () => {
    const held = {start:28800, end:32400, lastTime:32399.95}
    expect(frameTime(32400, held)).toBe(32400)
    expect(frameTime(32444.99, held)).toBe(32444.99)
    held.lastTime = 32444.99
    expect(frameTime(32445, held)).toBe(32444.99)
    expect(frameTime(65000, held)).toBe(32444.99)
    expect(frameTime(28755, held)).toBe(28755)
    expect(frameTime(28754.99, held)).toBe(32444.99)
    expect(frameTime(65000)).toBe(65000)
  })
  it('rejects duplicate identities and cross-source token substitution before publishing', () => {
    const {schedule,vehicle,s}=sample()
    validateWindow(schedule)
    schedule.vehicles.push(structuredClone(vehicle))
    expect(()=>validateWindow(schedule)).toThrow(/重复/)
    schedule.vehicles.pop()
    s.vehicle_token='another'
    expect(()=>validateWindow(schedule)).toThrow(/不一致/)
  })
  it('accepts an identical polyline endpoint but rejects conflicting samples or time reversal', () => {
    const {schedule,s}=sample()
    s.timestamps.splice(1,0,12)
    s.path.splice(1,0,[...s.path[1]])
    validateWindow(schedule)
    s.path[2][0]+=0.00001
    expect(()=>validateWindow(schedule)).toThrow(/冲突/)
    s.timestamps[2]=11
    expect(()=>validateWindow(schedule)).toThrow(/倒序/)
  })
  it('does not interpolate across missing time or leave a ghost after the final segment', () => {
    const {vehicle,s,schedule}=sample()
    const next = {...s,start:22,end:32,timestamps:[22,24,32],render_id:'b'}
    vehicle.stages.push({...vehicle.stages[0],start:22,end:32,segments:[next]})
    expect(trackGaps([s,next])).toBe(1)
    expect(stateAt(vehicle,16)?.position[0]).toBeCloseTo(114.0003,7)
    expect(stateAt(vehicle,20)).toBeNull()
    expect(stateAt(vehicle,21)).toBeNull()
    expect(stateAt(vehicle,22)?.id).toBe(vehicle.id)
    expect(stateAt(vehicle,32)).toBeNull()
    next.start=next.timestamps[0]=19
    expect(()=>validateWindow(schedule)).toThrow(/重叠/)
  })
  it('checks elapsed observation time and actual geodesic displacement', () => {
    verifyObservationPair([114,30],[114.0003,30],1)
    for (const seconds of [0,-1,61]) expect(()=>verifyObservationPair([114,30],[114,30],seconds)).toThrow()
    expect(()=>verifyObservationPair([114,30],[115,30],3)).toThrow()
  })
  it('retains identity and geographic position after filtering, zoom blending and changing view', () => {
    const {s}=sample()
    const rows:ZoomParticle[]=['fuel','electric'].map((_,i)=>({
      ...s,id:'v'+i,vehicleId:'v'+i,energy:i?'electric':'fuel',weight:1,alpha:1,
      operation:'Cruise',edgeId:'east',speed:22,
    }))
    function draw(visible:ZoomParticle[],zoom:number) {
      return uniqueHeads(zoomTraffic(visible,zoom,16,3,'fleet','query').heads)
        .map(p=>[p.representativeId??p.vehicleId??p.id,p.position] as const)
        .sort(([a],[b])=>a.localeCompare(b))
    }
    const mixed=draw(rows,15.2)
    expect(mixed).toHaveLength(2)
    expect(draw(rows.slice(0,1),15.2)).toEqual(mixed.slice(0,1))
    expect(draw(rows,17)).toEqual(mixed)
    expect(draw(rows,15.2)).toEqual(mixed)
  })
})

describe('round 7 • one playback clock', () => {
  afterEach(()=>vi.unstubAllGlobals())
  it.each([1,5,20,60,900])('advances at %i× and ignores stale callbacks and invalid seeks', speed=>{
    const c=new PlaybackClock()
    c.speed=speed
    c.seek(10)
    c.play()
    c.tick(100)
    c.play()
    c.tick(600)
    c.tick(400)
    c.seek(NaN)
    c.tick(1100)
    expect(c.time).toBe(10+speed)
    c.pause()
    c.tick(50000)
    expect(c.time).toBe(10+speed)
  })
  it('allows fast bidirectional scrubbing and seeds a fresh timestamp on resume',()=>{
    const c=new PlaybackClock()
    c.range(0,86400)
    c.play()
    for(const t of [32399,32401,65000,5,3599,3600]) c.seek(t)
    c.tick(2000)
    c.pause()
    c.play()
    c.tick(530000)
    expect(c.time).toBe(3600)
    c.tick(530100)
    expect(c.time).toBe(3601)
  })
  it('stops at midnight unless looping was requested and then carries only the remainder',()=>{
    const c=new PlaybackClock()
    c.range(0,86400)
    for(const loop of [false,true]){
      c.loop=loop
      c.seek(86399)
      c.play()
      c.tick(0)
      c.tick(200)
      expect(c.playing).toBe(loop)
      expect(c.time).toBe(loop?1:86399.999)
    }
  })
  it('never schedules a second animation loop and cancels the pending callback on exit',()=>{
    const request=vi.fn(()=>51),cancel=vi.fn()
    vi.stubGlobal('requestAnimationFrame',request)
    vi.stubGlobal('cancelAnimationFrame',cancel)
    const c=new PlaybackClock()
    c.play()
    c.startAnimation()
    c.startAnimation()
    c.play()
    expect(c.pendingFrame).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    c.stopAnimation()
    expect(cancel).toHaveBeenCalledWith(51)
    expect(c.pendingFrame).toBe(false)
    c.play()
    expect(request).toHaveBeenCalledTimes(1)
  })
})
