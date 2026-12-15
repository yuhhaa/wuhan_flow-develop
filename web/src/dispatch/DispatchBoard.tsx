import {FieldMenu} from '../components/FieldMenu'
import { ChevronDown, Truck, ShieldQuestion, Check } from 'lucide-react'
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from '../vendor/liquid-glass/glass-dropdown-menu'
import { GlassActionButton } from '../vendor/liquid-glass/glass-action-button'
import { GlassTabs } from '../vendor/liquid-glass/glass-tabs'
import { GlassCounter } from '../vendor/liquid-glass/glass-counter'
// Integrated from 余俊 eedaa5b. Same board, stop cards, drag-to-preview and map controller.
// No private matching implementation, map constructor or dispatch endpoint.
import { useEffect, useMemo, useState } from 'react'
import { recallVisit, resolveTask, saveVisit } from './trip'
import { Link, useLocation } from 'react-router-dom'
import { FleetCheck, ReviewBoard } from './ReviewBoard'
import { record } from '../lowCarbon/providers/batch'
import { StopCard, time } from './StopCard'
import { trial, trialMessage } from './bridge'
import { projectRoads } from './roadProjection'
import { Replay, useRoads } from './Replay'
import { useApp } from '../stores/app'
import { ReplayLocator } from '../platform/Hub'
import { assemble, demoPackets, type Snapshot } from '../lowCarbon/providers'
import { buildFlow, type FlowLine } from '../map/carbonFlow/adapter'
import { names, km } from '../features/low-carbon-analysis/view'
import type { Scenario } from '../lowCarbon/contracts'
import s from './dispatch.module.css'
import { Editor, StartTrial, TrialNotice } from '../features/low-carbon-analysis/TrialEditor'
import { template } from '../lowCarbon/trial/input'
import { useTrial } from '../lowCarbon/trial/session'
export { preview, type Tables } from './bridge'

function RoadDetail({ r, snapshot }: { r: FlowLine; snapshot: Snapshot }) {
  const rows = snapshot.data!.activities.filter((a) => r.activityIds.includes(a.id))
  return (
    <aside data-testid="dispatch-road" aria-live="polite">
      <strong>
        {rows[0]?.start} → {rows[0]?.end} · {names[r.scenario]}
      </strong>
      <p>
        路段总排放 <b>{r.kgCO2e.toFixed(2)} kg CO₂e</b>
        <br />
        每公里排放 <b>{r.kgPerKm.toFixed(2)} kg CO₂e/km</b>
      </p>
      <small>
        {time(r.startS)} – {time(r.endS)} · 通过 {r.passes} 次 · {km(r.lengthM)}
      </small>
      {rows.map((a) => (
        <div key={a.id}>
          {a.vehicleId} · {a.state === 'empty' ? '空驶' : '载货'} · {a.kgCO2e?.toFixed(2)} kg CO₂e
        </div>
      ))}
      <details>
        <summary>查看路段与活动编号</summary>
        <p>
          道路编号 {r.roadId} · 道路数据版本 {r.networkVersion}
          <br />
          行驶活动 {r.activityIds.join('、')} · 无真实道路映射
        </p>
      </details>
    </aside>
  )
}

export function DispatchBoard({
  snapshot,
  openReturn = false,
}: {
  snapshot: Snapshot
  openReturn?: boolean
}) {
  if (snapshot.meta?.source_type !== 'synthetic')
    return <p>请从低碳分析打开本批调度核对。此回放仅用于模拟任务。</p>
  return (
    <DemoBoard
      key={JSON.stringify([snapshot.meta.batch_id, snapshot.meta.calculation_timestamp])}
      snapshot={snapshot}
      openReturn={openReturn}
    />
  )
}

