import type { Scenario } from './contracts'
import { assemble, modules, type Snapshot } from './providers'

export type InputMode = 'file' | 'live'
type Transfer = {
  token: string
  entry: string
  mode: InputMode
  scenario: Scenario
  batch: string
  raw: Snapshot['raw']
  expires: number
}

// One slot in this tab only. Router history carries an opaque reference, never a business record.
let last: Transfer | undefined

export function clearTransfer() {
  last = undefined
}

export function canInspect(s: Snapshot) {
  return !!s.data && !!s.meta && modules.every((id) => !['invalid', 'stale'].includes(s.reports[id].status))
}

export function shareBatch(s: Snapshot, mode: InputMode, entry: string, scenario: Scenario) {
  clearTransfer()
  if (!s.meta || !canInspect(s) || s.expires <= Date.now()) return null
  const token = crypto.randomUUID()
  // Keep a separate copy of each packet. A reader failure is a missing module, not a JSON object.
  const raw = Object.fromEntries(
    modules.map((id) => [
      id,
      s.reports[id].status === 'pending' && !s.reports[id].meta ? null : structuredClone(s.raw[id]),
    ]),
  )
  last = { token, entry, mode, scenario, batch: s.meta.batch_id, raw, expires: s.expires }
  return token
}

export function entryToken(entry: string) {
  return last?.entry === entry ? last.token : undefined
}

export function recallBatch(token: unknown, now = Date.now()) {
  if (!last || last.token !== token || last.expires <= now) return null
  const { raw, batch, scenario, mode } = last
  const snapshot = assemble(structuredClone(raw), now, batch)
  return canInspect(snapshot) ? { snapshot, mode, scenario } : null
}
