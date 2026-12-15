import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Marker } from 'maplibre-gl'
import { useJourney, frame } from '../platform/engine'
import { useApp } from '../stores/app'
import { clock } from '../timeline/clock'
import { createCarbonController, layer, type Controller } from '../map/carbonFlow/overlay'
import type { RoadFlow as Flow } from './roadProjection'
import { follow } from '../map/carbonFlow/follow'
import type { RouteResult } from '../lowCarbon/contracts'
import { time } from './StopCard'
import { playbackStart } from './trip'

import css from './dispatch.module.css'

const cursors = new Map<string, number>()

// The host owns the map. Isolate the planning results visually, without modifying any route.
export function useDispatchMap() {
  const map = useJourney((s) => s.map)
  const [controller, set] = useState<Controller>()
  useLayoutEffect(() => {
    if (!map) return
    const c = createCarbonController(map, () => !matchMedia('(prefers-reduced-motion: reduce)').matches)
    map.stop()
    const previous = {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    }
    const hidden = new Map<string, 'none' | 'visible' | undefined>()
    const hide = () => {
      for (const name of ['zones', 'base', 'current', 'hits', 'picked', 'stops', 'moving', 'vehicle']) {
        const id = 'wf-' + name
        if (!map.getLayer(id)) continue
        if (!hidden.has(id))
          hidden.set(id, map.getLayoutProperty(id, 'visibility') as 'none' | 'visible' | undefined)
        map.setLayoutProperty(id, 'visibility', 'none')
      }
    }
    hide()
    map.on('style.load', hide)
    set(c)
    return () => {
      c.destroy()
      map.off('style.load', hide)
      for (const [id, value] of hidden)
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value ?? 'visible')
      map.jumpTo(previous)
      set(undefined)
    }
  }, [map])
  return { map, controller }
}

export function useRoads(flow: Flow, show: boolean, selected: string, pick: (id: string) => void) {
  const { map, controller } = useDispatchMap()
  useEffect(() => {
    if (!map || !controller || !flow.lines.length) return
    map.resize()
    map.jumpTo({ pitch: 0, bearing: 0 })
    frame(
      map,
      [...flow.display.values()].flatMap((r) => r.points),
      90,
    )
  }, [map, controller, flow])
  useEffect(() => {
    if (controller && show && flow.lines.length)
      return controller.mount(layer, flow.lines, pick, selected, flow.display)
  }, [controller, flow, pick, show, selected])
  useEffect(() => {
    if (!map || !controller || !show) return
    const stops = new Set(flow.legs.flatMap((a) => [a.start, a.end]))
    const marks = [...stops].map((id) => {
      const element = document.createElement('span')
      element.className = css.station
      element.textContent = id
      element.ariaLabel = '模拟站点 ' + id
      return new Marker({ element, anchor: 'bottom', offset: [0, -3] }).setLngLat(flow.anchors[id]).addTo(map)
    })
    return () => marks.forEach((m) => m.remove())
  }, [map, controller, flow, show])
  return controller
}