function DemoBoard({ snapshot, openReturn }: { snapshot: Snapshot; openReturn: boolean }) {
  const { data, reports } = snapshot
  const first = reports.matching.value?.rows[0]
  const location = useLocation()
  const visit = [
    location.key,
    snapshot.meta?.batch_id,
    snapshot.meta?.demand_key,
    snapshot.meta?.route_version,
    snapshot.meta?.network_version,
    snapshot.meta?.policy_version,
    snapshot.data?.context.date,
  ].join('/')
  const initial = useMemo(() => resolveTask(snapshot, location.state), [snapshot, location.state])
  const active = useTrial((x) => x.active)
  const run = active?.input.batch_id === snapshot.meta?.batch_id ? active : null
  const [prior] = useState(() => recallVisit(visit))
  const invalid = record(location.state) && 'returnTask' in location.state && !initial
  const start =
    prior ?? initial ?? (invalid ? { vehicle: '', order: '', scenario: 'BASE' as const } : undefined)
  const [vid, setV] = useState(run?.input.vehicle_id ?? start?.vehicle ?? first?.vehicleId ?? '')
  const [oid, setO] = useState(run?.input.order_id ?? start?.order ?? first?.orderId ?? '')
  const [plan, select] = useState<Scenario>(start?.scenario ?? (openReturn ? 'COOP' : 'BASE'))
  const [park, setPark] = useState(run ? true : (prior?.park ?? true))
  const [corridor, setCorridor] = useState(run ? true : (prior?.corridor ?? true))
  const depot = data?.vehicles.find((x) => x.id === first?.vehicleId)?.depot
  const taskReady = park && corridor
  const [showTrip, setShowTrip] = useState(false)
  const [detail, pick] = useState('')
  const [show, toggle] = useState(true)
  const v = data?.vehicles.find((x) => x.id === vid),
    o = data?.orders.find((x) => x.id === oid)
  const result = useMemo(() => trial(snapshot, vid, oid), [snapshot, vid, oid])
  const policy = data?.routes.find((r) => r.scenario === 'POLICY' && r.vehicleId === vid)
  const scenario = (plan === 'COOP' && !result?.adjusted) || (plan === 'POLICY' && !policy) ? 'BASE' : plan
  const route = scenario === 'COOP' ? result?.adjusted : scenario === 'POLICY' ? policy : result?.original
  const flow = useMemo(() => projectRoads(buildFlow(snapshot, scenario), vid), [snapshot, scenario, vid])
  const source = useMemo(() => template(snapshot, vid, oid), [snapshot, vid, oid])
  const editing = source && active?.source.key === source.key ? active : null
  const control = useRoads(flow, show && !editing && taskReady && !!vid, detail, pick)
  useEffect(() => {
    saveVisit(visit, { vehicle: vid, order: oid, scenario, park, corridor })
  }, [visit, vid, oid, scenario, park, corridor])
  const activities = route?.activities.map((id) =>
    data?.activities.find(
      (a) => a.id === id && a.routeId === route.id && a.vehicleId === vid && a.scenario === scenario,
    ),
  )
  const row = result?.row
  const chosen = flow.lines.find((x) => x.id === detail)
  const selectedLeg = data?.activities.find((a) => chosen?.activityIds.includes(a.id))
  function change(next: Scenario = 'BASE') {
    select(next)
    setShowTrip(false)
    pick('')
  }
  function choose(id: string) {
    if (!id || data?.orders.some((x) => x.id === id)) {
      if (editing || !taskReady) return
      setO(id)
      change()
    }
  }
  const status = result?.status ?? 'unknown'
  const matching = {
    matchable: '承接候选',
    conditional: '需要额外条件',
    rejected: '无法承接',
    unknown: '暂无法判断',
  }[status]
  return (
    <>
      <div className={s.key} aria-live="polite" style={editing ? { width: 'min(380px, 100%)' } : undefined}>
        {editing ? (
          <TrialNotice run={editing} />
        ) : (
          <>
            <b>沿路模拟行驶</b> · {names[scenario]}
            <br />
            {!taskReady || !vid
              ? '请先选定车队任务'
              : show && flow.lines.length
                ? '亮线为所选车辆路线，站点就近接入道路'
                : flow.lines.length
                  ? '道路碳流已隐藏'
                  : '缺少相应道路记录，暂不画线'}
            {taskReady && vid && show && flow.lines.length > 0 && (
              <div className={s.scale}>
                <i />
                低于 0.60
                <i />
                0.60 至不足 0.75
                <i />≥ 0.75 kg/km
              </div>
            )}
            {chosen && show && (
              <span>
                {' '}
                {selectedLeg?.start} → {selectedLeg?.end} · {chosen.kgCO2e.toFixed(2)} kg CO₂e ·{' '}
                {chosen.kgPerKm.toFixed(2)} kg/km
              </span>
            )}
          </>
        )}
      </div>
      <section className={s.board} aria-label="返程调度台">
        <div className={s.taskCard}>
          <div className={s.heading}>
            <h1>协同调度</h1>
            <small>模拟演示 · 仅试算，不发送派车指令</small>
          </div>
          <p>
            {data?.context.corridor}　{data?.context.date}
          </p>
          {invalid && !vid && (
            <p role="alert">原任务与本批行程不一致，未恢复定位。请重新核对模拟车辆与订单。</p>
          )}
          <details className={s.taskFilters} open={!taskReady || undefined}>
            <summary>选择物流园和货运方向</summary>
            <p>当前模拟批次仅提供以下园区和走廊。</p>
            <label>
              物流园
              <FieldMenu
                aria-label="调度物流园"
                disabled={!!editing}
                value={park ? depot : ''}
                onChange={(ev) => {
                  setPark(!!ev.target.value)
                  setCorridor(false)
                  setV('')
                  setO('')
                  change()
                }}
              >
                <option value="">请选择物流园</option>
                {depot && <option value={depot}>模拟园区 {depot}</option>}
              </FieldMenu>
            </label>
            <label>
              货运方向
              <FieldMenu
                aria-label="调度货运方向"
                disabled={!park || !!editing}
                value={corridor ? data?.context.corridor : ''}
                onChange={(ev) => {
                  setCorridor(!!ev.target.value)
                  setV('')
                  setO('')
                  change()
                }}
              >
                <option value="">请选择货运方向</option>
                <option>{data?.context.corridor}</option>
              </FieldMenu>
            </label>
          </details>
          {editing && <p>试算期间已锁定本车与订单。要切换任务，请先恢复原始样例。</p>}
          <div className={s.grid}>
            <article
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                choose(e.dataTransfer.getData('text/plain'))
              }}
            >
              <label>
                返程货车{' '}
                <FieldMenu
                  aria-label="返程货车"
                  value={vid}
                  disabled={!taskReady || !!editing}
                  onChange={(e) => {
                    setV(e.target.value)
                    change()
                  }}
                >
                  {!vid && <option value="">请选择货车</option>}
                  {data?.vehicles.map((x) => (
                    <option key={x.id}>{x.id}</option>
                  ))}
                </FieldMenu>
              </label>
              {v && (
                <p>
                  {v.origin} → {v.depot} · {time(v.availableAt).slice(0, 5)} 可用
                  <br />
                  余量 {v.freeKg} kg · {v.freeM3} m³
                </p>
              )}
            </article>
            <article>
              <label>
                待配送订单{' '}
                <FieldMenu
                  aria-label="调度订单"
                  disabled={!vid || !!editing}
                  value={oid}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">请选择</option>
                  {data?.orders.map((x) => (
                    <option key={x.id}>{x.id}</option>
                  ))}
                </FieldMenu>
              </label>
              {editing ? (
                <p>
                  {o?.pickup} → {o?.delivery} · 按下方条件试算
                </p>
              ) : (
                o && (
                  <p draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', o.id)}>
                    {o.pickup} → {o.delivery} · {o.weightKg} kg · {o.volumeM3} m³
                    <br />
                    取货 {time(o.earliestPickup).slice(0, 5)} – {time(o.latestPickup).slice(0, 5)}
                  </p>
                )
              )}
            </article>
          </div>
        </div>
        {!taskReady || !vid ? (
          <p role="status">请依次选择物流园、货运方向和货车，再核对订单。</p>
        ) : editing ? (
          <Editor run={editing} dispatch />
        ) : (
          <>
            <div className={s.matchCard}>
              <div className={s.notice} data-match={status} role="status">
                <strong>{oid ? matching : '请先选择订单'}</strong>
                {row && status === 'matchable' && <> · {row.reason}</>}
                {oid && <p>{trialMessage(status, row, !!result?.adjusted)}</p>}
                {row && (
                  <details>
                    <summary>查看匹配依据</summary>
                    <p>
                      {row.reason}。
                      {o && (
                        <>
                          送达窗口 {time(o.earliestDelivery)} – {time(o.latestDelivery)}。
                        </>
                      )}
                    </p>
                    <details>
                      <summary>原始核验记录</summary>
                      <p>
                        {row.id} · {row.status} · {row.reasonCodes.join(' / ')}
                        <br />
                        道路通行情况 {row.access} · 路线核验结果 {row.validation_status} · 是否具备执行条件{' '}
                        {String(row.executable)}
                      </p>
                    </details>
                  </details>
                )}
              </div>
              {source && <div className={s.trial}><StartTrial source={source} /></div>}
            </div>
            <div className={s.routeCard}>
              <h2>路线回放</h2>
              <GlassTabs<Scenario>
                aria-label="调度路线"
                className={s.glassRoutes}
                size="sm"
                value={scenario}
                onValueChange={change}
                options={[
                  {value:'BASE',label:'原始路线'},
                  {value:'POLICY',label:'政策约束',disabled:!policy},
                  {value:'COOP',label:'模拟返程接单',disabled:!result?.adjusted},
                ]}
              />
              {route ? (
                <>
                  <div className={s.stops} role="group" aria-label="站点顺序">
                    <span>{route.stops[0]} · 出发</span>
                    {route.stops.slice(1).map((stop, i) => (
                      <StopCard key={i} stop={stop} />
                    ))}
                  </div>
                  <p>
                    {vid} 全程 <b className={s.mileage}><GlassCounter value={route.meters / 1000} locales="zh-CN" format={{minimumFractionDigits:1,maximumFractionDigits:1}} /> km</b>
                    {scenario === 'COOP' && row?.extraM != null && (
                      <> · 绕行增加 {km(row.extraM)} · 省去独立派车</>
                    )}
                  </p>
                  {scenario === 'COOP' && result?.original && row && (
                    <div className={s.routePair} data-testid="route-pair">
                      <div>
                        原路线 <b>{km(result.original.meters)}</b>
                        <br />
                        {result.original.stops.join(' → ')}
                      </div>
                      <div>
                        插单后 <b>{km(route.meters)}</b>
                        <br />
                        {route.stops.join(' → ')}
                      </div>
                      <small>
                        多驾驶{' '}
                        {row.extraDriveS == null
                          ? '待核验'
                          : (row.extraDriveS / 60).toLocaleString('zh-CN') + ' 分钟'}{' '}
                        · 替代任务 {row.replaces}
                      </small>
                    </div>
                  )}
                  <Replay
                    key={route.id}
                    route={route}
                    flow={flow}
                    controller={control}
                    visit={visit}
                    startAt={initial?.at}
                    locate={show}
                  />
                  {!!activities?.length && (
                    <details
                      className={s.activities}
                      open={showTrip}
                      onToggle={(ev) => setShowTrip(ev.currentTarget.open)}
                    >
                      <summary>查看本车运输活动与排放来源</summary>
                      {activities.map((a, i) =>
                        a ? (
                          <div key={a.id}>
                            <b>
                              {a.start} → {a.end} ·{' '}
                              {a.state === 'wait' ? '站点等待' : a.state === 'loaded' ? '载货' : '空驶'}
                            </b>
                            <br />
                            {time(a.enterS)} – {time(a.leaveS)} ·{' '}
                            {a.orderId ? '订单 ' + a.orderId : '无载货订单'}
                            <br />
                            {a.kgCO2e == null ? '排放待核对' : a.kgCO2e.toFixed(2) + ' kg CO₂e'} ·{' '}
                            {a.factorId ?? '因子待核对'}
                            {a.state !== 'wait' &&
                              a.roadId &&
                              flow.lines.some((x) => x.activityIds.includes(a.id)) && (
                                <button
                                  onClick={() => {
                                    toggle(true)
                                    pick(flow.lines.find((x) => x.activityIds.includes(a.id))!.id)
                                    requestAnimationFrame(() =>
                                      document
                                        .querySelector('[data-testid="dispatch-road"]')
                                        ?.scrollIntoView({ block: 'nearest' }),
                                    )
                                  }}
                                >
                                  核对路段 {a.roadId}
                                </button>
                              )}
                          </div>
                        ) : (
                          <p key={i}>本段活动缺失，暂不能追溯。</p>
                        ),
                      )}
                    </details>
                  )}
                  <div className={s.share}>
                    <GlassActionButton
                      size="sm" material="tinted" resetAfter={2200}
                      resetKey={[vid,oid,scenario,route.meters].join(':')}
                      pendingLabel="复制中" successLabel="已复制摘要" errorLabel="复制失败，重试"
                      onAction={() => navigator.clipboard.writeText([
                        '武汉货运 · 协同调度（模拟试算，不派车）',
                        data?.context.corridor, data?.context.date,
                        names[scenario], '车辆 ' + vid, oid && '所选订单 ' + oid,
                        route.stops.join(' → '), km(route.meters),
                      ].filter(Boolean).join('\n'))}
                    >复制调度摘要</GlassActionButton>
                  </div>
                </>
              ) : (
                <p role="status">该车没有本方案的完整路线，无法回放。请更换车辆，或查看下方全车队数据。</p>
              )}
            </div>
            <div className={s.fleetCard}>
              {route && oid && result?.row && snapshot.assessment(scenario).comparable && (
                <FleetCheck snapshot={snapshot} scenario={scenario} />
              )}
              <div className={s.heading}>
                <h2>全车队道路碳流</h2>
                <button disabled={!flow.lines.length} aria-pressed={show} onClick={() => toggle(!show)}>
                  {!flow.lines.length ? '暂无可绘路段' : show ? '隐藏碳流' : '显示碳流'}
                </button>
              </div>
              {!control && <p>地图尚未就绪，暂时无法显示路线。可先查阅路段明细，或重新加载地图。</p>}
              {!!flow.issues.length && (
                <p role="alert">
                  道路或行程依据不完整，已停用缺少依据的路线跟拍和绘制。请核对批次、道路版本及活动记录。
                </p>
              )}
              {flow.lines.length > 0 && (
                <>
                  <p>
                    线越宽，通过次数越多。每公里排放（kg CO₂e/km）
                    <br />
                    <span className={s.low}>绿 &lt; 0.60</span>　
                    <span className={s.middle}>蓝 0.60 至不足 0.75</span>　
                    <span className={s.high}>橙 ≥ 0.75</span>
                  </p>
                  <div className={s.roads}>
                    {flow.lines.map((r) => {
                      const a = data?.activities.find((x) => x.id === r.activityIds[0])
                      return (
                        <button
                          key={r.id}
                          aria-pressed={detail === r.id}
                          aria-label={'查看路段 ' + r.roadId}
                          onClick={() => pick(r.id === detail ? '' : r.id)}
                        >
                          <i style={{ background: r.color }} />
                          {a?.start} → {a?.end}　{r.kgPerKm.toFixed(2)}
                        </button>
                      )
                    })}
                  </div>
                  {chosen && <RoadDetail r={chosen} snapshot={snapshot} />}
                  <p>
                    车辆沿本地路网模拟行驶，站点就近接入道路。里程、用时和排放沿用模拟任务，不能用于实车导航。
                  </p>
                </>
              )}
              {route && oid && result?.row && snapshot.assessment(scenario).comparable && (
                <Link className={s.link} to="/assessment?view=low-carbon" state={{ dispatchDemo: scenario }}>
                  查看模拟车队运输效果 →
                </Link>
              )}
            </div>
          </>
        )}
      </section>
    </>
  )
}

