import { create } from 'zustand'
import { assemble, demoPackets } from '../providers'
import { template, prepare, conditions, type Draft, type Template } from './input'
import { mockMatcher, unavailable } from './matcher'
import type { MatchOutput, TrialInput } from './types'

export interface Run {
  source: Template
  draft: Draft
  input: TrialInput
  result: MatchOutput
}
const storageKey = 'wf.synthetic-return.controls.v1'
let counter = 0

function evaluate(source: Template, draft: Draft): Run {
  const { input, corridor } = prepare(source, draft, ++counter)
  let result: MatchOutput
  try {
    result = mockMatcher.calculate(input, corridor)
    if (result.input_version !== input.input_version || result.request_seq !== input.request_seq)
      result = unavailable(input, '返回的结果属于先前的试算，请重新计算匹配。')
  } catch {
    result = unavailable(input, '试算资料不完整，无法确认路线。请恢复原样例后重试。')
  }
  return { source, draft, input, result }
}
// Never deserialize a previous verdict, execution flag, route or carbon data.
function restore() {
  try {
    const x = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (!x) return null
    const t = template(assemble(demoPackets()), x.vid, x.oid)
    if (!t || !x.draft || !Object.hasOwn(conditions, x.draft.condition)) return null
    const draft = { ...t.draft }
    for (const k of Object.keys(draft) as (keyof Draft)[]) {
      if (typeof x.draft[k] !== 'string' || x.draft[k].length > 64) return null
      Object.assign(draft, { [k]: x.draft[k] })
    }
    return evaluate(t, draft)
  } catch {
    return null
  }
}
export const useTrial = create<{ active: Run | null }>(() => ({ active: restore() }))
export function runTrial(t: Template, draft: Draft) {
  const active = evaluate(t, { ...draft })
  useTrial.setState({ active })
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ vid: t.v.id, oid: t.o.id, draft }))
  } catch {
    /* memory only */
  }
  return active
}
export function resetTrial() {
  useTrial.setState({ active: null })
  try {
    sessionStorage.removeItem(storageKey)
  } catch {
    /* memory only */
  }
}

// Negative interlock only. A reviewed activity ledger would still have to pass
// the existing provider checks. The sandbox has no source of such a ledger.
export function carbonHold(run: Run) {
  const { input: i, result: r } = run
  if (
    i.input_version !== r.input_version ||
    i.request_seq !== r.request_seq ||
    r.match_status !== 'matchable'
  )
    return '未取得本次可承接的匹配结果。请先核对订单条件和行程。'
  if (
    r.simulation_review !== 'passed' ||
    r.road_permission_status !== 'verified' ||
    r.independent_review_status !== 'verified'
  )
    return '实车路权和独立路线核验尚未通过。请先取得通行与复核依据。'
  return '尚无本次重新生成的运输活动和同批核算结果。请核对两方案的订单集合与核算边界。'
}
