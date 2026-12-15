import {
  useMemo,
  useState,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { X, Info, RotateCcw, Leaf, Minus } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../stores/app";
import { useFloatingLayout } from "../map/floatingLayout";
import {
  demoEmissionParameters,
} from "./DemoEmissionProvider";
import { pairedValues, formatMass, summaryMatches } from "./summary";
import "./carbon-overlay.css";
import { simulationEmissionSummary } from '../simulation/emissionSummary';
import { useReplayPair, ensurePrebuiltDailyPair } from '../simulation/prebuiltReplay';
import {queryNotice,readableError} from "../components/terminology";
export function CarbonBenefitOverlay() {
  const visible = useApp((s) => s.style.carbonVisible);
  const odMode=useApp(s=>s.active?.sourceType==='od_route_synthetic_validation');
  if(odMode)return visible ? <aside className="panel od-carbon-notice" role="note" style={{position:'absolute',right:330,bottom:150,padding:12,maxWidth:250,fontSize:12}}>数据不足，无法比较。模拟起终点缺少已核验的车辆属性和排放因子。请到节能减排页查看有核算依据的任务。<br/><Link to="/scenarios?view=energy">节能减排评估</Link></aside> : null;
  return visible ? <VisibleCarbonCard /> : null;
}
function VisibleCarbonCard() {
  const { snapshot, manifest, status, regions, style, setStyle, active } = useApp();
  const replayPair=useReplayPair(active), dailyPair=replayPair.pair;
  const needsPair=!!active?.odSchedule?.daily && !dailyPair;
  const [details, setDetails] = useState(false);
  const [folded, setFolded] = useState(true);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const { ref, layout } = useFloatingLayout(
    250,
    details ? 340 : 174,
    draft || style.carbonCardPosition,
    "card",
  );
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const begin = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const box = ref.current?.closest(".workspace")?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left: layout.x,
      top: layout.y,
      width: box.width,
      height: box.height,
    };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setDraft({
      x: Math.max(0, Math.min(1, (d.left + e.clientX - d.x) / d.width)),
      y: Math.max(0, Math.min(1, (d.top + e.clientY - d.y) / d.height)),
    });
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    setStyle({
      carbonCardPosition: { x: layout.x / d.width, y: layout.y / d.height },
    });
    drag.current = null;
    setDraft(null);
  };
  const result = useMemo(
    () => (snapshot && !needsPair && snapshot.dataset_id===manifest.dataset_id &&
      snapshot.data_version===manifest.data_version && snapshot.time_origin_ms===manifest.time_origin_ms &&
      (!dailyPair || (manifest.source_kind==="synthetic" && dailyPair.policy.daily?.originMs===manifest.time_origin_ms &&
        dailyPair.baseline.daily?.originMs===manifest.time_origin_ms))
      ? simulationEmissionSummary(snapshot, manifest, dailyPair) : null),
    [snapshot, manifest, dailyPair, needsPair],
  );
  const current =
    result &&
    snapshot &&
    summaryMatches(result, snapshot) &&
    (status === "ready" || status === "empty" || status === "partial")
      ? result
      : null;
  const pair = pairedValues(
    current?.baseline_value ?? null,
    current?.scenario_value ?? null,
  );
  const pendingState = status==="error" || snapshot?.activity_index_status==="failed" || replayPair.status==="failed" ? "读取失败" : status==="loading" || snapshot?.activity_index_status==="loading" || replayPair.status==="loading" ? "正在读取" : needsPair ? "当前未计算" : snapshot?.selection_state==="no_coverage" || current?.status==="empty" || (current?.status==="partial" && pair.difference===null) ? "数据不足" : "无法比较";
  const mass = formatMass(pair.difference);
  const coverage = current?.coverage;
  const source =
    manifest.source_kind === "synthetic" ? "演示估算" : "暂无核算结果";
  const regionName = current?.regions.length
    ? current.regions
        .map(
          (code) =>
            regions.find((r) => r.properties.code === code)?.properties.name ||
            code,
        )
        .join("、")
    : "当前数据覆盖范围";
  const date = (ms: number) =>
    new Date(ms).toLocaleString("zh-CN", {
      timeZone: manifest.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  return (
    <div className="carbon-overlay" data-folded={folded}>
      <button type="button" className="carbon-snap" aria-label="展开运输碳排放比较" onClick={() => setFolded(false)}>
        <Leaf size={15}/> 碳排比较
      </button>
      <section
        ref={ref}
        className={`carbon-card ${layout.compact ? "is-compact" : ""} ${details ? "show-details" : ""}`}
        aria-label="碳减排效益"
        style={
          {
            left: layout.x,
            top: layout.y,
            width: layout.width,
            height: layout.height,
            visibility: layout.available ? "visible" : "hidden",
            "--carbon-alpha": style.carbonOpacity,
          } as CSSProperties
        }
        data-query-id={current?.query_id || "pending"}
        data-result-kg={pair.difference ?? "unavailable"}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <header
          title="拖动标题移动卡片"
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <h3>运输碳排放比较</h3>
          <span className="carbon-source">{source}</span>
          <button className="wf-fold-carbon" aria-label="收起运输碳排放比较" onClick={() => setFolded(true)}><Minus size={14}/></button>
          <button
            title="隐藏碳减排卡片"
            aria-label="隐藏碳减排卡片"
            onClick={() => setStyle({ carbonVisible: false })}
          >
            <X size={15} />
          </button>
        </header>
        {!details ? (
          <>
            <div className="carbon-mode">{pair.difference === null ? "当前回放 · "+pendingState : `相对${dailyPair ? '无政策基准' : '同里程燃油基准'} · 排放${pair.difference < 0 ? '增加' : pair.difference > 0 ? '减少' : '无变化'}`}</div>
            <div
              className={`carbon-main ${pair.difference !== null && pair.difference < 0 ? "increased" : ""}`}
            >
              {needsPair ? <button disabled={replayPair.status==='loading'} onClick={()=>active && void ensurePrebuiltDailyPair(active).catch(()=>{})}>{replayPair.status==='loading'?'正在加载基准…':replayPair.status==='failed'?'重新加载基准':'加载基准并估算'}</button> : <strong data-testid="carbon-value">{pair.difference === null ? pendingState : mass.text}</strong>}
              {pair.difference !== null && <span>{mass.unit} CO₂</span>}
              <small>
                {pair.percent === null
                  ? "比例 —"
                  : pair.percent===0 ? '变化 0%' : `${pair.percent < 0 ? "增加" : "减少"} ${Math.abs(pair.percent).toFixed(1)}%`}
              </small>
            </div>
            <p className="carbon-scope" title={regionName}>
              <span>
                {status === "loading" ? "正在更新当前查询…" : regionName}
              </span>
              {current
                ? `${date(current.time_range.start_ms)}–${current.time_range.end_ms === manifest.time_origin_ms + 86400000 && manifest.coverage.end === 86400 ? '24:00' : date(current.time_range.end_ms).slice(-5)}`
                : readableError(replayPair.error || "","缺少基准车流记录，暂不能比较排放。请重新加载配对数据。") || queryNotice(status,snapshot?.selection_state) || (needsPair ? "需加载同日期、同需求的基准活动" : "未找到对应核算记录，请调整日期或范围")}
            </p>
            {(current?.reason ||
              (pair.reason && current?.baseline_value === 0)) && (
              <span
                className="carbon-reason"
                title={current?.reason || pair.reason || ""}
              >
                {current?.reason || pair.reason}
              </span>
            )}
          </>
        ) : (
          <div className="carbon-method">
            <div className="carbon-comparison">
              <span>
                假设基准{" "}
                <b>
                  {formatMass(current?.baseline_value ?? null, mass.unit).text}{" "}
                  {mass.unit}
                </b>
              </span>
              <span>
                当前方案{" "}
                <b>
                  {formatMass(current?.scenario_value ?? null, mass.unit).text}{" "}
                  {mass.unit}
                </b>
              </span>
            </div>
            <b>所选时段的排放减少量 · 基准减当前方案</b>
            <p>{needsPair ? '当前交通已可回放；基准活动尚未按需加载，因此没有配对减排结果。' : dailyPair ? '同一批合成运输需求：无本次绿色限制基准与演示政策情景配对。差异来自路线、等待、不可行及裁剪。' : demoEmissionParameters.assumption}</p>
            <p>{current?.boundary}</p>
            <p>
              {dailyPair ? '按所选时段内的道路活动计算里程。' : '按轨迹片段标识去重，再按所选时段计算移动距离。'}播放进度和地图符号数不改变统计。
            </p>
            <p>
              {active?.odSchedule?.daily ? '轻/中/重燃油 0.32 / 0.68 / 1.05；假设纯电上游 0.12 / 0.26 / 0.48 kg CO₂/km。均为未校准演示参数。' : '轻/中/重型演示燃油系数：0.24 / 0.60 / 1.00 kg CO₂/km；假设纯电仅在尾气边界为0。'}
            </p>
            <p>两种方案完成量可能不同，排放总量下降不一定代表效率提高。</p><p>
              可算公里覆盖：
              {coverage && coverage.total_km > 0
                ? `${((coverage.included_km / coverage.total_km) * 100).toFixed(1)}%`
                : "—"}
              {dailyPair ? `（${coverage?.included_km.toFixed(1) ?? '—'} / ${coverage?.total_km.toFixed(1) ?? '—'} km）。` : `，排除 ${coverage?.excluded_segments ?? '—'} 个未知属性片段。`}
              {current?.warnings.filter((w) => w.includes("已覆盖")).join("；")}
            </p>
            <p>
              {current?.method_version} · {current?.factor_version}
            </p>
          </div>
        )}
        <footer className="carbon-foot">
          <Link to={active?.odSchedule?.daily ? "/compare" : "/assessment?view=environment"}>{active?.odSchedule?.daily ? "同日车流对比 →" : "查看核算口径 →"}</Link>
          <button
            title={
              details
                ? "返回成果"
                : layout.compact
                  ? "收起其他面板并查看口径"
                  : "查看详情与口径"
            }
            aria-label={details ? "关闭口径" : "查看详情与口径"}
            aria-expanded={details}
            onClick={() => {
              if (!details && layout.compact) useApp.setState({ drawer: null });
              setDetails(!details);
            }}
          >
            <Info size={12} />
            {details ? "返回" : "核算说明"}
          </button>
          {details && (
            <button
              title="恢复卡片位置"
              aria-label="恢复卡片位置"
              onClick={() => {
                setDraft(null);
                setStyle({ carbonCardPosition: null });
              }}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
