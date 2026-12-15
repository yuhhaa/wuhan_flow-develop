// Adapted from 余俊 eedaa5b. The caller projects platform time into
// seconds since midnight for this batch. This module never owns a clock.
import { endpoints, type Activity, type Anchors } from './geometry'
import type { Path } from '../../dispatch/roadProjection'
import type { Controller } from './overlay'

export type Clock = {
  readonly time?: number
  subscribe: (tick: (seconds: number) => void) => () => void
}

type Target = Pick<Controller, 'cursor' | 'restore'> & Partial<Pick<Controller, 'onDispose'>>
const active = new WeakMap<Target, () => void>()

export function along({ points, cumulative }: Path, fraction: number) {
  let left = 0,
    right = points.length - 1
  if (fraction <= 0) return points[0]
  if (fraction >= 1) return points[right]
  const distance = fraction * cumulative[right]
  while (right - left > 1) {
    const mid = (left + right) >> 1
    if (cumulative[mid] < distance) left = mid
    else right = mid
  }
  const part = (distance - cumulative[left]) / (cumulative[right] - cumulative[left])
  return points[left].map((v, i) => v + (points[right][i] - v) * part)
}

export function follow(
  map: Target,
  clock: Clock,
  legs: Activity[],
  anchors: Anchors,
  paths?: ReadonlyMap<string, Path>,
) {
  active.get(map)?.()
  const ordered = [...legs].sort((a, b) => a.enterS - b.enterS)
  if (
    !ordered.length ||
    ordered.some((a, i) => {
      const previous = ordered[i - 1]
      return (
        !endpoints(a, anchors) ||
        (paths && !paths.has(a.id)) ||
        a.vehicleId !== ordered[0].vehicleId ||
        a.scenario !== ordered[0].scenario ||
        (previous && (a.start !== previous.end || a.enterS < previous.leaveS))
      )
    })
  )
    return () => {}

  let stopped = false
  function update(t: number) {
    if (stopped || !Number.isFinite(t)) return
    // Interpolate only within a driving leg. Hold the common stop during
    // service/wait gaps, also when seeking backwards on the shared timeline.
    const a = ordered.find((x) => x.leaveS >= t) ?? ordered[ordered.length - 1]
    const points = endpoints(a, anchors)
    if (!points) return
    const [p, q] = points
    const f = Math.min(1, Math.max(0, (t - a.enterS) / (a.leaveS - a.enterS)))
    if (paths) map.cursor(along(paths.get(a.id)!, f))
    else map.cursor([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f])
  }

  if (clock.time !== undefined) update(clock.time)
  const off = clock.subscribe(update)
  let release: () => void = () => undefined
  function stop() {
    if (stopped) return
    stopped = true
    active.delete(map)
    off()
    release()
    map.restore()
  }
  active.set(map, stop)
  release = map.onDispose?.(stop) ?? release
  return stop
}
