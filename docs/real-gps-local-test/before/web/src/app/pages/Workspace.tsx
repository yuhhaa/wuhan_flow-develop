import { passageLabel, terms } from '../../components/terminology';
import { DemoDatasetSwitch } from "../../demo/DemoDatasetSwitch";
import { retireSolo } from "../../stores/retireSolo";
import { useEffect } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { TrafficMap } from "../../map/TrafficMap";
import { Filters } from "../../filters/Filters";
import { Analysis } from "../../analytics/Analysis";
import { Timeline } from "../../timeline/Timeline";
import { Settings } from "../../components/Settings";
import { Assistant } from "../../assistant/Assistant";
import { Drawer } from "../../components/ui";
import { useApp } from "../../stores/app";
import { clock } from "../../timeline/clock";
import { CarbonBenefitOverlay } from "../../emissions/CarbonBenefitOverlay";
export function Workspace({onMap=true}:{onMap?:boolean}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if(!onMap)return;
    const cleaned = retireSolo(params.toString());
    if (cleaned !== params.toString()) setParams(cleaned, { replace: true });
  }, [params, setParams,onMap]);
  const active = useApp((s) => s.active);
  const dataset = params.get("dataset"),
    allowed = !!active && dataset === active.manifest.dataset_id;
  const wantsOd = dataset === "demo_wuhan_od_cycles_v1";
  const wantsContinuous = dataset === "demo_wuhan_continuous_v2";
  const known =
    dataset &&
    [
      "demo_wuhan_v1",
      "demo_wuhan_b_v1",
      "demo_wuhan_t_v1",
      "demo_wuhan_od_cycles_v1",
      "demo_wuhan_continuous_v2",
      "demo_wuhan_daily_v1",
      "od_route_synthetic_validation_v1",
    ].includes(dataset);
  useEffect(() => {
    if (
      onMap &&
      (active?.odSchedule?.presentation || active?.odSchedule?.daily || active?.sourceType==='od_route_synthetic_validation') &&
      (!dataset || known) &&
      dataset !== active.manifest.dataset_id
    )
      navigate(`/workspace?dataset=${active.manifest.dataset_id}`, {
        replace: true,
      });
  }, [active, dataset, known, navigate,onMap]);
  const presentation = useApp((s) => s.presentation),
    drawer = useApp((s) => s.drawer),
    queryStatus = useApp((s) => s.status),
    latest = useApp((s) => s.snapshot);
  const snapshot = ['loading','blocked','error'].includes(queryStatus) ? undefined : latest;
  useEffect(() => {
    if(!onMap){clock.stopAnimation();return;}
    clock.startAnimation();
    const hidden = () => {
      if (document.hidden) clock.pause();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clock.stopAnimation();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [onMap]);
  return (
    <main className={"workspace " + (presentation ? "presentation" : "")} hidden={!onMap} style={{display:onMap?undefined:'none'}} aria-hidden={!onMap}>
      {/* Geography has its own lifecycle and must not wait for simulation. */}
      <TrafficMap />
      {allowed ? (
        <>
          <Filters />
          {!drawer && <Analysis />}
          {presentation && (
            <div className="presentation-stats panel">
              <span>演示数据 · 查询总量</span>
              <b>
                {(snapshot?.odCandidateMetrics?.aggregateGroups ?? snapshot?.stats.vehicles.value)?.toLocaleString() || "—"}{" "}
                <small>{snapshot?.odCandidateMetrics ? '道路分时组' : terms.vehicles + '（去重）'}</small>
              </b>
              <b>
                {snapshot?.stats.passages.value?.toLocaleString() || "—"}{" "}
                <small>{passageLabel(!!snapshot?.stats.trips, !!snapshot?.odCandidateMetrics)}</small>
              </b>
            </div>
          )}
          <button
            className="analysis-toggle"
            onClick={() =>
              useApp.setState({
                drawer: drawer === "analysis" ? null : "analysis",
              })
            }
          >
            选区分析
          </button>
          <Timeline />
          <CarbonBenefitOverlay />
          {drawer === "settings" && <Settings />}
          {drawer === "assistant" && <Assistant />}
          {drawer === "analysis" && (
            <Drawer title="选区分析">
              <Analysis compact />
            </Drawer>
          )}
        </>
      ) : !active && (!dataset || known) ? (
        <div className="replay-preparing panel" role="status">正在读取本地合成回放窗口… 基础地图可独立操作。</div>
      ) : (
        <div className="dataset-gate panel">
          <span className="eyebrow">DATASET SELECTION</span>
          <h2>
            {!active
              ? "正在准备本地演示配置"
              : wantsOd || wantsContinuous
                ? "加载演示数据"
                : known
                  ? "配置尚未启用"
                  : dataset
                    ? "当前来源尚未获准展示"
                    : "选择演示数据集"}
          </h2>
          <p>
            {!active
              ? "正在读取登记样例与地理素材…"
              : wantsOd || wantsContinuous
                ? "点击下方入口，生成独立车辆、合法去回路线与错峰停留时刻表，同时重算统计。"
                : known
                  ? "刷新后需从数据配置页恢复已保存的引用；会话文件需要重新选择。"
                  : dataset
                    ? "此来源未通过坐标、质量、属性及发布核验；无受信服务。不会回退到演示数据。"
                    : "使用独立合成车辆与真实武汉地理素材，进入第一阶段演示。"}
          </p>
          <Link
            className="button accent"
            to={`/workspace?dataset=${active?.manifest.dataset_id || "demo_wuhan_v1"}`}
          >
            打开演示数据集
          </Link>
          {known && !wantsOd && active && (
            <Link className="button" to="/datasets">
              前往数据配置恢复
            </Link>
          )}
          <DemoDatasetSwitch />
          <small>用于功能展示，不代表实际交通量</small>
        </div>
      )}
    </main>
  );
}
