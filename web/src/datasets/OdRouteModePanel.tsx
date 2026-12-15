import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { activateConfiguration, useApp } from "../stores/app";
import { loadDefaultDemo } from "../simulation/prebuiltReplay";
import {
  activateOdRoutePreview,
  OD_PREVIEW_DATES,
  isOdRoutePreview,
  OD_IMPORT_AUDIT_SUMMARY,
} from "../providers/OdRoutePreviewProvider";

/** This entry activates only the maintained synthetic validation dataset. */
import {readableError} from "../components/terminology";
export function OdRouteModePanel() {
  const active = useApp((s) => s.active);
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"od" | "daily" | null>(null);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const revision = useRef(0);
  useEffect(() => () => {
    revision.current++;
    pending.current?.abort();
  }, []);
  const open = async () => {
    const request = ++revision.current;
    pending.current?.abort();
    const task = new AbortController();
    pending.current = task;
    setBusy("od");
    setError("");
    try {
      const config = await activateOdRoutePreview(OD_PREVIEW_DATES[0], task.signal);
      if (request !== revision.current || task.signal.aborted) return;
      navigate(`/workspace?dataset=${config.manifest.dataset_id}`);
    } catch (e) {
      if (request === revision.current && !task.signal.aborted)
        setError(e instanceof Error ? e.message : "推演样例加载失败，原数据未替换。请检查连接后重试。");
    } finally {
      if (request === revision.current) setBusy(null);
    }
  };
  const openDaily = async () => {
    const request = ++revision.current;
    pending.current?.abort();
    const task = new AbortController();
    pending.current = task;
    const previous = useApp.getState().active;
    setBusy("daily");
    setError("");
    try {
      const state = useApp.getState();
      const config = await loadDefaultDemo(state.roads || { type: "FeatureCollection", features: [] }, state.referenceRegions, task.signal, undefined, { paired: false });
      if (request !== revision.current || task.signal.aborted || useApp.getState().active !== previous) return;
      await activateConfiguration(config, { signal: task.signal });
      if (request === revision.current && !task.signal.aborted)
        navigate(`/workspace?dataset=${config.manifest.dataset_id}`);
    } catch (e) {
      if (request === revision.current && !task.signal.aborted)
        setError(e instanceof Error ? e.message : "全天合成演示加载失败，原数据保留。请检查连接后重试。");
    } finally {
      if (request === revision.current) setBusy(null);
    }
  };
  return (
    <section className="od-data-modes" aria-labelledby="od-data-modes-title">
      <div>
        <span className="eyebrow">DATA MODES</span>
        <h2 id="od-data-modes-title">交通数据模式</h2>
        <p className="micro">候选起终点（OD）由相邻的停车候选点配对得到。道路路径是推演结果，不是真实历史行驶轨迹。</p>
      </div>
      <div className="od-mode-grid">
        <article>
          <h3>全天合成交通演示</h3>
          <p>原有独立合成车辆、24小时回放和演示政策情景保留，与候选OD统计分开。</p>
          <button disabled={busy !== null || !active} onClick={() => void openDaily()}>{busy === "daily" ? "正在加载全天合成演示…" : "切回全天合成演示"}</button>
        </article>
        <article>
          <h3>2025 年候选起终点数据检查</h3>
          <span className="dataset-badge">受控离线处理</span>
          <p>原始压缩包只在受控本机解析。车辆识别码、具体地点、数据库行号和精确起终点不会上传到本页。</p>
          {OD_IMPORT_AUDIT_SUMMARY.status === "verified" ? <>
            <p>已核验 {OD_IMPORT_AUDIT_SUMMARY.previewFiles.toLocaleString()} 个预览文件、{OD_IMPORT_AUDIT_SUMMARY.previewRows.toLocaleString()} 条候选；暂定质量门槛通过 {OD_IMPORT_AUDIT_SUMMARY.qualityPassed?.toLocaleString() ?? "待计算"} 条。</p>
            <p className="micro">受控离线路由成功 {OD_IMPORT_AUDIT_SUMMARY.routedTrips?.toLocaleString() ?? "待计算"} 条，不是前端已发布路径数。{OD_IMPORT_AUDIT_SUMMARY.fullDetailsAvailable ? "已取得逐条导出，范围仍以审计报告为准。" : "缺少完整的起终点明细，当前仅展示离线汇总。请查阅受控审计报告确认覆盖范围。"}</p>
          </> : <p className="micro">{OD_IMPORT_AUDIT_SUMMARY.reason || "当前尚未取得可核验输入；只提供安全合成测试，不预填真实成功率。"}</p>}
          <p className="micro">完整质检分布、暂定阈值与覆盖限制见本轮受控数据审计报告。</p>
        </article>
        <article>
          <h3>从候选起终点推演道路路线</h3>
          <span className="dataset-badge">{isOdRoutePreview(active) ? "安全测试模式已启用" : "合成测试OD · 可操作"}</span>
          <p>使用合成起终点测试道路方向、车辆回放、时间轴和筛选。推演结果仅供演示。</p>
          <button className="accent" onClick={() => void open()} disabled={busy !== null || !active}>
            {busy === "od" ? "正在准备安全推演样例…" : "打开道路路径推演（合成测试OD）"}
          </button>
          {!active && <p className="micro" role="status">基础数据正在初始化，就绪后可打开道路路径推演。</p>}
          {busy && <button onClick={() => {
            revision.current++;
            pending.current?.abort();
            setBusy(null);
          }}>取消加载</button>}
          {error && <p role="alert">{readableError(error,"推演数据未能加载，无法切换演示。请检查连接后重试。")}</p>}
          <p className="micro">真实来源的聚合结果仍须完成最小群组、精度及发布授权审核；本入口不解除原有发布限制。</p>
        </article>
        <article>
          <h3>实际GPS轨迹回放</h3>
          <span className="dataset-badge">本版本未开放</span>
          <p>需要获准的中间定位点、坐标核验及道路匹配证明。不能把OD两端直线或道路推演标为实测轨迹。</p>
        </article>
      </div>
    </section>
  );
}
