// Dispatch overlay, adapted from 余俊 eedaa5b. This is an anchor diagram,
// never an OSM road geometry or an independent distance calculation.
import type { Coord } from '../../platform/engine'
import type { RoadCarbonAggregate, TransportActivity } from '../../lowCarbon/contracts'
import { close, measured } from '../../lowCarbon/facade'

export type Road = Pick<
  RoadCarbonAggregate,
  | 'id'
  | 'roadId'
  | 'activityIds'
  | 'passes'
  | 'lengthM'
  | 'kgCO2e'
  | 'kgPerKm'
  | 'startS'
  | 'endS'
  | 'network'
> & { scenario: string; source_type?: string; osmWayId?: string | null }
export type Activity = Pick<
  TransportActivity,
  'id' | 'roadId' | 'start' | 'end' | 'enterS' | 'leaveS' | 'kgCO2e'
> & { state: string; source_type?: string; vehicleId?: string; scenario?: string }
export type Anchors = Record<string, number[]>

export function coordinate(p: unknown): p is Coord {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 85.051129
  )
}

// Same local envelope as map/camera.ts. Never clamp external coordinates into it.
export function localAnchor(p: unknown): p is Coord {
  return coordinate(p) && p[0] >= 111 && p[0] <= 117 && p[1] >= 28 && p[1] <= 33
}

export function endpoints(a: Activity, anchors: Anchors): [Coord, Coord] | null {
  const p = anchors[a.start],
    q = anchors[a.end]
  if (
    a.source_type !== 'synthetic' ||
    !a.roadId ||
    !a.start ||
    !a.end ||
    (a.state !== 'loaded' && a.state !== 'empty') ||
    !measured(a.enterS) ||
    !measured(a.leaveS) ||
    a.enterS >= a.leaveS ||
    !Object.hasOwn(anchors, a.start) ||
    !Object.hasOwn(anchors, a.end) ||
    !coordinate(p) ||
    !coordinate(q) ||
    (p[0] === q[0] && p[1] === q[1])
  )
    return null
  return [p, q]
}

export type Segment = {
  points: [Coord, Coord]
  dash: true
  geometryKind: 'synthetic-anchor'
  networkVersion: string
  timeWindow: { startS: number; endS: number }
  width: number
  color: string
  kgCO2e: number
  kgPerKm: number
}

export function segments<T extends Road>(
  roads: T[],
  activities: Activity[],
  anchors: Anchors,
): (T & Segment)[] {
  const byId = new Map(activities.map((a) => [a.id, a]))
  if (byId.size !== activities.length) return []
  const refs = new Map<string, number>()
  for (const road of roads) {
    for (const id of road.activityIds) refs.set(id, (refs.get(id) ?? 0) + 1)
  }
  const lines: (T & Segment)[] = []
  for (const r of roads) {
    const { kgCO2e, kgPerKm } = r
    if (
      !r.id ||
      !r.roadId ||
      !r.network ||
      !r.scenario ||
      r.source_type !== 'synthetic' ||
      r.osmWayId != null ||
      !r.passes ||
      r.passes !== r.activityIds.length ||
      !measured(r.lengthM) ||
      !r.lengthM ||
      !measured(kgCO2e) ||
      !measured(kgPerKm) ||
      !close(kgPerKm, (kgCO2e * 1000) / r.lengthM) ||
      !measured(r.startS) ||
      !measured(r.endS) ||
      r.startS >= r.endS
    )
      continue
    const first = byId.get(r.activityIds[0])
    const points = first && endpoints(first, anchors)
    if (!first || !points) continue
    // Repeated passes must all belong to this directed leg and window.
    let sum = 0
    const valid = r.activityIds.every((id) => {
      const a = byId.get(id)
      if (
        refs.get(id) !== 1 ||
        !a ||
        a.roadId !== r.roadId ||
        (a.scenario !== undefined && a.scenario !== r.scenario) ||
        a.start !== first.start ||
        a.end !== first.end ||
        a.enterS < r.startS ||
        a.leaveS > r.endS ||
        !endpoints(a, anchors) ||
        !measured(a.kgCO2e)
      )
        return false
      sum += a.kgCO2e
      return true
    })
    if (!valid || !close(sum, kgCO2e)) continue
    lines.push({
      ...r,
      kgCO2e,
      kgPerKm,
      points,
      dash: true,
      geometryKind: 'synthetic-anchor',
      networkVersion: r.network,
      timeWindow: { startS: r.startS, endS: r.endS },
      width: Math.min(14, 2 + 2 * r.passes),
      color: kgPerKm >= 0.75 ? '#ff884e' : kgPerKm >= 0.6 ? '#4cbcff' : '#3ce3ba',
    })
  }
  return lines
}
