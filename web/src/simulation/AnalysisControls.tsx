import {FieldMenu} from '../components/FieldMenu'
import { useApp } from "../stores/app";
import { classLabels, energyLabels } from "../components/ui";
import type { Energy, VehicleClass } from "../contracts";
import { requestReplayDate, useReplayDate, useSimulation } from "./store";
export function AnalysisControls({compareDate = false}:{compareDate?:boolean}) {
  const { filter, setFilter, regions, manifest, active } = useApp();
  const { input, patch } = useSimulation();
  const replay = useReplayDate();
  const day = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(manifest.time_origin_ms);
  return (
    <div className="analysis-inputs">
      <label className="field-label">
        模拟日期
        <input
          aria-label="分析日期"
          type="date"
          value={compareDate ? replay.pendingDate ?? day : input.date}
          disabled={compareDate && !active?.odSchedule?.daily}
          onChange={(e) => compareDate ? void requestReplayDate(e.target.value) : patch({ date: e.target.value })}
        />
        <small>
          {compareDate ? replay.status==="loading" ? "正在切换日期，当前生效 " : replay.error || "当前生效 " : "改日期后需运行交通情景；当前数据 "}{day}
        </small>
      </label>
      <label className="field-label">
        分析区域
        <FieldMenu
          aria-label="分析区域"
          value={filter.regions[0] || ""}
          onChange={(e) =>
            setFilter({ regions: e.target.value ? [e.target.value] : [] })
          }
        >
          <option value="">当前数据覆盖范围</option>
          {regions.map((r) => (
            <option key={r.properties.code} value={r.properties.code}>
              {r.properties.name}
            </option>
          ))}
        </FieldMenu>
      </label>
      <label className="field-label">
        车辆类别
        <FieldMenu
          aria-label="分析车型"
          value={filter.classes.length === 1 ? filter.classes[0] : ""}
          onChange={(e) =>
            setFilter({
              classes: e.target.value
                ? [e.target.value as VehicleClass]
                : ["light", "medium", "heavy", "unknown"],
            })
          }
        >
          <option value="">全部车型</option>
          {Object.entries(classLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </FieldMenu>
      </label>
      <label className="field-label">
        能源类别
        <FieldMenu
          aria-label="分析能源"
          value={filter.energies.length === 1 ? filter.energies[0] : ""}
          onChange={(e) =>
            setFilter({
              energies: e.target.value
                ? [e.target.value as Energy]
                : ["electric", "fuel", "unknown"],
            })
          }
        >
          <option value="">全部能源</option>
          {Object.entries(energyLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </FieldMenu>
      </label>
      <label className="field-label">
        开始时刻（小时）
        <input
          aria-label="分析开始小时"
          type="number"
          min="0"
          max="23.99"
          step="0.5"
          value={filter.start / 3600}
          onChange={(e) => {
            const t = Number(e.target.value) * 3600;
            if (t >= 0 && t < filter.end) setFilter({ start: t });
          }}
        />
      </label>
      <label className="field-label">
        结束时刻（小时，24 为次日00:00）
        <input
          aria-label="分析结束小时"
          type="number"
          min="0.01"
          max="24"
          step="0.5"
          value={filter.end / 3600}
          onChange={(e) => {
            const t = Number(e.target.value) * 3600;
            if (t > filter.start && t <= manifest.coverage.end)
              setFilter({ end: t });
          }}
        />
      </label>
    </div>
  );
}
