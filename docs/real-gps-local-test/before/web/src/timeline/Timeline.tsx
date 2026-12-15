import { useEffect, useState } from "react";
import { Pause, Play, Repeat2, SkipBack } from "lucide-react";
import { passageLabel } from '../components/terminology';
import { clock } from "./clock";
import { useApp } from "../stores/app";

export function displayTime(time: number) {
  const manifest = useApp.getState().manifest;
  if(time===86400&&manifest.coverage.end===86400) return '24:00:00';
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: manifest.timezone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(manifest.time_origin_ms + time * 1000);
}
export function Timeline() {
  const [time, setTime] = useState(clock.time),
    [playing, setPlaying] = useState(clock.playing),
    [speed, setSpeed] = useState(clock.speed),
    [loop, setLoop] = useState(clock.loop);
  const manifest = useApp((s) => s.manifest);
  const isOd = !!useApp((s) => s.active?.odSchedule || s.active?.sourceType==='od_route_synthetic_validation');
  const filter = useApp((s) => s.filter),
    snapshot = useApp((s) => s.worldSnapshot);
  useEffect(() => {
    let last = 0;
    return clock.subscribe((t) => {
      if (performance.now() - last > 100 || !clock.playing) {
        setTime(t);
        setPlaying(clock.playing);
        last = performance.now();
      }
    });
  }, []);
  useEffect(
    () => clock.range(filter.start, filter.end),
    [filter.start, filter.end],
  );
  const indexPending = snapshot?.activity_index_status === "loading" || snapshot?.activity_index_status === "failed";
  const trend = indexPending ? [] : snapshot?.stats.trend || [],
    windowTrend = trend.slice(filter.start / 300, filter.end / 300),
    plotTrend =
      windowTrend.length === 1 ? [windowTrend[0], windowTrend[0]] : windowTrend,
    max = Math.max(1, ...plotTrend);
  const bucket = Math.floor(time / 300);
  const uncovered = snapshot?.selection_state === 'no_coverage' || (!snapshot?.odCandidateMetrics && snapshot?.stats.vehicles.status === 'unconfigured');
  return (
    <footer className="timeline panel">
      <div className="play-controls">
        <button
          aria-label={isOd ? "重新演示" : "回到查询起点"}
          onClick={() => {
            if (isOd) clock.pause();
            clock.seek(filter.start);
          }}
        >
          <SkipBack size={17} />
          {isOd && <small>重演</small>}
        </button>
        <button
          className="play-button"
          aria-label={playing ? "暂停回放" : "播放回放"}
          onClick={() => (playing ? clock.pause() : clock.play())}
        >
          {playing ? <Pause size={19} /> : <Play size={19} />}
        </button>
        <div className="replay-time">
          <span>
            车流回放{" "}
            <i>{playing ? "播放中" : "已暂停"}</i>
          </span>
          <strong data-testid="replay-time">{displayTime(time)}</strong>
          <small>
            {new Intl.DateTimeFormat('sv-SE',{timeZone:manifest.timezone}).format(manifest.time_origin_ms+time*1000)} ·
            UTC+8
          </small>
        </div>
      </div>
      <div className="timeline-track">
        <div className="timeline-meta">
          <span>
            查询范围 {displayTime(filter.start).slice(0, 5)} —{" "}
            {displayTime(filter.end).slice(0, 5)}
          </span>
          <span>
            {snapshot?.activity_index_status === 'failed' ? '全路网统计读取失败' : !snapshot || indexPending ? '正在读取全路网统计…' : uncovered ? '当前数据未覆盖该范围' : time >= filter.end ? '已到查询时段末端' : `全路网 · ${passageLabel(!!snapshot.stats.trips, !!snapshot.odCandidateMetrics)} ${trend[bucket]?.toLocaleString() ?? '—'} 次 / 5分钟`}
          </span>
        </div>
        <svg
          viewBox="0 0 1000 35"
          preserveAspectRatio="none"
          aria-label="覆盖时段趋势"
        >
          <path
            d={`M0,35 ${plotTrend.map((v, i) => `L${(i * 1000) / Math.max(1, plotTrend.length - 1)},${32 - (v / max) * 28}`).join(" ")} L1000,35 Z`}
            fill="#40DCEB"
            fillOpacity={indexPending ? 0 : .11}
          />
          <polyline
            points={plotTrend
              .map(
                (v, i) =>
                  `${(i * 1000) / Math.max(1, plotTrend.length - 1)},${32 - (v / max) * 28}`,
              )
              .join(" ")}
            fill="none"
            stroke={uncovered || indexPending ? "transparent" : "#40DCEB"}
            strokeWidth="1.5"
          />
        </svg>
        <input
          aria-label="回放游标"
          type="range"
          min={filter.start}
          max={filter.end - 0.001}
          step={1}
          value={time}
          onChange={(e) => clock.seek(Number(e.target.value))}
        />
        <div className="timeline-ticks">
          <span>{displayTime(filter.start).slice(0, 5)}</span>
          <span>
            覆盖 {displayTime(manifest.coverage.start).slice(0, 5)}—
            {displayTime(manifest.coverage.end).slice(0, 5)} · 游标与查询独立
          </span>
          <span>{displayTime(filter.end).slice(0, 5)}</span>
        </div>
      </div>
      <div className="speed-controls">
        <select
          aria-label="播放倍速"
          value={speed}
          onChange={(e) => {
            clock.speed = Number(e.target.value);
            setSpeed(clock.speed);
          }}
        >
          {[1, 5, 10, 20, 60,300,900].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <button
          disabled={isOd}
          title={isOd ? "有限行程表到末尾暂停；请明确点击重新演示" : undefined}
          aria-label="循环播放"
          className={!isOd && loop ? "selected" : ""}
          aria-pressed={isOd ? false : loop}
          onClick={() => {
            clock.loop = !loop;
            setLoop(clock.loop);
          }}
        >
          <Repeat2 size={18} />
          <span>循环</span>
        </button>
      </div>
    </footer>
  );
}
