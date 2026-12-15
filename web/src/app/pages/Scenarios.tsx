import {FieldMenu} from '../../components/FieldMenu'
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {CustomExperiment} from "../../competition/CustomExperiment";
import { EnergyAssessment } from "../../competition/EnergyAssessment";
import { useApp } from "../../stores/app";
import {
  useSimulation,
  runSimulation,
  cancelSimulation,
} from "../../simulation/store";
import { AnalysisControls } from "../../simulation/AnalysisControls";
import { ComparisonTable } from "../../simulation/Results";
import {
  dailyMetrics,
  FACTOR_VERSION,
  METHOD_VERSION,
} from "../../simulation/daily";
import { pairedValues } from "../../emissions/summary";
import { sameEnvironmentContext, type EnvironmentContext } from "../../emissions/environmentContext";
import { useReplayPair, ensurePrebuiltDailyPair } from '../../simulation/prebuiltReplay';
import {stateText,readableError,signedValue} from "../../components/terminology";
const Urban = lazy(() => import("../../map/carbonFlow/Urban"));
const DecisionPanel = lazy(() => import("../../lowCarbon/DecisionPanel"));

interface EnvironmentResult extends EnvironmentContext {
  baseline: number | null;
  policy: number | null;
  includedKm: number;
  totalKm: number;
  calculatedAt: string;
}
let savedEnvironment: {
  metric: string;
  factor: string;
  boundary: string;
  result: EnvironmentResult | null;
} = {
  metric: "CO2",
  factor: FACTOR_VERSION,
  boundary: "operational",
  result: null,
};
export function Scenarios() {
  const [params, setParams] = useSearchParams();
  const urban = params.get("scope") === "network";
  const fleet = params.get("view") === "low-carbon";
  const custom=params.get("view")==="custom";
  const assessment = !["custom","traffic","environment"].includes(params.get("view") ?? "");
  const sim = useSimulation(),
    { active, filter, snapshot, status } = useApp();
  const [metric, setMetric] = useState(savedEnvironment.metric),
    [factor, setFactor] = useState(savedEnvironment.factor),
    [boundary, setBoundary] = useState(savedEnvironment.boundary),
    [envResult, setEnvResult] = useState<EnvironmentResult | null>(
      savedEnvironment.result,
    ),
    [error, setError] = useState("");
  const replayPair=useReplayPair(active);
  const pair = replayPair.pair,
    busy = ["validating", "running"].includes(sim.status);
  const selected = sim.runs.find((r) => r.id === sim.selected);
  const current = useMemo(
    () =>
      pair && !assessment && !custom
        ? {
            baseline: dailyMetrics(pair.baseline, filter),
            policy: dailyMetrics(pair.policy, filter),
          }
        : null,
    [pair, filter, assessment, custom],
  );
  const tabView = params.get("view");
  const activeTab = tabView === "traffic" ? "交通情景" : tabView === "environment" ? "环境分析" : sim.tab;
  const environment = activeTab === "环境分析";
  const context: EnvironmentContext | null = active && pair && snapshot &&
    ["ready", "partial", "empty"].includes(status) ? {
      datasetId: active.manifest.dataset_id,
      datasetVersion: active.manifest.data_version,
      queryId: snapshot.query_id,
      policyVersion: pair.rules[0].policyVersion,
      regionVersion: active.regionVersion,
      filterKey: JSON.stringify(filter),
    } : null;
  const change = (key: "metric" | "factor" | "boundary", value: string) => {
    savedEnvironment = { ...savedEnvironment, [key]: value, result: null };
    setEnvResult(null);
    ({ metric: setMetric, factor: setFactor, boundary: setBoundary })[key](
      value,
    );
  };
  const calculate = () => {
    setError("");
    savedEnvironment = { metric, factor, boundary, result: null };
    setEnvResult(null);
    if(active?.sourceType==='od_route_synthetic_validation'){
      setError('推演路线缺少已核验的车型、能源和政策信息，无法计算政策减排。请切换到全天交通模拟。');
      return;
    }
    if (status === "loading") {
      setError("选区数据正在更新，暂不能核算。请等当前范围和时段加载完成后重试。");
      return;
    }
    if (!current || !pair || !snapshot) {
      setError(replayPair.supported ? "缺少同日期的基准活动，暂不能核算。请先加载当前日期的配对活动。" : "当前数据没有可比的基准与政策行程，请先运行全天合成情景");
      return;
    }
    if(snapshot.stats.vehicles.value===null){setError('所选范围缺少可用的车辆记录，无法核算排放。请调整区域或时段后重试。');return;}
    if (!context) {
      setError("本次查询未完成，无法使用上次结果核算。请检查选区与时段后重试。");
      return;
    }
    if (
      metric !== "CO2" ||
      factor !== FACTOR_VERSION ||
      boundary !== "operational"
    ) {
      setError(
        "所选指标或核算范围缺少排放因子等必要数据，无法估算。请切换到演示因子支持的二氧化碳核算。",
      );
      return;
    }
    const result: EnvironmentResult = {
      ...context,
      baseline: current.baseline.emissionsKg,
      policy: current.policy.emissionsKg,
      includedKm: current.policy.includedKm,
      totalKm: current.policy.distanceKm,
      calculatedAt: new Date().toISOString(),
    };
    savedEnvironment = { metric, factor, boundary, result };
    setEnvResult(result);
  };
  const validResult =
    envResult &&
    sameEnvironmentContext(envResult, context) &&
    metric === "CO2" &&
    factor === FACTOR_VERSION &&
    boundary === "operational"
      ? envResult
      : null;
  const values = pairedValues(
    validResult?.baseline ?? null,
    validResult?.policy ?? null,
  );
  return (
    <main className={"page scenario-studio " + (custom || assessment ? "report-view" : "")}>
      {!fleet && <div className="page-heading">
        <div>
          <h1>节能减排评估</h1>

          <p>
            {assessment ? "固定运输任务的政策影响与调度优化对照" : custom ? "按运输任务、发车安排和假设政策计算三种方案" : "本地合成交通模拟与演示排放估算。外部扩散与健康模型尚未接入。"}
          </p>
        </div>
        <div className="scenario-context"><Link className="lab-link" to="/routing">单次运输路径规划 →</Link><span className="release-badge amber">
          合成模拟数据，不代表真实交通观测
        </span></div>
      </div>}
      <div className="page-tabs">
        <button className={assessment && !fleet ? "active" : ""} onClick={() => setParams({view:"energy"})}>已有实验结果</button>
        <button className={fleet ? "active" : ""} aria-pressed={fleet} onClick={() => setParams({view:"low-carbon"})}>低碳运输分析</button>
        <button className={custom?"active":""} onClick={()=>setParams({view:"custom"})}>自定义批量评估</button>
        <details className="additional-assessment" open={!assessment && !custom || undefined}><summary>全天交通与排放核算</summary>
        {["环境分析", "交通情景"].map((tab) => (
          <button
            key={tab}
            className={!assessment && !custom && activeTab === tab ? "active" : ""}
            onClick={() => { setParams({view:tab==="交通情景"?"traffic":"environment"}); useSimulation.setState({ tab }); }}
          >
            {tab==="交通情景"?"全天交通模拟":"按选区核算排放"}
          </button>
        ))}
        </details>
        {fleet && <button type="button" aria-pressed={urban} onClick={() => setParams(urban ? {view:"low-carbon"} : {view:"low-carbon",scope:"network"})}>{urban ? "返程车队分析" : "城市货运碳流"}</button>}
        {fleet && <Link className="lab-link" to="/routing">单次运输路径规划 →</Link>}
      </div>
      {fleet ? <Suspense fallback={<p role="status">正在加载低碳分析…</p>}>{urban ? <Urban analysis /> : <DecisionPanel />}</Suspense> : custom ? <CustomExperiment key={params.get("request")??"batch"}/> : assessment ? <EnergyAssessment /> : <>
      <section className="content-card">
        <AnalysisControls />
        <details><summary>当前数据与统计时段</summary><p className="micro">
          当前数据集 {active?.manifest.dataset_id} ·{" "}
          {active?.manifest.data_version} · 查询 {snapshot?.query_id} / {stateText(status)}
          。时段采用上海时间，包含开始时刻，不含结束时刻。
        </p></details>
        {snapshot?.selection_reason && snapshot.selection_state !== "covered" && (
          <p className="micro">{readableError(snapshot.selection_reason, "选区无可用统计，请检查范围与时段。")}</p>
        )}
        {replayPair.supported && !pair && <div className="inline-actions"><p>{replayPair.status==='loading'?'正在读取当前日期的基准活动…':'当前政策交通可独立回放，比较与配对排放需按需加载基准活动。'}</p><button disabled={replayPair.status==='loading'} onClick={()=>active && void ensurePrebuiltDailyPair(active).catch(()=>{})}>{replayPair.status==='failed'?'重试加载配对':'加载当前日期配对活动'}</button>{replayPair.error && <p role="alert">{readableError(replayPair.error,"基准活动加载失败，暂不能对比排放。请检查连接后重试配对。")}</p>}</div>}
      </section>
      <div className="content-grid">
        <section className="content-card">
          <h2>{environment ? "核算参数" : "情景参数"}</h2>
          {environment ? (
            <>
              <label className="field-label">
                污染物
                <FieldMenu
                  aria-label="污染物"
                  value={metric}
                  onChange={(e) => change("metric", e.target.value)}
                >
                  <option value="CO2">CO₂ / kg</option>
                  <option value="NOx">NOx（缺因子）</option>
                  <option value="PM2.5">PM2.5（缺因子）</option>
                  <option value="CO2e">CO₂e（缺 GWP 与气体清单）</option>
                </FieldMenu>
              </label>
              <label className="field-label">
                因子版本
                <FieldMenu
                  aria-label="因子版本"
                  value={factor}
                  onChange={(e) => change("factor", e.target.value)}
                >
                  <option value={FACTOR_VERSION}>
                    工程演示参数（未标定）
                  </option>
                  <option value="verified-missing">
                    经核验真实因子 · 未取得
                  </option>
                </FieldMenu>
              </label>
              <label className="field-label">
                核算边界
                <FieldMenu
                  aria-label="核算边界"
                  value={boundary}
                  onChange={(e) => change("boundary", e.target.value)}
                >
                  <option value="operational">
                    运营能源（燃油尾气 + 用电上游示意）
                  </option>
                  <option value="tailpipe">仅尾气 · 缺对应版本</option>
                  <option value="lifecycle">生命周期 · 缺参数</option>
                </FieldMenu>
              </label>
              <label className="field-label">
                估算方法
                <input
                  readOnly
                  value="本地距离 × 分能源车型因子；未接扩散模型"
                />
              </label>
              <button
                className="wide"
                onClick={calculate}
                disabled={status === "loading"}
              >
                运行计算
              </button>
              {error && <p role="alert">{error}</p>}
            </>
          ) : (
            <>
              <label className="field-label">
                情景名称
                <input
                  aria-label="情景名称"
                  value={sim.name}
                  onChange={(e) =>
                    useSimulation.setState({ name: e.target.value })
                  }
                />
              </label>
              <label className="field-label">
                交通活动规模（辆，24—5000）
                <input
                  aria-label="交通活动规模"
                  type="number"
                  min="24"
                  max="5000"
                  value={sim.input.fleet}
                  onChange={(e) => sim.patch({ fleet: Number(e.target.value) })}
                />
              </label>
              <label className="field-label">
                随机种子
                <input
                  aria-label="随机种子"
                  type="number"
                  value={sim.input.seed}
                  onChange={(e) => sim.patch({ seed: Number(e.target.value) })}
                />
              </label>
              <label className="field-label">
                适用通行规则
                <FieldMenu
                  aria-label="适用通行规则"
                  value={sim.input.restriction}
                  onChange={(e) =>
                    sim.patch({
                      restriction: e.target.value as "occupancy" | "entry",
                    })
                  }
                >
                  <option value="occupancy">
                    三阳路限行区域 · 限行期间禁止通行
                  </option>
                  <option value="entry">三阳路限行区域 · 限行期间禁止进入</option>
                </FieldMenu>
              </label>
              <div className="analysis-inputs">
                <label className="field-label">
                  限制开始（小时）
                  <input
                    aria-label="限制开始"
                    type="number"
                    min="0"
                    max="24"
                    value={sim.input.policyStart}
                    onChange={(e) =>
                      sim.patch({ policyStart: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="field-label">
                  限制结束（小时，可跨午夜）
                  <input
                    aria-label="限制结束"
                    type="number"
                    min="0"
                    max="24"
                    value={sim.input.policyEnd}
                    onChange={(e) =>
                      sim.patch({ policyEnd: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              <p className="micro">
                所有车型燃油与未知属性受限，纯电车辆在本假设中豁免。规则仅作用于
                LT-01
                参考面；其余片区作为对照。区域筛选控制统计范围。起终点等待位置是演示假设。
              </p>
              <button
                className="wide"
                disabled={busy || !active}
                onClick={() => void runSimulation()}
              >
                {busy ? "正在生成并校验…" : "运行交通情景"}
              </button>
              {busy && <button onClick={cancelSimulation}>取消运行</button>}
              <p role="status">运行状态：{stateText(sim.status)}</p>
              {sim.error && <p role="alert">{readableError(sim.error,"交通计算服务未返回完整结果，暂不能比较方案。请核对参数后重试。")}</p>}
            </>
          )}
        </section>
        <section className="content-card">

          <h2>{environment ? "排放与环境结果" : "交通模拟结果"}</h2>
          {environment ? (
            <>
              {validResult ? (
                <>
                  <div className="environment-results">
                    <p>
                      基准{" "}
                      <strong>
                        {validResult.baseline?.toFixed(3) ?? "缺少属性"}
                      </strong>{" "}
                      kg CO₂
                    </p>
                    <p>
                      政策{" "}
                      <strong>
                        {validResult.policy?.toFixed(3) ?? "缺少属性"}
                      </strong>{" "}
                      kg CO₂
                    </p>
                    <p>
                      排放变化（政策 − 基准）{" "}
                      <strong>{signedValue(values.difference===null?null:-values.difference)}</strong>{" "}
                      kg；变化率{" "}
                      {values.percent === null
                        ? "基准为零或缺失"
                        : signedValue(-values.percent) + "%"}
                    </p>
                  </div>
                  <p>
                    可核算活动覆盖 {validResult.includedKm.toFixed(2)} /{" "}
                    {validResult.totalKm.toFixed(2)}{" "}
                    km；未知能源/车型排除，未视作零排放。
                  </p>
                  <details><summary>结果版本与复核信息</summary><code>
                    {validResult.queryId} · {validResult.datasetId} · {validResult.datasetVersion}
                    <br />
                    {validResult.policyVersion} · {validResult.regionVersion}
                    <br />
                    {FACTOR_VERSION} · {METHOD_VERSION}
                    <br />
                    {validResult.calculatedAt}
                  </code></details>
                </>
              ) : (
                <div className="placeholder-metric">
                  —
                  <small>
                    {envResult ? "输入已变化，请重新计算" : "尚未计算"}
                  </small>
                </div>
              )}
              <details className="dependency-box">
                <summary>计算依据与适用范围</summary>
                <p>
                  按查询内道路路径裁剪距离 × 示意 kg
                  CO₂/km。燃油轻/中/重型：0.32 / 0.68 / 1.05；electric
                  类别按假设纯电用电上游：0.12 / 0.26 /
                  0.48。来源为工程演示参数，未校准，非官方因子。
                </p>
                <p>
                  未读取数据库 EmissionFactors 表。结果为运营能源
                  CO₂，不含制造、停车怠速、非尾气、扩散和健康影响；不能称为空气污染浓度或实际政策成效。允许负减排；基准为零时变化率留空。
                </p>
              </details>
            </>
          ) : (
            <>
              {selected ? (
                <>
                  <p>
                    {selected.name} · {selected.createdAt}
                  </p>
                  <ComparisonTable
                    baseline={selected.baseline}
                    policy={selected.policy}
                  />
                  <details><summary>结果版本与复核信息</summary><code>
                    {selected.datasetVersion}
                    <br />
                    {selected.policyVersion} · {selected.regionVersion}
                    <br />
                    随机种子 {selected.input.seed} · {selected.input.fleet} 辆 ·{" "}
                    {selected.input.date}
                    <br />
                    查询 {selected.filter.start / 3600}—
                    {selected.filter.end / 3600} h ·{" "}
                    {selected.filter.regions.join(",") || "全部覆盖"} ·{" "}
                    {selected.filter.classes.join(",")} ·{" "}
                    {selected.filter.energies.join(",")}
                  </code></details>
                  <details>
                    <summary>无法完成行程的原因（最多 12 条）</summary>
                    {selected.issues.length ? (
                      selected.issues.map((s, i) => <p key={i}>{s}</p>)
                    ) : (
                      <p>本次无不可行行程。</p>
                    )}
                  </details>
                  <p>
                    历史结果保留原始输入与版本，当前表单修改不会改变该记录；运行记录仅在本次会话保存。
                  </p>
                </>
              ) : (
                <div className="placeholder-metric">
                  —<small>尚未运行本地交通情景</small>
                </div>
              )}
              {sim.runs.length > 0 && (
                <label className="field-label">
                  历史运行
                  <FieldMenu
                    aria-label="历史运行"
                    value={sim.selected || ""}
                    onChange={(e) =>
                      useSimulation.setState({ selected: e.target.value })
                    }
                  >
                    {sim.runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.createdAt}
                      </option>
                    ))}
                  </FieldMenu>
                </label>
              )}
              <details className="dependency-box">
                <summary>规则来源与计算方法</summary>
                <p>{pair?.rules[0].sourceReference || "尚未生成演示规则"}</p>
                <p>
                  同一批运输任务按道路方向重新规划，模型允许最多等待 4 小时。系统逐段复核接续、转向与通行时刻。若找不到符合条件的返程路线，将标记为不可行。
                </p>
              </details>
            </>
          )}
        </section>
      </div>
      </>}
    </main>
  );
}
