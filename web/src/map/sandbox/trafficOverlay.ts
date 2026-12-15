import { MapLibreOverlay } from '@deck.gl/maplibre'
import type { Map as GLMap } from 'maplibre-gl'

// Deck's attached device keeps invalid GPU handles on the old canvas even
// after recreating its overlay. Use the existing single-map retry lifecycle
// only when WebGL was lost and MapLibre's replacement style can be torn down.
export function bindTrafficOverlay(
  map: GLMap,
  ref: { current: MapLibreOverlay | null },
  retry: () => void,
) {
  const renderer = new MapLibreOverlay({ interleaved: true, layers: [] })
  map.addControl(renderer)
  ref.current = renderer
  if (import.meta.env.DEV) Object.assign(map.getContainer(), { __wuhanOverlay: renderer })

  function release() {
    if (ref.current !== renderer) return
    ref.current = null
    if (import.meta.env.DEV) Object.assign(map.getContainer(), { __wuhanOverlay: null })
    renderer.finalize()
  }
  function lost() {
    release()
    map.once('style.load', retry)
  }
  map.on('webglcontextlost', lost)
  return () => {
    map.off('webglcontextlost', lost)
    map.off('style.load', retry)
    release()
  }
}