export default function Desk() {
  const location = useLocation()
  if (record(location.state) && 'batchRef' in location.state)
    return <ReviewBoard key={location.key} token={location.state.batchRef} />
  return <DemoSession key={location.key} />
}
const pendingVisits = new Set<string>()
function DemoSession() {
  const location = useLocation()
  const [pending, setPending] = useState(() => !useTrial.getState().active && pendingVisits.has(location.key))
  const [revision, reload] = useState(0)
  return (
    <Session key={String(pending) + revision} pending={pending} setPending={setPending} refresh={reload} />
  )
}
function Session({
  pending,
  setPending,
  refresh,
}: {
  pending: boolean
  setPending: (value: boolean) => void
  refresh: React.Dispatch<React.SetStateAction<number>>
}) {
  const location = useLocation()
  const trialActive = useTrial((x) => x.active)
  const replayId = useApp((s) => s.active?.id)
  const snapshot = useMemo(() => {
    try {
      return assemble(demoPackets(undefined, pending))
    } catch {
      return null
    }
  }, [pending])
  useEffect(() => {
    if (!snapshot || !Number.isFinite(snapshot.expires)) return
    const id = setTimeout(() => refresh((x) => x + 1), Math.max(0, snapshot.expires - Date.now()))
    return () => clearTimeout(id)
  }, [snapshot, refresh])
  return (
    <div className={s.rail}>
      <div className={s.mode}>
        <div className={s.taskMenu}>
          模拟任务
          <GlassDropdownMenu over="center">
            <GlassDropdownMenuTrigger className="wf-choice" disabled={!!trialActive} aria-label={pending ? '模拟任务，通行条件待核' : '模拟任务，返程协同'}>
              {pending ? '通行条件待核' : '返程协同'} <ChevronDown size={15} />
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent className={s.taskOptions+" wf-options"}>
              {[false,true].map(next => (
                <GlassDropdownMenuItem key={String(next)} onSelect={() => {
                  if (trialActive) return
                  if (next) pendingVisits.add(location.key)
                  else pendingVisits.delete(location.key)
                  setPending(next)
                }}>
                  {next ? <ShieldQuestion/> : <Truck/>}
                  {next ? '通行条件待核' : '返程协同'}
                  {pending === next && <Check/>}
                </GlassDropdownMenuItem>
              ))}
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </div>
        <Link to="/assessment?view=low-carbon" state={{ openInput: true }}>
          读取其他运输批次 →
        </Link>
      </div>
      {snapshot?.data ? (
        <DispatchBoard
          snapshot={snapshot}
          openReturn={!pending && new URLSearchParams(location.search).get('case') === 'return'}
        />
      ) : (
        <p role="alert">
          模拟批次未通过校验，无法试算。请重新加载或检查订单和路线资料。
          <button onClick={() => refresh((x) => x + 1)}>重新加载</button>
        </p>
      )}
      <details className={s.locator}>
        <summary>定位工作台的模拟车辆</summary>
        <ReplayLocator key={replayId} />
      </details>
    </div>
  )
}
