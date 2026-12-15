import { lazy, Suspense, useEffect, useState } from "react";
import {
  NavLink,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import {
  Layers,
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
const PlannerPage = lazy(() => import("../competition/PlannerPage").then(m => ({default:m.PlannerPage})));

import {Chat} from "../assistant/Chat";
import {readableError} from "../components/terminology";
function LegacyScenarios() {
  const location=useLocation();
  const params=new URLSearchParams(location.search);
  if(!params.has("view"))params.set("view","environment");
  return <Navigate replace to={{pathname:"/assessment",search:params.toString(),hash:location.hash}} />;
}
export function App() {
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
  const [workspaceVisited,setWorkspaceVisited]=useState(onMap);
  const usesReplay = location.pathname !== "/routing" &&
    !(["/assessment","/scenarios"].includes(location.pathname) && !["traffic","environment"].includes(new URLSearchParams(location.search).get("view") ?? (location.pathname === "/scenarios" ? "environment" : "energy")));
  const [needsDemo,setNeedsDemo]=useState(usesReplay);
  useEffect(()=>{if(usesReplay)setNeedsDemo(true);},[usesReplay]);
  const activeDataset = new URLSearchParams(location.search).get("dataset");
  useEffect(()=>{if(onMap)setWorkspaceVisited(true);},[onMap]);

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
  useEffect(
    () => useApp.setState({ drawer: null, presentation: false }),
    [location.pathname],
  );
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            <Layers size={23} />
          </span>
          <div>
            <b>
              WUHAN <em>FLOW</em>
            </b>
            <span>武汉低排放区车流可视化平台</span>
          </div>
        </div>
        <nav aria-label="主导航">
          <NavLink
            to={active ? `/workspace?dataset=${active.manifest.dataset_id}` : "/workspace"}
          >
            地图工作台
          </NavLink>
          <NavLink to="/routing">路径规划</NavLink>
          <NavLink to="/compare">对比分析</NavLink>
          <NavLink to="/assessment">节能减排评估</NavLink>
          <NavLink to="/datasets">数据配置</NavLink>
        </nav>
        <div className="header-actions">
          <span className="dataset-badge">
            <i />
            {onMap && activeDataset !== active?.manifest.dataset_id
              ? "未载入数据"
              : "演示数据"}
          </span>
          <button aria-label="数据说明" onClick={() => setInfo((v) => !v)}>
            <Info size={16} />
            <span>数据说明</span>
          </button>
          <button id="wf-chat-toggle" aria-label="AI 智能助手" aria-expanded={chat} className="wf-chat-toggle" onClick={()=>{setChat(!chat);setInfo(false);useApp.setState({drawer:null});}}><Sparkles size={17}/><span>AI 助手</span></button>
          {info && (
            <aside className="data-info panel">
              <h3>当前数据说明</h3>
              <p>演示数据 · {active?.name || "尚未载入"}</p>
              <p>{active ? timeRange(active.manifest) : "—"}</p>
              {active?.validationReport&&<details><summary>检查结果与数据版本</summary><p>通过 {active.validationReport.valid} 条，未通过 {active.validationReport.invalid} 条。<br/>字段映射 {active.mappingVersion} · 加工版本 {active.processingVersion}</p></details>}
              <p>
                {active?.sourceType === 'od_route_synthetic_validation' ? '候选起终点来自合成样例。中间路线由道路网络推演，地图显示按时段和方向汇总的通过记录。' : active?.odSchedule
                  ? "车流演示：使用已核验连接的武汉本地道路网络与合成车辆属性。"
                  : "轨迹回放使用当前文件提供的路径。地图可以按显示比例合并移动符号。"}
                合成模拟数据，不代表真实交通观测。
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
      <Suspense fallback={<main className="page">正在加载工作台…</main>}>{(onMap || workspaceVisited) && <Workspace onMap={onMap} />}</Suspense>
      <Suspense fallback={<main className="page">正在加载页面…</main>}><Routes>
        <Route path="/workspace" element={null} />
        <Route path="/datasets" element={<Datasets />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/routing" element={<Suspense fallback={<main className="page">正在加载路径规划…</main>}><PlannerPage /></Suspense>} />
        <Route path="/assessment" element={<Scenarios />} />
        <Route path="/scenarios" element={<LegacyScenarios />} />
        <Route path="*" element={<Navigate to="/workspace" replace />} />
      </Routes></Suspense>
      <Chat open={chat} onClose={closeChat}/>
      {error && (
        <div className="global-error" role="alert">
          {readableError(error,"当前数据读取失败，请重新选择数据或重试。")}
          <button onClick={() => setAttempt((v) => v + 1)}>重试加载</button>
        </div>
      )}
    </>
  );
}
