import type { Map as GLMap } from 'maplibre-gl'
import { afterEach, expect, it, vi } from 'vitest'
import { mountBlockMaterials } from '../src/map/nature/blockMaterials'
import { mountLandform } from '../src/map/nature/landform'
import { defaultNature, mountNature } from '../src/map/nature/layers'

afterEach(() => vi.unstubAllGlobals())

it('releases facade materials safely after MapLibre has destroyed the style', () => {
  const context = { fillRect: vi.fn(), getImageData: vi.fn() }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  const map = { style: true, hasImage: vi.fn(() => false), addImage: vi.fn(), removeImage: vi.fn() }
  const remove = mountBlockMaterials(map as unknown as GLMap)
  expect(map.addImage).toHaveBeenCalled()
  map.style = false
  map.hasImage.mockClear()
  remove()
  expect(map.hasImage).not.toHaveBeenCalled()
  expect(map.removeImage).not.toHaveBeenCalled()
})

it('defers terrain synchronization on restore-resize until the replacement style has its ground layer', () => {
  vi.stubGlobal('location', { origin: 'http://localhost' })
  const listeners = new Map<string, () => void>()
  const reset = new Set<string>(['ground'])
  const sources = new Set<string>()
  const center = { lng: 114.38, lat: 30.5 }
  const map = {
    getLayer: (id: string) => reset.has(id),
    addLayer: (l: { id: string }) => reset.add(l.id),
    removeLayer: (id: string) => reset.delete(id),
    getSource: (id: string) => sources.has(id),
    addSource: (id: string) => sources.add(id),
    removeSource: (id: string) => sources.delete(id),
    getTerrain: () => null, setTerrain: vi.fn(),
    getCenter: () => center, getZoom: () => 14,
    on: (name: string, fn: () => void) => listeners.set(name, fn),
    off: (name: string) => listeners.delete(name),
  }
  const binding = mountNature(map as unknown as GLMap, vi.fn())
  binding.update(defaultNature, true, true)
  reset.clear()
  sources.clear()
  center.lat = 31.1
  listeners.get('moveend')!()
  expect(sources.size).toBe(0)
  reset.add('ground')
  listeners.get('style.load')!()
  expect(sources.has('nature-dem')).toBe(true)
  binding.remove()
  expect(sources.size + listeners.size).toBe(0)
})

it('does not restore a light into a lost or still-loading style', () => {
  const listeners = new Map<string, () => void>()
  const present = new Set(['ground', 'wuhan-city-landmarks'])
  const map = {
    getLayer: (id: string) => present.has(id) ? id : undefined,
    getLight: () => ({ anchor: 'viewport' }), setLight: vi.fn(),
    getCenter: () => ({ lng: 114.4116, lat: 30.5531 }), getZoom: () => 15,
    on: (name: string, fn: () => void) => listeners.set(name, fn),
    off: (name: string) => listeners.delete(name),
  }
  const release = mountLandform(map as unknown as GLMap)
  expect(map.setLight).toHaveBeenCalledTimes(1)
  present.clear()
  listeners.get('moveend')!()
  listeners.get('styledata')!()
  release()
  expect(map.setLight).toHaveBeenCalledTimes(1)
  expect(listeners.size).toBe(0)
})
