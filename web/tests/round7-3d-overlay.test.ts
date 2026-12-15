import { expect, it, vi } from 'vitest'
import type { Map as GLMap } from 'maplibre-gl'
import type { MapLibreOverlay } from '@deck.gl/maplibre'
import { bindTrafficOverlay } from '../src/map/sandbox/trafficOverlay'

vi.mock('@deck.gl/maplibre', () => ({
  MapLibreOverlay: class {
    finalize = vi.fn()
    constructor(readonly props: { interleaved: boolean }) {}
  }
}))

it('releases the stale renderer and defers retry until the recovered style is usable', () => {
  const host = {}
  const listeners = new Map<string, () => void>()
  const map = {
    addControl: vi.fn(), getContainer: () => host,
    on: (event: string, fn: () => void) => listeners.set(event, fn),
    once: (event: string, fn: () => void) => listeners.set(event, () => {
      listeners.delete(event)
      fn()
    }),
    off: (event: string) => listeners.delete(event),
  }
  const retry = vi.fn()
  const ref: { current: MapLibreOverlay | null } = { current: null }
  const dispose = bindTrafficOverlay(map as unknown as GLMap, ref, retry)
  const original = ref.current!
  expect(original).toMatchObject({ props: { interleaved: true } })
  expect(listeners.has('style.load')).toBe(false)
  listeners.get('webglcontextlost')!()
  expect(ref.current).toBeNull()
  expect(original.finalize).toHaveBeenCalledTimes(1)
  expect(retry).not.toHaveBeenCalled()
  listeners.get('style.load')!()
  expect(retry).toHaveBeenCalledTimes(1)
  expect(map.addControl).toHaveBeenCalledTimes(1)
  dispose()
  expect(original.finalize).toHaveBeenCalledTimes(1)
  expect(listeners.size).toBe(0)
})
