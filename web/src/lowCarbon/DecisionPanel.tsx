import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useState } from 'react'
import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom'
import { batchAdvice } from '../features/low-carbon-analysis/language'
import { Analysis } from '../features/low-carbon-analysis/Analysis'
import { IntakeStatus } from '../features/low-carbon-analysis/Linkage'
import css from '../features/low-carbon-analysis/analysis.module.css'
import type { FleetData, Scenario } from './contracts'
import { assemble, demoPackets, moduleReaders, readPackets, type Packets, type Snapshot } from './providers'
import { canInspect, clearTransfer, entryToken, recallBatch, shareBatch, type InputMode } from './handoff'
import { record } from './providers/batch'
import { useTrial } from './trial/session'
import { TrialAnalysis } from '../features/low-carbon-analysis/TrialEditor'

type Mode = 'demo' | 'access' | InputMode
type Selection = { mode: Mode; id?: string; dispatchDemo?: Scenario; restored?: Snapshot; lost?: boolean }
const setting = 'wf.fleet.provider.v1'
function initial(): Selection {
  try {
    const v = JSON.parse(sessionStorage.getItem(setting) ?? 'null')
    if (v?.mode === 'file') return { mode: 'file' }
    if (v?.mode === 'access') return { mode: 'access' }
    if (v?.mode === 'live' && validID(v.id)) return { mode: 'live', id: v.id }
  } catch {
    /* session storage may be disabled */
  }
  return { mode: 'demo' }
}
function validID(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)
}
type PanelProps = {
  remember?: (choice: Scenario) => void
  load?: () => FleetData
  inspect?: (snap: Snapshot, mode: InputMode, scenario: Scenario) => void
}

export default function DecisionPanel({ load }: PanelProps) {
  const routed = useInRouterContext()
  // Only router state or an in-memory reference can transfer a selection. Never trust URL parameters.
  return routed && !load ? <FromDispatch /> : <Panel load={load} />
}

// A navigation hint seeds a new visit once. On Back use the most recent selection for that entry.
const visitedPlans = new Map<string, Scenario>()
function FromDispatch() {
  const { state, key } = useLocation()
  const navigate = useNavigate()
  const ref = record(state) && 'batchRef' in state ? state.batchRef : entryToken(key)
  function inspect(s: Snapshot, mode: InputMode, scenario: Scenario) {
    const batchRef = shareBatch(s, mode, key, scenario)
    void navigate('/dispatch', { state: { batchRef } })
  }
  const active = useTrial((s) => s.active)
  if (active && ref === undefined && !(record(state) && state.openInput === true))
    return <TrialAnalysis run={active} />
  const code = visitedPlans.get(key) ?? (record(state) ? state.dispatchDemo : null)
  const dispatchDemo = code === 'BASE' || code === 'POLICY' || code === 'COOP' ? code : undefined
  return (
    <Panel
      key={key}
      openInput={record(state) && state.openInput === true}
      reference={ref}
      dispatchDemo={dispatchDemo}
      remember={dispatchDemo ? (choice) => {
        if (visitedPlans.size >= 32) visitedPlans.delete(visitedPlans.keys().next().value!)
        visitedPlans.set(key, choice)
      } : undefined}
      inspect={inspect}
    />
  )
}

function Panel({
  remember,
  load,
  dispatchDemo,
  reference,
  inspect,
  openInput,
}: PanelProps & { openInput?: boolean; dispatchDemo?: Scenario; reference?: unknown }) {
  const [selection, setSelection] = useState<Selection>(() => {
    if (reference !== undefined) {
      const returned = recallBatch(reference)
      if (!returned) return { mode: 'file', lost: true }
      return { mode: returned.mode, restored: returned.snapshot, dispatchDemo: returned.scenario }
    }
    if (openInput) return { mode: 'live' }
    return dispatchDemo ? { mode: 'demo', dispatchDemo } : initial()
  })
  const trial = useTrial((s) => s.active)
  if (trial && selection.mode === 'demo' && !load) return <TrialAnalysis run={trial} />
  function change(s: Selection) {
    clearTransfer()
    try {
      sessionStorage.setItem(setting, JSON.stringify({ mode: s.mode, id: s.id }))
    } catch {
      /* optional */
    }
    setSelection(s)
  }
  return (
    <BatchPanel remember={remember} key={selection.mode} selection={selection} change={change} load={load} inspect={inspect} />
  )
}

