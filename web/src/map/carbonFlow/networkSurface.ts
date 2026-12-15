import { studyZones } from './studyLayers'
import { weight } from './flowVisual'
import type { ExpressionSpecification } from 'maplibre-gl'
import type { GeoJSONSource, Map as GLMap, MapLayerMouseEvent } from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import { value, included, type Network, type Trace } from './network'
import type { Report } from './useNetwork'
export const core = 'wf-network-flow'
const extras = core + '-study'
const casing = core + '-case'
const target = core + '-selected'
export const overlays = {
  roads: '道路碳流',
  track: '车辆轨迹',
  route: '运输路线',
  zone: '限行区域',
  nodes: '重点物流节点',
  coverage: '数据覆盖范围',
}
export type Switches = Record<keyof typeof overlays, boolean>
export const defaults: Switches = {
  roads: true,
  track: false,
  route: true,
  zone: false,
  nodes: false,
  coverage: false,
}
export function mapData(
  n: Network,
  s: Report['stats'],
  scale: Report['scale'],
  metric: Report['view']['metric'],
  sparse = false,
): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: n.p.arc
      .map((x, i): Feature | null => {
        if (sparse && !s.counts[i]) return null
        const v = value(n, s, i, metric)
        return {
          id: i,
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [x.a, x.b] },
          properties: {
            key: x.id,
            plan: s.scenario,
            period: s.range.join('-'),
            color: v === null ? '#627c92' : scale.paint(v),
            present: v !== null,
            v,
            count: s.counts[i],
            width: weight(s.counts[i]),
          },
        }
      })
      .filter((f): f is Feature => f !== null),
  }
}
export function focusGeometry(n: Network, t: Trace) {
  const profile = n.p.profiles[t.task.legs[t.leg].profile],
    path = n.p.paths[profile.route]
  return [n.p.arc[path[0]].a, ...path.map((k) => n.p.arc[k].b)]
}
export function detailData(
  n: Network,
  s: Report['stats'],
  t: Trace | undefined,
  zones = studyZones(n, []),
): FeatureCollection {
  const features: Feature[] = [...zones]
  const nodes = new Map<string, { point: number[]; count: number }>()
  for (const row of n.plans[s.scenario]) {
    for (const leg of row.legs) {
      if (!included(leg.start, s.range)) continue
      const k = n.p.paths[n.p.profiles[leg.profile].route][0],
        x = n.p.arc[k]
      const node = nodes.get(x.from) ?? { point: x.a, count: 0 }
      node.count++
      nodes.set(x.from, node)
    }
  }
  for (const [id, node] of nodes)
    if (node.count >= 2)
      features.push({
        type: 'Feature',
        properties: { kind: 'nodes', id, count: node.count },
        geometry: { type: 'Point', coordinates: node.point },
      })
  if (t) {
    const line = focusGeometry(n, t)
    features.push(
      { type: 'Feature', properties: { kind: 'route' }, geometry: { type: 'LineString', coordinates: line } },
      {
        type: 'Feature',
        properties: { kind: 'vehicle', id: t.vehicleId },
        geometry: { type: 'Point', coordinates: line[t.position] },
      },
    )
  }
  // A presentation ribbon over the selected directed segment. No new road or activity.
  if (t) {
    const k = n.index.get(t.roadId!)!
    const { a, b } = n.p.arc[k]
    const cos = Math.cos((a[1] * Math.PI) / 180)
    const dx = (b[0] - a[0]) * cos,
      dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    if (!(length > 0)) return { type: 'FeatureCollection', features }
    const half = Math.min(4.5, n.distances[k] * 100) / 111320 / length
    const edge = (p: number[], side: number) => [p[0] - (dy * half * side) / cos, p[1] + dx * half * side]
    features.push({
      type: 'Feature',
      properties: { kind: 'ribbon', key: t.roadId },
      geometry: {
        type: 'Polygon',
        coordinates: [[edge(a, 1), edge(b, 1), edge(b, -1), edge(a, -1), edge(a, 1)]],
      },
    })
  }
  return { type: 'FeatureCollection', features }
}
const geography = core + '-geography'
const coverage = core + '-coverage'
const ribbon = core + '-ribbon'
const fade = core + '-fade'
const shift: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 10, 0, 14, 2.5, 17, 5]
function stroke(pad: number): ExpressionSpecification {
  const z = (base: number): ExpressionSpecification => ['+', pad, ['*', base, ['get', 'width']]]
  return ['interpolate', ['linear'], ['zoom'], 7, z(0.85), 10, z(1.54), 13, z(1.94), 16, z(2.65), 19, z(4.1)]
}
function visibility(flags: Switches): Record<string, boolean> {
  return {
    [fade]: flags.roads,
    [ribbon]: flags.roads,
    [coverage]: flags.coverage,
    [casing]: flags.roads,
    [core]: flags.roads,
    [extras + '-zone']: flags.zone,
    [extras + '-boundary']: flags.zone,
    [extras + '-place']: flags.zone,
    [extras + '-nodes']: flags.nodes,
    [extras + '-route']: flags.route,
    [target]: flags.roads,
    [extras + '-vehicle']: flags.route,
  }
}
const ids = Object.keys(visibility(defaults))
export function networkSurface(map: GLMap, pick: (id: string) => void) {
  let main: GeoJSONSource | undefined, aux: GeoJSONSource | undefined
  let lines: FeatureCollection = { type: 'FeatureCollection', features: [] },
    details: FeatureCollection = { type: 'FeatureCollection', features: [] }
  let byId = new Map<number, Feature>()
  let current = -1,
    disposed = false,
    flags = defaults
  let fading = false
  let transitionId = 0
  const owned = () =>
    !disposed && !!map.style && main && map.getSource(core) === main && map.getSource(extras) === aux
  const show = () => {
    if (!owned()) return
    for (const [id, visible] of Object.entries(visibility(flags))) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
    }
  }
  function relief() {
    if (!owned() || !map.getLayer(ribbon)) return
    const raised = map.getPitch() > 4
    map.setPaintProperty(ribbon, 'fill-extrusion-opacity', raised ? 0.72 : 0)
    map.setPaintProperty(casing, 'line-translate', raised ? [0, 2] : [0, 0])
    map.setPaintProperty(casing, 'line-opacity', raised ? 0.88 : 0.74)
  }
  function mark() {
    if (!owned() || !map.getLayer(target)) return
    const active = !!byId.get(current)?.properties?.present
    map.setFilter(target, ['all', ['==', ['id'], current], ['==', ['get', 'present'], true]])
    map.setPaintProperty(core, 'line-opacity', active ? ['case', ['==', ['id'], current], 1, 0.42] : 0.97)
    map.setPaintProperty(ribbon, 'fill-extrusion-color', byId.get(current)?.properties?.color ?? '#68dbce')
  }
  function finish() {
    if (!fading || !owned() || !map.isSourceLoaded(core)) return
    fading = false
    map.off('render', finish)
    map.setPaintProperty(fade, 'line-opacity-transition', { duration: 280, delay: 0 })
    map.setPaintProperty(fade, 'line-opacity', 0)
  }
  function mount() {
    if (
      disposed ||
      !map.style ||
      map.getSource(geography) ||
      map.getLayer(geography) ||
      map.getSource(core) ||
      map.getSource(extras) ||
      ids.some((id) => map.getLayer(id))
    )
      return
    map.addSource(core, { type: 'geojson', data: lines, tolerance: 0, maxzoom: 17, buffer: 32 })
    map.addSource(extras, { type: 'geojson', data: details })
    // Reuse local natural-geography tiles, behind traffic. The host manages its own 3D source lifetime.
    if (!map.getSource(geography)) {
      map.addSource(geography, {
        type: 'vector',
        tiles: [location.origin + '/geo/nature/20261210-r1/vector/{z}/{x}/{y}.pbf'],
        minzoom: 7,
        maxzoom: 12,
        bounds: [113.69665, 29.97287, 115.07694, 31.36225],
      })
      map.addLayer(
        {
          id: geography,
          type: 'fill',
          source: geography,
          'source-layer': 'water',
          maxzoom: 14,
          paint: { 'fill-color': '#1d455c', 'fill-opacity': 0.76 },
        },
        map.getLayer('road-casing') ? 'road-casing' : undefined,
      )
    }
    main = map.getSource<GeoJSONSource>(core)
    aux = map.getSource<GeoJSONSource>(extras)
    map.addLayer({
      id: coverage,
      source: core,
      type: 'line',
      paint: { 'line-color': '#859eb8', 'line-width': 5, 'line-opacity': 0.52 },
    })
    map.addLayer({
      id: extras + '-zone',
      source: extras,
      type: 'fill',
      filter: ['==', 'group', '区域'],
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.1 },
    })
    for (const id of [casing, core, fade]) {
      const bed = id === casing
      map.addLayer({
        id,
        source: core,
        type: 'line',
        filter: id === fade ? ['all', ['==', 'present', true], ['has', 'fromTone']] : ['==', 'present', true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': bed ? '#060f19' : ['get', id === fade ? 'fromTone' : 'color'],
          'line-opacity': id === fade ? 0 : bed ? 0.74 : 0.97,
          'line-opacity-transition': { duration: id === fade ? 260 : 120, delay: 0 },
          'line-width': stroke(bed ? 2 : 0),
          'line-translate-anchor': 'viewport',
          'line-offset': shift,
        },
      })
    }
    map.addLayer({
      id: ribbon,
      type: 'fill-extrusion',
      source: extras,
      minzoom: 13,
      filter: ['==', 'kind', 'ribbon'],
      paint: {
        'fill-extrusion-color': '#68dbce',
        'fill-extrusion-height': 9,
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0,
        'fill-extrusion-vertical-gradient': true,
      },
    })
    map.addLayer({
      id: extras + '-route',
      source: extras,
      type: 'line',
      filter: ['==', 'kind', 'route'],
      paint: { 'line-color': '#e1fff7', 'line-width': 2.1, 'line-opacity': 0.86, 'line-offset': shift },
    })
    map.addLayer({
      id: target,
      source: core,
      type: 'line',
      filter: ['==', ['id'], -1],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-width': 2.3,
        'line-gap-width': stroke(1.5),
        'line-color': '#fffef2',
        'line-offset': ['interpolate', ['linear'], ['zoom'], 10, 0, 14, 2.5, 17, 5],
      },
    })
    map.addLayer(
      {
        id: extras + '-boundary',
        source: extras,
        type: 'line',
        filter: ['in', 'group', '区域', '道路'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['==', ['get', 'group'], '道路'], 2, 1.6],
          'line-opacity': 0.76,
          'line-dasharray': [3, 3],
        },
      },
      casing,
    )
    map.addLayer({
      id: extras + '-place',
      source: extras,
      type: 'circle',
      filter: ['==', 'group', '位置'],
      paint: {
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#bfc6d2',
        'circle-stroke-width': 1.6,
        'circle-opacity': 0.22,
        'circle-radius': 6,
      },
    })
    for (const kind of ['nodes', 'vehicle']) {
      map.addLayer({
        id: extras + '-' + kind,
        source: extras,
        type: 'circle',
        filter: ['==', 'kind', kind],
        paint: {
          'circle-color': kind === 'vehicle' ? '#102d45' : '#c5adfe',
          'circle-radius': kind === 'vehicle' ? 6 : 4,
          'circle-stroke-color': kind === 'vehicle' ? '#fff' : '#13293d',
          'circle-stroke-width': kind === 'vehicle' ? 3 : 1,
        },
      })
    }
    relief()
    mark()
    show()
  }
  const click = (e: MapLayerMouseEvent) => {
    if (!owned() || !flags.roads) return
    const hit = e.features?.[0],
      row = byId.get(Number(hit?.id))
    if (
      hit &&
      row?.properties?.present &&
      row.properties.plan === hit.properties?.plan &&
      row.properties.period === hit.properties.period &&
      row.properties.key === hit.properties.key
    )
      pick(row.properties.key)
  }
  function enter() {
    map.getCanvas().style.cursor = 'pointer'
  }
  function leave() {
    if (map.getCanvas().style.cursor === 'pointer') map.getCanvas().style.cursor = ''
  }
  function dispose() {
    disposed = true
  }
  map.on('pitchend', relief)
  map.on('remove', dispose)
  map.on('style.load', mount)
  map.on('click', casing, click)
  map.on('mouseenter', casing, enter)
  map.on('mouseleave', casing, leave)
  mount()
  return {
    refresh(
      data: FeatureCollection,
      extra: FeatureCollection,
      k: number,
      toggles: Switches,
      following = false,
    ) {
      if (data !== lines) {
        const transition =
          !following && lines.features.length && !matchMedia('(prefers-reduced-motion: reduce)').matches
        const previous = byId
        byId = new Map(data.features.map((f) => [Number(f.id), f]))
        lines = data
        if (owned()) {
          if (transition) {
            // Fade only colour on surviving roads. Width, pickability and all metrics belong to the new frame.
            // The previous tiles may still be on screen while the next data set loads.
            // Only the incoming batch can draw its colour transition.
            const revision = ++transitionId
            const features = data.features.map((f) => {
              const prior = previous.get(Number(f.id))?.properties
              if (
                !f.properties?.present ||
                !prior?.present ||
                prior.key !== f.properties.key ||
                prior.color === f.properties.color
              )
                return f
              return { ...f, properties: { ...f.properties, fromTone: prior.color, revision } }
            })
            map.setFilter(fade, ['==', ['get', 'revision'], revision])
            main?.setData({ type: 'FeatureCollection', features })
            if (!fading) map.on('render', finish)
            fading = true
            map.setPaintProperty(fade, 'line-opacity-transition', { duration: 0, delay: 0 })
            map.setPaintProperty(fade, 'line-opacity', k < 0 ? 1 : 0.42)
          } else main?.setData(data)
          mark()
        }
      }
      if (extra !== details) {
        details = extra
        if (owned()) aux?.setData(extra)
      }
      if (current !== k) {
        current = k
        mark()
      }
      if (toggles !== flags) {
        flags = toggles
        show()
        mark()
      }
    },
    destroy() {
      if (disposed) return
      map.off('pitchend', relief)
      map.off('render', finish)
      map.off('remove', dispose)
      map.off('style.load', mount)
      map.off('click', casing, click)
      map.off('mouseenter', casing, enter)
      map.off('mouseleave', casing, leave)
      leave()
      if (owned()) {
        for (const id of ids) {
          const l = map.getLayer(id)
          if (l && 'source' in l && (l.source === core || l.source === extras)) map.removeLayer(id)
        }
        if (map.getLayer(geography)) map.removeLayer(geography)
        if (map.getSource(geography)) map.removeSource(geography)
        map.removeSource(core)
        map.removeSource(extras)
      }
      disposed = true
    },
  }
}
