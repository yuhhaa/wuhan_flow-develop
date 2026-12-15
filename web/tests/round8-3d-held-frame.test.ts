import type { Map as GLMap } from 'maplibre-gl'
import { expect, it } from 'vitest'
import { heldTrafficFrame, reuseHeldTrafficFrame } from '../src/map/heldTrafficFrame'
import { frameTime } from '../src/traffic/continuity'

function fixture() {
  const clock = { playing: true, speed: 900 }
  const view = {
    layer: {} as object | undefined, traffic: {} as object | undefined, moving: false, anchor: true,
    lng: 114.284, lat: 30.552, zoom: 11.106, pitch: 45, bearing: 0,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    canvas: { width: 1440, height: 900, clientWidth: 1440, clientHeight: 900 },
  }
  const map = {
    getLayer: (id: string) => id === 'wuhan-city-landmarks' ? view.layer :
      id === 'deck-maplibre-layer-group-before:buildings' ? view.traffic :
      id === 'buildings' && view.anchor,
    isMoving: () => view.moving, isStyleLoaded: () => false,
    getCenter: () => view, getPadding: () => view.padding, getCanvas: () => view.canvas,
    getZoom: () => view.zoom, getPitch: () => view.pitch, getBearing: () => view.bearing,
  } as unknown as GLMap
  const sample = (time?: number, revision = [false, 3, 2]) => heldTrafficFrame(map, clock, time, revision)
  return { clock, view, sample }
}

it('only skips a clock resubmission after the same retained 3D frame was already drawn', () => {
  const { sample } = fixture()
  const previous = sample(46844.4)
  expect(reuseHeldTrafficFrame(true, undefined, previous)).toBe(false)
  expect(reuseHeldTrafficFrame(true, previous, sample(46844.4))).toBe(true)
  expect(reuseHeldTrafficFrame(false, previous, sample(46844.4))).toBe(false)
  expect(reuseHeldTrafficFrame(true, previous, sample(46844.5))).toBe(false)
  expect(reuseHeldTrafficFrame(true, previous, sample())).toBe(false)
  expect(reuseHeldTrafficFrame(true, undefined, undefined)).toBe(false)
})

it('keeps every valid apron frame and the first newly validated window', () => {
  const { sample } = fixture()
  const held = { start: 43200, end: 46800, lastTime: 46844.4 }
  const frame = (requested: number) => {
    const time = frameTime(requested, held)
    return sample(time === requested ? undefined : time)
  }
  expect(frame(46800)).toBeUndefined()
  expect(frame(46844.9)).toBeUndefined()
  const previous = frame(46845)
  expect(reuseHeldTrafficFrame(true, previous, frame(48900))).toBe(true)
  expect(reuseHeldTrafficFrame(true, previous, sample())).toBe(false)
})

it('never suppresses paused, normal-speed, flat, moving or unmounted views', () => {
  const { clock, view, sample } = fixture()
  clock.playing = false
  expect(sample(1)).toBeUndefined()
  clock.playing = true
  for (const speed of [1, 5, 10, 20, 60, 300]) {
    clock.speed = speed
    expect(sample(1)).toBeUndefined()
  }
  clock.speed = 900
  view.moving = true
  expect(sample(1)).toBeUndefined()
  view.moving = false
  view.anchor = false
  expect(sample(1)).toBeUndefined()
  view.anchor = true
  view.traffic = undefined
  expect(sample(1)).toBeUndefined()
  view.traffic = {}
  view.layer = undefined
  expect(sample(1)).toBeUndefined()
})

it('repaints after any camera, viewport, terrain, road or 3D layer change', () => {
  const { view, sample } = fixture()
  const changed = (mutate: () => void) => {
    const previous = sample(1)
    mutate()
    expect(reuseHeldTrafficFrame(true, previous, sample(1))).toBe(false)
  }
  changed(() => view.lng++)
  changed(() => view.lat++)
  changed(() => view.zoom++)
  changed(() => view.pitch++)
  changed(() => view.bearing++)
  changed(() => view.padding.left++)
  changed(() => view.canvas.width++)
  changed(() => view.canvas.clientHeight++)
  changed(() => { view.layer = {} })
  changed(() => { view.traffic = {} })
  for (const rev of [[true, 3, 2], [false, 4, 2], [false, 3, 3]]) {
    expect(reuseHeldTrafficFrame(true, sample(1), sample(1, rev))).toBe(false)
  }
})
