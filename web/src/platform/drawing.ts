import type { GeoJSONSource, Map as GLMap } from 'maplibre-gl'
import type { Feature } from 'geojson'
import type { Coord } from './engine'
export function data(map: GLMap, key: string, features: Feature[]) {
  if (!map.style) return // Style may already have been released during unmount.
  map.getSource<GeoJSONSource>('wf-' + key)?.setData({ type: 'FeatureCollection', features })
}
export function point(p: Coord, color: string): Feature {
  return { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { color } }
}
export function line(p: Coord[], color: string, w: number, i = -1): Feature {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: p },
    properties: { color, w, i },
  }
}
export function highlightStops(map: GLMap, features: Feature[], lines: Feature[]) {
  data(map, 'stops', features)
  data(map, 'picked', lines)
}
