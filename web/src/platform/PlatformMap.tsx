import { useEffect, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { Map as GLMap, MapMouseEvent } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { useDemoWindow } from '../simulation/prebuiltReplay'
import { frameTime } from '../traffic/continuity'
import { stateAt } from '../demo/DemoOdSchedule'
import { clock } from '../timeline/clock'
import { useApp } from '../stores/app'
import {
  api,
  conflict,
  current,
  frame,
  interpolate,
  report,
  routePoints,
  setJourney,
  useJourney,
  type Coord,
} from './engine'
import { data, line, point } from './drawing'
import { PlanDesk } from './PlanDesk'
import './platform.css'
const routeTint = { S0: '#68bff8', S1: '#59ddc1', S2: '#f5d469' } as const
const empty = (): FeatureCollection => ({ type: 'FeatureCollection', features: [] })
function mount(map: GLMap) {
  for (const name of [
    'network',
    'zones',
    'base',
    'current',
    'hits',
    'picked',
    'stops',
    'moving',
    'vehicle',
  ]) {
    const id = 'wf-' + name
    if (map.getSource(id)) continue
    map.addSource(id, { type: 'geojson', data: empty(), tolerance: 0 })
    if (name === 'zones') {
      map.addLayer({
        id,
        source: id,
        type: 'fill',
        paint: { 'fill-color': '#f290bc', 'fill-opacity': 0.15, 'fill-outline-color': '#ff89b4' },
      })
    } else if (['moving', 'vehicle', 'stops'].includes(name)) {
      map.addLayer({
        id,
        source: id,
        type: 'circle',
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': name === 'stops' ? 6 : 7,
          'circle-stroke-color': '#0d1b2a',
          'circle-stroke-width': 2,
        },
      })
    } else
      map.addLayer({
        id,
        source: id,
        type: 'line',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint:
          name === 'network'
            ? { 'line-color': '#accddb', 'line-opacity': 0.55, 'line-width': 1.4 }
            : {
                'line-color': name === 'current' ? routeTint[useJourney.getState().plan] : ['get', 'color'],
                ...(name === 'current' ? {
                  'line-color-transition': { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 },
                } : {}),
                'line-width': ['get', 'w'],
                ...(name === 'base' ? { 'line-dasharray': [2, 2] } : {}),
              },
      })
  }
}
type Props = { map: GLMap | null; visible: boolean; planning: boolean; failure: string }
function LiveMarker({ map }: { map: GLMap }) {
  const time = useJourney((s) => s.elapsed),
    route = useJourney(current),
    q = useJourney(report)?.request,
    show = useJourney((s) => s.show)
  useEffect(() => {
    if (!route?.edges.length || !show || !q || !time) {
      data(map, 'moving', [])
      return
    }
    const t = q.depart + time,
      e = route.edges.find((x) => x.leave >= t) ?? route.edges.at(-1)!
    data(map, 'moving', [point(interpolate(e, t), '#ffe46c')])
  }, [map, route, q, show, time])
  return null
}
const phases = { origin_dwell: '起点停留', outbound: '去程行驶', destination_dwell: '目的地停留', inbound: '返程行驶' }

