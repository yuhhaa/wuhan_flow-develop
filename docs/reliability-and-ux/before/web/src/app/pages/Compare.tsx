import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../../stores/app";
import {
  dailyMetrics,
  FACTOR_VERSION,
  METHOD_VERSION,
  type DailyPair,
} from "../../simulation/daily";
import { AnalysisControls } from "../../simulation/AnalysisControls";
import { ComparisonTable } from "../../simulation/Results";
import { Chart } from "../../analytics/Chart";
import { selectDailyScenario } from "../../simulation/store";
import type { QueryFilter } from "../../contracts";
import {
  useReplayPair,
  ensurePrebuiltDailyPair,
} from "../../simulation/prebuiltReplay";
import { compareTrips } from "../../simulation/tripComparison";
import {
  numberText,
  signedValue,
  readableError,
  queryNotice,
} from "../../components/terminology";
import { downloadJson } from "../../competition/download";
export function pairedDetour(pair: DailyPair, filter: QueryFilter) {
  return (
    compareTrips(pair.baseline.daily!.trips, pair.policy.daily!.trips, filter)
      .longerKm ?? 0
  );
}
export function Compare() {
  const { active, filter, snapshot, status } = useApp(),
    navigate = useNavigate();
  const replayPair = useReplayPair(active),
    pair = replayPair.pair;
  const [error, setError] = useState(""),
    [mapBusy, setMapBusy] = useState(false),
    [side, setSide] = useState<"baseline" | "policy">("policy");
  const result = useMemo(
    () =>
      pair
        ? {
            baseline: dailyMetrics(pair.baseline, filter),
            policy: dailyMetrics(pair.policy, filter),
          }
        : null,
    [pair, filter],
  );
  const option = useMemo(
    () => ({
      color: ["#6bc8dd", "#ffcc78"],
      tooltip: { trigger: "axis" },
      grid: { left: 55, right: 25, top: 20, bottom: 35 },
      xAxis: {
        type: "category",
        data: Array.from({ length: 24 }, (_, h) => h + ":00"),
        axisLabel: { color: "#93a8bd" },
      },
      yAxis: {
        type: "value",
        name: "次数",
        axisLabel: { color: "#93a8bd" },
        splitLine: { lineStyle: { color: "#253448" } },
      },
      series: [
        { name: "基准", type: "line", data: result?.baseline.hourly || [] },
        { name: "假设政策", type: "line", data: result?.policy.hourly || [] },
      ],
    }),
    [result],
  );
  const cohort = useMemo(
    () =>
      pair
        ? compareTrips(
            pair.baseline.daily!.trips,
            pair.policy.daily!.trips,
            filter,
          )
        : null,
    [pair, filter],
  );
  const unavailable = queryNotice(status, snapshot?.selection_state);
  const map = async () => {
    if (mapBusy) return;
    setError("");
    setMapBusy(true);
    try {
      await selectDailyScenario(side);
      navigate("/workspace?dataset=demo_wuhan_daily_v1");
    } catch (e) {
      setError(
        readableError((e as Error).message, "情景地图暂时无法打开，请重试。"),
      );
    } finally {
      setMapBusy(false);
    }
  };
  return (
    <main className="page compare-studio">
      <div className="page-heading">
        <div>
          <h1>对比分析</h1>
          <button onClick={() => navigate("/routing")}>
            货运路径规划 · S0 / S1 / S2
          </button>
          <p>
            基准保留路网约束，无本次绿色限制；政策对同一运输需求施加演示准入规则。
          </p>
        </div>
        <span className="release-badge amber">
          合成模拟数据，不代表真实交通观测
        </span>
      </div>
      <section className="content-card">
        <AnalysisControls />
        <div className="inline-actions">
          <label>
            地图查看情景{" "}
            <select
              aria-label="地图查看情景"
              value={side}
              onChange={(e) => setSide(e.target.value as typeof side)}
            >
              <option value="baseline">基准情景</option>
              <option value="policy">政策情景</option>
            </select>
          </label>
          <button
            onClick={() => void map()}
            disabled={!result || mapBusy || status === "loading"}
          >
            {mapBusy ? "正在加载情景地图…" : "查看变化道路与车流"}
          </button>
          <Link to="/scenarios">修改政策并运行</Link>
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
      {snapshot?.selection_reason && snapshot.selection_state !== "covered" && (
        <p role="status">{snapshot.selection_reason}</p>
      )}
      {active?.sourceType === "od_route_synthetic_validation" ? (
        <section className="content-card">
          <h2>候选起终点（OD）没有可比较的政策方案</h2>
          <p>
            本模式只有基准道路路径推演；车辆属性和历史政策未核验，不能比较政策效果。没有发布单车身份不等于区域无覆盖。
          </p>
          <Link to={`/workspace?dataset=${active.manifest.dataset_id}`}>
            返回道路路径推演
          </Link>
        </section>
      ) : status === "loading" ||
        status === "error" ||
        status === "blocked" ||
        snapshot?.stats.vehicles.value === null ? (
        <section className="content-card" role="status">
          <h2>{unavailable || "当前统计暂不可用"}</h2>
          <p>{snapshot?.selection_reason}</p>
        </section>
      ) : result && cohort ? (
        <>
          <section className="content-card" id="comparison-reading">
            <h2>实施假设政策后，哪些行程还能完成？</h2>
            <p>
              当前活动统计内，基准需求 {numberText(result.baseline.trips)} 趟，政策需求 {numberText(result.policy.trips)} 趟。基准方案可完成{" "}
              <b>{numberText(result.baseline.completed)}</b> 趟，政策方案可完成{" "}
              <b>{numberText(result.policy.completed)}</b>{" "}
              趟。完成率分别为 {result.baseline.trips ? (100*result.baseline.completed/result.baseline.trips).toFixed(1)+"%" : "—"} 和 {result.policy.trips ? (100*result.policy.completed/result.policy.trips).toFixed(1)+"%" : "—"}，未完成 {numberText(result.baseline.infeasible)} / {numberText(result.policy.infeasible)} 趟。以下变化均为政策减基准。
            </p>
            <p>
              {cohort.newlyFailed === null ? (
                "未完成的行程没有实际路线，无法按所选区域归属。"
              ) : (
                <>
                  按计划出发时段核对同一行程，
                  <b>{numberText(cohort.newlyFailed)}</b>{" "}
                  趟由可完成变为无法完成，{numberText(cohort.restored!)}{" "}
                  趟由无法完成变为可完成。
                </>
              )}
            </p>
            <h3>
              两个方案均能完成的同一批行程 · {numberText(cohort.common)} 趟
            </h3>
            <p>
              按政策方案的计划出发时刻选取，比较整趟行程，含起点等待。
              {filter.regions.length > 0 && "仅选政策路线经过所选区域的行程。"}
              {filter.operations.length < 5 &&
                "全程比较包含所有运行状态；运行状态筛选仅作用于下方活动合计。"}
            </p>
            <div className="table-scroll">
              <table className="result-table">
                <thead>
                  <tr>
                    <th>全程比较指标</th>
                    <th>政策 − 基准</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>净行驶里程变化</th>
                    <td>{signedValue(cohort.netKm)} km</td>
                  </tr>
                  <tr>
                    <th>含等待的总耗时变化</th>
                    <td>{signedValue(cohort.elapsedHours)} 车·小时</td>
                  </tr>
                  <tr>
                    <th>
                      运输碳排放估算变化{" "}
                      <small>
                        {numberText(cohort.withFactors)} /{" "}
                        {numberText(cohort.common)} 趟可核算{cohort.common > 0 && '（'+(100*cohort.withFactors/cohort.common).toFixed(1)+'%）'}{cohort.withFactors < cohort.common && '。其中 '+numberText(cohort.common-cohort.withFactors)+' 趟缺少车型或能源，结果可能有样本选择偏差。'}
                      </small>
                    </th>
                    <td>{signedValue(cohort.kg)} kg CO₂</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              只累计路线变长的行程，新增里程合计{" "}
              {cohort.longerKm === null ? "—" : numberText(cohort.longerKm)}{" "}
              km。上表的净变化同时计入变短的路线。
            </p>
            <h3>全部纳入统计的道路活动</h3>
            <p>
              道路行驶距离总体变化{" "}
              <strong>
                {signedValue(
                  result.policy.distanceKm - result.baseline.distanceKm,
                )}{" "}
                km
              </strong>
              。这个合计包含完成量变化，也按所选时段截取。请对照上方同批行程判断运输效率。
            </p>
            <details>
              <summary>查看两个方案的完整数据表</summary>
              <ComparisonTable {...result} />
              <p>
                里程和行驶时间按命中路段及时间窗计算。车辆在模拟起点等待发车的时长单列。缺少能源或车型的行驶里程排除在排放估算之外。
              </p>
              <button
                onClick={() =>
                  downloadJson("运输方案对比.json", {
                    filter,
                    comparison: "policy-minus-baseline",
                    baseline: result.baseline,
                    policy: result.policy,
                    paired: cohort,
                    method: METHOD_VERSION,
                    factors: FACTOR_VERSION,
                  })
                }
              >
                下载对比数据
              </button>
            </details>
          </section>
          <section className="content-card">
            <h2>每小时路段通过次数</h2>
            <Chart
              label="基准与政策每小时路段通过次数"
              option={option}
              height={230}
            />
          </section>
          <details className="content-card provenance">
            <summary>统计口径与技术来源</summary>
            <p>
              区域按道路片段与面相交或通道距离匹配；政策几何仅使用 LT-01
              参考面，未知属性不获得豁免。路段通过次数按有向道路片段的有效进入时刻计数；行驶距离、时间按查询裁剪，政策等待不含配送停留。小时图按模拟进入记录汇总，可通过上方时段与类别控件联动地图。
            </p>
            <p>
              能源与车型未知的活动不进入排放估算。CO₂
              为运营能源演示估算，含电力上游示意值，不等同
              CO₂e、浓度或健康收益。
            </p>
            <code>
              {active?.manifest.dataset_id} · {active?.manifest.data_version}
              <br />
              {snapshot?.query_id} · {status} · {active?.regionVersion}
              <br />
              {pair?.rules[0].policyVersion} · {METHOD_VERSION} ·{" "}
              {FACTOR_VERSION}
            </code>
            <p>当前结果来自合成模拟，不构成已证实的政策因果效果。</p>
          </details>
        </>
      ) : replayPair.supported ? (
        <section className="content-card">
          <h2>加载当前日期的配对活动</h2>
          <p>
            地图先加载当前政策回放；比较时再读取同一需求、路网与随机种子的基准活动。
          </p>
          <button
            disabled={replayPair.status === "loading"}
            onClick={() =>
              active && void ensurePrebuiltDailyPair(active).catch(() => {})
            }
          >
            {replayPair.status === "loading"
              ? "正在读取配对活动…"
              : replayPair.status === "failed"
                ? "重试配对加载"
                : "加载基准与政策对比"}
          </button>
          {replayPair.error && (
            <p role="alert">
              {readableError(
                replayPair.error,
                "基准或政策活动读取失败，请重试。",
              )}
            </p>
          )}
        </section>
      ) : (
        <section className="content-card">
          <h2>当前数据没有配对政策行程</h2>
          <p>
            导入轨迹保持原始记录，不自动补造返程和政策情景。请进入交通情景生成独立全天合成数据。
          </p>
          <Link to="/scenarios">前往环境与情景</Link>
        </section>
      )}
    </main>
  );
}
