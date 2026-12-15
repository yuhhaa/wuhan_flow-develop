import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { activateConfiguration, useApp } from "../stores/app";
import { loadDefaultDemo } from "../simulation/prebuiltReplay";
import { defaultDailyInput } from "../simulation/daily";
import { useSaved, timeRange } from "../datasets/saved";
import { restoreDailyInput, cancelReplayDate } from "../simulation/store";
import type { Configuration } from "../datasets/configuration";

/** One demo entry. Old synthetic datasets are not alternate playback modes. */
export function DemoDatasetSwitch({
  selector = false,
}: {
  selector?: boolean;
}) {
  const entries = useSaved((s) => s.entries).filter((e) => !!e.config);
  const active = useApp((s) => s.active),
    roads = useApp((s) => s.roads),
    navigate = useNavigate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const run = async (batch?: Configuration) => {
    if (busy) return;
    const abort = new AbortController();
    task.current = abort;
    setBusy(true);
    setError("");
    try {
      const previous = useApp.getState().active;
      cancelReplayDate();
      let regions = useApp.getState().referenceRegions;
      if (!batch && !regions.length) {
        const response = await fetch("/geo/regions.geojson", {
          signal: abort.signal,
        });
        if (!response.ok) throw Error();
        regions = (await response.json()).features;
        if (abort.signal.aborted) return;
        useApp.setState({ referenceRegions: regions });
      }
      const config =
        batch ??
        (await loadDefaultDemo(
          roads || { type: "FeatureCollection", features: [] },
          regions,
          abort.signal,
          restoreDailyInput(),
          { paired: false },
        ));
      if (abort.signal.aborted || useApp.getState().active !== previous) return;
      await activateConfiguration(config, { signal: abort.signal });
      if (useApp.getState().active === config)
        navigate(`/workspace?dataset=${config.manifest.dataset_id}`);
    } catch {
      if (!abort.signal.aborted)
        setError("切换失败，原数据保留。请检查回放文件后重试。");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  return (
    <div className="demo-switch">
      {selector ? (
        <>
          <FieldMenu
            aria-label="回放数据源"
            disabled={busy}
            value={active?.odSchedule?.daily ? "city" : (active?.id ?? "")}
            onChange={(e) => {
              const key = e.target.value;
              if (key === "import") {
                navigate("/datasets#table-import");
                return;
              }
              const batch = entries.find((v) => v.id === key)?.config;
              if (key === "city" || batch) void run(batch);
            }}
          >
            <option value="city">
              城市模拟车流 · {restoreDailyInput().fleet.toLocaleString()} 辆
            </option>
            {!active?.odSchedule?.daily &&
              !entries.some((e) => e.id === active?.id) && (
                <option value={active?.id ?? ""} disabled>
                  {active?.name ?? "尚未加载"}
                </option>
              )}
            <optgroup label="数据管理导入的轨迹批次">
              {entries.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ·{" "}
                  {e.config?.localObservations
                    ? e.id.slice(-8)
                    : e.id.slice(0, 8)}{" "}
                  · {e.coverage}
                </option>
              ))}
            </optgroup>
            <option value="import">从数据管理导入…</option>
          </FieldMenu>
          {active && (
            <small>
              {active.odSchedule?.daily ? "城市模拟车流" : active.name} ·
              北京时间
              <br />
              {timeRange(active.manifest)}
            </small>
          )}
          <Link to="/datasets#table-import">导入与管理批次</Link>
        </>
      ) : (
        <button disabled={busy} onClick={() => void run()}>
          {busy
            ? "正在生成车流…"
            : active?.odSchedule?.presentation
              ? "重新生成车流演示"
              : active?.localObservations
                ? "返回合成车流演示"
                : "进入车流演示"}
        </button>
      )}
      {busy && (
        <button
          onClick={() => {
            task.current?.abort();
            setBusy(false);
          }}
        >
          {selector ? "取消切换" : "取消生成"}
        </button>
      )}
      {!selector && (
        <small>
          全天合成模拟 · {defaultDailyInput.fleet.toLocaleString()} 辆 ·
          北京时间
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