export function Replay({
  flow,
  route,
  controller,
  visit,
  startAt,
  locate,
}: {
  visit: string
  startAt?: number
  locate: boolean
  flow: Flow
  route: RouteResult
  controller?: Controller
}) {
  const active = useApp((s) => s.active)
  const [tracking, track] = useState(false)
  const [playing, play] = useState(false)
  const slot = visit + '/' + route.id
  const [resume] = useState(() =>
    playbackStart(route.departureS, route.arrivalS, cursors.get(slot) ?? startAt),
  )
  const [position, seek] = useState(resume)
  const [reduced, setReduced] = useState(false)
  const legs = useMemo(
    () =>
      flow.legs.filter(
        (a) => a.vehicleId === route.vehicleId && a.routeId === route.id && route.activities.includes(a.id),
      ),
    [flow, route],
  )
  const start = route.departureS,
    end = route.arrivalS
  // The replay date and the batch date differ. Use the same midnight offset within
  // the current host window; never infer vehicle identity from a replay dataset.
  const offset = Math.floor(clock.start / 86400) * 86400
  const usable =
    !!active && !active.localObservations && start + offset >= clock.start && end + offset < clock.end
  useLayoutEffect(() => {
    const ownsClock = () => useApp.getState().active === active
    if (!usable || !legs.length || !ownsClock()) return
    track(false)
    play(false)
    seek(resume)
    const old = { time: clock.time, speed: clock.speed, loop: clock.loop, playing: clock.playing }
    clock.pause()
    clock.loop = false
    clock.seek(resume + offset)
    const detach = clock.subscribe((t) => {
      if (!ownsClock()) return
      if (t - offset >= end && clock.playing) {
        clock.pause()
        clock.seek(end + offset)
        return
      }
      play(clock.playing)
      seek(Math.max(start, Math.min(end, Math.floor(t - offset))))
    })
    const visibility = () => {
      if (document.hidden && ownsClock()) {
        track(false)
        clock.pause()
      }
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      detach()
      // Another replay configuration may already own this shared clock.
      // In that case release listeners only, including when it is playing.
      if (!ownsClock()) return
      cursors.delete(slot)
      cursors.set(slot, Math.floor(clock.time - offset))
      if (cursors.size > 64) cursors.delete(cursors.keys().next().value!)
      clock.pause()
      clock.loop = old.loop
      clock.speed = old.speed
      clock.seek(old.time)
      if (old.playing && !document.hidden) clock.play()
    }
  }, [active, start, end, offset, usable, legs.length, resume, slot])
  // A static selection or a scrub uses the same interpolation as follow, without moving the camera.
  useEffect(() => {
    if (!controller || !usable || !legs.length || (!locate && !tracking)) return
    const target = tracking
      ? controller
      : {
          cursor: (point: number[]) => controller.cursor(point, false),
          restore: controller.restore,
          onDispose: controller.onDispose,
        }
    return follow(
      target,
      {
        get time() {
          return clock.time - offset
        },
        subscribe: (fn) => clock.subscribe((t) => fn(t - offset)),
      },
      legs,
      flow.anchors,
      flow.paths,
    )
  }, [controller, locate, tracking, legs, flow, offset, usable])
  function run() {
    if (position >= end) clock.seek(start + offset)
    clock.speed = 60
    clock.play()
  }
  if (!legs.length) return null
  if (!usable)
    return <p role="status">当前回放未覆盖这段模拟行程，暂时无法跟拍。请在地图工作台启用全天模拟回放。</p>
  return (
    <div className={css.replay} aria-label="模拟行程回放">
      <div>
        <b>
          {route.vehicleId} · {time(position)}
        </b>{' '}
        <span>{tracking ? (reduced ? '减少动态效果 · 仅标记位置' : '正在跟拍') : '模拟位置'} · 60 倍速</span>
      </div>
      <input
        aria-label="调度回放时间"
        aria-valuetext={time(position)}
        type="range"
        min={start}
        max={end}
        value={position}
        onChange={(e) => clock.seek(+e.target.value + offset)}
      />
      <div>
        <button
          disabled={!controller}
          aria-pressed={tracking}
          onClick={() => {
            if (tracking) {
              track(false)
              clock.pause()
              return
            }
            setReduced(matchMedia('(prefers-reduced-motion: reduce)').matches)
            track(true)
            run()
          }}
        >
          {tracking ? '停止跟拍' : '跟拍 ' + route.vehicleId}
        </button>
        <button onClick={() => (playing ? clock.pause() : run())}>
          {playing ? '暂停行程' : position >= end ? '重新播放' : '播放行程'}
        </button>
        <button
          onClick={() => {
            clock.pause()
            clock.seek(start + offset)
          }}
        >
          回到起点
        </button>
      </div>
    </div>
  )
}
