import type { Map as GLMap } from 'maplibre-gl'

export type HeldTrafficFrame = { layer: object; traffic: object; view: string }

// Only a retained frame outside the verified window is eligible. The caller
// owns this snapshot for one effect (one schedule, filter and layer setup).
export function heldTrafficFrame(
  map: GLMap,
  clock: { playing: boolean; speed: number },
  heldTime: number | undefined,
  groundRevision: readonly (number | boolean)[],
): HeldTrafficFrame | undefined {
  if (heldTime === undefined || !clock.playing || clock.speed < 900) return
  const layer = map.getLayer('wuhan-city-landmarks')
  if (!layer || map.isMoving() || !map.getLayer('buildings')) return
  // MapLibre's isStyleLoaded also waits for unrelated terrain tiles. Check
  // Deck 9.4's actual beforeId group instead. A missing group forces redraw.
  const traffic = map.getLayer('deck-maplibre-layer-group-before:buildings')
  if (!traffic) return
  const { lng, lat } = map.getCenter()
  const { top, right, bottom, left } = map.getPadding()
  const canvas = map.getCanvas()
  return {
    layer, traffic,
    view: [
      heldTime, lng, lat, map.getZoom(), map.getBearing(), map.getPitch(),
      top, right, bottom, left, canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight,
      ...groundRevision,
    ].join('|'),
  }
}

export function reuseHeldTrafficFrame(
  fromClock: boolean,
  previous: HeldTrafficFrame | undefined,
  current: HeldTrafficFrame | undefined,
) {
  return fromClock && !!current && !!previous && previous.layer === current.layer &&
    previous.traffic === current.traffic && previous.view === current.view
}
