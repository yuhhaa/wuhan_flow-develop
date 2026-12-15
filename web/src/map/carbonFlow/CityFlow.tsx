import {FieldMenu} from '../../components/FieldMenu'
import { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react'
import { Marker, type Map as GLMap } from 'maplibre-gl'
import { ArrowLeft, ArrowUpRight, ChevronRight, Maximize2, Route, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useJourney } from '../../platform/engine'
import { assemble, demoPackets } from '../../lowCarbon/providers'
import type { Scenario } from '../../lowCarbon/contracts'
import { scenarios } from '../../lowCarbon/facade'
import { fixed } from '../../lowCarbon/explain'
import { clock, km, names, quality } from '../../features/low-carbon-analysis/view'
import {
  corridors,
  keepRoad,
  parseTime,
  periods,
  sliceFlow,
  type RoadSlice,
  type Slice,
  type Period,
} from './ledger'
import { citySurface } from './surface'
import css from './city.module.css'

const stops: Record<string, string> = corridors.stopNames
const kind = { empty: '空驶', loaded: '载货', wait: '站点等待' }
type WindowName = keyof typeof periods | '自定义'
const title = (l: RoadSlice) => stops[l.from] + ' → ' + stops[l.to]
function frame(map: GLMap) {
  const width = map.getContainer().clientWidth
  const compact = width <= 760
  const points = Object.values(corridors.stops),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const camera = map.cameraForBounds(
    [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ],
    {
      padding: compact
        ? { left: 40, right: 40, top: 204, bottom: Math.min(310, map.getContainer().clientHeight * 0.45) }
        : { left: 78, right: width > 1080 ? 450 : 350, top: 105, bottom: 225 },
      maxZoom: 13.2,
      bearing: 0,
    },
  )
  if (camera) map.jumpTo({ ...camera, pitch: map.getPitch() })
}
function useSurface(map: GLMap | null, s: Slice, road: string, pick: (v: string) => void) {
  const layer = useRef<ReturnType<typeof citySurface> | null>(null)
  useLayoutEffect(() => {
    if (!map) return
    const old = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing() }
    layer.current = citySurface(map, pick)
    frame(map)
    return () => {
      layer.current?.destroy()
      layer.current = null
      if (map.style) map.jumpTo(old)
    }
  }, [map, pick])
  useLayoutEffect(() => {
    layer.current?.update(s.lines, road)
  }, [map, s, road])
  useEffect(() => {
    if (!map) return
    const anchors = new Map(
      s.lines.flatMap((l) => [[l.from, l.points[0]] as const, [l.to, l.points[1]] as const]),
    )
    const labels = [...anchors].map(([id, point]) => {
      const el = document.createElement('span')
      el.className = css.station
      el.textContent = id + ' · ' + stops[id]
      const below = id === 'C' || id === 'A'
      return new Marker({ element: el, anchor: below ? 'top' : 'bottom', offset: [0, below ? 13 : -13] })
        .setLngLat(point)
        .addTo(map)
    })
    return () => labels.forEach((m) => m.remove())
  }, [map, s])
}
function Detail({ line: l, back, total }: { line: RoadSlice; back: () => void; total: number | null }) {
  return (
    <article data-testid="road-drawer" aria-label="道路排放明细">
      <button className={css.back} aria-label="返回道路列表" onClick={back}>
        <ArrowLeft size={15} />
        全部示意道路 · 车队 {fixed(total)} kg CO₂e
      </button>
      <h3>{title(l)}</h3>
      <div className={css.accent}>
        <span style={{ background: l.color }} />
        {l.roadId} · 模拟示意道路 <strong>{fixed(l.kgPerKm, 2)} kg CO₂e/km</strong>
      </div>
      <dl className={css.facts}>
        {Object.entries({
          道路总排放: fixed(l.kgCO2e) + ' kg CO₂e',
          排放强度: fixed(l.kgPerKm, 3) + ' kg CO₂e/km',
          路段长度: km(l.lengthM),
          关联货车: l.vehicleCount + ' 辆 · ' + l.vehicles.join('、'),
          载货里程: km(l.loadedM),
          空驶里程: km(l.emptyM),
          其中绕行: km(l.detourM),
          活动时段: clock(l.startS) + ' – ' + clock(l.endS),
          '道路段 ID': l.roadId,
          'OSM way ID': '未映射',
          路网版本: l.networkVersion,
          来源与质量: '模拟数据 · ' + quality[l.quality],
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h4>排放来源 · {l.passes} 次通行</h4>
      {l.items.map((a) => (
        <div className={css.log} key={a.id}>
          <b>
            {a.vehicleId} · {kind[a.state]} {a.orderId ?? ''} {a.isDetour ? ' · 含绕行' : ''}
          </b>
          <span>
            {clock(a.enterS)} – {clock(a.leaveS)} · {km(a.meters)}
          </span>
          <span>
            {fixed(a.usage, 3)} {a.unit} · {a.factorId} · {fixed(a.kgCO2e)} kg CO₂e
          </span>
          <small>活动 {a.id}</small>
        </div>
      ))}
    </article>
  )
}
function Legend({ s }: { s: Slice }) {
  const { colors, stops } = s.scale
  if (!stops.length) return null
  return (
    <div className={css.legend} aria-label="碳流强度图例">
      <strong>排放强度 · kg CO₂e/km</strong>
      <div>
        {stops.map((v, i) => (
          <span key={v}>
            <i style={{ background: colors[i] }} />
            {stops.length === 1 ? '均为 ' : '≥ '}
            {fixed(v, 2)}
          </span>
        ))}
      </div>
      <small>{stops.length === 1 ? '当前同一强度' : '按当前路段最小至最大值等距分级'} · 虚线为示意</small>
    </div>
  )
}
export default function CityFlow({
  close,
  seed,
  choose,
}: {
  close: () => void
  seed: Scenario
  choose: (s: Scenario) => void
}) {
  const [snapshot] = useState(() => assemble(demoPackets()))
  const map = useJourney((s) => s.map)
  const scenario = seed
  const [window, setWindow] = useState<WindowName>('全天')
  const [start, setStart] = useState('08:30'),
    [end, setEnd] = useState('08:40')
  const [road, pick] = useState('')
  const [expanded, expand] = useState(false)
  const range: Period = window === '自定义' ? [parseTime(start), parseTime(end)] : periods[window]
  const [lo, hi] = range
  const s = useMemo(() => sliceFlow(snapshot, scenario, [lo, hi]), [snapshot, scenario, lo, hi])
  const selected = keepRoad(s.lines, road)
  useSurface(map, s, road, pick)
  const drawer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (drawer.current) drawer.current.scrollTop = 0
  }, [selected, scenario, window])
  const back = () => {
    pick('')
    expand(false)
  }
  const waits = s.activities.filter((a) => a.state === 'wait')
  return (
    <section aria-label="城市货运碳流" className={css.panel} data-testid="city-flow">
      <div className={css.toolbar}>
        <div className={css.head}>
          <Route size={20} />
          <h2>货运碳流</h2>
          <span>模拟示意道路</span>
          <button title="定位本批走廊" aria-label="定位本批走廊" onClick={() => map && frame(map)}>
            <Maximize2 size={16} />
          </button>
          <button title="关闭碳流" aria-label="关闭碳流" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className={css.controls}>
          <FieldMenu
            aria-label="碳流运输方案"
            value={scenario}
            onChange={(e) => choose(e.target.value as Scenario)}
          >
            {scenarios.map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
          </FieldMenu>
          <FieldMenu
            aria-label="碳流时段"
            value={window}
            onChange={(e) => setWindow(e.target.value as WindowName)}
          >
            {[...Object.keys(periods), '自定义'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </FieldMenu>
          {window === '自定义' && (
            <div className={css.times}>
              <input
                type="time"
                aria-label="碳流开始"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
              –
              <input type="time" aria-label="碳流结束" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          )}
        </div>
        <small>
          {corridors.date} · {lo < hi ? clock(lo) + '–' + (hi === 86400 ? '24:00' : clock(hi)) : '时间待调整'}{' '}
          · 按活动开始时间归组
        </small>
      </div>
      <Legend s={s} />
      <div className={css.rail} data-open={expanded} ref={drawer}>
        {selected && (
          <button className={css.mobile} onClick={() => expand(!expanded)}>
            {expanded ? '收起明细' : '展开道路明细'}
          </button>
        )}
        {selected ? (
          <Detail line={selected} back={back} total={s.total} />
        ) : (
          <>
            <button className={css.mobile} onClick={() => expand(!expanded)}>
              {expanded ? '收起明细' : '展开道路明细'}
            </button>
            <div className={css.summary} aria-live="polite">
              <span>本时段车队排放 · kg CO₂e</span>
              <b data-testid="flow-total">{s.total === null ? '—' : fixed(s.total)}</b>
              {s.total !== null && (
                <small>
                  {s.vehicles.length} 辆货车　{s.lines.length} 条道路　{s.activities.length} 项活动
                </small>
              )}
            </div>
            {s.notice && <p role="status">{s.notice}</p>}
            {road && !selected && <p>当前方案或时段未覆盖 {road}，已隐藏原明细。</p>}
            {s.total !== null && (
              <>
                <div className={css.split}>
                  <span>
                    道路行驶 <b>{s.drive === null ? '—' : fixed(s.drive)}</b>
                  </span>
                  <span>
                    站点等待 <b>{fixed(s.wait)}</b>
                  </span>
                </div>
                {waits.map((a) => (
                  <small key={a.id}>
                    {stops[a.start]} · {a.vehicleId} 等待 {a.durationS} 秒，未计入道路
                  </small>
                ))}
                <h4>
                  点击道路查看活动 <small>kg CO₂e/km</small>
                </h4>
                {s.lines.map((l) => (
                  <button key={l.id} className={css.row} onClick={() => pick(l.roadId)} data-road={l.roadId}>
                    <i style={{ background: l.color }} />
                    <span>
                      {title(l)}
                      <small>
                        {l.roadId} · {l.vehicles.join('、')} · {clock(l.startS)}
                      </small>
                    </span>
                    <b>{fixed(l.kgPerKm, 2)}</b>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </>
            )}
            <p>
              示意线连接模拟站点，未映射实际道路。背景车流与下方回放时钟独立，不参与本批统计。无记录路段不着色。
            </p>
            {s.total !== null && (
              <Link to="/assessment?view=low-carbon" state={{ dispatchDemo: scenario }}>
                查看全批排放与减排来源 <ArrowUpRight size={16} />
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  )
}
