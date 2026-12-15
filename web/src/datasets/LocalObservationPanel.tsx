import { useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { create } from "zustand";
import {
  selectedObservations,
  type LocalObservation,
} from "./localObservations";
import { clock } from "../timeline/clock";
import { useApp } from "../stores/app";
import { timeRange } from "./saved";

export const useObservationDisplay = create<{
  points: boolean;
  setPoints: (v: boolean) => void;
}>((set) => ({ points: true, setPoints: (points) => set({ points }) }));
const subscribe = (fn: () => void) => clock.subscribe(fn);
export function LocalObservationPanel() {
  const config = useApp((s) => s.active);
  const points = useObservationDisplay((s) => s.points),
    setPoints = useObservationDisplay((s) => s.setPoints);
  const time = useSyncExternalStore(subscribe, () => Math.floor(clock.time));
  const snapshot = useApp((s) => s.worldSnapshot);
  const visible = useMemo(() => {
    if (!config?.localObservations || !snapshot) return [];
    return selectedObservations(config, snapshot.filter);
  }, [config, snapshot]);
  const [expanded, showRecords] = useState(false);
  const [limit, setLimit] = useState(100);
  const tokens = useMemo(
    () => [...new Set(visible.map((p) => p.vehicle_token))],
    [visible],
  );
  if (!config?.localObservations) return null;
  const data = config.localObservations;
  const now = config.manifest.time_origin_ms + time * 1000;

  const observed = visible.reduce<LocalObservation | undefined>(
    (last, p) =>
      p.t_us / 1000 <= now && (!last || p.t_us > last.t_us) ? p : last,
    undefined,
  );
  const format = (ms: number) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(ms);
  return (
    <aside className="panel local-observation-panel" aria-label={config.name}>
      <h2>{config.name}</h2>
      <p>批次 {config.id.slice(-8)} · 仅本机会话</p>
      <strong>
        {visible.length} / {data.observations.length} 个原始观测点 ·{" "}
        {tokens.length} 辆匿名车
      </strong>
      <p>
        {tokens.slice(0, 8).join("、")}
        {tokens.length > 8 ? "…" : ""}
      </p>
      <p>{timeRange(config.manifest)}</p>
      <p>当前回放 {format(now)}</p>
      <p>
        {data.crs === "unknown"
          ? "坐标基准未核验，源经纬度未转换。"
          : "来源声明 WGS84。"}
        底图仅作位置参考。
      </p>
      <label>
        <input
          type="checkbox"
          checked={points}
          onChange={(e) => setPoints(e.target.checked)}
        />
        显示原始观测点
      </label>
      <p>
        线条表示相邻观测的直线插值。超过 60
        秒、源片段断开或异常位移时停止连线。断点 {data.gaps.length} 处。
      </p>
      <details onToggle={(e) => showRecords(e.currentTarget.open)}>
        <summary>查看原始观测记录</summary>
        <p>
          最近已采集点{" "}
          {observed ? format(Date.parse(observed.observed_at)) : "尚无观测"}
        </p>
        <div className="local-observation-records">
          <table>
            <thead>
              <tr>
                <th>匿名车</th>
                <th>采集时间</th>
                <th>分析速度 km/h</th>
                <th>航向 °</th>
              </tr>
            </thead>
            <tbody>
              {expanded &&
                visible.slice(0, limit).map((p, i) => (
                  <tr key={i}>
                    <td>{p.vehicle_token}</td>
                    <td>{format(Date.parse(p.observed_at))}</td>
                    <td>{p.analysis_speed_kmh?.toFixed(1) ?? "缺失"}</td>
                    <td>{p.heading ?? "缺失"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {limit < visible.length && (
            <button onClick={() => setLimit(limit + 100)}>再显示 100 条</button>
          )}
        </div>
      </details>
      <p>车型、能源与原设备速度未核验，碳排放尚未计算。</p>
      <p>
        刷新页面后请重新导入本机文件。
        <Link to="/datasets#table-import">返回数据管理</Link>
        {config.manifest.source_kind === "observed" &&
          import.meta.env.VITE_LOCAL_GPS_TEST && (
            <>
              <br />
              <Link to="/datasets#advanced-data">
                查看主样本的离线压缩与候选 OD 结果
              </Link>
            </>
          )}
      </p>
    </aside>
  );
}
