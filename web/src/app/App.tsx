import {GlassLens} from '../vendor/liquid-glass/glass-lens'
import {GlassTools} from './GlassTools'
import {GlassButton} from '../vendor/liquid-glass/glass-button'
import { lazy, Suspense, useEffect, useState } from "react";
import {
  NavLink,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import {
  LayoutDashboard, Map as MapIcon, Route as RouteIcon, Truck, Leaf, Columns3, Database,
  Settings2,
  Sparkles, Terminal,
  Expand,
  Minimize,
  Info,
} from "lucide-react";
import type { FeatureCollection } from "geojson";
import type { Roads, RegionFeature } from "../contracts";
import { timeRange } from "../datasets/saved";
import { trafficBounds } from "../datasets/configuration";
import { loadDefaultDemo, setReplayIndexContext, useDemoIndex } from '../simulation/prebuiltReplay';
import { restoreDailyInput } from "../simulation/store";
import { useApp, activateConfiguration, queryCurrent } from "../stores/app";

const Workspace = lazy(() => import("./pages/Workspace").then(m=>({default:m.Workspace})));
const Datasets = lazy(() => import("./pages/Datasets").then(m=>({default:m.Datasets})));
const Compare = lazy(() => import("./pages/Compare").then(m=>({default:m.Compare})));
const Scenarios = lazy(() => import("./pages/Scenarios").then(m=>({default:m.Scenarios})));
const loadPlanner = () => import("../competition/PlannerPage").then(m => ({default:m.PlannerPage}));
const PlannerPage = lazy(loadPlanner);

import {Chat} from "../assistant/Chat";
import {isPlanning,unified} from '../platform/engine'
const Hub=lazy(()=>import('../platform/Hub'))
import {readableError} from "../components/terminology";
function LegacyScenarios() {
  const location=useLocation();
  const params=new URLSearchParams(location.search);
  if(!params.has("view"))params.set("view","environment");
  return <Navigate replace to={{pathname:"/assessment",search:params.toString(),hash:location.hash}} />;
}
export function App() {
  const location=useLocation();
  if (import.meta.env.MODE==="routing-quality" && ["/routing","/workspace"].includes(location.pathname) && new URLSearchParams(location.search).get("view")!=="original") {
    return <main style={{height:"100dvh",display:"flex",flexDirection:"column"}}>
      <nav aria-label="研究工作台" style={{display:"flex",alignItems:"center",gap:22,padding:"12px 20px",background:"#101d28"}}>
        <b>WUHAN FLOW</b><NavLink to="/workspace">道路覆盖工作台</NavLink><NavLink to="/routing">路径规划</NavLink>
        <NavLink style={{marginLeft:"auto"}} to={location.pathname+"?view=original"}>原有工作台</NavLink>
      </nav>
      <iframe title="道路接入与政策合规研究" style={{flex:1,width:"100%",border:0}} src="/phase2/view"
        ref={frame=>{if(frame){const send=()=>frame.contentWindow?.postMessage({qualityView:location.pathname},window.location.origin);frame.onload=send;send();}}}/>
    </main>;
  }
  return <ProductionApp/>;
}
function ProductionApp() {
  const [chat,setChat]=useState(false);
  const closeChat=()=>{setChat(false);document.getElementById("wf-chat-toggle")?.focus();};
  const [attempt, setAttempt] = useState(0),
    [info, setInfo] = useState(false);
  const provider = useApp((s) => s.provider),
    active = useApp((s) => s.active);
  const demoIndex = useDemoIndex();
  const filter = useApp((s) => s.filter),
    presentation = useApp((s) => s.presentation),
    drawer = useApp((s) => s.drawer),
    error = useApp((s) => s.error);
  const location = useLocation(),
    onMap = location.pathname.replace(/\/+$/, "") === "/workspace";
  const planning=isPlanning(location.pathname,location.search)
  const dispatching=unified && location.pathname.replace(/\/+$/, '')==='/dispatch'
  const mapVisible=onMap||planning||dispatching
  // Prepare the adjacent planner chunk without mounting another map or starting a solver.
  useEffect(() => {
    if (!dispatching || isPlanning("/routing", "") || !window.requestIdleCallback) return;
    const idle = window.requestIdleCallback(() => { void loadPlanner().catch(() => undefined); });
    return () => window.cancelIdleCallback(idle);
  }, [dispatching]);
  // Hand the shared side panel back to the map on an explicit tool selection.
  useEffect(() => {
    if (!chat || !onMap) return;
    const choosePanel = (event: MouseEvent) => {
      if (event.target instanceof Element &&
          event.target.closest(".wf-pocket,.analysis-toggle,.map-tools button,.header-actions button:not(#wf-chat-toggle)")) {
        setChat(false);
      }
    };
    document.addEventListener("click", choosePanel);
    return () => document.removeEventListener("click", choosePanel);
  }, [chat, onMap]);
  const [workspaceVisited,setWorkspaceVisited]=useState(mapVisible);
  const usesReplay = !import.meta.env.VITE_LOCAL_GPS_TEST && (location.pathname !== "/routing" || planning) &&
    !(["/assessment","/scenarios"].includes(location.pathname) && !["traffic","environment"].includes(new URLSearchParams(location.search).get("view") ?? (location.pathname === "/scenarios" ? "environment" : "energy")));
  const [needsDemo,setNeedsDemo]=useState(usesReplay);
  useEffect(()=>{if(usesReplay)setNeedsDemo(true);},[usesReplay]);
  const activeDataset = new URLSearchParams(location.search).get("dataset");
  useEffect(()=>{if(mapVisible)setWorkspaceVisited(true);},[mapVisible]);

  useEffect(() => {
    if(!needsDemo)return;
    const abort = new AbortController();
    const activeBefore = useApp.getState().active;
    useApp.setState({ status: "loading", error: "" });
    // Basemap, small replay manifest and road overlays load independently.
    // No full-day routing runs in the default startup path.
    const roads: Roads={type:'FeatureCollection',features:[]};
    fetch('/geo/regions.geojson',{signal:abort.signal})
      .then(async response=>{
        if(!response.ok)throw Error('区域资源未加载');
        const regions=await response.json() as FeatureCollection;
        if (abort.signal.aborted) return;
        const features = regions.features as RegionFeature[];
        useApp.setState({
          referenceRegions: features,
          ...(!activeBefore ? { regions: features } : {}),
        });
        const config = await loadDefaultDemo(
          roads,
          features,
          abort.signal,
          restoreDailyInput(),
          { paired: false },
        );
        if (abort.signal.aborted || useApp.getState().active !== activeBefore)
          return;
        await activateConfiguration(config);
      })
      .catch((e) => {
        if (e.name !== "AbortError")
          useApp.setState({
            status: "error",
            error: e instanceof Error ? e.message : "本地演示包加载失败，请重试。",
          });
      });
    return () => abort.abort();
  }, [attempt,needsDemo]);
  useEffect(() => setReplayIndexContext(active), [active]);
  useEffect(() => {
    if (!active || demoIndex.config !== active || demoIndex.status === "idle") return;
    const expected = demoIndex.status === "failed" ? "failed" : demoIndex.status === "ready" ? "ready" : "loading";
    // A readiness event forces a fresh regional AND world query. It never
    // reactivates the dataset, resets the clock or changes camera preferences.
    const current = useApp.getState();
    if (current.active === active && current.snapshot?.activity_index_status !== expected) {
      if (expected === "ready") useApp.setState({ trafficCoverage: trafficBounds(active) });
      void queryCurrent();
    }
  }, [active, demoIndex.config, demoIndex.status, demoIndex.revision]);
  useEffect(() => {
    void queryCurrent(true);
  }, [filter, provider]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        useApp.setState({ drawer: null, presentation: false });
        setInfo(false);
        setChat(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    useApp.setState({ drawer: null, presentation: false });
    setInfo(false);
    setChat(false);
    const nav = document.querySelector<HTMLElement>(".wf-unified nav");
    const item = nav?.querySelector<HTMLElement>("a.active");
    if (nav && item && nav.scrollWidth > nav.clientWidth)
      item.scrollIntoView({block:"nearest",inline:"center"});
  }, [location.pathname]);
  return (
    <>
      <header className={unified?'topbar wf-unified':'topbar'}>
        <div className="brand">
          <span className="brand-icon">
            <img src="/favicon.svg?native=1" width="40" height="40" alt="" />
          </span>
          <div>
            <b>
              WUHAN <em>FLOW</em>
            </b>
            <span>武汉城市货运与低碳决策</span>
          </div>
        </div>
        <nav data-route-lens="" data-glass-host="" aria-label="主导航">
          <GlassLens value={location.pathname} />
          {unified&&<NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "城市总览" : undefined} data-compact="总览" to="/overview">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}<LayoutDashboard aria-hidden="true" />城市总览</>}</NavLink>}
          {import.meta.env.MODE==="routing-quality" && <NavLink data-glass-host="" data-route-option="" draggable={false} to="/routing">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}道路接入研究</>}</NavLink>}
          <NavLink data-glass-host="" data-route-option="" draggable={false}
            aria-label={unified ? "地图工作台" : undefined} data-compact="地图" to={active ? `/workspace?dataset=${active.manifest.dataset_id}` : "/workspace"}
          >{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}
            {unified && <MapIcon aria-hidden="true" />}地图工作台
          </>}</NavLink>
          <NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "运输规划" : undefined} data-compact="规划" to="/routing">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}{unified && <RouteIcon aria-hidden="true" />}{unified?'运输规划':'路径规划'}</>}</NavLink>
          {unified&&<NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "协同调度" : undefined} data-compact="调度" to="/dispatch" title="试算返程接单，查看车队排放或核对其他运输批次">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}<Truck aria-hidden="true" />协同调度</>}</NavLink>}
          {unified&&<NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "节能减排" : undefined} data-compact="减排" to="/assessment">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}<Leaf aria-hidden="true" />节能减排</>}</NavLink>}
          <NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "对比分析" : undefined} data-compact="对比" to="/compare">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}{unified && <Columns3 aria-hidden="true" />}对比分析</>}</NavLink>
          {!unified&&<NavLink data-glass-host="" data-route-option="" draggable={false} to="/assessment">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}节能减排评估</>}</NavLink>}
          <NavLink data-glass-host="" data-route-option="" draggable={false} aria-label={unified ? "数据管理" : undefined} data-compact="数据" to="/datasets">{({isActive})=><>{isActive && <span aria-hidden data-glass-highlight="" />}{unified && <Database aria-hidden="true" />}{unified?'数据管理':'数据配置'}</>}</NavLink>
        </nav>
        <div className="header-actions">
          <GlassTools/>
          <span className="dataset-badge">
            <i />
            {dispatching ? "来源见调度台" : location.pathname === "/assessment" && new URLSearchParams(location.search).get("view")==="low-carbon" ? "来源见批次" : onMap && activeDataset !== active?.manifest.dataset_id
              ? "未载入数据"
              : active?.localObservations ? active.name : "演示数据"}
          </span>
          <button aria-label="数据说明" onClick={() => setInfo((v) => !v)}>
            <Info size={16} />
            <span>数据说明</span>
          </button>
          <GlassButton size="sm" id="wf-chat-toggle" aria-label="AI 智能助手" aria-expanded={chat} className="wf-chat-toggle" onClick={()=>{setChat(!chat);setInfo(false);useApp.setState({drawer:null});}}><Sparkles size={17}/><span>AI 助手</span></GlassButton>
          {info && (
            <aside className="data-info panel">
              <h3>车流回放数据说明</h3>{dispatching && <p>内置返程试算使用模拟订单，车辆沿本地路网模拟行驶，里程和排放按模拟任务计算。其他批次只核对记录，不使用模拟轨迹。下方车流数据仅供地图工作台回放，不能用来核实货车准入。</p>}
              <p>{active?.localObservations?"导入批次":"演示数据"} · {active?.name || "尚未载入"}</p>
              <p>{active ? timeRange(active.manifest) : "—"}</p>
              {active?.validationReport&&<details><summary>检查结果与数据版本</summary><p>通过 {active.validationReport.valid} 条，未通过 {active.validationReport.invalid} 条。<br/>字段映射 {active.mappingVersion} · 加工版本 {active.processingVersion}</p></details>}
              <p>
                {active?.localObservations ? active.warnings.join(' ') : active?.sourceType === 'od_route_synthetic_validation' ? '候选起终点来自合成样例。中间路线由道路网络推演，地图显示按时段和方向汇总的通过记录。' : active?.odSchedule
                  ? "车流演示：使用已核验连接的武汉本地道路网络与合成车辆属性。"
                  : "轨迹回放使用当前文件提供的路径。地图可以按显示比例合并移动符号。"}
                {!active?.localObservations && '合成模拟数据，不代表真实交通观测。'}
              </p>
              <p>
                地图保留所选区域周边的车流，右侧按所选区域统计。假设政策用于模拟通行限制，建筑缺少实测高度时采用示意高度。
              </p>
              <button onClick={() => setInfo(false)}>关闭说明</button>
            </aside>
          )}
          {onMap && activeDataset === active?.manifest.dataset_id && (
            <>
              <button
                title="显示设置"
                aria-label="显示设置"
                className={drawer === "settings" ? "selected" : ""}
                onClick={() =>
                  useApp.setState({
                    drawer: drawer === "settings" ? null : "settings",
                  })
                }
              >
                <Settings2 size={18} />
              </button>
              <button
                title="本地操作助手"
                aria-label="本地操作助手"
                className={drawer === "assistant" ? "selected" : ""}
                onClick={() =>
                  useApp.setState({
                    drawer: drawer === "assistant" ? null : "assistant",
                  })
                }
              >
                <Terminal size={18} />
              </button>
              <button
                className="presentation-button"
                onClick={() =>
                  useApp.setState({ presentation: !presentation, drawer: null })
                }
              >
                {presentation ? <Minimize size={16} /> : <Expand size={16} />}
                <span>{presentation ? "退出演示" : "演示布局"}</span>
              </button>
            </>
          )}
        </div>
      </header>
      {/* Keep the first map instance and its immutable road assets across
          navigation. Direct visits to other pages do not create a hidden map. */}
      <Suspense fallback={<main className="page">正在加载工作台…</main>}>{(mapVisible || workspaceVisited) && <Workspace onMap={mapVisible} planning={planning} dispatching={dispatching} />}</Suspense>
      <Suspense fallback={<main className="page">正在加载页面…</main>}><Routes>
        <Route path="/workspace" element={null} />
        <Route path="/datasets" element={<Datasets />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/routing" element={planning?null:<Suspense fallback={<main className="page">正在加载路径规划…</main>}><PlannerPage /></Suspense>} />
        {unified&&<Route path="/overview" element={<Hub/>}/>}
        {unified&&<Route path="/dispatch" element={null}/>}
        <Route path="/assessment" element={<Scenarios />} />
        <Route path="/scenarios" element={<LegacyScenarios />} />
        <Route path="*" element={<Navigate to="/workspace" replace />} />
      </Routes></Suspense>
      <Chat open={chat} onClose={closeChat}/>
      {error && (
        <div className="global-error" role="alert">
          {readableError(error,"车流数据未能载入，当前统计暂不可用。请检查数据来源后重新加载。")}
          <button onClick={() => setAttempt((v) => v + 1)}>重试加载</button>
        </div>
      )}
    </>
  );
}
