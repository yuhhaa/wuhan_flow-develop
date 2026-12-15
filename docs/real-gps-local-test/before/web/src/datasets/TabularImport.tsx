import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  parseTabular,
  suggestMapping,
  validateTabular,
  type Row,
  type TabularOptions,
} from "./tabular";
import {
  buildConfiguration,
  fieldNames,
  MAX_FILE_BYTES,
  trustedAssets,
  digestText,
  type Draft,
  type Mapping,
} from "./configuration";
import { useApp, activateConfiguration } from "../stores/app";
import { useSaved } from "./saved";
import { PreviewPanel } from "./PreviewPanel";
import {readableError,fieldLabels} from "../components/terminology";
export function TabularImport() {
  const [file, setFile] = useState<File | null>(null),
    [text, setText] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [mapping, setMapping] = useState<Mapping | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [message, setMessage] = useState(""),
    [stage, setStage] = useState("选择数据源"),
    [warningsAccepted, setWarningsAccepted] = useState(false);
  const [options, setOptions] = useState<TabularOptions>({
    origin: "2026-09-22T08:00",
    timeUnit: "seconds",
    speedUnit: "kmh",
    crsConfirmed: false,
  });
  const task = useRef<AbortController | null>(null),
    revision = useRef(0),
    navigate = useNavigate();
  useEffect(
    () => () => {
      task.current?.abort();
      revision.current++;
    },
    [],
  );
  const cancel = () => {
    task.current?.abort();
    revision.current++;
    setStage("已取消");
    setMessage("已取消草稿处理；当前数据集未改变");
  };
  const invalidate = () => {
    task.current?.abort();
    revision.current++;
    setDraft(null);
    setWarningsAccepted(false);
    setStage("字段映射");
  };
  const choose = async (f: File) => {
    invalidate();
    const token = revision.current;
    setFile(f);
    setRows([]);
    setMapping(null);
    setText("");
    setMessage("");
    setStage("解析文件");
    try {
      if (f.size > MAX_FILE_BYTES) throw Error("文件超过32 MiB");
      if (!/\.(csv|json|geojson)$/i.test(f.name))
        throw Error("此入口仅支持 CSV、结构化 JSON、轨迹 GeoJSON");
      const content = await f.text();
      if (token !== revision.current) return;
      const parsed = parseTabular(content, f.name);
      if (!parsed.length) throw Error("文件为空");
      setRows(parsed);
      setText(content);
      setMapping(suggestMapping(parsed));
      setStage("字段映射");
    } catch (e) {
      if (token === revision.current) {
        setStage("解析失败");
        setMessage((e as Error).message);
      }
    }
  };
  const validate = async () => {
    if (!mapping) return;
    invalidate();
    const token = revision.current,
      abort = new AbortController();
    task.current = abort;
    setStage("校验中");
    setMessage("");
    try {
      const result = await validateTabular(
        text,
        rows,
        mapping,
        options,
        abort.signal,
      );
      if (token !== revision.current) return;
      setDraft(result.draft);
      setStage("预览与校验报告");
      const trusted = trustedAssets.some(
        (a) => a.kind === "trajectory" && a.digest === result.report.digest,
      );
      setMessage(
        trusted
          ? useSaved.getState().entries.some((entry)=>entry.digest===result.report.digest) ? '重复文件：相同内容已导入；相同映射将复用原版本，不新增副本。确认警告后可切换。' : "登记合成样例已识别；确认警告后可启用到本次会话。"
          : "来源未登记：已完成本机结构诊断，现有发布白名单阻止启用。文件自报标签不构成授权。",
      );
    } catch (e) {
      if (token === revision.current) {
        setStage("校验失败");
        setMessage((e as Error).message);
      }
    }
  };
  const report = draft?.report,
    errors = report?.issues.filter((i) => i.severity === "error") || [],
    warnings = report?.issues.filter((i) => i.severity === "warning") || [];
  const trusted =
    !!report &&
    trustedAssets.some(
      (a) => a.kind === "trajectory" && a.digest === report.digest,
    );
  const enable = async () => {
    if (!draft || !trusted || errors.length || !warningsAccepted) return;
    setStage("启用中");
    try {
      const mappingVersion='map-v1-'+(await digestText(JSON.stringify({mapping,options}))).slice(0,12);
      const c = buildConfiguration({...draft,attributeVersion:mappingVersion}, useApp.getState().referenceRegions);
      c.sessionOnly = true;
      c.name = "跨格式登记合成文件 · 本次会话";
      c.attributeVersion = mappingVersion;
      c.manifest.data_version = c.id + "-tabular-v1";
      c.schemaVersion = "trajectories-v1";
      c.mappingVersion = mappingVersion;
      c.processingOptions={...options};
      c.fieldMapping=mapping?{...mapping}:undefined;
      c.sourceFile={name:file?.name||'import',bytes:file?.size||0,digest:c.digest};
      c.processingVersion = "tabular-normalization-v1";
      c.sourceType = file?.name.split(".").at(-1);
      await activateConfiguration(c);
      useSaved.getState().save(c);
      navigate("/workspace?dataset=" + c.manifest.dataset_id);
    } catch (e) {
      setStage("启用失败");
      setMessage("当前数据仍可使用。" + readableError((e as Error).message,'新数据启用失败，请检查文件与映射。'));
    }
  };
  return (
    <details className="content-card tabular-import">
      <summary>CSV / 结构化 JSON / 轨迹 GeoJSON · 本机导入</summary>
      <p>
        选择文件 → 映射与单位确认 → 校验 → 实际内容预览 →
        确认启用。仅登记合成样例可进入演示；未知或真实文件保留发布阻断。文件内容不上传服务器，不写数据库，也不保存到浏览器持久存储。Excel、SHP、ZIP
        未曾承诺且本轮不支持。
      </p>
      <div className="inline-actions">
        {["csv", "json", "geojson"].map((ext) => (
          <a key={ext} href={"/packages/sample-import." + ext} download>
            下载 {ext.toUpperCase()} 合成样例
          </a>
        ))}
      </div>
      <label className="field-label">
        选择数据源
        <input
          aria-label="跨格式文件"
          type="file"
          accept=".csv,.json,.geojson"
          onChange={(e) => {
            if (e.target.files?.[0]) void choose(e.target.files[0]);
          }}
        />
      </label>
      <p role="status">
        当前阶段：{stage} · {file ? "已选择本地文件" : "未选择文件"} ·{" "}
        {file?.type || "未声明类型"} · {file?.size.toLocaleString() || 0} 字节 ·{" "}
        {rows.length} 行/要素 · {Object.keys(rows[0] || {}).length} 字段
      </p>
      {mapping && (
        <>
          <div className="analysis-inputs">
            {fieldNames.map((key) => (
              <label key={key} className="field-label">
                {fieldLabels[key]}
                <select
                  aria-label={"核对字段：" + fieldLabels[key]}
                  value={mapping[key]}
                  onChange={(e) => {
                    invalidate();
                    setMapping({ ...mapping, [key]: e.target.value });
                  }}
                >
                  <option value="">未映射 / 未知</option>
                  {Object.keys(rows[0] || {}).map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="analysis-inputs">
            <label className="field-label">
              Asia/Shanghai 时间基准
              <input
                aria-label="导入时间基准"
                type="datetime-local"
                value={options.origin}
                onChange={(e) => {
                  invalidate();
                  setOptions({ ...options, origin: e.target.value });
                }}
              />
            </label>
            <label className="field-label">
              时间编码
              <select
                aria-label="导入时间单位"
                value={options.timeUnit}
                onChange={(e) => {
                  invalidate();
                  setOptions({
                    ...options,
                    timeUnit: e.target.value as TabularOptions["timeUnit"],
                  });
                }}
              >
                <option value="seconds">相对秒</option>
                <option value="milliseconds">相对毫秒</option>
                <option value="epoch_seconds">Unix 秒</option>
                <option value="epoch_milliseconds">Unix 毫秒</option>
                <option value="formatted">带时区的格式化时刻</option>
              </select>
            </label>
            <label className="field-label">
              速度单位
              <select
                aria-label="导入速度单位"
                value={options.speedUnit}
                onChange={(e) => {
                  invalidate();
                  setOptions({
                    ...options,
                    speedUnit: e.target.value as "kmh" | "mps",
                  });
                }}
              >
                <option value="kmh">km/h</option>
                <option value="mps">m/s</option>
              </select>
            </label>
          </div>
          <label className="confirm-checkbox">
            <input
              aria-label="确认坐标时间与速度约定"
              type="checkbox"
              checked={options.crsConfirmed}
              onChange={(e) => {
                invalidate();
                setOptions({ ...options, crsConfirmed: e.target.checked });
              }}
            />{" "}
            已核对 WGS84 [经度,纬度]、上述时间编码和速度单位
          </label>
          <div className="inline-actions">
            <button
              onClick={() => void validate()}
              disabled={stage === "校验中"}
            >
              校验跨格式草稿
            </button>
            <button onClick={cancel}>取消导入</button>
            <button
              onClick={() => {
                try {
                  localStorage.setItem(
                    "wuhan-tabular-mapping-v1",
                    JSON.stringify({ mapping, options }),
                  );
                  setMessage("字段与单位配置已保存，不包含文件内容");
                } catch {
                  setMessage("浏览器存储不可用");
                }
              }}
            >
              保存字段映射
            </button>
            <button
              onClick={() => {
                try {
                  const saved = JSON.parse(
                    localStorage.getItem("wuhan-tabular-mapping-v1") || "null",
                  );
                  if (!saved) throw Error();
                  invalidate();
                  setMapping(saved.mapping);
                  setOptions({ ...saved.options, crsConfirmed: false });
                } catch {
                  setMessage("没有可恢复的映射");
                }
              }}
            >
              恢复字段映射
            </button>
          </div>
        </>
      )}
      {message && <p role="alert">{readableError(message,"文件处理失败，请检查文件与映射。")}</p>}
      {report && (
        <>
          <h3>
            实际校验：{report.valid} 条有效 / {report.invalid} 条无效 ·{" "}
            {errors.length} 错误 / {warnings.length} 警告
          </h3>
          <p>
            {report.vehicles} 辆合成车 · 车型覆盖{" "}
            {(report.classCoverage * 100).toFixed(1)}% · 能源覆盖{" "}
            {(report.energyCoverage * 100).toFixed(1)}% · 相对时段{" "}
            {report.coverage?.start ?? "—"}—{report.coverage?.end ?? "—"} 秒
          </p>
          <details>
            <summary>查看校验报告</summary>
            {report.issues.slice(0, 60).map((i, index) => (
              <p key={index}>
                {i.severity==="error"?"错误":i.severity==="warning"?"提示":"信息"} · {i.path} · {i.message}
              </p>
            ))}
          </details>
          {trusted && report.segments.length > 0 && (
            <PreviewPanel segments={report.segments} />
          )}
          <label className="confirm-checkbox">
            <input
              aria-label="确认导入警告"
              type="checkbox"
              checked={warningsAccepted}
              onChange={(e) => setWarningsAccepted(e.target.checked)}
            />{" "}
            已阅读警告与来源限制，确认启用独立数据集
          </label>
          <button
            disabled={
              !trusted ||
              errors.length > 0 ||
              !warningsAccepted ||
              stage === "启用中"
            }
            onClick={() => void enable()}
          >
            确认启用并设为当前数据集
          </button>
        </>
      )}
    </details>
  );
}
