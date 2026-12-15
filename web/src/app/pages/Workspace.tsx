import { passageLabel, terms } from '../../components/terminology';
import { DemoDatasetSwitch } from "../../demo/DemoDatasetSwitch";
import { retireSolo } from "../../stores/retireSolo";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams, useNavigate } from "react-router-dom";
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
import {LocalObservationPanel} from '../../datasets/LocalObservationPanel';
import type { Scenario } from '../../lowCarbon/contracts'
import { useTrial } from '../../lowCarbon/trial/session'
import '../../map/carbonFlow/city.module.css'
const Urban = lazy(() => import('../../map/carbonFlow/Urban'))
const CityFlow = lazy(() => import('../../map/carbonFlow/CityFlow'))
const DispatchBoard = lazy(() => import('../../dispatch/DispatchBoard'))
export function Workspace({onMap=true,planning=false,dispatching=false}:{onMap?:boolean;planning?:boolean;dispatching?:boolean}) {
  const navigate = useNavigate();
  const { state } = useLocation()
  const [seed, setSeed] = useState<Scenario | 'URBAN' | null>(null)
  const [carbonPoints, setCarbonPoints] = useState(false)
  const [hasMovingPoints, setHasMovingPoints] = useState(false)
  const trial = useTrial(s => s.active)
  useEffect(() => {
    if (state?.urban === true) setSeed('URBAN')
    const hint = state?.carbonScenario
    if (hint === 'BASE' || hint === 'POLICY' || hint === 'COOP') setSeed(hint)
  }, [state])
  const [panel,setPanel] = useState<'filter'|'legend'|null>(null);
  useEffect(()=>{
    const close = (e:KeyboardEvent)=>{ if(e.key==='Escape')setPanel(null); };
    document.addEventListener('keydown',close);
    return ()=>document.removeEventListener('keydown',close);
  },[]);
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if(!onMap||planning||dispatching)return;
    const cleaned = retireSolo(params.toString());
    if (cleaned !== params.toString()) setParams(cleaned, { replace: true });
  }, [params, setParams,onMap,planning,dispatching]);
  const active = useApp((s) => s.active);
  const diagnosticQuery = import.meta.env.DEV && params.get("continuity") === "1" ? "&continuity=1" : "";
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
      onMap && !planning && !dispatching &&
      (active?.odSchedule?.presentation || active?.odSchedule?.daily || active?.sourceType==='od_route_synthetic_validation') &&
      (!dataset || known) &&
      dataset !== active.manifest.dataset_id
    )
      navigate(`/workspace?dataset=${active.manifest.dataset_id}${diagnosticQuery}`, {
        replace: true,
      });
  }, [active, dataset, known, navigate,onMap,planning,dispatching,diagnosticQuery]);
  const presentation = useApp((s) => s.presentation),
    drawer = useApp((s) => s.drawer),
    queryStatus = useApp((s) => s.status),
    latest = useApp((s) => s.snapshot);
  const canShow = onMap && !planning && !dispatching && allowed && !active?.localObservations && import.meta.env.VITE_UNIFIED === '1'
  const show = canShow && seed && !trial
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
    <main className={"workspace " + (dispatching ? "wf-dispatch" : planning ? "wf-route" : presentation ? "presentation" : "wf-work" + (panel && !drawer ? " wf-show-"+panel : "")) + (show ? ' wf-carbon-on' : '')} hidden={!onMap} style={{display:onMap?undefined:'none'}} aria-hidden={!onMap}>
      {/* Geography has its own lifecycle and must not wait for simulation. */}
      <TrafficMap onMovingPoints={setHasMovingPoints} carbonPoints={show && seed==='URBAN' ? carbonPoints : undefined} flowButton={canShow ? <button className="wf-flow-toggle" aria-label="碳流" title="城市货运碳流" aria-pressed={!!seed} onClick={() => {
        setPanel(null)
        useApp.setState({ drawer: null })
        setSeed(seed ? null : 'URBAN')
      }}>碳流</button> : null} />
      {show && seed && <Suspense fallback={<div role="status" className="replay-preparing panel">正在核对模拟运输活动…</div>}>
        {seed === 'URBAN' ? (
          <Urban hasMovingPoints={hasMovingPoints} points={carbonPoints} setPoints={setCarbonPoints} close={() => setSeed(null)} demo={() => setSeed('COOP')} />
        ) : (
          <CityFlow seed={seed} choose={setSeed} close={() => setSeed(null)} />
        )}
      </Suspense>}
      {canShow && seed && trial && <div className="wf-flow-stale" role="status">
        试算条件已改变，原碳流已过期。请在<Link to="/dispatch">协同调度</Link>恢复原样例后再查看。
        <button onClick={() => setSeed(null)}>关闭提示</button>
      </div>}
      {dispatching ? (
        <Suspense fallback={<div className="panel" role="status">正在准备协同调度…</div>}><DispatchBoard /></Suspense>
      ) : planning || !onMap ? null : allowed ? (
        <>
          <button className="wf-pocket" aria-expanded={!drawer && panel==='filter'} onClick={()=>{
            useApp.setState({drawer:null});setPanel(!drawer && panel==='filter'?null:'filter')
          }}>{!drawer && panel==='filter'?'收起筛选':'查询条件'}</button>
          <button className="wf-pocket wf-legend-toggle" aria-expanded={!drawer && panel==='legend'} onClick={()=>{
            useApp.setState({drawer:null});setPanel(!drawer && panel==='legend'?null:'legend')
          }}>{!drawer && panel==='legend'?'收起图例':'地图图例'}</button>
          <Filters />
          {active?.localObservations ? !drawer && <LocalObservationPanel key={active.id} /> : !drawer && <Analysis returnTasks={onMap && import.meta.env.VITE_UNIFIED === "1"} />}
          {presentation && (
            <div className="presentation-stats panel">
              <span>{active?.localObservations?active.name+' · 车辆':'演示数据 · 查询总量'}</span>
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
          {!active?.localObservations && <CarbonBenefitOverlay />}
          {drawer === "settings" && <Settings />}
          {drawer === "assistant" && <Assistant />}
          {drawer === "analysis" && (
            <Drawer title="选区分析">
              <Analysis compact returnTasks={onMap && import.meta.env.VITE_UNIFIED === "1"} />
            </Drawer>
          )}
        </>
      ) : !active && import.meta.env.VITE_LOCAL_GPS_TEST ? (
        <div className="dataset-gate panel"><h2>本地观测尚未载入</h2><p>本次会话没有观测文件。刷新后需重新从本机选择并校验，数据未保存在浏览器。</p><Link to="/datasets">前往数据管理导入</Link><DemoDatasetSwitch /></div>
      ) : !active && (!dataset || known) ? (
        <div className="replay-preparing panel" role="status">正在读取本地合成回放窗口… 基础地图可独立操作。</div>
      ) : (
        <div className="dataset-gate panel">
          <span className="eyebrow">选择回放数据</span>
          <h2>
            {!active
              ? "正在准备本地演示配置"
              : wantsOd || wantsContinuous
                ? "加载演示数据"
                : known
                  ? "配置尚未启用"
                  : dataset
                    ? "当前来源尚未获准展示"
                    : "选择模拟回放数据"}
          </h2>
          <p>
            {!active
              ? "正在读取登记样例与地理素材…"
              : wantsOd || wantsContinuous
                ? "点击下方入口，生成模拟车辆、往返示意路线与错峰停留时刻表，同时重算统计。"
                : known
                  ? "刷新后原文件未加载，暂时无法回放。请到数据管理恢复已保存的配置或重新选择本地文件。"
                  : dataset
                    ? "当前来源缺少坐标或质量核验依据，无法回放。请在数据管理中核对文件，或选择模拟数据。"
                    : "使用独立合成车辆与真实武汉地理素材，进入车流演示。"}
          </p>
          <Link
            className="button accent"
            to={`/workspace?dataset=${active?.manifest.dataset_id || "demo_wuhan_v1"}`}
          >
            打开模拟回放数据
          </Link>
          {known && !wantsOd && active && (
            <Link className="button" to="/datasets">
              前往数据管理恢复
            </Link>
          )}
          <DemoDatasetSwitch />
          <small>用于功能展示，不代表实际交通量</small>
        </div>
      )}
    </main>
  );
}
