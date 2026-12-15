import { useState } from 'react'
import {
  ArrowRight,
  Truck,
  Activity,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  attribution,
  clock,
  describe,
  routeDelta,
  version,
  labels,
  batch,
  scenarios,
  sources,
  type Segment,
  type Trace,
} from './network'
import { patch, selectRoad, type Report } from './useNetwork'
import css from './network.module.css'

export const fmt = (v: number | null, d = 2) =>
  v === null ? '—' : v.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
export const kg = (v: number | null) => (v === null ? '—' : v > 0 && v < 0.01 ? fmt(v, 5) : fmt(v))
export const roadName = (s: Segment) => s.name || '未命名道路 · ' + s.way.slice(4)
const typeName = { light: '轻型', medium: '中型', heavy: '重型' }
export const reportURL = '/assessment?view=low-carbon&scope=network'
export function Warning({ report: r }: { report: Report }) {
  const msg = !r.range
    ? '时段无效，起止不能相同。请重新选择时间。'
    : r.range[1] > 86400
      ? '次日数据未接入，仅统计本日剩余时段。'
      : r.stats.total === null
        ? r.following
          ? '当前窗口没有可计入的行程。'
          : '该时段数据不足，请扩大时间范围。'
        : ''
  return msg ? (
    <p className={css.warn} role="status">
      {msg}
    </p>
  ) : null
}
export function TracePanel({ r, t }: { r: Report; t: Trace }) {
  const { n } = r
  const route = t.task.legs[t.leg],
    profile = n.p.profiles[route.profile],
    path = n.p.paths[profile.route]
  const delta = routeDelta(n, t)
  const { order } = t.task
  const signed = (v: number) => (v > 0 ? '+' : '') + fmt(v, 4)
  return (
    <div className={css.trace} data-testid="road-activity">
      <h4>活动追溯 · {t.leg ? '返程' : '去程'}</h4>
      <dl>
        <dt>车辆</dt>
        <dd>
          {t.vehicleId} · {typeName[order.category]}
          {order.energy === 'fuel' ? '燃油' : '电动'}
        </dd>
        <dt>需求编号</dt>
        <dd>{t.orders.join('、')}</dd>
        <dt>运输批次</dt>
        <dd>{t.batch}</dd>
        <dt>活动编号</dt>
        <dd>{t.id}</dd>
        <dt>行程</dt>
        <dd>{t.routeId}</dd>
        <dt>起终点节点</dt>
        <dd>
          {n.p.arc[path[0]].from} → {n.p.arc[path.at(-1)!].to}
        </dd>
        <dt>本段时间</dt>
        <dd>
          {clock(t.enterS)} – {clock(t.leaveS)}
        </dd>
        <dt>平均速度</dt>
        <dd>{fmt((t.meters * 3.6) / (t.leaveS - t.enterS), 1)} km/h · 模拟</dd>
        <dt>因子</dt>
        <dd>
          {t.task.rate} kg CO₂/km · {t.factorId}
        </dd>
        <dt>本段估算</dt>
        <dd>
          {fmt(t.meters / 1000, 5)} km × {t.task.rate} = {fmt(t.kgCO2e, 5)} kg CO₂e
        </dd>
      </dl>
      <details>
        <summary>经过的有向路段 · {path.length}</summary>
        <ol>
          {path.map((v, i) => (
            <li key={i} aria-current={i === t.position}>
              {clock(route.start + profile.times[i])}　{roadName(n.p.arc[v])} · {n.p.arc[v].id}
            </li>
          ))}
        </ol>
      </details>
      <h4>绕行对照 · 同车同需求单程</h4>
      <p>
        基准 {fmt(delta.original, 3)} km → 本方案 {fmt(delta.current, 3)} km。距离变化 {signed(delta.change)}{' '}
        km，行驶排放变化 {signed(delta.kg)} kg CO₂e。按该车公里因子估算，已含在行驶中。
      </p>
      {t.orders.length > 1 && <p>仅对照承运车辆原行程。另一个需求的合运差异在批次层比较。</p>}
    </div>
  )
}
function ActivityList({ r }: { r: Report }) {
  const [page, turn] = useState(() =>
    Math.max(0, Math.floor(r.rows.findIndex((t) => t.id === r.view.activity) / 6)),
  )
  const limit = 6,
    last = Math.max(0, Math.ceil(r.rows.length / limit) - 1),
    now = Math.min(page, last)
  return (
    <>
      <h4>关联运输活动 · {r.rows.length}</h4>
      <div className={css.activityList}>
        {r.rows.slice(now * limit, now * limit + limit).map((t) => (
          <button
            type="button"
            key={t.id}
            aria-pressed={r.chosen === t}
            onClick={() => patch({ activity: t.id })}
          >
            <span>{t.vehicleId}</span>
            <span>{clock(t.enterS)}</span>
            <b>{kg(t.kgCO2e)} kg</b>
          </button>
        ))}
      </div>
      {last > 0 && (
        <div className={css.pages}>
          <button aria-label="上一页活动" disabled={!now} onClick={() => turn(now - 1)}>
            <ChevronLeft size={15} />
          </button>
          {now + 1} / {last + 1}
          <button aria-label="下一页活动" disabled={now === last} onClick={() => turn(now + 1)}>
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </>
  )
}
export function Detail({ r, locate }: { r: Report; locate?: () => void }) {
  const { n, k, stats: s, rows, chosen: t } = r,
    arc = n.p.arc[k]
  if (!arc) return null
  const tone = t ? r.scale.paint(r.view.metric === 'total' ? s.kg[k] : s.kg[k] / n.distances[k]) : '#7791a9'
  const count = new Set(rows.map((x) => x.vehicleId)).size
  const energy = (name: 'fuel' | 'electric') =>
    rows.filter((x) => x.task.order.energy === name).reduce((sum, x) => sum + x.kgCO2e!, 0)
  const fuel = energy('fuel'),
    electric = energy('electric')
  return (
    <article className={css.detail} data-testid="road-drawer" aria-label="道路排放明细">
      <div className={css.title}>
        <div>
          <small>
            {labels[s.scenario]}　/　{n.p.metadata.input.date} · {r.range ? describe(s.range) : '时段无效'}
          </small>
          <h3 className={css.roadName}>
            <i style={{ backgroundColor: tone }} />
            {roadName(arc)}
          </h3>
        </div>
        {locate && (
          <button title="放大到此路段" aria-label="放大到此路段" onClick={locate}>
            <LocateFixed size={17} />
          </button>
        )}
        <button aria-label="关闭道路详情" onClick={() => selectRoad('')}>
          <X size={18} />
        </button>
      </div>
      {!t ? (
        <p className={css.warn}>已保留该路段。当前时段或情景没有关联活动，请切换时段或选择有颜色的路段。</p>
      ) : (
        <>
          <div className={css.pair}>
            <span>
              <strong>{kg(s.kg[k])}</strong>kg CO₂e
            </span>
            <span>
              <strong>{fmt(s.kg[k] / n.distances[k])}</strong>kg CO₂e/km
            </span>
          </div>
          <div className={css.scaleStats}>
            <span>
              <Truck size={14} />
              {count} 辆车
            </span>
            <span>
              <Activity size={14} />
              {rows.length} 次通过
            </span>
            <span>{fmt(n.distances[k] * rows.length, 3)} 车公里</span>
          </div>
          <div className={css.selectedTrip}>
            <div>
              <span>当前活动 · {t.leg ? '返程' : '去程'}</span>
              <b>{t.vehicleId}</b>
            </div>
            <div>
              <b>
                {clock(t.enterS)} <ArrowRight size={13} /> {clock(t.leaveS)}
              </b>
              <span>{t.task.rate} kg CO₂/km</span>
            </div>
          </div>
        </>
      )}
      <details className={css.geo}>
        <summary>有向路段 · {arc.id}</summary>
        <dl>
          <dt>有向路段</dt>
          <dd>{arc.id}</dd>
          <dt>OSM way ID</dt>
          <dd>
            {arc.way.slice(4)} · {arc.id.endsWith(':r') ? '逆节点序' : '顺节点序'}
          </dd>
          <dt>节点方向</dt>
          <dd>
            {arc.from} → {arc.to}
          </dd>
          <dt>道路长度</dt>
          <dd>{fmt(n.distances[k] * 1000, 2)} m</dd>
          <dt>路网版本</dt>
          <dd>{version}</dd>
          <dt>数据质量</dt>
          <dd>OSM 公共几何 · 合成活动 · 行驶估算</dd>
        </dl>
      </details>
      {locate && (
        <Link to={reportURL}>
          低碳分析 · 查看本段活动 <ArrowUpRight size={15} />
        </Link>
      )}
      {t && (
        <>
          <h4>
            物理归因 <small>kg CO₂e · 占已核算量</small>
          </h4>
          <div aria-label="按车辆能源拆分行驶排放" className={css.mix}>
            <div>
              <i style={{ width: s.kg[k] > 0 ? (fuel / s.kg[k]) * 100 + '%' : '0' }} />
            </div>
            <small>燃油 {kg(fuel)} kg</small>
            <small>电动 {kg(electric)} kg</small>
          </div>
          {attribution(s.kg[k]).map((item) => (
            <div className={css.reason} key={item.label}>
              <b>{item.label}</b>
              <strong>
                {item.kg === null
                  ? '待接入 · —'
                  : kg(item.kg) + ' · ' + (item.share === null ? '—' : item.share + '%')}
              </strong>
              <small>
                {item.reason} · {item.kg === null ? '证据不足' : '模拟估算'}
              </small>
            </div>
          ))}
          <p>
            仅 CO₂ 按当量系数 1
            折算。载货及空驶里程、低速里程、道路等待时间均待核验。去返方向不能证明装载状态。
          </p>
          <ActivityList key={arc.id + s.scenario + s.range.join('-')} r={r} />
          <TracePanel r={r} t={t} />
        </>
      )}
    </article>
  )
}
export function Scope({ r }: { r: Report }) {
  return (
    <details className={css.scope}>
      <summary>覆盖范围与核算依据</summary>
      <p>
        {sources.public} · OpenStreetMap 公开道路（ODbL）。{sources.synthetic} · {r.n.p.metadata.input.date}{' '}
        合成回放。{sources.estimated} · {r.n.p.orders.length.toLocaleString()} /{' '}
        {r.n.p.metadata.totalDemand.toLocaleString()} 项需求在基准和政策中往返完成且车型与能源已知。
        {sources.observed} GPS 未接入，货车许可{sources.unverified}。
      </p>
      <p>
        按北京时间进入时刻整段计入，含起不含止。按车型与能源选用 demo-energy-co2-v2
        假设因子，路段长度乘因子。仅行驶 CO₂ 的当量，GWP =
        1，未含其他气体、怠速、载重或速度修正。无记录不着色。
      </p>
      <p>
        基准无演示限行，政策采用 LT-01 参考区 07–19
        时模拟约束。协同在政策行程上假设同车型、能源、往返路径相同且两程出发和到达相差均不超过 15
        分钟的两个需求可共乘后发车辆。未核定重量、容积与时窗，不可用于派车。
      </p>
      <small>
        {batch} · {version}
      </small>
    </details>
  )
}
export function Summary({ r }: { r: Report }) {
  const { stats: s, view: v } = r
  return (
    <div className={css.summary}>
      <small className={css.totalLabel}>{labels[v.scenario]} · 城市行驶估算</small>
      <strong data-testid="flow-total">{kg(s.total)}</strong> <small>kg CO₂e</small>
      <p>
        {s.total === null
          ? '无可用活动'
          : fmt(s.segments, 0) + ' 段 · ' + fmt(s.vehicles, 0) + ' 辆 · ' + fmt(s.count, 0) + ' 次'}
      </p>
      <Warning report={r} />
      {v.scenario === 'COOP' && <small>同路合运假设 · 未核验容量</small>}
    </div>
  )
}
export function Comparisons({ r }: { r: Report }) {
  const max = Math.max(1, ...scenarios.map((k) => r.all[k].total ?? 0))
  return (
    <div className={css.list}>
      {scenarios.map((k) => {
        const s = r.all[k]
        return (
          <button
            key={k}
            aria-pressed={r.view.scenario === k}
            onClick={() => patch({ scenario: k, activity: '' })}
          >
            <span>{labels[k]}</span>
            <strong>{kg(s.total)} kg</strong>
            <i>{s.total !== null && <em style={{ width: (s.total / max) * 100 + '%' }} />}</i>
            <small>
              {s.total === null
                ? '数据不足'
                : fmt(s.segments, 0) + ' 段 · ' + fmt(s.km, 1) + ' 车公里 · ' + fmt(s.demand, 0) + ' 项需求'}
            </small>
          </button>
        )
      })}
    </div>
  )
}
