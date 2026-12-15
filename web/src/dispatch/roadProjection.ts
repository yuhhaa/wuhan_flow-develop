import { pathKm } from '../emissions/DemoEmissionProvider'
import type { Flow } from '../map/carbonFlow/adapter'
import { localAnchor } from '../map/carbonFlow/geometry'
import { version } from '../map/carbonFlow/network'
import type { Coord } from '../platform/engine'
import data from './demo-roads.json'

export interface Path {
  points: Coord[]
  cumulative: number[]
}
export type RoadFlow = Flow & {
  paths: Map<string, Path>
  display: Map<string, { points: Coord[]; version: string; active: boolean }>
}
const same = (p: number[], q: number[]) => p[0] === q[0] && p[1] === q[1]

// Bind only the validated demo ledger to its own local road projection.
// Driving time and carbon stay in the ledger. No links are drawn to off-road stops.
export function projectRoads(flow: Flow, vehicle: string): RoadFlow {
  const display: RoadFlow['display'] = new Map()
  const paths: RoadFlow['paths'] = new Map()
  const anchors: Flow['anchors'] = {}
  const missing = (): RoadFlow => ({
    anchors: {},
    lines: [],
    legs: [],
    paths: new Map(),
    display: new Map(),
    issues: [...flow.issues, '模拟站点与本地道路不匹配，已暂停路线显示和跟拍。'],
  })
  if (!flow.lines.length) return { ...flow, paths, display }
  if (data.version !== version) return missing()
  for (const [id, p] of Object.entries(flow.anchors)) {
    if (!Object.hasOwn(data.stops, id)) return missing()
    const key = id as keyof typeof data.stops
    const { point } = data.stops[key]
    if (!same(p, data.anchors[key]) || !localAnchor(point) || pathKm([p, point]) > 0.1) return missing()
    anchors[id] = point
  }
  const legs = new Map(flow.legs.map((a) => [a.id, a]))
  for (const line of flow.lines) {
    const a = legs.get(line.activityIds[0])
    if (!a || line.network !== data.network || !anchors[a.start] || !anchors[a.end]) return missing()
    const key = a.start + a.end
    if (!Object.hasOwn(data.paths, key)) return missing()
    const { points, arcs } = data.paths[key as keyof typeof data.paths]
    if (
      !points.every(localAnchor) ||
      points.length < 3 ||
      arcs.length !== points.length - 1 ||
      !same(points[0], anchors[a.start]) ||
      !same(points[points.length - 1], anchors[a.end])
    )
      return missing()
    const cumulative = [0]
    for (let i = 1; i < points.length; i++) {
      const d = pathKm([points[i - 1], points[i]])
      if (!(d > 0)) return missing()
      cumulative.push(cumulative[i - 1] + d)
    }
    for (const id of line.activityIds) paths.set(id, { points, cumulative })
    display.set(line.id, { points, version: data.version, active: line.vehicles.includes(vehicle) })
  }
  if (flow.legs.some((a) => !paths.has(a.id))) return missing()
  return { ...flow, anchors, display, paths }
}
