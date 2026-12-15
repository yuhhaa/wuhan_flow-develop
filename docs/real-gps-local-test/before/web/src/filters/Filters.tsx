import {readableError} from "../components/terminology";
import { operationLabels } from "./dictionaries";
import { useEffect, useRef, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useApp } from "../stores/app";
import { Section, Chips, energyLabels, classLabels } from "../components/ui";
import { RegionSelector } from "./RegionSelector";
import { displayTime } from "../timeline/Timeline";
import { activateOdRoutePreview, isOdRoutePreview, OD_PREVIEW_DATES } from "../providers/OdRoutePreviewProvider";
import {
  cancelReplayDate,
  requestReplayDate,
  useReplayDate,
} from "../simulation/store";
export function Filters() {
  const replay = useReplayDate();
  const filter = useApp((s) => s.filter), setFilter = useApp((s) => s.setFilter),
    reset = useApp((s) => s.reset), manifest = useApp((s) => s.manifest),
    options = useApp((s) => s.options), regions = useApp((s) => s.regions),
    active = useApp((s) => s.active);
  const od = isOdRoutePreview(active);
  const [odPending, setOdPending] = useState<string | null>(null);
  const [odLoading, setOdLoading] = useState(false);
  const [odError, setOdError] = useState("");
  const odRequest = useRef(0), odAbort = useRef<AbortController | null>(null);
  useEffect(() => () => {
    odRequest.current++;
    odAbort.current?.abort();
  }, []);
  useEffect(() => {
    if (!od) {
      odRequest.current++;
      odAbort.current?.abort();
      setOdPending(null);
      setOdLoading(false);
      setOdError("");
    }
  }, [od]);
  const resetFilters = () => {
    odRequest.current++;
    odAbort.current?.abort();
    setOdPending(null);
    setOdLoading(false);
    setOdError("");
    reset();
  };
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: manifest.timezone,
  }).format(manifest.time_origin_ms);
  const changeOdDate = async (value: string) => {
    const request = ++odRequest.current;
    odAbort.current?.abort();
    setOdPending(value);
    setOdError("");
    setOdLoading(false);
    if (!OD_PREVIEW_DATES.includes(value)) {
      setOdError("候选OD无记录：该日期没有安全测试样例，仍保留上一有效日期。真实候选日期须按实际源记录核验。");
      return;
    }
    const task = new AbortController();
    odAbort.current = task;
    setOdLoading(true);
    try {
      await activateOdRoutePreview(value, task.signal);
      if (request !== odRequest.current || task.signal.aborted) return;
      setOdPending(null);
    } catch (e) {
      if (request === odRequest.current && !task.signal.aborted)
        setOdError(e instanceof Error ? e.message : "推演样例日期加载失败，原数据保留。");
    } finally {
      if (request === odRequest.current) setOdLoading(false);
    }
  };
  const times = Array.from(
    {
      length:
        Math.ceil((manifest.coverage.end - manifest.coverage.start) / 300) + 1,
    },
    (_, i) =>
      Math.min(manifest.coverage.end, manifest.coverage.start + i * 300),
  );
  return (
    <aside className="filters panel">
      <div className="panel-title">
        <h2>
          <SlidersHorizontal size={16} />
          查询条件
        </h2>
        <button aria-label="重置所有筛选" onClick={resetFilters}>
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="filter-scroll">
        <Section title="分析范围">
          <RegionSelector />
        </Section>
        <Section title="回放日期与查询时段">
          <input
            ref={(input) => {
              if (input && import.meta.env.DEV)
                Object.assign(input, { __wuhanReplayDate: useReplayDate });
            }}
            aria-label="回放日期"
            type="date"
            value={od ? odPending ?? date : replay.pendingDate ?? date}
            disabled={!od && !active?.odSchedule?.daily}
            onChange={(e) => void (od ? changeOdDate(e.target.value) : requestReplayDate(e.target.value))}
          />
          {od && <p className="micro">合成测试OD日期 · 非真实观测。可用：{OD_PREVIEW_DATES.join("、")}。</p>}
          {od && odLoading && <p className="micro" role="status">正在加载 {odPending}，当前仍显示 {date}。<button onClick={() => {
            odRequest.current++;
            odAbort.current?.abort();
            setOdPending(null);
            setOdLoading(false);
          }}>取消推演日期加载</button></p>}
          {od && odError && <p className="micro" role="alert">{readableError(odError,"推演数据读取失败，请重试。")} 当前生效：{date}</p>}
          <div className="time-range">
            <label>
              起始
              <select
                aria-label="查询起始"
                value={filter.start}
                onChange={(e) => {
                  const start = Number(e.target.value);
                  setFilter({ start, end: Math.max(start + 300, filter.end) });
                }}
              >
                {times.slice(0, -1).map((t) => (
                  <option key={t} value={t}>
                    {displayTime(t).slice(0, 5)}
                  </option>
                ))}
              </select>
            </label>
            <span>—</span>
            <label>
              结束
              <select
                aria-label="查询结束"
                value={filter.end}
                onChange={(e) => setFilter({ end: Number(e.target.value) })}
              >
                {times
                  .filter((t) => t > filter.start)
                  .map((t) => (
                    <option key={t} value={t}>
                      {displayTime(t).slice(0, 5)}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <p className="micro">UTC+8 · 起始含、结束不含</p>
          {!od && replay.status === "loading" && (
            <p className="micro" role="status">
              正在加载 {replay.pendingDate}，当前仍显示 {date}。
              <button onClick={cancelReplayDate}>取消日期加载</button>
            </p>
          )}
          {!od && replay.error && (
            <p className="micro" role="alert">
              {replay.error} · 当前显示 {date}
              {replay.status === "failed" && replay.pendingDate && (
                <button
                  onClick={() => void requestReplayDate(replay.pendingDate!)}
                >
                  重试日期加载
                </button>
              )}
            </p>
          )}
        </Section>
        <Section title="能源类型" note={od ? "未知 · 无核验属性" : "合成属性"}>
          <Chips
            values={od ? ["unknown"] : options.energies}
            selected={filter.energies}
            labels={energyLabels}
            onChange={(energies) => setFilter({ energies })}
          />
        </Section>
        <Section title="车辆类别">
          <button
            className="filter-all"
            onClick={() => setFilter({ classes: od ? ["unknown"] : [...options.classes] })}
          >
            全部车型
          </button>
          <Chips
            values={od ? ["unknown"] : options.classes}
            selected={filter.classes}
            labels={classLabels}
            onChange={(classes) => setFilter({ classes })}
          />
        </Section>
        <Section title="运行模式" note={od ? "无观测分类" : "片段属性"}>
          <button
            className="filter-all"
            onClick={() => setFilter({ operations: od ? ["unknown"] : [...options.operations] })}
          >
            全部模式
          </button>
          <Chips
            values={od ? ["unknown"] : options.operations}
            selected={filter.operations}
            labels={operationLabels}
            onChange={(operations) => setFilter({ operations })}
          />
          <p className="micro">
            {od ? "OD候选没有可信能源、车型和观测运行模式；不从VIN、POI或推演速度补造属性。当前运动速度为路网参数估算。" : active?.odSchedule
              ? "按演示速度曲线划分；停留不表示实测怠速。未分类无记录时返回空结果。"
              : "合成规则设定，不表示发动机状态或驾驶风险。"}
          </p>
        </Section>
        <div className="filter-summary">
          <span className="eyebrow">当前查询</span>
          <p>
            {filter.regions.length
              ? filter.regions
                  .map(
                    (code) =>
                      regions.find((r) => r.properties.code === code)
                        ?.properties.name || code,
                  )
                  .join("、")
              : "当前数据覆盖范围"}{" "}
            · {filter.energies.length} 类能源
            <br />
            {filter.classes.length} 类车型 · {filter.operations.length} 类模式
          </p>
          <button onClick={resetFilters}>重置全部条件</button>
        </div>
      </div>
    </aside>
  );
}
