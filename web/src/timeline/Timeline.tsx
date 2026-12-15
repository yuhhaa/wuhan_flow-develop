import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useLayoutEffect, useState } from "react";
import { Pause, Play, Repeat2, SkipBack } from "lucide-react";
import { passageLabel } from '../components/terminology';
import { clock } from "./clock";
import { useDemoWindow } from "../simulation/prebuiltReplay";
import { frameTime } from "../traffic/continuity";
import { useApp } from "../stores/app";

import styles from "./replayNotice.module.css";

function ReplayFailure() {
  const configId = useApp(s => s.active?.id)
  const failed = useDemoWindow(s => s.status === 'failed' && s.configId === configId ? s : null)
  if (!failed) return null
  const reason = failed.error.includes('摘要')
    ? '回放文件校验未通过，请核对文件后重试。'
    : '回放时段加载失败，请检查数据文件和连接后重试。'
  return (
    <div className={styles.notice} role="alert">
      <span>{reason}{failed.retained && '已保留可用画面。'}</span>
      <button type="button" onClick={failed.retry}>重试</button>
    </div>
  )
}

let clockFormatter: { zone: string; value: Intl.DateTimeFormat } | undefined;

export function displayTime(time: number) {
  const manifest = useApp.getState().manifest;
  if(time===86400&&manifest.coverage.end===86400 && !useApp.getState().active?.localObservations) return '24:00:00';
  if (clockFormatter?.zone !== manifest.timezone) {
    clockFormatter = {
      zone: manifest.timezone,
      value: new Intl.DateTimeFormat("zh-CN", {
        timeZone: manifest.timezone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
    };
  }
  return clockFormatter.value.format(manifest.time_origin_ms + time * 1000);
}
export function Timeline() {
  const [time, setTime] = useState(clock.time),
    [playing, setPlaying] = useState(clock.playing),
    [speed, setSpeed] = useState(clock.speed),
    [loop, setLoop] = useState(clock.loop);
  const manifest = useApp((s) => s.manifest);
  const observed=useApp(s=>!!s.active?.localObservations);
  const daily=useApp(s=>!!s.active?.odSchedule?.daily);
  const retained=useDemoWindow(s=>s.retained)
  const rendered=daily ? frameTime(time,retained) : time
  const isOd = !!useApp((s) => s.active?.odSchedule || s.active?.sourceType==='od_route_synthetic_validation');
  const filter = useApp((s) => s.filter),
    snapshot = useApp((s) => s.worldSnapshot);
  useLayoutEffect(() => {
    // The outgoing dispatch view restores the clock during layout cleanup,
    // after this component has rendered its initial controls.
    let last = -Infinity;
    function sync(t: number) {
      if (performance.now() - last > 100 || !clock.playing) {
        setTime(t);
        setPlaying(clock.playing);
        setSpeed(clock.speed);
        setLoop(clock.loop);
        last = performance.now();
      }
    }
    sync(clock.time);
    return clock.subscribe(sync);
  }, []);
  useEffect(
    () => clock.range(filter.start, filter.end),
    [filter.start, filter.end],
  );
  const tickLabel=(t:number)=>observed?(Math.floor(t/86400)>0?"+"+Math.floor(t/86400)+"日 ":"")+displayTime(t):displayTime(t).slice(0,5);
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
      {daily && <ReplayFailure />}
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
            {observed ? '批次回放' : daily && speed >= 900 ? '按时刻抽样' : '车流回放'}{" "}
            <i>{playing ? "播放中" : "已暂停"}</i>
          </span>
          <strong data-testid="replay-time">{displayTime(time)}</strong>
          <small>
            {new Intl.DateTimeFormat('sv-SE',{timeZone:manifest.timezone}).format(manifest.time_origin_ms+time*1000)} ·
            北京时间
          </small>
        </div>
      </div>
      <div className="timeline-track">
        <div className="timeline-meta">
          <span className={rendered !== time ? styles.rangeWhileHeld : undefined}>
            查询范围 {tickLabel(filter.start)} —{" "}
            {tickLabel(filter.end)}
          </span>
          {rendered !== time ? (
            <strong className={styles.held}>所选时刻数据未就绪 · 车辆位置停在 {displayTime(rendered)}</strong>
          ) : <span>
            {observed ? '定位记录 · 相邻点直线插值 · 缺失时段停止显示' : snapshot?.activity_index_status === 'failed' ? '统计文件未加载，趋势暂不可用。请重新选择回放日期。' : !snapshot || indexPending ? '正在读取全路网统计…' : uncovered ? '当前数据未覆盖该范围' : time >= filter.end ? '已到查询时段末端' : `全路网 · ${passageLabel(!!snapshot.stats.trips, !!snapshot.odCandidateMetrics)} ${trend[bucket]?.toLocaleString() ?? '—'} 次 / 5分钟`}
          </span>}
        </div>
        <svg
          viewBox="0 0 1000 35"
          preserveAspectRatio="none"
          aria-label="覆盖时段趋势"
        >
          <defs>
            <linearGradient id="wf-trend" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#53f2de" stopOpacity=".46" />
              <stop offset="1" stopColor="#2989fb" stopOpacity=".08" />
            </linearGradient>
          </defs>
          <path
            d={`M0,35 ${plotTrend.map((v, i) => `L${(i * 1000) / Math.max(1, plotTrend.length - 1)},${32 - (v / max) * 28}`).join(" ")} L1000,35 Z`}
            fill="url(#wf-trend)"
            fillOpacity={uncovered || indexPending ? 0 : 1}
          />
          <polyline
            points={plotTrend
              .map(
                (v, i) =>
                  `${(i * 1000) / Math.max(1, plotTrend.length - 1)},${32 - (v / max) * 28}`,
              )
              .join(" ")}
            fill="none"
            stroke={uncovered || indexPending ? "transparent" : "#56e8e2"}
            strokeWidth="1.5"
          />
        </svg>
        <input
          aria-label="回放游标"
          style={{ backgroundSize: `${100 * Math.max(0, Math.min(1,(time - filter.start) / Math.max(.001, filter.end - filter.start)))}% 4px` }}
          type="range"
          min={filter.start}
          max={filter.end - 0.001}
          step={observed?0.001:1}
          value={time}
          onChange={(e) => clock.seek(Number(e.target.value))}
        />
        <div className="timeline-ticks">
          <span>{tickLabel(filter.start)}</span>
          <span>
            覆盖 {tickLabel(manifest.coverage.start)}—
            {tickLabel(manifest.coverage.end)} · 游标与查询独立
          </span>
          <span>{tickLabel(filter.end)}</span>
        </div>
      </div>
      <div className="speed-controls">
        <FieldMenu
          aria-label="播放倍速"
          title={daily && speed >= 900 ? "按每帧到达的业务时刻显示已核验位置，跳过中间时刻。需要核对路段时请暂停。" : undefined}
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
        </FieldMenu>
        <button
          disabled={(isOd && !daily) || observed}
          title={observed ? "历史观测到末尾停止，请手动回到查询起点" : daily ? "仅循环当前合成回放时段，不跨日插值" : isOd ? "有限行程表到末尾暂停；请明确点击重新演示" : undefined}
          aria-label="循环播放"
          className={(!isOd || daily) && !observed && loop ? "selected" : ""}
          aria-pressed={(isOd && !daily) || observed ? false : loop}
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