function ObserveVehicle({ map, visible, caption }: { map: GLMap; visible: boolean; caption: { current: HTMLSpanElement | null } }) {
  const selected = useJourney((s) => s.vehicle),
    locate = useJourney((s) => s.locate)
  const focused = useRef(-1)
  const windowState=useDemoWindow()
  const config = useApp((s) => s.active),
    filter = useApp((s) => s.filter)
  useEffect(() => {
    const current = windowState.configId===config?.id
    const schedule = current ? windowState.schedule : config?.odSchedule
    const vehicle = selected ? schedule?.vehicles.find((v) => v.id === selected) : undefined
    function describe(value: string) {
      const label = caption.current
      if (label && label.textContent !== value) label.textContent = value
    }
    if (!visible || !vehicle || config?.localObservations) {
      describe(windowState.status === 'loading' ? '正在加载行程' : '当前无对应行程')
      data(map, 'vehicle', [])
      return
    }
    function update(focus = false) {
      if (!vehicle) return
      const w=useDemoWindow.getState()
      if (current && w.schedule!==schedule) return
      const state = stateAt(vehicle, frameTime(clock.time,current?w.retained:undefined))
      if (
        !state ||
        !filter.energies.includes(state.segment.energy) ||
        !filter.classes.includes(state.segment.vehicle_class) ||
        !filter.operations.includes(state.segment.operation)
      ) {
        describe(!state ? '该时刻无轨迹' : '当前筛选已隐藏')
        data(map, 'vehicle', [])
        return
      }
      const held = w.retained && frameTime(clock.time,w.retained) !== clock.time
      describe('模拟行程 · ' + phases[state.phase] + (held ? '（上次画面）' : ''))
      const position: Coord = [state.position[0], state.position[1]]
      data(map, 'vehicle', [point(position, '#ffb44b')])
      if (focus) map.easeTo({ center: position, zoom: 15, duration: 350 })
    }
    update(focused.current !== locate)
    focused.current = locate
    return clock.subscribe(() => update())
  }, [map, config, selected, locate, visible, filter, windowState, caption])
  return null
}
function draw(map: GLMap, planning: boolean) {
  const state = useJourney.getState(),
    r = report(state),
    route = current(state),
    base = state.plan === 'S0' ? route : r?.scenarios.S0?.routes[0]
  const visible = state.show && !!r
  if (visible && map.getLayer('wf-current') && map.getPaintProperty('wf-current', 'line-color') !== routeTint[state.plan])
    map.setPaintProperty('wf-current', 'line-color', routeTint[state.plan])
  data(
    map,
    'zones',
    visible
      ? r.request.rules.map((rule) => ({ type: 'Feature', geometry: rule.geometry, properties: {} }))
      : [],
  )
  data(map, 'base', visible && base && state.plan !== 'S0' ? [line(routePoints(base), '#aabacf', 3.3)] : [])
  data(
    map,
    'hits',
    visible && base
      ? base.policyConflicts.flatMap((h) => {
          const v = conflict(base, h)
          return v ? [line(v.segment, '#ff5068', 7)] : []
        })
      : [],
  )
  data(
    map,
    'current',
    visible && route
      ? route.edges.flatMap((e, i) => (e.meters > 0 ? [line(e.coordinates, routeTint[state.plan], 5.6, i)] : []))
      : [],
  )
  if (r) {
    const edge = route && state.edge !== null ? route.edges[state.edge] : undefined
    data(map, 'picked', visible && edge ? [line(edge.coordinates, '#fafafa', 9)] : [])
    data(
      map,
      'stops',
      visible && route
        ? [
            point(route.edges[0].coordinates[0], '#4ce4c0'),
            point(route.edges.at(-1)!.coordinates[1], '#ffaf63'),
          ]
        : [],
    )
  } else if (!planning) {
    data(map, 'picked', [])
    data(map, 'stops', [])
  }
}
export default function PlatformMap({ map, planning, visible, failure }: Props) {
  const route = useJourney(current),
    r = useJourney(report),
    shown = useJourney((s) => s.show),
    vehicle = useJourney((s) => s.vehicle)
  const caption = useRef<HTMLSpanElement>(null)
  const [visited, setVisited] = useState(planning)
  useEffect(
    () =>
      useApp.subscribe((next, prev) => {
        const selected = useJourney.getState().vehicle
        if (!selected || next.active === prev.active) return
        const a = prev.active?.odSchedule, b = next.active?.odSchedule
        // A synthetic label alone cannot identify a vehicle from a different demand or a GPS feed.
        if (a?.daily && b?.daily && a.daily.demandVersion === b.daily.demandVersion &&
            a.networkVersion === b.networkVersion && b.vehicles.some(v => v.id === selected)) return
        if (next.active?.id !== prev.active?.id) setJourney({ vehicle: undefined })
      }),
    [],
  )
  const [notice, warn] = useState('')
  useEffect(() => {
    if (planning) {
      setVisited(true)
      setJourney({ show: true })
    } else setJourney({ target: undefined, running: false })
  }, [planning])
  useEffect(() => {
    if (!map) return
    setJourney({ map })
    const redraw = () => draw(map, planning)
    const restore = () => {
      mount(map)
      redraw()
    }
    restore()
    const unsubscribe = useJourney.subscribe((s, p) => {
      if (
        s.live !== p.live ||
        s.archive !== p.archive ||
        s.past !== p.past ||
        s.plan !== p.plan ||
        s.rank !== p.rank ||
        s.edge !== p.edge ||
        s.show !== p.show
      )
        redraw()
    })
    const select = (e: MapMouseEvent) => {
      if (useJourney.getState().target || !planning || !map.getLayer('wf-current')) return
      const i = map.queryRenderedFeatures(e.point, { layers: ['wf-current'] })[0]?.properties?.i
      if (typeof i === 'number') setJourney({ edge: i })
    }
    map.on('click', select)
    map.on('style.load', restore)
    return () => {
      unsubscribe()
      map.off('click', select)
      map.off('style.load', restore)
      setJourney({ map: null })
    }
  }, [map, planning])
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setJourney({ running: false })
    }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [])
  useEffect(() => {
    if (!map) return
    if (!planning) {
      data(map, 'network', [])
      return
    }
    let controller: AbortController | undefined,
      timer = 0
    const read = () => {
      controller?.abort()
      clearTimeout(timer)
      const b = map.getBounds()
      if (b.getEast() - b.getWest() > 0.12 || b.getNorth() - b.getSouth() > 0.1) {
        data(map, 'network', [])
        warn('')
        return
      }
      timer = window.setTimeout(async () => {
        const c = new AbortController()
        controller = c
        try {
          const { data: result } = await api<{ features: Feature[]; overview?: boolean }>(
            'roads',
            { bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(',') },
            c.signal,
          )
          if (!c.signal.aborted) {
            data(map, 'network', result.features)
            warn(result.overview ? '当前视野内道路过多，请放大地图查看路段。' : '')
          }
        } catch {
          if (!c.signal.aborted) warn('研究路网加载失败，附近道路可能显示不全。请检查连接后移动地图重试。')
        }
      }, 250)
    }
    read()
    map.on('moveend', read)
    return () => {
      controller?.abort()
      clearTimeout(timer)
      map.off('moveend', read)
      data(map, 'network', [])
    }
  }, [map, planning])
  return (
    <>
      {failure && <FlatFallback />}
      {map && (
        <>
          <LiveMarker map={map} />
          <ObserveVehicle caption={caption} map={map} visible={visible && !planning} />
        </>
      )}
      {(visited || planning) && <PlanDesk open={planning} map={map} notice={notice} />}
      {!planning && (r || vehicle) && (
        <div className="wf-linked">
          {r && (
            <>
              <Link to="/routing">
                {r === useJourney.getState().archive ? '2.2 历史' : '2.4 研究'} ·{' '}
                {r.request.mode === 'strict' ? '严格核验' : '模拟 · 权限待核'}
              </Link>
              {route && (
                <button
                  onClick={() => {
                    setJourney({ show: true })
                    frame(map, routePoints(route), 240)
                  }}
                >
                  定位路线
                </button>
              )}
              <button onClick={() => setJourney({ show: !shown })}>{shown ? '隐藏' : '显示'}</button>
            </>
          )}
          {vehicle && (
            <div>
              <span ref={caption} />{' '}
              <button onClick={() => setJourney({ vehicle: undefined })}>取消车辆 {vehicle}</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
function FlatFallback() {
  const [shapes, set] = useState<Geometry[]>([])
  const r = useJourney(current)
  useEffect(() => {
    const c = new AbortController()
    fetch('/geo/regions.geojson', { signal: c.signal })
      .then((x) => x.json())
      .then((g: FeatureCollection) => set(g.features.map((f) => f.geometry)))
      .catch(() => {})
    return () => c.abort()
  }, [])
  const project = ([x, y]: number[]) => [(x - 113.65) * 650, (31.4 - y) * 750].join(',')
  const polygons = shapes.flatMap((s) =>
    s.type === 'Polygon' ? [s.coordinates] : s.type === 'MultiPolygon' ? s.coordinates : [],
  )
  return (
    <svg aria-label="无 WebGL 二维参考图" viewBox="0 0 1000 1100" className="wf-flat">
      {polygons.map((p, i) => (
        <polygon key={i} points={p[0].map(project).join(' ')} fill="#183d4b" stroke="#61acbc" />
      ))}
      {r && (
        <polyline
          points={routePoints(r).map(project).join(' ')}
          fill="none"
          stroke={routeTint[useJourney.getState().plan]}
          strokeWidth="4"
        />
      )}
    </svg>
  )
}
