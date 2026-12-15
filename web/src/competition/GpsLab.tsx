import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./lab.css";

interface GpsResult {
  canonical?: { parquetUncompressedBytes: number };
  audit: {
    input_rows: number;
    accepted_unique_observations: number;
    quarantined_rows: number;
    duplicate_rows_removed: number;
    fragments: number;
    unknown_speed: number;
  };
  methods: {
    method: string;
    bytes: number;
    encodeMs: number;
    decodeMs: number;
    p95ProjectedM: number;
    speedMaeKmh: number | null;
    candidates: Record<
      string,
      { decodedMissing: number; decodedExtra: number; queryMs: number }
    >;
  }[];
  windows: Record<string, Record<string, number>>;
  profile: { observed: number[][]; restored: number[][] };
}
interface Job {
  status: string;
  configured?: boolean;
  liveIndex?: boolean;
  source?: string;
  report?: GpsResult;
  quality?: { input: number; accepted: number; rejected: number };
}
const kinds: Record<string, string> = {
  low: "低速",
  region: "登记格网转换",
  turn: "转向",
  motion: "运动状态",
  segment: "连续片段",
};
function Trace({ profile }: { profile: GpsResult["profile"] }) {
  const [i, setI] = useState(0),
    [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setI((v) => (v + 1) % profile.observed.length),
      120,
    );
    return () => clearInterval(timer);
  }, [playing, profile]);
  const all = [...profile.observed, ...profile.restored],
    xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  const minX = Math.min(...xs),
    minY = Math.min(...ys),
    width = Math.max(...xs) - minX || 1,
    height = Math.max(...ys) - minY || 1;
  const scale = Math.min(600 / width, 110 / height);
  const point = (p: number[]) => [
    15 + (p[0] - minX) * scale,
    130 - (p[1] - minY) * scale,
  ];
  return (
    <figure>
      <figcaption>
        合成观测与 B4 恢复 · 首个连续片段的局部投影（等比例）
      </figcaption>
      <svg viewBox="0 0 630 145" aria-label="合成观测和恢复轨迹">
        {[profile.observed, profile.restored].map((s, j) => (
          <g key={j}>
            <polyline
              points={s.map((p) => point(p).join(",")).join(" ")}
              fill="none"
              stroke={j ? "#ffcb80" : "#73d7de"}
              strokeWidth={j ? 1.8 : 4}
            />
            <circle
              cx={point(s[i])[0]}
              cy={point(s[i])[1]}
              r={j ? 3 : 5}
              fill={j ? "#ffcb80" : "#73d7de"}
            />
          </g>
        ))}
      </svg>
      <div className="lab-controls">
        <button onClick={() => play(!playing)}>
          {playing ? "暂停观测回放" : "回放合成观测"}
        </button>
        <input
          aria-label="观测序号"
          type="range"
          min={0}
          max={profile.observed.length - 1}
          value={i}
          onChange={(e) => {
            play(false);
            setI(+e.target.value);
          }}
        />
        <small>第 {i + 1} 点 · 青色原始 / 金色恢复</small>
      </div>
    </figure>
  );
}
export function GpsLab() {
  const [open, setOpen] = useState(false),
    [result, setResult] = useState<GpsResult | null>(null),
    [job, setJob] = useState<Job | null>(null),
    [error, setError] = useState("");
  const [hour, setHour] = useState("0"),
    [kind, setKind] = useState("low"),
    [sending, setSending] = useState(false);
  const [jobRevision,refreshJob]=useState(0);
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await fetch("/api/competition/gps/", { signal: ac.signal });
        if (!r.ok) return;
        const j: Job = await r.json();
        if (!ac.signal.aborted) {
          setJob(j);
          if (j.report) setResult(j.report);
          if(j.status === "running") timer = setTimeout(poll, 600);
        }
      } catch {
        /* Static hosting only has the bundled experiment. */
      }
    };
    void poll();
    return () => { ac.abort();clearTimeout(timer); };
  }, [open,jobRevision]);
  useEffect(()=>{
    if(!open)return;
    const ac=new AbortController();
    fetch("/competition/gps-synthetic.json", { signal: ac.signal })
      .then((r) => r.json())
      .then((v) => {
        if (!ac.signal.aborted) setResult(existing=>existing??v);
      })
      .catch(() => {
        if (!ac.signal.aborted) setError("合成实验记录未能加载，暂时无法查看对照曲线。请检查本地文件后重新打开。");
      });
    return () => ac.abort();
  }, [open]);
  const [answer, setAnswer] = useState("");
  const query = async () => {
    setSending(true);
    setAnswer("");
    try {
      const r = await fetch("/api/competition/gps/query/" + kind + "/" + hour, {
        method: "POST",
      });
      if (!r.ok) throw Error();
      setAnswer(
        kinds[kind] +
          " · " +
          hour +
          "–" +
          (+hour + 1) +
          " 小时，本机索引返回 " +
          (await r.json()).count +
          " 项",
      );
    } catch {
      setAnswer("本机索引未返回结果，暂时无法确认命中数。请检查本机服务后重试。");
    } finally {
      setSending(false);
    }
  };
  const submit = async (action: string) => {
    setSending(true);
    setError("");
    try {
      const r = await fetch("/api/competition/gps/" + action, {
        method: "POST",
      });
      if (!r.ok) throw Error();
      const data = await r.json();
      setJob((v) => ({ ...v, ...data }));
      refreshJob(v=>v+1);
    } catch {
      setError("本机处理服务未响应，无法确认任务状态。请检查本机服务后重试。");
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="content-card wf-lab">
      <div className="lab-head">
        <div>
          <h2>GPS 处理与恢复</h2>
          <p>本机导入、质量检查、编码对照与候选查询</p>
        </div>
        <div>
          <Link to="/routing">打开货运路径规划</Link>{" "}
          <button onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "收起 GPS 处理" : "打开 GPS 处理"}
          </button>
        </div>
      </div>
      {open && (
        <>
          <div className="lab-controls">
            {job && (
              <button
                disabled={sending || job.status === "running"}
                onClick={() => void submit("synthetic")}
              >
                重新运行合成实验
              </button>
            )}
            {job && (
              <button
                disabled={sending || job.status === "running"}
                onClick={() => void submit("choose")}
              >
                选择本机 GPS 文件
              </button>
            )}
            {job?.configured && (
              <button
                disabled={sending || job.status === "running"}
                onClick={() => void submit("import")}
              >
                导入本机授权 GPS
              </button>
            )}
            {job?.status === "running" && (
              <button onClick={() => void submit("cancel")}>
                取消本机任务
              </button>
            )}
          </div>
          <p role="status">
            {error ||
              (job?.status === "running"
                ? "本机正在编码、恢复并重查候选…"
                : job?.status === "failed"
                  ? "本机处理未正常结束，无法确认恢复结果。请核对输入字段和本机运行环境后重试。"
                  : job?.quality
                    ? `本机导入完成：输入 ${job.quality.input}，通过 ${job.quality.accepted}，隔离 ${job.quality.rejected}。恢复记录、候选起终点、道路关联和地图回放仅保存在本机。`
                    : "")}
          </p>
          <details>
            <summary>导入自己的授权文件</summary>
            <p>本机处理结果位于 private/competition 中相应任务的 review 目录。</p>
            <p>
              点击“选择本机 GPS 文件”，在系统窗口选择并确认 WGS84。默认时间为
              UTC 微秒，速度为 km/h。支持 CSV、CSV.GZ 和
              Parquet。也可启动本机服务前指定
              WF_GPS_INPUT、WF_GPS_CRS=WGS84，可用 WF_GPS_MAPPING
              指定字段映射。映射字段包括匿名车辆、UTC
              时间、经纬度、分段、速度及有效标记。研究模式以 WF_GPS_RESEARCH=1 启动。网页只接收处理计数；下方可交互曲线始终来自固定合成实验。
            </p>
          </details>
          {result && (
            <>
              <h3>固定合成 GPS 实验</h3>
              <p>
                输入 {result.audit.input_rows} 行 · 有效{" "}
                {result.audit.accepted_unique_observations} · 隔离{" "}
                {result.audit.quarantined_rows} · 去重{" "}
                {result.audit.duplicate_rows_removed} · {result.audit.fragments}{" "}
                段 · 未知速度 {result.audit.unknown_speed} 点
                {result.canonical && (
                  <>
                    {" "}
                    · 无压缩规范 Parquet{" "}
                    {result.canonical.parquetUncompressedBytes.toLocaleString()}{" "}
                    B
                  </>
                )}
              </p>
              <table>
                <thead>
                  <tr>
                    {[
                      "方法",
                      "完整包 B",
                      "编码 ms",
                      "解码 ms",
                      "位置误差第 95 百分位（米）",
                      "速度平均绝对误差（km/h）",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.methods.map((m, j) => (
                    <tr key={m.method}>
                      <th>
                        {
                          [
                            "标准列式文件",
                            "无损差分",
                            "普通量化与索引",
                            "联合编码",
                          ][j]
                        }
                      </th>
                      {[
                        m.bytes,
                        m.encodeMs,
                        m.decodeMs,
                        m.p95ProjectedM,
                        m.speedMaeKmh,
                      ].map((v, k) => (
                        <td key={k}>
                          {v === null ? "—" : k ? v.toFixed(2) : v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <Trace profile={result.profile} />
              <div className="lab-controls">
                <label>
                  候选类别{" "}
                  <FieldMenu
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    {Object.entries(kinds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </FieldMenu>
                </label>
                <label>
                  样例开始后{" "}
                  <FieldMenu
                    value={hour}
                    onChange={(e) => setHour(e.target.value)}
                  >
                    {Object.keys(result.windows).map((h) => (
                      <option value={h} key={h}>
                        {h}–{+h + 1} 小时
                      </option>
                    ))}
                  </FieldMenu>
                </label>
                <strong>命中 {result.windows[hour][kind]} 项</strong>
                {job?.liveIndex && (
                  <button
                    disabled={sending || job.status === "running"}
                    onClick={() => void query()}
                  >
                    查询本机合成索引
                  </button>
                )}
                <output>{answer}</output>
              </div>
              <p>
                窗口计数来自本机联合编码索引。全时段重提取与源候选相比，缺失{" "}
                {result.methods[3].candidates[kind].decodedMissing} 项，新增{" "}
                {result.methods[3].candidates[kind].decodedExtra}{" "}
                项。低速与格网事件只表示观测候选。
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
