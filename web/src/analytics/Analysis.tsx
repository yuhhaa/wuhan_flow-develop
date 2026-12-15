import {passageLabel,terms,queryNotice,operationNames} from "../components/terminology";
import { lazy, Suspense, useState, useMemo, type ComponentProps } from "react";
import { Activity, ArrowUpRight } from "lucide-react";
import { useApp } from "../stores/app";
const ReturnTaskPicker=lazy(()=>import('../dispatch/ReturnTaskPicker'))
const AnalysisChart=lazy(()=>import('./Chart').then(module=>({default:module.Chart})));
function Chart(props:ComponentProps<typeof AnalysisChart>){
  return <Suspense fallback={<div style={{height:props.height??150}} role="status">正在加载图表…</div>}><AnalysisChart {...props}/></Suspense>;
}
import { displayTime } from "../timeline/Timeline";
import { energyLabels } from "../components/ui";
import { ensurePrebuiltActivityIndex } from "../simulation/prebuiltReplay";
import { isOdRoutePreview } from "../providers/OdRoutePreviewProvider";
export function Analysis({ compact = false, returnTasks = false }: { compact?: boolean; returnTasks?: boolean }) {
  const [showTask, setTask] = useState(false)
  const [tab, setTab] = useState("概览");
  const snapshot = useApp((s) => s.snapshot),
    status = useApp((s) => s.status),
    regions = useApp((s) => s.regions),
    style = useApp((s) => s.style),
    active = useApp((s) => s.active);
  const od = isOdRoutePreview(active);
  const notice=queryNotice(status,snapshot?.selection_state);
  const stats = status === "loading" || status === "error" || status === "blocked" ? undefined : snapshot?.stats;
  const indexPending = snapshot?.activity_index_status === "loading" || snapshot?.activity_index_status === "failed";
  const distributionsAvailable = !!stats && !indexPending && stats.vehicles.status !== "unconfigured";
  const startBucket = (snapshot?.filter.start || 0) / 300,
    endBucket = (snapshot?.filter.end || 3600) / 300;
  const trend = useMemo(
    () => ({
      grid: { left: 26, right: 8, top: 20, bottom: 24 },
      tooltip: { trigger: "axis", renderMode: "richText" },
      xAxis: {
        type: "category",
        data: Array.from({ length: endBucket - startBucket }, (_, i) =>
          displayTime((i + startBucket) * 300).slice(0, 5),
        ),
        axisLabel: { color: "#9BAFC5", interval: "auto", fontSize: 10 },
        axisLine: { lineStyle: { color: "#2a3b50" } },
        axisTick: { show: false },
      },
      yAxis: {
        type: "value",
        splitNumber: 2,
        axisLabel: { color: "#869ab1", fontSize: 10 },
        splitLine: { lineStyle: { color: "#24344a" } },
      },
      series: [
        {
          type: "line",
          data: stats?.trend.slice(startBucket, endBucket) || [],
          smooth: 0.3,
          symbol: "none",
          lineStyle: { color: "#40DCEB", width: 2 },
          areaStyle: { color: "#40DCEB", opacity: 0.08 },
        },
      ],
    }),
    [stats, startBucket, endBucket],
  );
  const total = stats?.vehicles.value || 0;
  if (od) {
    const metrics = snapshot?.odCandidateMetrics;
    const number = (value: number | undefined) => status === "loading" || status === "blocked" || status === "error" || value === undefined ? "—" : value.toLocaleString();
    return <aside className={"analysis panel " + (compact ? "compact" : "")} aria-label="道路路径推演统计">
      <div className="panel-title"><h2><Activity size={16} />道路路径推演统计</h2></div>
      <div className="analysis-body">
        <div className="tabs">{["概览", "结构"].map((t) => <button key={t} className={t === tab ? "active" : ""} onClick={() => setTab(t)}>{t === "结构" ? "来源与口径" : t}</button>)}</div>
        <div className="selection-title">
          <span className="eyebrow">候选起终点（OD）· 合成样例</span>
          <h3>{regions.find((r) => r.properties.code === snapshot?.filter.regions[0])?.properties.name || "当前数据覆盖范围"}</h3>
          <p>{status === "loading" ? "查询更新中…" : snapshot?.selection_reason || "全路网显示与所选区域统计分开；路径不裁剪在选区内。"}</p>
        </div>
        {tab === "概览" ? <>
          <div className="metrics">
            <div><span>候选起终点总数</span><strong>{number(metrics?.inputCandidates)}</strong><small>条 · 安全样例全数据集</small></div>
            <div><span>通过质量门槛</span><strong>{number(metrics?.qualityPassed)}</strong><small>条 · 安全样例全数据集</small></div>
            <div><span>成功路径推演</span><strong>{number(metrics?.routedTrips)}</strong><small>条 · 非真实运输车次</small></div>
            <div><span>推演路段通过次数</span><strong data-testid="passages">{number(metrics?.roadPassages)}</strong><small>次 · 当前查询，非区域进入量</small></div>
            <div><span>已展示的道路分时组</span><strong>{number(metrics?.aggregateGroups)}</strong><small>组 · 当前查询，非屏幕瞬时粒子数</small></div>
            <div><span>未达发布条件的组</span><strong>{number(metrics?.suppressedGroups)}</strong><small>组 · 发布门槛，不当作零活动</small></div>
          </div>
          <p className="micro">前三项为安全样例数据集总数；道路事件与聚合单元随当前时段及选区变化。缩放与粒子大小不改变这些统计。</p>
          <div className="chart-title">推演道路通过趋势 <small>5分钟 / 道路事件</small></div>
          <Chart option={trend} label="推演道路通过事件趋势" />
        </> : <>
          <p>本界面使用合成测试OD验证有向道路路径及聚合播放，不是导入包800条真实候选的路径结果。</p>
          <p className="micro">geometry_source：routed_from_candidate_od；路线、速度与行程时间由路网参数推演。未获得中间GPS轨迹真实性证明。</p>
          <p className="micro">能源、车型及观测运行模式均未知；不从VIN或POI推断，不自动形成碳减排结果。</p>
          <p className="micro">同一查询：{snapshot?.query_id || "—"}<br/>路网版本：{snapshot?.road_network_version || "—"}<br/>数据版本：{snapshot?.data_version || "—"}</p>
          <p className="micro">真实候选结果须完成授权、最小群组与空间时间粒度审核后，才允许进入客户聚合数据源。</p>
        </>}
        <div className="analysis-footer"><span className="status-dot" />{notice || "当前查询 · 道路路径推演结果"}</div>
      </div>
    </aside>;
  }
  return (
    <aside className={"analysis panel " + (compact ? "compact" : "")}>
      <div className="panel-title">
        <h2>
          <Activity size={16} />
          所选区域统计
        </h2>
      </div>
      <div className="analysis-body">
        <div className="tabs">
          {["概览", "结构"].map((t) => (
            <button
              className={t === tab ? "active" : ""}
              key={t}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {returnTasks && active?.odSchedule?.daily && !active.localObservations && (
          <div style={{marginBlock: '10px'}}>
            <button type="button" aria-expanded={showTask} className="button" style={{width:'100%'}} onClick={()=>setTask(!showTask)}>
              {showTask ? '收起返程任务' : '选择返程货车 · 模拟'}
            </button>
            {showTask && <Suspense fallback={<p role="status">正在核对模拟任务…</p>}><ReturnTaskPicker/></Suspense>}
          </div>
        )}
        {snapshot?.region_activity && <p className="micro">
          区内行驶 {snapshot.region_activity.distanceKm.toFixed(1)} km · {(snapshot.region_activity.movingSeconds/3600).toFixed(1)} 车·小时（查询时段内的区内部分）。<br/>
          {snapshot.region_activity.fullTripDistanceKm===null ? '当前数据未提供完整行程。' : `命中行程全程 ${snapshot.region_activity.fullTripDistanceKm.toFixed(1)} km（含区外，不裁查询时段）。`}
        </p>}
        <div className="selection-title">
          <span className="eyebrow">
            {snapshot?.filter.regions[0] || "模拟交通"}
          </span>
          <h3>
            {regions.find(
              (r) => r.properties.code === snapshot?.filter.regions[0],
            )?.properties.name || "当前数据覆盖范围"}
          </h3>
          <p>
            {notice || "模拟车流 · 按当前区域和时段统计"}
          </p>
          <details><summary>这些数量怎样统计？</summary><p>车辆在查询范围内去重。一次单程经过多段道路，或再次经过同一段，会产生多次通过记录。地图按当前视野和缩放合并符号，一个点可代表多辆模拟车辆。</p>{snapshot && <details><summary>数据范围与技术说明</summary>{[...new Set([snapshot.selection_reason,...snapshot.warnings].filter(Boolean))].map(w=><p key={w}>{w}</p>)}</details>}</details>
          {snapshot?.activity_index_status === "failed" && <button onClick={() => {
            const active = useApp.getState().active;
            if (active) void ensurePrebuiltActivityIndex(active).catch(() => {});
          }}>重试统计索引</button>}
        </div>
        {tab === "概览" && (
          <>
            <div className="metrics">
              <div className="primary-metric">
                <span>
                  {terms.vehicles} <ArrowUpRight size={13} />
                </span>
                <strong data-testid="vehicles">
                  {status === "loading" || stats?.vehicles.value == null
                    ? "—"
                    : total.toLocaleString()}
                </strong>
                <small>辆 · 查询内去重</small>
              </div>
              <div>
                <span>{passageLabel(!!stats?.trips)}</span>
                <strong data-testid="passages">
                  {status === "loading"
                    ? "—"
                    : (stats?.passages.value?.toLocaleString() ?? "—")}
                </strong>
                <small>
                  {stats?.trips
                    ? "次 · 同车可多次计数"
                    : "次 · 按片段记录的事件时刻"}
                </small>
              </div>
              <div>
                <span>{stats?.trips ? terms.tripCount : "轨迹片段"}</span>
                <strong>
                  {status === "loading"
                    ? "—"
                    : ((
                        stats?.trips || stats?.segments
                      )?.value?.toLocaleString() ?? "—")}
                </strong>
                <small>
                  {stats?.trips
                    ? "趟 · 去返分计，与时段重叠即计入"
                    : "段 · 含跨窗片段"}
                </small>
              </div>
              <div>
                <span>
                  {stats?.trips ? terms.speed : "片段平均速度"}
                </span>
                <strong>
                  {status === "loading"
                    ? "—"
                    : (stats?.meanSpeed.value?.toFixed(1) ?? "—")}
                </strong>
                <small>km/h · {stats?.trips?"总里程 ÷ 总行驶时间":"各片段速度的算术平均"}</small>
              </div>
            </div>
            {distributionsAvailable && (
              <>
                <div className="chart-title">
                  {passageLabel(!!stats?.trips)} <small>次 / 5分钟</small>
                </div>
                <Chart option={trend} label={stats?.trips ? "每五分钟路段通过次数" : "每五分钟轨迹片段事件次数"} />
                <div className="chart-title">
                  能源构成 <small>去重车辆</small>
                </div>
                <div className="energy-bar">
                  {Object.entries(stats?.energy || {}).map(([k, v]) => (
                    <span
                      key={k}
                      style={{
                        width: `${total ? (v / total) * 100 : 0}%`,
                        background:
                          style.energyColors[k as keyof typeof energyLabels],
                      }}
                    />
                  ))}
                </div>
                <div className="energy-rows">
                  {Object.entries(stats?.energy || {}).map(([k, v]) => (
                    <div key={k}>
                      <span>
                        <i
                          style={{
                            background:
                              style.energyColors[
                                k as keyof typeof energyLabels
                              ],
                          }}
                        />
                        {energyLabels[k as keyof typeof energyLabels]}
                      </span>
                      <b>
                        {total ? ((v / total) * 100).toFixed(1) : "0"}
                        <small>%</small>
                      </b>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {tab === "结构" && distributionsAvailable && (
          <>
            <div className="chart-title">
              运行模式分布 <small>轨迹片段数</small>
            </div>
            {Object.entries(stats?.operation || {}).map(([k, v]) => (
              <div className="mode-row" key={k}>
                <div>
                  <span>{operationNames[k as keyof typeof operationNames]??k}</span>
                  <b>{v.toLocaleString()} 段</b>
                </div>
                <div className="bar-track">
                  <span
                    style={{
                      width: `${(v / (stats?.segments.value || 1)) * 100}%`,
                      background:
                        style.modeColors[k as keyof typeof style.modeColors],
                    }}
                  />
                </div>
              </div>
            ))}
            <p className="micro">
              分母为查询内交叠片段数，不是车辆数。运行模式先筛选片段，再统计与聚合。未分类的片段单列。
            </p>
          </>
        )}
        <div className="analysis-footer">
          <span className="status-dot" />{" "}
          {notice
            ? notice
            : indexPending ? "回放已可用 · 完整统计尚未就绪"
            : status === "loading"
              ? "正在计算"
              : "当前查询统计"}
        </div>
      </div>
    </aside>
  );
}
