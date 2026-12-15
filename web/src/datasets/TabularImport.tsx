import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  parseTabular,
  parseInstant,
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
import { useSaved, timeRange } from "./saved";
import {
  suggestPoints,
  pointDefaults,
  pointKeys,
  pointLabels,
  type PointMapping,
} from "./pointRows";
import { PreviewPanel } from "./PreviewPanel";
import { importNotice } from "./importNotice";
import { readableError, fieldLabels } from "../components/terminology";
import {
  validateLocalObservations,
  buildLocalObservations,
} from "./localObservations";
export function TabularImport() {
  const [file, setFile] = useState<File | null>(null),
    [text, setText] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [mapping, setMapping] = useState<Mapping | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [message, setMessage] = useState(""),
    [stage, setStage] = useState("选择数据源"),
    [warningsAccepted, setWarningsAccepted] = useState(false);
  const [points, setPoints] = useState<PointMapping | null>(null);
  const [localFile, setLocalFile] = useState(false);
  const [localValidated, setLocalValidated] = useState(false);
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
    setDraft(null);
    setLocalValidated(false);
    setWarningsAccepted(false);
    setFile(null);
    setText("");
    setMapping(null);
    setPoints(null);
    setRows([]);
    setStage("已取消");
    setMessage("已取消草稿处理；当前数据集未改变");
  };
  const invalidate = () => {
    task.current?.abort();
    revision.current++;
    setDraft(null);
    setLocalValidated(false);
    setWarningsAccepted(false);
    setStage("字段映射");
    setMessage("");
  };
  const choose = async (f: File) => {
    invalidate();
    const token = revision.current;
    setFile(f);
    setRows([]);
    setMapping(null);
    setLocalFile(false);
    setPoints(null);
    setOptions({
      origin: "2026-09-22T08:00",
      timeUnit: "seconds",
      speedUnit: "kmh",
      crsConfirmed: false,
    });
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
      const info = f.name.toLowerCase().endsWith(".json")
        ? JSON.parse(content)
        : null;
      const local = info?.format === "wuhan-flow-local-observations-v1";
      setLocalFile(local);
      const suggested = suggestPoints(parsed[0]);
      if (
        !local &&
        !suggestMapping(parsed).path &&
        (suggested.longitude || suggested.latitude)
      ) {
        setPoints(suggested);
        setOptions(pointDefaults(parsed, suggested));
      }
      if (local)
        setOptions({
          origin: new Date(parseInstant(info.origin) + 8 * 3600000)
            .toISOString()
            .slice(0, 16),
          timeUnit: "formatted",
          speedUnit: "kmh",
          crsConfirmed: false,
        });
      setRows(parsed);
      setText(content);
      setMapping(suggestMapping(parsed));
      setStage("字段映射");
    } catch (e) {
      if (token === revision.current) {
        setStage("解析失败");
        setMessage(importNotice(e, "read"));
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
      const result =
        localFile || points
          ? await validateLocalObservations(
              text,
              rows,
              mapping,
              options,
              abort.signal,
              points ?? undefined,
              file?.name,
            )
          : await validateTabular(text, rows, mapping, options, abort.signal);
      if (token !== revision.current) return;
      setDraft(result.draft);
      setLocalValidated(localFile || !!points);
      setStage("预览与校验报告");
      const trusted = trustedAssets.some(
        (a) => a.kind === "trajectory" && a.digest === result.report.digest,
      );
      setMessage(
        localFile || points
          ? "本机文件指纹已核验。请阅读坐标及插值限制，确认后启用独立观测数据集。"
          : trusted
            ? useSaved
                .getState()
                .entries.some((entry) => entry.digest === result.report.digest)
              ? "重复文件：相同内容已导入；相同映射将复用原版本，不新增副本。确认警告后可切换。"
              : "登记合成样例已识别；确认警告后可启用到本次会话。"
            : "来源未登记，本次仅检查文件结构，无法启用。请改用已登记的样例或已获授权的本机文件。",
      );
    } catch (e) {
      if (token === revision.current) {
        setStage("校验失败");
        setMessage(importNotice(e, "check"));
      }
    }
  };
  const labelFor = (key: string) =>
    localFile && key === "vehicle_token"
      ? "匿名车辆ID"
      : localFile && key === "path"
        ? "相邻原始观测点"
        : fieldLabels[key];
  const report = draft?.report,
    errors = report?.issues.filter((i) => i.severity === "error") || [],
    warnings = report?.issues.filter((i) => i.severity === "warning") || [];
  const trusted =
    !!report &&
    (localValidated ||
      trustedAssets.some(
        (a) => a.kind === "trajectory" && a.digest === report.digest,
      ));
  const enable = async () => {
    if (!draft || !trusted || errors.length || !warningsAccepted) return;
    const token = ++revision.current;
    task.current?.abort();
    const abort = new AbortController();
    task.current = abort;
    setStage("启用中");
    try {
      const mappingVersion =
        "map-v1-" +
        (
          await digestText(
            JSON.stringify({ mapping: points ?? mapping, options }),
          )
        ).slice(0, 12);
      if (revision.current !== token) return;
      const c = localValidated
        ? buildLocalObservations(draft)
        : buildConfiguration(
            { ...draft, attributeVersion: mappingVersion },
            useApp.getState().referenceRegions,
          );
      c.sessionOnly = true;
      if (!localValidated)
        c.name =
          "登记合成轨迹 · " +
          (file?.name.split(".").at(-1)?.toUpperCase() ?? "表格");
      c.attributeVersion = mappingVersion;
      if (!localValidated) {
        c.id = (await digestText(c.id)).slice(0, 16);
        c.manifest.dataset_id = "demo_import_" + c.id;
        c.manifest.data_version = c.id + "-tabular-v1";
      }
      c.schemaVersion = points
        ? "point-rows-v1"
        : localFile
          ? "local-observations-v1"
          : "trajectories-v1";
      c.mappingVersion = mappingVersion;
      c.processingOptions = { ...options };
      c.fieldMapping = points ?? (mapping ? { ...mapping } : undefined);
      c.sourceFile = {
        name: localValidated ? "本机观测文件" : file?.name || "import",
        bytes: file?.size || 0,
        digest: c.digest,
      };
      c.processingVersion = localValidated
        ? "local-intervals-v2"
        : "tabular-normalization-v1";
      if (!localValidated) c.sourceType = file?.name.split(".").at(-1);
      const batch =
        useSaved.getState().entries.find((e) => e.id === c.id)?.config ?? c;
      await activateConfiguration(batch, {
        signal: abort.signal,
        isCurrent: () => revision.current === token,
      });
      if (revision.current !== token) return;
      useSaved.getState().save(batch);
      navigate("/workspace?dataset=" + c.manifest.dataset_id);
    } catch (e) {
      if (revision.current !== token) return;
      setStage("启用失败");
      setMessage("当前数据仍可使用。" + importNotice(e, "activate"));
    }
  };
  return (
    <details className="content-card tabular-import">
      <summary>CSV / 结构化 JSON / 轨迹 GeoJSON · 本机导入</summary>
      <p>选择文件后，核对字段和单位，预览通过后即可启用已获准的数据。</p>
      <div className="inline-actions">
        <a href="/packages/sample-points.csv" download>
          逐点 CSV · 三车跨日测试数据
        </a>
        {["csv", "json", "geojson"].map((ext) => (
          <a key={ext} href={"/packages/sample-import." + ext} download>
            {ext.toUpperCase()} 样例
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
            e.target.value = "";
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
          {!localFile && (
            <label className="field-label">
              记录结构
              <FieldMenu
                aria-label="记录结构"
                value={points ? "points" : "segments"}
                onChange={(e) => {
                  invalidate();
                  const fields =
                    e.target.value === "points" ? suggestPoints(rows[0]) : null;
                  setPoints(fields);
                  setOptions(
                    fields
                      ? pointDefaults(rows, fields)
                      : {
                          origin: "2026-09-22T08:00",
                          timeUnit: "seconds",
                          speedUnit: "kmh",
                          crsConfirmed: false,
                        },
                  );
                }}
              >
                <option value="segments">每行一段轨迹</option>
                <option value="points">每行一个定位点</option>
              </FieldMenu>
            </label>
          )}
          {points && (
            <p>
              仅在本机处理。按车辆分组并按时间排序，缺失速度与航向保留为空。只启用登记测试文件或本机授权的
              WGS84 文件。时间精度到毫秒，单批限基准后一年内。
            </p>
          )}
          <div className="analysis-inputs">
            {points
              ? pointKeys.map((key) => (
                  <label key={key} className="field-label">
                    {pointLabels[key]}
                    <FieldMenu
                      aria-label={"核对字段：" + pointLabels[key]}
                      value={points[key]}
                      onChange={(e) => {
                        invalidate();
                        const fields = { ...points, [key]: e.target.value };
                        setPoints(fields);
                        if (key === "observed_at")
                          setOptions(pointDefaults(rows, fields));
                      }}
                    >
                      <option value="">未映射</option>
                      {Object.keys(rows[0]).map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </FieldMenu>
                  </label>
                ))
              : fieldNames.map((key) => (
                  <label key={key} className="field-label">
                    {labelFor(key)}
                    <FieldMenu
                      aria-label={"核对字段：" + labelFor(key)}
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
                    </FieldMenu>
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
              <FieldMenu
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
              </FieldMenu>
            </label>
            <label className="field-label">
              速度单位
              <FieldMenu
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
              </FieldMenu>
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
            {localFile
              ? "已核对源经纬度顺序、真实时间及速度来源；接受坐标基准未核验的显示限制"
              : "已核对 WGS84 [经度,纬度]、上述时间编码和速度单位"}
          </label>
          <div className="inline-actions">
            <button
              onClick={() => void validate()}
              disabled={stage === "校验中" || stage === "启用中"}
            >
              校验跨格式草稿
            </button>
            <button onClick={cancel}>取消导入</button>
            {!localFile && !points && (
              <button
                onClick={() => {
                  try {
                    localStorage.setItem(
                      "wuhan-tabular-mapping-v1",
                      JSON.stringify({ mapping, options }),
                    );
                    setMessage("字段与单位配置已保存，不包含文件内容");
                  } catch {
                    setMessage(
                      "浏览器存储不可用，字段映射未保存。请检查站点权限或可用空间后重试。",
                    );
                  }
                }}
              >
                保存字段映射
              </button>
            )}
            {!localFile && !points && (
              <button
                onClick={() => {
                  try {
                    const saved = JSON.parse(
                      localStorage.getItem("wuhan-tabular-mapping-v1") ||
                        "null",
                    );
                    if (!saved) throw Error();
                    invalidate();
                    setMapping(saved.mapping);
                    setOptions({ ...saved.options, crsConfirmed: false });
                  } catch {
                    setMessage(
                      "未找到可用的保存记录，无法恢复映射。请重新选择字段并保存。",
                    );
                  }
                }}
              >
                恢复字段映射
              </button>
            )}
          </div>
        </>
      )}
      {message && (
        <p role="alert">
          {readableError(
            message,
            "文件内容未能识别，本次处理未完成。请核对字段映射后重试。",
          )}
        </p>
      )}
      {report && (
        <>
          <h3>
            实际校验：{report.valid} 条有效 / {report.invalid} 条无效 ·{" "}
            {errors.length} 错误 / {warnings.length} 警告
          </h3>
          {errors.length > 0 && (
            <p role="alert">
              存在未通过校验的记录，暂不能启用。请查看校验报告，修正文件或字段映射后重试。
            </p>
          )}
          {localValidated && (
            <p>
              {report.manifest?.name} ·{" "}
              {report.manifest && timeRange(report.manifest)} · 原始观测{" "}
              {points
                ? rows.length
                : draft && JSON.parse(draft.text).observations.length}{" "}
              点 · 仅本次会话
              <br />
              {report.issues.map((i) => i.message).join(" ")}
            </p>
          )}
          <p>
            {report.vehicles} 辆{localValidated ? "可回放匿名车辆" : "合成车"} ·
            车型覆盖 {(report.classCoverage * 100).toFixed(1)}% · 能源覆盖{" "}
            {(report.energyCoverage * 100).toFixed(1)}% · 相对时段{" "}
            {report.coverage?.start ?? "—"}—{report.coverage?.end ?? "—"} 秒
          </p>
          <details>
            <summary>查看校验报告</summary>
            {report.issues.slice(0, 60).map((i, index) => (
              <p key={index}>
                {i.severity === "error"
                  ? "错误"
                  : i.severity === "warning"
                    ? "提示"
                    : "信息"}{" "}
                · {i.path} ·{" "}
                {readableError(i.message, "该字段未能识别，请按样例核对。")}
              </p>
            ))}
          </details>
          {trusted && report.segments.length > 0 && (
            <>
              <PreviewPanel segments={report.segments} />
              <div className="table-scroll">
                <table aria-label="有效轨迹预览">
                  <caption>前 5 个有效区间 · 相对基准时间</caption>
                  <thead>
                    <tr>
                      <th>车辆</th>
                      <th>起点（秒）</th>
                      <th>终点（秒）</th>
                      <th>区间速度 km/h</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.segments.slice(0, 5).map((s) => (
                      <tr key={s.render_id}>
                        <td>{s.vehicle_token}</td>
                        <td>{s.start}</td>
                        <td>{s.end}</td>
                        <td>{s.speed.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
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
