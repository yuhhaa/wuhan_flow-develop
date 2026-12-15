import {FieldMenu} from '../../components/FieldMenu'
import { useApp } from '../../stores/app'
import { boundsOf, coordinates } from '../geography'
import { studyZones } from './studyLayers'
import { directionOverlay } from './flowMotion'
import { volumeStops, weight } from './flowVisual'
import { Focus, MoveRight, Navigation2, RotateCcw, Waves, MousePointer2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Marker, type Map as GLMap } from 'maplibre-gl'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  Layers3,
  Maximize2,
  Route,
  X,
  ChartNoAxesCombined,
  Clock3,
  MapPinned,
} from 'lucide-react'
import { useJourney } from '../../platform/engine'
import { clock as playback } from '../../timeline/clock'
import { periods } from './ledger'
import { Detail, Scope, Summary, Comparisons, Warning, fmt, roadName, reportURL, kg } from './RoadAudit'
import { useCarbon, useReport, useNetwork, patch, selectRoad, type Report } from './useNetwork'
import {
  core,
  mapData,
  detailData,
  networkSurface,
  overlays,
  defaults,
  type Switches,
} from './networkSurface'
import { labels, scenarios, describe, unsupported, type Network, type Metric, clock } from './network'
import css from './network.module.css'

const duration = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 520)
const position = (map: GLMap) => ({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing() })
function camera(map: GLMap, n: Network, k = -1, analysis = false, smooth = true) {
  const w = map.getContainer().clientWidth,
    h = map.getContainer().clientHeight,
    compact = w <= 760
  const road = n.p.arc[k]
  const points = road ? [road.a, road.b] : n.p.arc.flatMap((x) => [x.a, x.b])
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  if (k === -2) {
    // Start on the core concentration. Full geographic extent is a separate camera action.
    const core = n.p.arc.filter((x) => x.a[1] >= 30.445 && x.a[1] < 30.705)
    if (core.length) {
      xs.splice(0, xs.length, ...core.map((x) => x.a[0]))
      ys.splice(0, ys.length, ...core.map((x) => x.a[1]))
    }
  }
  const bottom = compact ? Math.min(h * 0.59, analysis ? 390 : 236) : Math.min(135, h * 0.22)
  const pos = map.cameraForBounds(
    [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ],
    {
      padding: {
        top: compact ? (analysis ? 167 : 196) : 103,
        left: compact ? 24 : w > 1100 ? 195 : 55,
        right: compact ? 24 : analysis ? Math.min(434, w * 0.46) : w > 1100 ? 292 : 72,
        bottom,
      },
      bearing: 0,
      maxZoom: road ? 16.4 : 11,
    },
  )
  if (!pos) return
  const ms = smooth ? duration() : 0
  if (road) {
    const mid: [number, number] = [(road.a[0] + road.b[0]) / 2, (road.a[1] + road.b[1]) / 2]
    const dx = compact ? 0 : -Math.min(172, w * 0.19)
    const dy = compact ? -Math.min(106, h * 0.145) : -28
    map.easeTo({
      center: mid,
      zoom: Math.min(16.4, (pos.zoom ?? map.getZoom()) - (w <= 1100 ? 0.34 : 0)),
      offset: [dx, dy],
      duration: ms,
    })
  } else if (ms) map.easeTo({ ...pos, pitch: map.getPitch(), duration: ms })
  else map.jumpTo({ ...pos, pitch: map.getPitch() })
}
function useDrawing(
  r: Report,
  flags: Switches,
  motion: boolean,
  locked: boolean,
  zoneCodes: string[] | null,
) {
  const map = useJourney((s) => s.map)
  const {
    n,
    stats,
    scale,
    view: { metric },
    chosen,
    k,
  } = r
  const arrows = useRef<ReturnType<typeof directionOverlay> | null>(null)
  const lockedRef = useRef(locked)
  const bookmark = useRef<ReturnType<typeof position> | null>(null)
  useLayoutEffect(() => {
    lockedRef.current = locked
  }, [locked])
  function restore() {
    if (map && bookmark.current) map.easeTo({ ...bookmark.current, duration: duration() })
  }
  function focus(index: number) {
    if (!map) return
    if (useCarbon.getState().road === '' || !bookmark.current) bookmark.current = position(map)
    selectRoad(n.p.arc[index].id)
    if (!lockedRef.current) camera(map, n, index, true)
  }
  const layers = useRef<ReturnType<typeof networkSurface> | null>(null)
  const sparse = r.following && !flags.coverage
  const data = useMemo(() => mapData(n, stats, scale, metric, sparse), [n, stats, scale, metric, sparse])
  const regions = useApp((s) => s.referenceRegions)
  const zones = useMemo(() => studyZones(n, regions), [n, regions])
  const visibleZones = useMemo(
    () => zones.filter((f) => zoneCodes === null || zoneCodes.includes(f.properties!.code)),
    [zones, zoneCodes],
  )
  const extra = useMemo(() => detailData(n, stats, chosen, visibleZones), [n, stats, chosen, visibleZones])
  useLayoutEffect(() => {
    if (!map) return
    const previous = position(map)
    const surface = networkSurface(map, (id) => {
      const index = n.index.get(id)
      if (index === undefined) return
      if (useCarbon.getState().road === '' || !bookmark.current) bookmark.current = position(map)
      selectRoad(id)
      if (!lockedRef.current) camera(map, n, index, true)
    })
    const direction = directionOverlay(map, core)
    arrows.current = direction
    layers.current = surface
    const saved = n.index.get(useCarbon.getState().road)
    camera(map, n, -2, false, false)
    if (saved !== undefined) {
      bookmark.current = position(map)
      if (!lockedRef.current) camera(map, n, saved, true, false)
    }
    return () => {
      direction.destroy()
      arrows.current = null
      surface.destroy()
      layers.current = null
      if (map.style) map.jumpTo(previous)
    }
  }, [map, n])
  useLayoutEffect(() => {
    layers.current?.refresh(data, extra, k, flags, r.following)
  }, [map, data, extra, k, flags, r.following])
  useLayoutEffect(() => {
    arrows.current?.update({ n, stats, k }, flags.roads, motion)
  }, [n, stats, k, flags.roads, motion, map])
  useEffect(() => {
    if (!map || !chosen || !flags.route) return
    const el = document.createElement('span')
    el.className = css.vehicle
    const name = document.createElement('b')
    name.textContent = roadName(n.p.arc[k])
    el.append(name, chosen.vehicleId + ' · ' + clock(chosen.enterS) + ' 进入')
    el.style.borderLeftColor = scale.paint(metric === 'total' ? stats.kg[k] : stats.kg[k] / n.distances[k])
    el.dataset.flowVehicle = 'true'
    const marker = new Marker({ element: el, anchor: 'bottom', offset: [0, -11] })
      .setLngLat(n.p.arc[k].a)
      .addTo(map)
    // Keep the pointer at the entry node while the label clears the drawer and screen edges.
    const align = () => {
      const width = map.getContainer().clientWidth
      const panel = width <= 760 ? 0 : Math.min(380, width * 0.42) + 14
      const { x, y } = map.project(n.p.arc[k].a)
      const half = el.offsetWidth / 2
      const center = Math.max(half + 9, Math.min(x, width - panel - half - 9))
      const shift = Math.max(8 - half, Math.min(half - 8, center - x))
      el.style.setProperty('--wf-tag-shift', shift + 'px')
      el.dataset.below = String(y < el.offsetHeight + (width <= 760 ? 134 : 98))
    }
    align()
    map.on('moveend', align)
    map.on('resize', align)
    return () => {
      map.off('moveend', align)
      map.off('resize', align)
      marker.remove()
    }
  }, [map, chosen, flags.route, n, k, scale, stats, metric])
  return { map, restore, focus, zones, visibleZones }
}

