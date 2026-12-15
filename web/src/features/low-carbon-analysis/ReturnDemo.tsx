import {FieldMenu} from '../../components/FieldMenu'
import { useState, useRef, useEffect } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { comparisonAdvice, fuel, matchAdvice, truckClass } from './language'
import { returnCase, type ReturnCase } from '../../lowCarbon/returnCase'
import { fixed, pct, signed, usage } from '../../lowCarbon/explain'
import { amount, clock, km, names, type Review } from './view'
import { RoadLedger } from './RoadLedger'
import css from './ReturnDemo.module.css'
import { stages, StartTrial } from './TrialEditor'
import { template } from '../../lowCarbon/trial/input'

function Conditions({ c }: { c: ReturnCase }) {
  const { row, vehicle: v, order: o } = c
  return (
    <>
      <h2>
        {o.id} · {o.pickup} 站取货，{o.delivery} 站交付
      </h2>
      <p>{v.id} 的剩余载重和容积能装下这笔货。按调整后的路线，取货和送达时间均符合订单要求。</p>
      <dl className={css.facts}>
        <div>
          <dt>重量 / 剩余载重</dt>
          <dd>
            {o.weightKg} / {v.freeKg} kg
          </dd>
        </div>
        <div>
          <dt>体积 / 剩余容积</dt>
          <dd>
            {o.volumeM3} / {v.freeM3} m³
          </dd>
        </div>
        <div>
          <dt>车型与能源</dt>
          <dd>
            {truckClass[v.vehicleClass]} · {fuel[v.energy]}
          </dd>
        </div>
        <div>
          <dt>
            取货 · {clock(o.earliestPickup)}–{clock(o.latestPickup)}
          </dt>
          <dd>{clock(c.pickup)} 开始取货</dd>
        </div>
        <div>
          <dt>
            送达 · {clock(o.earliestDelivery)}–{clock(o.latestDelivery)}
          </dt>
          <dd>{clock(c.delivery)} 到达</dd>
        </div>
        <div>
          <dt>新增绕行 / 允许上限</dt>
          <dd>
            {km(c.extraM)} / {km(v.maxExtraM)}
          </dd>
        </div>
      </dl>
      <p className={css.warning}>{matchAdvice(row, true)}</p>
      <details className={css.extra}>
        <summary>查看原始匹配与路线核验记录</summary>
        <p>
          匹配 {row.id} · {row.status} · {row.reasonCodes.join('、')} · {row.reason}
        </p>
        <p>
          车型 {v.vehicleClass} · 能源 {v.energy} · 道路权限 {row.access} · 独立路线复核{' '}
          {row.validation_status} · 可执行标记 {String(row.executable)}
        </p>
      </details>
    </>
  )
}

