import type { Map as GLMap, GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl'
import type { RoadSlice } from './ledger'
export const flowId = 'wf-city-carbon'
const base = flowId + '-bed'
export function features(lines: RoadSlice[], selected: string) {
  return {
    type: 'FeatureCollection' as const,
    features: lines.map((l) => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: l.points },
      properties: {
        id: l.id,
        roadId: l.roadId,
        networkVersion: l.networkVersion,
        geometryKind: l.geometryKind,
        scenario: l.scenario,
        source_type: l.source_type,
        kgPerKm: l.kgPerKm,
        kgCO2e: l.kgCO2e,
        activityIds: l.activityIds.join(','),
        color: l.color,
        chosen: l.roadId === selected,
        offset: l.roadId === 'AB' || lines.some((x) => x.from === l.to && x.to === l.from) ? 6 : 0,
      },
    })),
  }
}
// The map owns its style. Keep a single source across filter, selection and camera changes.
export function citySurface(map: GLMap, pick: (id: string) => void) {
  let owned: GeoJSONSource | undefined,
    disposed = false
  let data = features([], '')
  const mount = () => {
    if (disposed || !map.style || map.getSource(flowId) || map.getLayer(flowId) || map.getLayer(base)) return
    map.addSource(flowId, { type: 'geojson', data })
    owned = map.getSource<GeoJSONSource>(flowId)
    map.addLayer({
      id: base,
      type: 'line',
      source: flowId,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': ['case', ['get', 'chosen'], '#e5fbff', '#091c2d'],
        'line-offset': ['get', 'offset'],
        'line-width': ['case', ['get', 'chosen'], 12, 10],
        'line-opacity': 0.88,
      },
    })
    map.addLayer({
      id: flowId,
      type: 'line',
      source: flowId,
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['case', ['get', 'chosen'], 8, 6],
        'line-offset': ['get', 'offset'],
        'line-dasharray': [2.5, 0.65],
      },
    })
  }
  const valid = () => !disposed && !!map.style && owned && map.getSource(flowId) === owned
  const click = (ev: MapLayerMouseEvent) => {
    const hit = ev.features?.[0]?.properties
    if (
      valid() &&
      hit &&
      data.features.some((x) => x.properties.id === hit.id && x.properties.activityIds === hit.activityIds)
    )
      pick(hit.roadId)
  }
  const enter = () => {
    if (valid()) map.getCanvas().style.cursor = 'pointer'
  }
  const leave = () => {
    if (map.getCanvas().style.cursor === 'pointer') map.getCanvas().style.cursor = ''
  }
  const remove = () => {
    disposed = true
  }
  map.on('style.load', mount)
  map.on('remove', remove)
  map.on('click', base, click)
  map.on('mouseenter', base, enter)
  map.on('mouseleave', base, leave)
  mount()
  return {
    update(lines: RoadSlice[], selected: string) {
      data = features(lines, selected)
      if (valid()) owned?.setData(data)
    },
    destroy() {
      if (disposed) return
      map.off('style.load', mount)
      map.off('remove', remove)
      map.off('click', base, click)
      map.off('mouseenter', base, enter)
      map.off('mouseleave', base, leave)
      leave()
      if (valid()) {
        for (const key of [flowId, base]) {
          const l = map.getLayer(key)
          if (l && 'source' in l && l.source === flowId) map.removeLayer(key)
        }
        if (!map.getLayer(flowId) && !map.getLayer(base)) map.removeSource(flowId)
      }
      disposed = true
    },
  }
}