function Filters({ r }: { r: Report }) {
  const { view: v } = r
  const hour = () => {
    const h = Math.min(23, Math.floor(playback.time / 3600))
    patch({
      period: '自定义',
      start: String(h).padStart(2, '0') + ':00',
      end: String((h + 1) % 24).padStart(2, '0') + ':00',
      activity: '',
    })
  }
  return (
    <div className={css.filters}>
      <label>
        情景
        <FieldMenu
          aria-label="碳流运输方案"
          value={v.scenario}
          onChange={(e) => patch({ scenario: e.target.value as typeof v.scenario, activity: '' })}
        >
          {scenarios.map((x) => (
            <option key={x} value={x}>
              {labels[x]}
            </option>
          ))}
        </FieldMenu>
      </label>
      <label>
        时段
        <FieldMenu
          aria-label="碳流时间范围"
          value={v.period}
          onChange={(e) => patch({ period: e.target.value as typeof v.period, activity: '' })}
        >
          <option value="跟随回放">近 5 分钟 · 随回放</option>
          {[...Object.keys(periods), '自定义'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </FieldMenu>
      </label>
      <label>
        维度
        <FieldMenu
          aria-label="排放显示维度"
          value={v.metric}
          onChange={(e) => patch({ metric: e.target.value as Metric })}
        >
          <option value="intensity">排放强度</option>
          <option value="total">道路总排放</option>
          {['载重影响', '低速损失', '怠速等待'].map((x) => (
            <option disabled key={x}>
              {x} · 待接入
            </option>
          ))}
        </FieldMenu>
      </label>
      {v.period === '自定义' && (
        <div className={css.times}>
          <input
            aria-label="碳流开始"
            type="time"
            value={v.start}
            onChange={(e) => patch({ start: e.target.value, activity: '' })}
          />
          –
          <input
            aria-label="碳流结束"
            type="time"
            value={v.end}
            onChange={(e) => patch({ end: e.target.value, activity: '' })}
          />
          <button type="button" onClick={hour} title="取下方回放所在小时">
            <Clock3 size={13} />
            回放小时
          </button>
        </div>
      )}
    </div>
  )
}
type PointsControl = {
  points?: boolean
  setPoints?: (visible: boolean) => void
  hasMovingPoints?: boolean
}
function MapView({
  n,
  close,
  demo,
  points = false,
  hasMovingPoints,
  setPoints,
}: { n: Network; close: () => void; demo: () => void } & PointsControl) {
  const r = useReport(n)
  const { k, view: v, stats: s, scale } = r
  const [switches, toggle] = useState(defaults)
  const flags = useMemo(() => ({ ...switches, track: points }), [switches, points])
  const [open, setOpen] = useState(() => window.innerWidth > 1060)
  const [more, setMore] = useState(false)
  const [expanded, expand] = useState(false)
  const [locked, lock] = useState(false)
  const [motion, animate] = useState(true)
  const [keyOpen, setKey] = useState(() => innerWidth > 760)
  const [zoneCodes, chooseZones] = useState<string[] | null>(null)
  const { map, restore, focus, zones, visibleZones } = useDrawing(r, flags, motion, locked, zoneCodes)
  const selected = visibleZones.map((f) => f.properties!.code as string)
  const canPeak = playback.start <= 30600 && playback.end > 30600
  const show = k >= 0
  const drawer = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (drawer.current) drawer.current.scrollTop = 0
    if (k < 0) expand(false)
    if (k >= 0 && innerWidth < 1060) setOpen(false)
  }, [k, v.scenario, v.period])
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (show) selectRoad('')
        else if (more) setMore(false)
        else setOpen(false)
      }
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [show, more])
  const roads = useMemo(
    () =>
      n.p.arc
        .map((x, i) => i)
        .filter((i) => s.counts[i])
        .sort((a, b) => s.kg[b] - s.kg[a])
        .slice(0, 6),
    [n, s],
  )
  function locateZones(code?: string) {
    if (!map || locked) return
    const bounds = boundsOf(
      (code ? zones.filter((f) => f.properties?.code === code) : visibleZones).flatMap((f) =>
        coordinates(f.geometry),
      ),
    )
    if (!bounds) return
    const [w, s, e, n] = bounds
    const compact = map.getContainer().clientWidth <= 760
    const pos = map.cameraForBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: compact ? 42 : { top: 110, bottom: 130, left: 204, right: show ? 410 : 270 }, maxZoom: 15 },
    )
    if (pos) map.easeTo({ ...pos, duration: duration() })
  }
  function setFlag(key: keyof Switches) {
    if (key === 'track') {
      setPoints?.(!points)
      return
    }
    toggle({ ...switches, [key]: !flags[key] })
    if (key === 'roads' && flags.roads) selectRoad('')
  }
  return (
    <section className={css.stage} aria-label="城市货运碳流" data-testid="city-flow" data-open={show || more}>
      <header className={css.bar}>
        <div className={css.brand}>
          <Route size={23} />
          <div>
            <h2>城市货运碳流</h2>
            <small>URBAN FREIGHT CARBON FLOW</small>
          </div>
        </div>
        <div className={css.date}>
          <b>{r.following ? '每过 1 个回放分钟更新' : '固定时段累计 · 不随播放改变'}</b>
          <small>{n.p.metadata.input.date} · 模拟估算</small>
        </div>
        <Filters r={r} />
        <div className={css.tools}>
          <button title="聚焦中心城区" aria-label="聚焦中心城区" onClick={() => map && camera(map, n, -2)}>
            <MapPinned size={16} />
          </button>
          <button
            type="button"
            title="查看全城覆盖"
            aria-label="查看全城覆盖"
            onClick={() => map && camera(map, n)}
          >
            <Maximize2 size={16} />
          </button>
          <button type="button" aria-label="关闭碳流" onClick={close}>
            <X size={18} />
          </button>
        </div>
      </header>
      <div className={css.switches} data-expanded={open}>
        <button
          className={css.disclose}
          type="button"
          onClick={() => setOpen(!open)}
          aria-label="碳流图层"
          aria-expanded={open}
        >
          <Layers3 size={17} />
          图层
          <ChevronDown size={14} />
        </button>
        {open && (
          <>
            {(Object.keys(overlays) as (keyof Switches)[]).map((key) => (
              <button
                className={css.check}
                type="button"
                key={key}
                role="switch"
                aria-checked={flags[key]}
                onClick={() => setFlag(key)}
              >
                {overlays[key]}
                <i />
              </button>
            ))}
            {flags.track && (
              <div className={css.studyHint} role="status">
                {r.replayPlan ? (
                  <>
                    <strong>
                      <i className={css.dot} />
                      {hasMovingPoints ? '白点 · 当前行驶车辆' : '当前视野暂无行驶车辆'}
                    </strong>
                    {r.sameBatch && r.replayPlan === v.scenario
                      ? '白点跟随回放，碳流只统计基准和政策两种方案都能完成的往返行程。'
                      : '车点来自' + labels[r.replayPlan] + '回放，与当前碳流情景或批次不同。'}
                    {!r.following && (
                      <button
                        className={css.goTrack}
                        onClick={() => patch({ period: '跟随回放', activity: '', manualScenario: false })}
                      >
                        碳流跟随回放 · 近 5 分钟
                      </button>
                    )}
                    {canPeak && (
                      <button
                        className={css.goTrack}
                        onClick={() => {
                          playback.seek(30600)
                          playback.play()
                        }}
                      >
                        从早高峰 08:30 播放
                      </button>
                    )}
                  </>
                ) : (
                  '当前数据源不含全天模拟车流。请先在工作台切回城市模拟。'
                )}
              </div>
            )}
            {flags.zone && (
              <div className={css.studyHint}>
                <details className={css.zoneList}>
                  <summary>
                    选择限行范围 · {selected.length}/{zones.length}
                  </summary>
                  <div className={css.zoneActions}>
                    <button onClick={() => chooseZones(null)}>全选</button>
                    <button
                      onClick={() =>
                        chooseZones(
                          zones.filter((f) => f.properties!.group === '区域').map((f) => f.properties!.code),
                        )
                      }
                    >
                      仅区域
                    </button>
                    <button onClick={() => chooseZones([])}>清空</button>
                  </div>
                  <div className={css.zoneRows}>
                    {zones.map((f) => {
                      const { code, name, group } = f.properties!
                      const checked = selected.includes(code)
                      return (
                        <div key={code} className={css.zoneRow}>
                          <label title={name}>
                            <input
                              type="checkbox"
                              aria-label={code + ' ' + name}
                              checked={checked}
                              onChange={() =>
                                chooseZones(
                                  checked ? selected.filter((x) => x !== code) : [...selected, code],
                                )
                              }
                            />
                            <span>
                              {name}
                              {group === '位置' ? '（仅位置）' : ''}
                            </span>
                          </label>
                          <button
                            disabled={locked || !checked}
                            title={'定位' + name}
                            aria-label={'定位' + code}
                            onClick={() => locateZones(code)}
                          >
                            <MapPinned size={13} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </details>
                <button
                  className={css.goTrack}
                  disabled={!selected.length || locked}
                  onClick={() => locateZones()}
                >
                  {locked ? '已保持视角' : '定位已选范围'}
                </button>
                {selected.length
                  ? '灰色虚线为参考边界或道路。仅 LT-01 用于模拟核算。'
                  : '未勾选范围，地图已隐藏限行标记。'}
              </div>
            )}
            <div className={css.divider} />
            <button
              type="button"
              className={css.check}
              role="switch"
              aria-checked={motion}
              onClick={() => animate(!motion)}
            >
              <Waves size={14} />
              流向动画
              <i />
            </button>
            <button
              type="button"
              className={css.check}
              role="switch"
              aria-checked={locked}
              onClick={() => lock(!locked)}
            >
              <Focus size={14} />
              保持当前视角
              <i />
            </button>
            <p>
              {flags.nodes ? '紫点为本时段至少两次发车的节点。' : ''}
              选段后可追踪单车行程。灰线为映射范围。
            </p>
            <button className={css.alt} onClick={demo}>
              返程示意图层 ↗
            </button>
          </>
        )}
      </div>
      <aside className={css.key} aria-label="道路着色图例">
        <button className={css.keyToggle} aria-expanded={keyOpen} onClick={() => setKey(!keyOpen)}>
          <b>{v.metric === 'total' ? '道路总排放 · kg CO₂e' : '排放强度 · kg CO₂e/km'}</b>
          <ChevronDown size={14} />
        </button>
        {flags.roads && scale.stops.length ? (
          <>
            <div
              className={css.ramp}
              style={{
                background:
                  scale.inks.length > 1
                    ? 'linear-gradient(90deg,' + scale.inks.join(',') + ')'
                    : scale.inks[0],
              }}
            />
            {keyOpen && (
              <>
                <div className={css.ticks}>
                  {scale.stops.map((x, i) => (
                    <span key={i}>
                      {i === scale.stops.length - 1 ? '≥' : ''}
                      {x < 0.01 ? Number(x.toPrecision(2)) : fmt(x)}
                    </span>
                  ))}
                </div>
                <div className={css.widths}>
                  通过次数
                  {volumeStops.map((x) => (
                    <span key={x}>
                      <i style={{ height: weight(x) * 1.9 }} />
                      {x}
                    </span>
                  ))}
                </div>
                <small>线越粗，通过次数越多。颜色按本时段三个情景的排放相对高低划分。</small>
                <small>
                  <MoveRight size={13} /> 箭头仅示流向，与回放车速无关
                </small>
              </>
            )}
          </>
        ) : (
          <p>{flags.roads ? '当前时段无有效路段' : '道路碳流已隐藏'}</p>
        )}
      </aside>
      {!show && !more ? (
        <aside className={css.brief}>
          <Summary r={r} />
          <div className={css.quick} aria-label="快速切换情景">
            {scenarios.map((plan) => {
              const item = r.all[plan]
              const delta =
                item.total === null || r.all.BASE.total === null ? null : item.total - r.all.BASE.total
              return (
                <button
                  key={plan}
                  aria-pressed={plan === v.scenario}
                  onClick={() => patch({ scenario: plan, activity: '' })}
                >
                  <span>{labels[plan]}</span>
                  <b>
                    {delta === null ? '—' : plan === 'BASE' ? '对照' : (delta > 0 ? '+' : '') + fmt(delta)}
                  </b>
                </button>
              )
            })}
            <small>相对基准的行驶差额 · kg CO₂e</small>
          </div>
          <button
            aria-label="情景与覆盖"
            onClick={() => {
              setMore(true)
              if (innerWidth < 1060) setOpen(false)
            }}
          >
            <ChartNoAxesCombined size={16} />
            情景与覆盖 <ArrowUpRight size={14} />
          </button>
          <Link to={reportURL}>
            低碳分析 <ArrowUpRight size={14} />
          </Link>
          <div className={css.scopeNote} data-testid="flow-period">
            <b>
              {r.following ? '近 5 分钟' : '时段累计'} · {r.range ? describe(r.range) : '时段无效'}
            </b>
            <small>
              {r.following
                ? '每个回放整分钟更新，高倍速跳过中间时刻。'
                : '按进入路段的时间累计，播放时保持不变。'}
            </small>
            <small>
              {v.metric === 'intensity'
                ? '强度 = 路段总排放 ÷ 路段长度。'
                : '每次通过的排放 = 路段长度 × 车型和能源对应的排放因子。'}
            </small>
            <small>
              全天 {n.p.metadata.totalDemand.toLocaleString('zh-CN')} 项模拟需求中，
              {n.p.orders.length.toLocaleString('zh-CN')} 项可用于对比。
            </small>
          </div>
        </aside>
      ) : (
        <aside className={css.drawer} ref={drawer} key={k} data-compact={show && !expanded}>
          {show ? (
            <>
              <button
                className={css.expand}
                onClick={() => {
                  expand(!expanded)
                  if (drawer.current) drawer.current.scrollTop = 0
                }}
              >
                {expanded ? '收起明细' : '展开明细'}
              </button>
              <div className={css.focusTools}>
                <button onClick={restore} aria-label="恢复选路前视角" title="回到选路前的位置">
                  <RotateCcw size={14} />
                  恢复视角
                </button>
                <button aria-pressed={locked} onClick={() => lock(!locked)}>
                  <MousePointer2 size={14} />
                  {locked ? '保持中' : '保持视角'}
                </button>
                <button
                  onClick={() => {
                    selectRoad('')
                    if (map) camera(map, n)
                  }}
                >
                  <Maximize2 size={14} />
                  全城
                </button>
              </div>
              <Detail
                r={r}
                locate={() => {
                  expand(false)
                  if (drawer.current) drawer.current.scrollTop = 0
                  if (map) camera(map, n, k, true)
                }}
              />
              <Summary r={r} />
            </>
          ) : (
            <>
              <div className={css.title}>
                <h3>情景与覆盖</h3>
                <button aria-label="收起情景对照" onClick={() => setMore(false)}>
                  <X size={18} />
                </button>
              </div>
              <Comparisons r={r} />
              <Warning report={r} />
              <Scope r={r} />
              {roads.length > 0 && (
                <>
                  <h4>行驶排放较高的路段</h4>
                  {roads.map((i) => (
                    <button
                      className={css.hot}
                      key={i}
                      onClick={() => {
                        toggle({ ...flags, roads: true })
                        focus(i)
                        setMore(false)
                      }}
                    >
                      {roadName(n.p.arc[i])}
                      <b>{kg(s.kg[i])} kg</b>
                    </button>
                  ))}
                </>
              )}
              <Link to={reportURL}>
                查看低碳分析 <ArrowUpRight size={15} />
              </Link>
            </>
          )}
        </aside>
      )}
    </section>
  )
}

function Study({ n }: { n: Network }) {
  const r = useReport(n)
  const { stats: s, all, view: v, comparable } = r
  return (
    <section className={css.study} data-testid="urban-study">
      <div className={css.studyHead}>
        <div>
          <small>URBAN FREIGHT CARBON FLOW　/　模拟活动 · OSM 路网</small>
          <h2>城市货运碳流</h2>
          <p>
            {n.p.metadata.input.date} · 北京时间 {r.range ? describe(r.range) : '时段无效'} ·{' '}
            {labels[v.scenario]} · 仅行驶 CO₂ 当量
          </p>
        </div>
        <Link to="/workspace" state={{ urban: true }}>
          <Navigation2 size={16} />
          返回地图查看碳流
        </Link>
      </div>
      <div className={css.columns}>
        <div>
          <Summary r={r} />
          <Comparisons r={r} />
          <p>
            {comparable
              ? '同批全日对照。与基准的行驶排放差额为 ' + fmt(s.total! - all.BASE.total!) + ' kg CO₂e。'
              : '当前时段仅比较进入路段的活动总量，不能推断整批减排收益。'}
          </p>
          <h3>行驶排放构成</h3>
          <p>
            本范围按车型、能源和路段里程估算。无载货与空驶状态、速度能耗模型及怠速用量，不能将去程、返程或停车分别当作载货、空驶或怠速。
          </p>
          <Scope r={r} />
          <h3>措施与联合情景</h3>
          <p>
            协同方案在政策行程上做同路合运假设。本时段合运{' '}
            {all.COOP.total === null ? '数据不足，无法统计合运' : fmt(all.COOP.merged, 0) + ' 对需求'}
            ，不代表已验证可承运。
          </p>
          <p>
            {comparable
              ? '模拟限行对照（政策减基准）为 ' +
                fmt(all.POLICY.total! - all.BASE.total!) +
                ' kg CO₂e。需求、车辆和能耗口径一致，包含改道及发车变化。'
              : '缺少完整全天对照。'}
          </p>
          <p>返程匹配、单独改道、错峰发车、新能源替换均缺单变量对照。{unsupported}。不合并为总贡献率。</p>
        </div>
        <div>
          {r.k >= 0 && (
            <Link className={css.studyLocate} to="/workspace" state={{ urban: true }}>
              <MapPinned size={15} />
              在碳流地图定位此段 <ArrowUpRight size={14} />
            </Link>
          )}
          {r.k >= 0 ? (
            <Detail r={r} />
          ) : (
            <>
              <h3>路段排放与活动</h3>
              <p>选择有向路段，追溯行程及估算依据。按本时段总排放列出前十段。</p>
              {n.p.arc
                .map((_, i) => i)
                .filter((i) => s.counts[i])
                .sort((a, b) => s.kg[b] - s.kg[a])
                .slice(0, 10)
                .map((i) => (
                  <button className={css.hot} key={i} onClick={() => selectRoad(n.p.arc[i].id)}>
                    <span className={css.rank}>
                      <i
                        style={{
                          background: r.scale.paint(
                            v.metric === 'total' ? s.kg[i] : s.kg[i] / n.distances[i],
                          ),
                        }}
                      />
                      {roadName(n.p.arc[i])}{' '}
                      <small>
                        {n.p.arc[i].id} · {fmt(s.counts[i], 0)} 次通过
                      </small>
                    </span>
                    <b>{kg(s.kg[i])} kg</b>
                  </button>
                ))}
            </>
          )}
        </div>
      </div>
      <Link to="/assessment?view=low-carbon">
        <ChevronLeft size={16} />
        切换到独立返程批次与归因
      </Link>
    </section>
  )
}
export default function Urban({
  analysis = false,
  hasMovingPoints,
  points,
  setPoints,
  close = () => {},
  demo = () => {},
}: PointsControl & {
  analysis?: boolean
  close?: () => void
  demo?: () => void
}) {
  const { network, error, retry } = useNetwork()
  if (!network)
    return (
      <div role="status" className={analysis ? css.study : 'wf-flow-stale'}>
        {error ? (
          <>
            {error}，已暂停绘制。请检查本地资源。<button onClick={retry}>重试</button>
          </>
        ) : (
          '正在核验武汉路网和合成活动…'
        )}
        {!analysis && (
          <button aria-label="关闭碳流" onClick={close}>
            关闭
          </button>
        )}
      </div>
    )
  return analysis ? (
    <Study n={network} />
  ) : (
    <MapView
      n={network}
      close={close}
      demo={demo}
      points={points}
      hasMovingPoints={hasMovingPoints}
      setPoints={setPoints}
    />
  )
}
