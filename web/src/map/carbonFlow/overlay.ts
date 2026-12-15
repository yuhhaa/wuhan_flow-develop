// Adapted from 余俊 eedaa5b. The host owns the MapLibre instance and style.
import type { GeoJSONSource, Map as GLMap, MapLayerMouseEvent } from 'maplibre-gl'
import type { Coord } from '../../platform/engine'
import type { SavedCamera } from '../camera'
import { localAnchor, type Road, type Segment } from './geometry'

export { segments, type Activity, type Road } from './geometry'

export const layer = 'wf-dispatch-carbon'
const cursorId = layer + '-cursor'
export interface Controller {
  mount(
    name: string,
    lines: (Road & Segment)[],
    pick: (id: string) => void,
    selectedId?: string | null,
    display?: ReadonlyMap<string, { points: Coord[]; version: string; active: boolean }>,
  ): () => void
  cursor(point: number[], moveCamera?: boolean): void
  restore(): void
  onDispose(fn: () => void): () => void
  destroy(): void
}

export function createCarbonController(map: GLMap, allowCamera = () => true): Controller {
  // Construct after the host's load event. During a full style replacement,
  // clock ticks may arrive before the new style is ready to accept sources.
  let readyStyle = map.style
  let saved: SavedCamera | undefined
  let cursorSource: GeoJSONSource | undefined
  let lastPoint: Coord | undefined
  let unmount: (() => void) | undefined
  let removed = false,
    disposed = false
  const listeners = new Set<() => void>()

  // A replaced style can reuse the same name for a different source. Do not
  // remove it, overwrite it, or accept clicks from a foreign layer.
  function release(id: string, owned?: GeoJSONSource) {
    if (removed || !owned || map.getSource(id) !== owned) return
    if (map.getLayer(id)) map.removeLayer(id)
    map.removeSource(id)
  }

  function drawCursor() {
    if (!lastPoint || disposed || readyStyle !== map.style) return
    const data = { type: 'Point' as const, coordinates: lastPoint }
    const src = map.getSource<GeoJSONSource>(cursorId)
    if (src && src !== cursorSource) return
    if (src) src.setData(data)
    else {
      if (map.getLayer?.(cursorId)) return
      map.addSource(cursorId, { type: 'geojson', data })
      cursorSource = map.getSource<GeoJSONSource>(cursorId)
      map.addLayer({
        id: cursorId,
        type: 'circle',
        source: cursorId,
        paint: {
          'circle-radius': 8,
          'circle-color': '#ffcc5c',
          'circle-stroke-width': 3,
          'circle-stroke-color': '#102536',
        },
      })
    }
  }

  function onStyle() {
    readyStyle = map.style
    drawCursor()
  }

  function restore() {
    lastPoint = undefined
    release(cursorId, cursorSource)
    cursorSource = undefined
    if (saved && !removed) map.jumpTo(saved)
    saved = undefined
  }

  function destroy() {
    if (disposed) return
    disposed = true
    listeners.forEach((stop) => stop())
    listeners.clear()
    restore()
    unmount?.()
    map.off?.('remove', onRemove)
    map.off?.('style.load', onStyle)
  }

  function onRemove() {
    removed = true
    destroy()
  }

  map.on?.('remove', onRemove)
  map.on?.('style.load', onStyle)
  return {
    destroy,
    restore,
    onDispose(fn) {
      if (disposed) fn()
      else listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    mount(name, lines, pick, selectedId, display) {
      unmount?.()
      if (
        disposed ||
        name !== layer ||
        !lines.length ||
        lines.some(
          (l) =>
            l.geometryKind !== 'synthetic-anchor' ||
            l.source_type !== 'synthetic' ||
            l.osmWayId != null ||
            !l.points.every(localAnchor) ||
            (display &&
              ((display.get(l.id)?.points.length ?? 0) < 3 || !display.get(l.id)?.points.every(localAnchor))),
        )
      )
        return () => {}
      let owned: GeoJSONSource | undefined
      const ids = new Set(lines.map((l) => l.id))
      const directions = new Set(lines.map((l) => JSON.stringify(l.points)))
      const click = (e: MapLayerMouseEvent) => {
        if (disposed || !owned || map.getSource(name) !== owned) return
        const id = e.features?.[0]?.properties?.id
        if (ids.has(id)) pick(id)
      }
      const add = () => {
        if (disposed || readyStyle !== map.style || map.getSource(name) || map.getLayer(name)) return
        map.addSource(name, {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: (display
              ? [...lines].sort(
                  (a, b) => Number(display.get(a.id)?.active) - Number(display.get(b.id)?.active),
                )
              : lines
            ).map((l) => ({
              type: 'Feature',
              properties: {
                id: l.id,
                roadId: l.roadId,
                networkVersion: l.networkVersion,
                scenario: l.scenario,
                source_type: l.source_type,
                geometryKind: display ? 'simulated-road-path' : l.geometryKind,
                displayNetwork: display?.get(l.id)?.version ?? l.networkVersion,
                opacity: !display || display.get(l.id)?.active || l.id === selectedId ? 1 : 0.38,
                kgCO2e: l.kgCO2e,
                kgPerKm: l.kgPerKm,
                width: l.width + (l.id === selectedId ? 3 : 0),
                color: l.color,
                // Opposite-direction anchor pairs would otherwise mask one another.
                offset: !display && directions.has(JSON.stringify([l.points[1], l.points[0]])) ? 4 : 0,
              },
              geometry: { type: 'LineString', coordinates: display ? display.get(l.id)!.points : l.points },
            })),
          },
        })
        owned = map.getSource<GeoJSONSource>(name)
        map.addLayer(
          {
            id: name,
            type: 'line',
            source: name,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-width': ['get', 'width'],
              'line-color': ['get', 'color'],
              'line-opacity': ['get', 'opacity'],
              ...(display ? {} : { 'line-dasharray': [2, 1.5] }),
              'line-offset': ['get', 'offset'],
            },
          },
          cursorSource && map.getLayer(cursorId) ? cursorId : undefined,
        )
      }
      add()
      map.on('style.load', add)
      map.on('click', name, click)
      const detach = () => {
        if (unmount !== detach) return
        unmount = undefined
        map.off('style.load', add)
        map.off('click', name, click)
        release(name, owned)
        owned = undefined
      }
      unmount = detach
      return detach
    },
    cursor(point, moveCamera = true) {
      if (disposed || !localAnchor(point)) return
      if (lastPoint && lastPoint[0] === point[0] && lastPoint[1] === point[1]) return
      lastPoint = [point[0], point[1]]
      drawCursor()
      if (!moveCamera || !allowCamera()) return
      saved ??= {
        center: map.getCenter().toArray(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      }
      map.jumpTo({ center: lastPoint, zoom: Math.max(13, map.getZoom()) })
    },
  }
}