function Journey({ c, dispatch }: { c: ReturnCase; dispatch: boolean }) {
  const routes = [c.before, c.after, c.saved]
  return (
    <>
      <h2>
        {c.vehicle.id} 返程时接送订单 {c.order.id}
      </h2>
      <div className={css.routes}>
        {routes.map(({ route: t }, i) => (
          <div key={t.id}>
            <span>
              {['接单前', '接单后', '省去的单独派车'][i]}
              <small>货车 {t.vehicleId}</small>
            </span>
            <b>{t.stops.join(' → ')}</b>
            <span>{km(t.meters)}</span>
            <span>驾驶 {t.driveS} s</span>
          </div>
        ))}
      </div>
      <p>
        接单后，{c.vehicle.id} 多驾驶 {c.extraDriveS} 秒，装卸时间变化{' '}
        {c.after.route.serviceS - c.before.route.serviceS} 秒。 原来由 {c.saved.route.vehicleId}{' '}
        单独配送的任务可以省去。下方按时间列出模拟站点和行程，不能用于道路导航。
      </p>
      <ol className={css.legs} aria-label="协同运输过程">
        {c.after.rows.map((a, i, all) => {
          const next = all[i + 1]
          const label =
            a.state === 'wait'
              ? '站点等待'
              : a.orderId === c.order.id
                ? '配送'
                : a.state === 'loaded'
                  ? '卸货'
                  : next?.orderId === c.order.id
                    ? '取货'
                    : a.end === c.vehicle.depot
                      ? '返程回场'
                      : '空驶'
          return (
            <li key={a.id}>
              <time>
                {clock(a.enterS)}–{clock(a.leaveS)}
              </time>
              <b>
                {a.start} → {a.end}　{label}
              </b>
              <span>
                {a.orderId ?? (a.state === 'wait' ? '等待' : '空驶')} · {km(a.meters)}
                {a.isDetour ? ' · 含绕行' : ''}
              </span>
              {next && next.enterS > a.leaveS && (
                <span>
                  {a.end} 站作业至 {clock(next.enterS)}
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {dispatch && (
        <Link className={css.dispatch} to="/dispatch?case=return">
          在协同调度查看
        </Link>
      )}
      <details className={css.extra}>
        <summary>查看原始路线和行程编号</summary>
        {routes.map(({ route, rows }) => (
          <p key={route.id}>
            {route.id} · {rows.map((a) => a.id).join('、')}
          </p>
        ))}
      </details>
    </>
  )
}

export function RuleSummary({ c, compact = false }: { c: ReturnCase; compact?: boolean }) {
  const [generated, setGenerated] = useState(false)
  return (
    <>
      {!generated ? (
        <button type="button" className={css.cta} onClick={() => setGenerated(true)}>
          {compact ? '生成协同方案说明' : '生成方案说明'}
        </button>
      ) : (
        <section
          ref={(el) => {
            if (el) el.scrollIntoView({ block: 'nearest' })
          }}
          className={css.explain}
          aria-label="本批方案说明"
          aria-live="polite"
        >
          <h3>模拟案例 · {c.headline}</h3>
          <p>
            {c.narrative
              .replace('省去 ' + c.saved.route.id + '。', '省去原来单独派车的任务。')
              .replace('累计车时', '所有车辆合计用时')}
          </p>
          <p>道路通行条件和路线尚未核实，此说明仅供模拟比较，不能据此派车。</p>
          <details className={css.extra}>
            <summary>查看说明原文与数据来源</summary>
            <p>{c.narrative}</p>
            <p>{c.evidence.join(' · ')}</p>
          </details>
        </section>
      )}
    </>
  )
}

function Comparison({ r, c }: { r: Review; c: ReturnCase }) {
  const { before, after, saved } = c
  return (
    <>
      <h2>同一批订单，三种运输方案</h2>
      <table className={css.matrix} aria-label="三情景车队对账">
        <thead>
          <tr>
            <th>车队指标</th>
            {r.scenarioData.map(({ id }) => (
              <th key={id}>{names[id]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {['总里程', '空驶里程', '空驶率', '能耗', '排放 kg CO₂e', '成本（元）', '完成订单', '准时率'].map(
            (title, i) => (
              <tr key={title}>
                <th scope="row">{title}</th>
                {r.scenarioData.map(({ id, result: s }) => {
                  const val =
                    s && !r.snapshot?.reasons(id).length
                      ? [
                          km(s.carbon.totalM),
                          km(s.carbon.emptyM),
                          pct(s.emptyRate),
                          usage(s.carbon),
                          fixed(s.carbon.kgCO2e),
                          fixed(s.scenario.costCny),
                          s.scenario.completedIds.length + ' / ' + s.scenario.orderIds.length,
                          pct(s.scenario.punctuality),
                        ][i]
                      : '待核验'
                  return <td key={id}>{val}</td>
                })}
              </tr>
            ),
          )}
        </tbody>
      </table>
      {r.snapshot?.reasons('POLICY').length ? (
        <p className={css.warning}>
          政策方案待核验。{comparisonAdvice(r.snapshot, r.snapshot.reasons('POLICY'))}
        </p>
      ) : null}
      <div className={css.balance} data-testid="fleet-balance">
        <div>
          <small>{c.vehicle.id} 接单前后 · kg CO₂e</small>
          <b>
            {fixed(before.kg)} → {fixed(after.kg)}
          </b>
          <span>接单车变化 {signed(c.added)}</span>
        </div>
        <div>
          <small>省去 {saved.route.vehicleId} 单独配送 · kg CO₂e</small>
          <b>−{fixed(saved.kg)}</b>
          <span>
            {saved.rows.some((a) => a.state === 'wait') ? '包含该任务的站点等待' : '独立运输任务排放'}
          </span>
        </div>
        <div>
          <small>车队合计 · kg CO₂e</small>
          <b>
            {fixed(c.base.carbon.kgCO2e)} → {fixed(c.coop.carbon.kgCO2e)}
          </b>
          <span>{c.headline}</span>
        </div>
      </div>
      <p>
        接单车新增绕行 {km(c.extraM)}，
        {c.attr?.detourIncludedKg == null
          ? '绕行排放待核验'
          : '其中 ' + amount(c.attr.detourIncludedKg, 'kg CO₂e') + ' 已计入行驶排放'}
        。车辆在站点等待产生的排放另行统计，绕行排放不重复相加。
      </p>
      <p>
        成本 {amount(c.base.scenario.costCny, '元')} → {amount(c.coop.scenario.costCny, '元')}
        ，所有车辆合计用时 {c.base.time?.duration} s → {c.coop.time?.duration} s。
        {c.unitCost != null && c.unitCost > 0
          ? '每减排 1 kg CO₂e 多支出约 ' + amount(c.unitCost, '元') + '。'
          : ''}
      </p>
      <p>
        每段行程或等待的排放，按该段能耗乘以对应的排放因子计算。因子表示每消耗一单位能源产生的温室气体排放量。
      </p>
      <details className={css.extra}>
        <summary>查看本批排放计算依据和原始编号</summary>
        <p>
          省去任务 {saved.route.id} · {c.evidence.join(' · ')}
        </p>
        {r.snapshot?.reasons('POLICY').length ? <p>{r.snapshot.reasons('POLICY').join('、')}</p> : null}
        <p>
          核算边界 {c.coop.carbon.boundary} ·{' '}
          {c.coop.carbon.factorIds
            .map((id) => {
              const f = r.data.factors.find((x) => x.id === id)
              return f && f.value !== null
                ? f.id + ' ' + fixed(f.value) + ' ' + f.unit + '（' + f.source + '）'
                : '因子待核验'
            })
            .join('、')}
        </p>
      </details>
      <details className={css.extra}>
        <summary>核对协同道路与站点</summary>
        <RoadLedger r={r} />
      </details>
      <RuleSummary c={c} />
    </>
  )
}

export function ReturnDemo({
  r,
  finish,
  builtInDemo = false,
}: {
  r: Review
  finish: () => void
  builtInDemo?: boolean
}) {
  const routed = useInRouterContext()
  const [stage, setStage] = useState(0)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [stage])
  const [park, setPark] = useState(''),
    [corridor, setCorridor] = useState(''),
    [vehicle, setVehicle] = useState(''),
    [order, setOrder] = useState('')
  const snap = r.snapshot
  if (!snap || snap.meta?.source_type !== 'synthetic') return null
  const rows = snap.reports.matching.value?.rows ?? []
  const trucks = r.data.vehicles.filter((v) => rows.some((x) => x.vehicleId === v.id))
  const orders = r.data.orders.filter((o) => rows.some((x) => x.vehicleId === vehicle && x.orderId === o.id))
  const selected = order && vehicle ? returnCase(snap, vehicle, order) : null
  const title = r.data.context.corridor
  const row = rows.find((x) => x.vehicleId === vehicle && x.orderId === order)
  const ready = selected?.ok
  const page = ready ? stage : 0
  const currentStep = page > 0 ? page + 3 : !park ? 0 : !corridor ? 1 : !vehicle ? 2 : 3
  const source = builtInDemo && routed ? template(snap, vehicle, order) : null
  const dispatch =
    routed && builtInDemo && snap.meta.batch_id === 'DEMO-COOP' && vehicle === 'V01' && order === 'O01'
  return (
    <section ref={panel} tabIndex={-1} className={css.demo} aria-label="返程接单演示">
      <div className={css.heading}>
        <b>模拟运输 · 返程接单</b>
        <span>北京时间　{r.data.context.date}</span>
      </div>
      <ol className={css.progress}>
        {stages.map((name, i) => (
          <li key={name} aria-current={i === currentStep ? 'step' : undefined}>
            {i + 1} {name}
          </li>
        ))}
      </ol>
      {page === 0 ? (
        <div>
          <h2>哪辆返程车可以接下这笔订单？</h2>
          <p>
            按顺序选择园区、货运方向、货车和订单。下方只列出本批已有匹配记录的组合，模拟过程不会实际派车。
          </p>
          <div className={css.pickers}>
            <label>
              物流园
              <FieldMenu
                aria-label="物流园"
                value={park}
                onChange={(e) => {
                  setPark(e.target.value)
                  setCorridor('')
                  setVehicle('')
                  setOrder('')
                }}
              >
                <option value="">{stages[0]}</option>
                {[...new Set(trucks.map((v) => v.depot))].map((p) => (
                  <option key={p} value={p}>
                    武汉模拟园区 {p}
                  </option>
                ))}
              </FieldMenu>
            </label>
            <label>
              货运方向
              <FieldMenu
                aria-label="货运方向"
                disabled={!park}
                value={corridor}
                onChange={(e) => {
                  setCorridor(e.target.value)
                  setVehicle('')
                  setOrder('')
                }}
              >
                <option value="">{stages[1]}</option>
                <option value={title}>{title}</option>
              </FieldMenu>
            </label>
            <label>
              准备返程的货车
              <FieldMenu
                aria-label="准备返程的货车"
                disabled={!corridor}
                value={vehicle}
                onChange={(e) => {
                  setVehicle(e.target.value)
                  setOrder('')
                }}
              >
                <option value="">{stages[2]}</option>
                {trucks
                  .filter((v) => v.depot === park)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} · {v.origin} → {v.depot} · {clock(v.availableAt)} 可用
                    </option>
                  ))}
              </FieldMenu>
            </label>
            <label>
              待配送订单
              <FieldMenu
                aria-label="待配送订单"
                disabled={!vehicle}
                value={order}
                onChange={(e) => setOrder(e.target.value)}
              >
                <option value="">{stages[3]}</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} · {o.pickup} → {o.delivery} · {o.weightKg} kg
                  </option>
                ))}
              </FieldMenu>
            </label>
          </div>
          {!trucks.length && (
            <p role="status" className={css.warning}>
              {comparisonAdvice(snap, ['返程承接记录缺失'])}
            </p>
          )}
          {selected && !selected.ok && (
            <p role="status" className={css.warning}>
              {comparisonAdvice(snap, selected.reasons, row)}
            </p>
          )}
          {selected && !selected.ok && (
            <details className={css.extra}>
              <summary>查看原始核验信息</summary>
              <p>{selected.reasons.join(' · ')}</p>
            </details>
          )}
        </div>
      ) : (
        selected?.ok &&
        (page === 1 ? (
          <>
            <Conditions c={selected} />
            {source && <StartTrial source={source} />}
          </>
        ) : page === 2 ? (
          <Journey c={selected} dispatch={dispatch} />
        ) : (
          <Comparison r={r} c={selected} />
        ))
      )}
      <div className={css.actions}>
        {page > 0 && (
          <button type="button" className={css.back} onClick={() => setStage(page - 1)}>
            上一步
          </button>
        )}
        {page < 3 ? (
          <button type="button" disabled={!ready} className={css.cta} onClick={() => setStage(page + 1)}>
            {stages[page + 4]}
          </button>
        ) : (
          <button type="button" className={css.back} onClick={finish}>
            查看协同分析与核算依据
          </button>
        )}
      </div>
    </section>
  )
}