function BatchPanel({
  remember,
  selection,
  change,
  load,
  inspect,
}: PanelProps & {
  selection: Selection
  change: (s: Selection) => void
}) {
  const { mode, id } = selection
  const [idInput, setID] = useState(id ?? selection.restored?.meta?.batch_id ?? '')
  const [file, setFile] = useState<File>()
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => {
    if (selection.restored) return selection.restored
    if (mode === 'live' || mode === 'file') return null
    try {
      return assemble(demoPackets(load?.(), mode === 'access'))
    } catch {
      return null
    }
  })
  const [warning, setWarning] = useState(
    selection.lost ? '原批次已过期或当前页面已刷新，未切换为演示。请重新选择文件或读取业务批次。' : '',
  )
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!((mode === 'live' && id) || (mode === 'file' && file))) return
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(() => controller.abort(), 12000)
    async function read() {
      setLoading(true)
      setWarning('')
      setSnapshot(null)
      try {
        let raw: Packets
        if (file) {
          if (file.size > 8 * 1024 * 1024) {
            setWarning('文件超过 8 MB，无法在本机读取。请只导出需要比较的这一批运输记录。')
            return
          }
          if (!file.size) {
            setWarning('文件为空，暂无可比较的运输记录。请重新导出这一批数据。')
            return
          }
          const decoded: unknown = JSON.parse(await file.text())
          if (!record(decoded) || !('fleet' in decoded)) {
            if (active) setWarning('文件里没有订单与车辆信息。请重新选择包含完整车队批次的文件。')
            return
          }
          raw = decoded
        } else {
          if (!validID(id)) throw Error()
          raw = await readPackets(moduleReaders(id, controller.signal))
        }
        if (active) setSnapshot(assemble(raw, Date.now(), id))
      } catch {
        if (active)
          setWarning(
            file
              ? '文件内容无法读取。请检查是否为完整的 JSON 批次文件，再重新选择。'
              : '暂时无法读取运输记录。请核对批次编号与网络连接后重试。',
          )
      } finally {
        clearTimeout(timeout)
        if (active) setLoading(false)
      }
    }
    void read()
    return () => {
      active = false
      controller.abort()
      clearTimeout(timeout)
    }
  }, [mode, id, file, attempt])
  useEffect(() => {
    if (!snapshot || !Number.isFinite(snapshot.expires)) return
    const timeout = setTimeout(
      () => setSnapshot(assemble(snapshot.raw, Date.now(), id)),
      Math.min(2147483000, Math.max(0, snapshot.expires - Date.now() + 1)),
    )
    return () => clearTimeout(timeout)
  }, [id, snapshot])
  const controls = (
    <div className={css.controls}>
      <label>
        当前批次
        <FieldMenu aria-label="当前批次" value={mode} onChange={(e) => change({ mode: e.target.value as Mode })}>
          <option value="demo">模拟 · 返程协同</option>
          <option value="access">模拟 · 通行条件待核</option>
          <option value="live">业务模块</option>
          <option value="file">本地批次文件</option>
        </FieldMenu>
      </label>
      {mode === 'live' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!validID(idInput)) return
            setSnapshot(null)
            change({ mode: 'live', id: idInput })
            setAttempt((n) => n + 1)
          }}
        >
          <input
            aria-label="业务批次编号"
            placeholder="输入批次编号"
            maxLength={80}
            value={idInput}
            onChange={(e) => setID(e.target.value)}
          />
          <button disabled={!validID(idInput) || loading}>读取批次</button>
        </form>
      )}
      {mode === 'file' && (
        <input
          aria-label="本地批次文件"
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            setSnapshot(null)
            setWarning('')
            change({ mode: 'file' })
            setFile(e.target.files?.[0])
          }}
        />
      )}
      {mode !== 'demo' && (
        <button type="button" onClick={() => change({ mode: 'demo' })}>
          切回模拟批次
        </button>
      )}
    </div>
  )
  if (!snapshot?.data)
    return (
      <div className={css.root} data-testid="batch-unavailable">
        <section className={css.standby}>
          <h1>低碳运输分析</h1>
          {controls}
          <p role="status">
            {loading
              ? '正在核对批次…'
              : warning ||
                (snapshot
                  ? batchAdvice(snapshot) ||
                    '未能核实本批订单和车辆，暂不展示结果。请核对批次编号或重新选择文件。'
                  : mode === 'file'
                    ? '选择本批订单、车辆及运输结果的 JSON 文件（不超过 8 MB），仅在本机读取。'
                    : mode === 'live'
                      ? '输入批次编号，读取本批订单和运输结果。编号可用字母、数字、下划线和连字符。'
                      : '低碳分析数据未能加载，请检查样本版本和字段。')}
          </p>
          {snapshot && <IntakeStatus snap={snapshot} />}
        </section>
      </div>
    )
  return (
    <Analysis
      key={mode + '/' + snapshot.meta?.batch_id}
      snapshot={snapshot}
      data={snapshot.data}
      controls={controls}
      builtInDemo={mode === 'demo' && !load}
      dispatchDemo={selection.dispatchDemo}
      remember={mode === 'demo' ? remember : undefined}
      inspect={
        inspect && (mode === 'live' || mode === 'file') && canInspect(snapshot)
          ? (scenario) => inspect(snapshot, mode, scenario)
          : undefined
      }
    />
  )
}
