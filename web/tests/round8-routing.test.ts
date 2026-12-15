import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Map as GLMap } from 'maplibre-gl'
import {
  clearReport, cleared, current, frame, report, setJourney, useJourney, type Report,
} from '../src/platform/engine'

// Only selectors are under test. Keep the sample distinct from archived OD evidence.
const mock = (prefix: string) => ({
  scenarios: {
    S2: { routes: [{ hash: prefix + '-first' }, { hash: prefix + '-alternate' }] },
  },
}) as unknown as Report

afterEach(() => useJourney.setState(useJourney.getInitialState(), true))

describe('第八轮 · 切页、候选切换和结果失效', () => {
  it('隐藏地图不会回退到首选，选择不存在的候选不会自动替代', () => {
    const live = mock('current')
    setJourney({ live, plan: 'S2', rank: 1, edge: 9, elapsed: 80, show: false })
    const state = useJourney.getState()
    expect(current(state)).toBe(live.scenarios.S2!.routes[1])
    expect(current({ ...state, show: true })).toBe(current(state))
    expect(current({ ...state, rank: 2 })).toBeUndefined()
  })

  it('历史对照只读自身路线，缺档时绝不以当前记录填充', () => {
    const state = { ...useJourney.getState(), live: mock('current'), past: true, plan: 'S2' as const }
    expect(report(state)).toBeUndefined()
    expect(current(state)).toBeUndefined()
    const archive = mock('past')
    expect(current({ ...state, archive, rank: 1 })?.hash).toBe('past-alternate')
    expect(current({ ...state, archive, past: false })?.hash).toBe('current-first')
  })

  it('更换备选会暂停并清零回放，编辑请求还要撤回历史结果与下载原文', () => {
    const live = mock('current')
    setJourney({ live, plan: 'S2', archive: mock('past'), edge: 9, elapsed: 80, running: true, raw: 'raw' })
    setJourney({ ...cleared, rank: 1 })
    expect(current(useJourney.getState())?.hash).toBe('current-alternate')
    expect(useJourney.getState()).toMatchObject({ edge: null, running: false, elapsed: 0, raw: 'raw' })
    setJourney({ past: true, running: true, error: 'test', vehicle: 'kept' })
    clearReport()
    expect(useJourney.getState()).toMatchObject({
      live: undefined, archive: undefined, past: false, raw: undefined, rank: 0,
      edge: null, running: false, elapsed: 0, error: '', vehicle: 'kept',
    })
  })

  it('失效时空路线不重置镜头，单点定位按较短边限制留白', () => {
    const fitBounds = vi.fn()
    const map = { fitBounds, getContainer: () => ({ clientWidth: 360, clientHeight: 216 }) } as unknown as GLMap
    frame(map, [])
    expect(fitBounds).not.toHaveBeenCalled()
    frame(map, [[114.28, 30.6]], 130)
    expect(fitBounds).toHaveBeenCalledWith(
      [[114.28, 30.6], [114.28, 30.6]],
      { padding: 54, maxZoom: 17, duration: 0 },
    )
  })
})
