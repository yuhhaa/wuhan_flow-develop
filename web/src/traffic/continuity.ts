import type { DemoSchedule } from '../demo/DemoOdSchedule'
import type { ZoomParticle } from './zoomTraffic'
import type { TripSegment } from '../contracts'
import { pathKm } from '../emissions/DemoEmissionProvider'

// The encoder includes complete stages intersecting either side of a 45 s overlap.
export function frameTime(requested: number, held?: {start: number; end: number; lastTime: number}) {
  return held && (requested < held.start - 45 || requested >= held.end + 45) ? held.lastTime : requested
}

export function validateWindow(schedule: DemoSchedule) {
  const vehicles = new Set<string>()
  const segments = new Set<string>()
  for (const v of schedule.vehicles) {
    if (!v.id || vehicles.has(v.id)) throw Error('回放窗口包含重复或缺失的车辆编号')
    vehicles.add(v.id)
    let last = -Infinity
    for (const stage of v.stages) {
      if (!stage.segments.length || !(stage.end > stage.start)) throw Error('车辆行程缺少有效片段')
      for (const s of stage.segments) {
        if (s.vehicle_token !== v.id || !s.render_id || segments.has(s.render_id))
          throw Error('车辆编号与轨迹不一致或片段重复')
        segments.add(s.render_id)
        if (!(s.end > s.start) || s.start < last - 1e-6 || s.timestamps.length < 2 ||
            s.path.length !== s.timestamps.length || Math.abs(s.timestamps[0]-s.start)>1e-6 ||
            Math.abs(s.timestamps.at(-1)!-s.end)>1e-6) throw Error('车辆片段重叠或采样时段不完整')
        last = s.end
        for (let i = 0; i < s.timestamps.length; i++) {
          const t = s.timestamps[i], point = s.path[i]
          if (!Number.isFinite(t) || !(Math.abs(point[0])<=180 && Math.abs(point[1])<=90))
            throw Error('轨迹时间或坐标无效')
          if (i === 0) continue
          const dt = t-s.timestamps[i-1], prior=s.path[i-1]
          // Encoded polylines can repeat an identical endpoint with the same timestamp.
          if (dt<0 || (!dt && (point[0]!==prior[0] || point[1]!==prior[1])))
            throw Error('车辆采样时间倒序或同一时刻位置冲突')
        }
      }
    }
  }
}

export function verifyObservationPair(a: number[], b: number[], seconds: number) {
  const speed = pathKm([a,b])*3600/seconds
  if (!(seconds>0 && seconds<=60 && Number.isFinite(speed) && speed<=160))
    throw Error('相邻观测时间或实际位移速度异常，不能连续回放。')
}

// Merge only the two display representations of one physical vehicle, after the opacity transition.
// Never add their weights: both represent the same underlying observation.
export function uniqueHeads(heads: ZoomParticle[]) {
  const result = new Map<string,ZoomParticle>()
  for (const p of heads) {
    const key=p.representativeId ?? p.vehicleId ?? p.id
    const previous=result.get(key)
    if (!previous) result.set(key,p)
    else {
      const a=previous.alpha??1, b=p.alpha??1
      result.set(key,{...(a>=b?previous:p),alpha:Math.min(1,a+b)})
    }
  }
  return [...result.values()]
}

export function trackGaps(segments: TripSegment[]) {
  const ends = new Map<string,number>()
  let interruptions=0
  for (const p of segments) {
    const end=ends.get(p.vehicle_token)
    if(end!==undefined && p.start>end+1e-6) interruptions++
    ends.set(p.vehicle_token,p.end)
  }
  return interruptions
}
