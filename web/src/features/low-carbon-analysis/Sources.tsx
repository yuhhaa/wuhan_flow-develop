import { ChevronDown } from 'lucide-react'
import type { RouteResult, TransportActivity } from '../../lowCarbon/contracts'
import { explain, fixed, signed } from '../../lowCarbon/explain'
import { labels, type Summary } from '../../lowCarbon/facade'
import { clock, km, linkedRoutes, origin, quality, type Review } from './view'
import css from './analysis.module.css'

function Sequence({ route, rows }: { route: RouteResult; rows: TransportActivity[] }) {
  const drives = rows
    .filter((a) => a.routeId === route.id && a.state !== 'wait')
    .sort((a, b) => a.enterS - b.enterS)
  if (
    !drives.length ||
    drives.length !== route.stops.length - 1 ||
    drives.some((a, i) => a.start !== route.stops[i] || a.end !== route.stops[i + 1])
  )
    return <p>到站顺序与行驶记录不一致或缺少记录，暂不展示行程。请核对车辆经停站点。</p>
  return (
    <div className={css.sequence}>
      <div>
        <b>{route.vehicleId}</b>
        <span>{km(route.meters)}</span>
      </div>
      <ol aria-label={route.vehicleId + ' 运输节点'}>
        {route.stops.map((stop, i) => {
          const arrival = drives[i - 1]
          const next = drives[i]
          const role = !i
            ? '发车'
            : i === drives.length && route.stops[0] === stop
              ? '回场'
              : arrival.state === 'loaded'
                ? '卸货'
                : next?.state === 'loaded'
                  ? '取货'
                  : '到站'
          return (
            <li key={i} data-next={next?.state}>
              <span>
                {stop} · {role}
              </span>
              <i />
              <time>{clock(i ? arrival.leaveS : route.departureS)}</time>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export function Sources({ r, current }: { r: Review; current: Summary }) {
  const { data, base } = r
  const { scenario, carbon } = current
  const routes = linkedRoutes(data, current)
  const rows = data.activities.filter(
    (a) =>
      a.scenario === scenario.id && routes.some((t) => t.id === a.routeId && t.activities.includes(a.id)),
  )
  const vehicles = data.vehicles.filter((v) => routes.some((t) => t.vehicleId === v.id))
  const orders = data.orders.filter((o) => scenario.orderIds.includes(o.id))
  const { attr, evidencePath } = explain(data, current, r.blocked.length ? null : base)
  const items: [string, number][] = attr
    ? [
        ['空驶', attr.emptyDeltaKg],
        ['载货行驶', attr.loadedDeltaKg],
        ['等待', attr.waitDeltaKg],
      ]
    : []
  const scale = Math.max(...items.map(([, n]) => Math.abs(n)))
  const saved =
    base && routes.length
      ? new Set(linkedRoutes(data, base).map((t) => t.vehicleId)).size -
        new Set(routes.map((t) => t.vehicleId)).size
      : 0
  const missing = attr?.routeDeltaKg == null && attr?.shiftDeltaKg == null && attr?.energyDeltaKg == null
  const info = (arr: typeof vehicles | typeof orders) =>
    Array.from(new Set(arr.map((x) => origin[x.source_type]))).join('、') || '待核验'
  return (
    <section className={css.sources} aria-label="减排来源与核算依据">
      <div className={css.pair}>
        <div>
          <h2>排放变化来自哪里</h2>
          {attr ? (
            <>
              <div className={css.contribution}>
                {items.map(([name, value]) => (
                  <div key={name} className={value === 0 ? '' : value > 0 ? css.risk : css.good}>
                    <span>{name}</span>
                    <div>
                      <i style={{ width: (scale ? (Math.abs(value) / scale) * 100 : 0) + '%' }} />
                    </div>
                    <b>
                      {signed(value)} <small>kg CO₂e</small>
                    </b>
                  </div>
                ))}
              </div>
              <p>
                {carbon.detourM > 0 ? (
                  <>
                    其中绕行 {km(carbon.detourM)}，
                    {attr.detourIncludedKg === null ? (
                      '对应排放待核验'
                    ) : (
                      <>产生 {fixed(attr.detourIncludedKg)} kg CO₂e，已计入行驶排放</>
                    )}
                    。
                  </>
                ) : (
                  '本方案没有额外绕行。'
                )}
              </p>
            </>
          ) : (
            <p>
              {scenario.id === 'BASE'
                ? '传统独立运输为基准。切换到其他方案可查看空驶、载货和等待排放的变化。'
                : '缺少可比较的明细，暂时无法解释排放变化。请核对两种方案的行驶和等待记录。'}
            </p>
          )}
          <p className={css.note}>
            {missing
              ? '路线优化、错峰调度和新能源替换的独立贡献待接入。现有结果无法分别说明各项措施对排放的影响。'
              : '独立实验（kg CO₂e）　路线优化 ' +
                signed(attr?.routeDeltaKg ?? null) +
                ' · 错峰调度 ' +
                signed(attr?.shiftDeltaKg ?? null) +
                ' · 新能源替换 ' +
                signed(attr?.energyDeltaKg ?? null)}
          </p>
        </div>
        <div>
          <div className={css.routeTitle}>
            <h2>车辆行程</h2>
            <span>
              <i />
              载货
              <i />
              空驶
            </span>
          </div>
          {routes.length ? (
            routes.map((t) => <Sequence route={t} key={t.id} rows={rows} />)
          ) : (
            <p>缺少完整的行程记录，发车与收车时间待核验。</p>
          )}
          {!r.blocked.length &&
            scenario.savedTask &&
            saved > 0 &&
            base?.scenario.routeIds.includes(scenario.savedTask) && (
              <p>返程车辆接手配送，较传统运输少派 {saved} 辆车。</p>
            )}
          {carbon.waitS > 0 && <p>车辆合计等待 {Number(fixed(carbon.waitS / 60))} 分钟，装卸时间另计。</p>}
        </div>
      </div>
      <details className={css.evidence}>
        <summary>
          <ChevronDown size={16} />
          核算依据
        </summary>
        <div>
          <dl>
            <div>
              <dt>排放统计范围</dt>
              <dd>{carbon.boundary} · 本批车辆行驶与等待。绕行里程属于行驶里程，不重复相加。</dd>
            </div>
            <div>
              <dt>订单来源</dt>
              <dd>
                {info(orders)} · {orders.map((o) => o.id).join('、')}
              </dd>
            </div>
            <div>
              <dt>车辆来源</dt>
              <dd>
                {info(vehicles)} · {vehicles.map((v) => v.id).join('、')}
              </dd>
            </div>
            <div>
              <dt>排放因子</dt>
              <dd>
                每消耗一单位能源产生的温室气体排放量。
                {carbon.factorIds.map((id) => {
                  const f = data.factors.find((f) => f.id === id)
                  return (
                    <div key={id}>
                      {id} · {f && f.value !== null ? fixed(f.value) + ' ' + f.unit : '待核验'} ·{' '}
                      {f && origin[f.source_type]} · {f?.source.replace('Mock 算术', '样本计算')}
                    </div>
                  )
                })}
              </dd>
            </div>
            <div>
              <dt>计算公式</dt>
              <dd>
                活动排放 = 能源消耗 × 对应排放因子。总排放 = 载货行驶 + 空驶行驶 + 等待排放。空驶率 = 空驶里程
                ÷ 总里程。
              </dd>
            </div>
            <div>
              <dt>数据质量</dt>
              <dd>
                {origin[carbon.source_type]} · {quality[carbon.quality]}。
                {data.context.source_type === 'synthetic' && '仅用于演示，不代表真实企业运营结果。'}
              </dd>
            </div>
            <div>
              <dt>方法版本</dt>
              <dd>
                {carbon.methodVersion} · {attr?.method ?? '无配对归因'} · {data.context.version}
              </dd>
            </div>
            <div>
              <dt>情景对应</dt>
              <dd>
                {labels.BASE}、{labels.POLICY}、{labels.COOP} 分别对应独立派车、受政策约束及返程协同。
              </dd>
            </div>
          </dl>
          <div className={css.activities}>
            <h3>运输活动 · 北京时间</h3>
            {rows.length ? (
              rows.map((a) => (
                <div key={a.id}>
                  <b>{a.vehicleId}</b>
                  <span>
                    {clock(a.enterS)}–{clock(a.leaveS)}
                  </span>
                  <span>
                    {a.start}→{a.end} · {a.state === 'loaded' ? '载货' : a.state === 'wait' ? '等待' : '空驶'}
                  </span>
                  <span>
                    {fixed(a.usage)} {a.unit}
                  </span>
                  <span>{fixed(a.kgCO2e)} kg CO₂e</span>
                </div>
              ))
            ) : (
              <p>运输活动待接入</p>
            )}
            <small>核算记录　{[...new Set(evidencePath)].join(' / ') || '待核验'}</small>
          </div>
        </div>
      </details>
    </section>
  )
}
