import { thermalScale } from './flowVisual'
import { clock as playback } from '../../timeline/clock'
import { frameTime } from '../../traffic/continuity'
import { useDemoWindow } from '../../simulation/prebuiltReplay'
import { useApp } from '../../stores/app'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import type { Scenario } from '../../lowCarbon/contracts'
import {
  createNetwork,
  interval,
  recentMinutes,
  batch,
  version,
  compare,
  trace,
  palette,
  type Metric,
  type Network,
  type PeriodName,
} from './network'
import url from './wuhan-20261018.bin?url'

type Settings = {
  scenario: Scenario
  metric: Metric
  period: PeriodName | '跟随回放'
  manualScenario: boolean
  start: string
  end: string
  road: string
  activity: string
}
const initial: Settings = {
  scenario: 'BASE',
  metric: 'intensity',
  period: '全天',
  manualScenario: false,
  start: '08:30',
  end: '08:40',
  road: '',
  activity: '',
}
export const useCarbon = create<Settings>(() => initial)
export function patch(v: Partial<Settings>) {
  useCarbon.setState(v.scenario ? { manualScenario: true, ...v } : v)
}
export function selectRoad(road: string) {
  patch({ road, activity: '' })
}
let promise: Promise<Network> | undefined
const digest = 'f730ad67f09e9f0154d3d5a237dabee3218d3b6558f0588a23b3c69f185921b9'
async function load() {
  const result = await fetch(url)
  if (!result.ok) throw Error('城市活动索引加载失败')
  const blob = await result.blob()
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== digest)
    throw Error('路网与活动安全摘要不匹配')
  const packet = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json()
  return createNetwork(packet)
}
export function useNetwork() {
  const [network, ready] = useState<Network>()
  const [error, fail] = useState('')
  const [retry, reload] = useState(0)
  useEffect(() => {
    let live = true
    promise ??= load()
    promise.then(
      (n) => {
        if (live) ready(n)
      },
      (err) => {
        promise = undefined
        if (live) fail(err instanceof Error ? err.message : '载入失败')
      },
    )
    return () => {
      live = false
    }
  }, [retry])
  return {
    network,
    error,
    retry: () => {
      fail('')
      reload((n) => n + 1)
    },
  }
}
// Use the same retained window as TrafficMap during a distant seek. At extreme
// speeds coalesce repaint requests, and immediately settle the final paused frame.
function subscribeMinute(notify: () => void) {
  let last = -Infinity
  const update = () => {
    const now = performance.now()
    if (playback.playing && playback.speed >= 300 && now - last < 350) return
    last = now
    notify()
  }
  const off = playback.subscribe(update)
  const loaded = useDemoWindow.subscribe(notify)
  return () => {
    off()
    loaded()
  }
}
const idle = () => () => {}
const zero = () => 0
function minute() {
  const window = useDemoWindow.getState()
  const held = window.configId === useApp.getState().active?.id ? window.retained : undefined
  return Math.floor(frameTime(playback.time, held) / 60) * 60
}
export function useReport(n: Network) {
  const settings = useCarbon()
  const schedule = useApp((s) => s.active?.odSchedule)
  const daily = schedule?.daily
  const replayPlan: Scenario | undefined = daily
    ? daily.scenario === 'policy'
      ? 'POLICY'
      : 'BASE'
    : undefined
  const sameBatch =
    daily?.demandVersion === batch &&
    schedule?.networkVersion === version &&
    (daily.scenario === 'baseline' || daily.policyVersion === n.p.metadata.policy)
  const view: Settings =
    settings.manualScenario || !replayPlan || !sameBatch ? settings : { ...settings, scenario: replayPlan }
  const { scenario, period, start, end, road, metric } = view
  const following = period === '跟随回放'
  const tick = useSyncExternalStore(following ? subscribeMinute : idle, following ? minute : zero)
  const range = useMemo(
    () => (period === '跟随回放' ? recentMinutes(tick) : interval(period, start, end)),
    [period, start, end, tick],
  )
  const result = useMemo(() => compare(n, range ?? [0, 0]), [n, range])
  const stats = result.all[scenario]
  const scale = useMemo(() => thermalScale(palette(n, result.all, metric)), [n, result, metric])
  const k = n.index.get(road) ?? -1
  const rows = useMemo(() => (k >= 0 && stats.counts[k] ? trace(n, stats, k) : []), [n, stats, k])
  const chosen = rows.find((x) => x.id === view.activity) ?? rows[0]
  return { n, view, stats, ...result, scale, range, k, rows, chosen, following, replayPlan, sameBatch }
}
export type Report = ReturnType<typeof useReport>
