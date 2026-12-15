import {FieldMenu} from '../../components/FieldMenu'
import {ChoiceMenu} from '../../app/GlassActions'
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, Upload, Check, ArrowRight, FileJson, Trash2 } from "lucide-react";
import { useApp, activateConfiguration } from "../../stores/app";
import {
  type Draft,
  type Configuration,
  standardMapping,
  fieldNames,
  validateDraft,
  buildConfiguration,
  trustedAssets,
  MAX_FILE_BYTES,
} from "../../datasets/configuration";
import {
  useSaved,
  loadBuiltin,
  timeRange,
  type SavedEntry,
} from "../../datasets/saved";
import { PreviewPanel } from "../../datasets/PreviewPanel";
import { RelatedAssetsPanel } from "../../datasets/RelatedAssetsPanel";
import { TabularImport } from '../../datasets/TabularImport';
import { OdRouteModePanel } from '../../datasets/OdRouteModePanel';
import {LocalGpsResults} from "../../datasets/LocalGpsResults";
import { GpsLab } from '../../competition/GpsLab';
const emptyDraft = (): Draft => ({
  revision: 0,
  text: "",
  filename: "",
  mapping: { ...standardMapping },
  report: null,
  regions: null,
  regionVersion: "research-20260922",
  attributes: null,
  attributeVersion: "embedded",
});
const steps = ["选择文件", "核对字段", "预览检查", "确认启用"];
import { classLabels, energyLabels } from "../../components/ui";
import { importNotice } from "../../datasets/importNotice";
import {fieldLabels as labels,readableError} from "../../components/terminology";
export function Datasets() {
  const [draft, setDraft] = useState<Draft>(emptyDraft),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [useType, setUseType] = useState("trips"),
    [details, setDetails] = useState<SavedEntry | null>(null),
    [removing, setRemoving] = useState<string | null>(null);
  const current = useApp((s) => s.active),
    regions = useApp((s) => s.referenceRegions),
    entries = useSaved((s) => s.entries),
    navigate = useNavigate();
  const advanced=useRef<HTMLDetailsElement>(null);
  const openTable=()=>{
    const table=document.querySelector<HTMLDetailsElement>("#table-import details");
    if(table){table.open=true;table.scrollIntoView({block:"start"});}
  };
  useEffect(()=>{
    if(window.location.hash==="#table-import")openTable();
    if (window.location.hash === "#advanced-data" && advanced.current) {
      advanced.current.open=true;
      advanced.current.scrollIntoView({block:"start"});
    }
  },[]);
  const fileInput = useRef<HTMLInputElement>(null),
    work = useRef<HTMLElement>(null),
    task = useRef(0),
    abort = useRef<AbortController | null>(null);
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    work.current?.scrollIntoView({ block: "start" });
  }, [step]);

  useEffect(
    () => () => {
      task.current++;
      abort.current?.abort();
    },
    [],
  );
  const cancel = () => {
    task.current++;
    abort.current?.abort();
    setBusy(false);
  };
  const change = (patch: Partial<Draft>) => {
    cancel();
    setDraft((d) => ({
      ...d,
      ...patch,
      revision: d.revision + 1,
      report: null,
    }));
    setStep((s) => Math.min(s, 1));
    setNotice("草稿已修改，旧校验结果已失效；当前生效配置未改变。");
  };
  const choose = async (file: File) => {
    cancel();
    const version = task.current;
    setStep(0);
    setNotice("");
    if (file.size > MAX_FILE_BYTES) {
      setNotice("文件超过 32 MiB，未读取。请重新选择较小的文件。");
      return;
    }
    try {
      const text = await file.text();
      if (version !== task.current) return;
      setDraft((d) => ({
        ...emptyDraft(),
        revision: d.revision + 1,
        text,
        filename: file.name,
      }));
      setNotice("已创建导入草稿，当前数据仍然有效。");
    } catch {
      setNotice("浏览器未能读取文件，尚未创建新草稿。请检查文件访问权限后重新选择。");
    }
  };
  const validate = async () => {
    cancel();
    const version = task.current,
      controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setNotice("正在识别登记资产并逐条校验…");
    try {
      const report = await validateDraft(draft, controller.signal);
      if (version !== task.current) return;
      setDraft((d) => (d.revision === report.revision ? { ...d, report } : d));
      setStep(2);
      setNotice("校验完成；未自动排除任何问题记录。");
    } catch (error) {
      if (version === task.current) setNotice(controller.signal.aborted ? '已取消检查，草稿未启用。需要时可重新校验。' : importNotice(error, 'check'));
    } finally {
      if (version === task.current) setBusy(false);
    }
  };
  const valid =
    !!draft.report &&
    draft.report.revision === draft.revision &&
    !draft.report.issues.some((i) => i.severity === "error");
  const config = (): Configuration => buildConfiguration(draft, regions);
  const save = () => {
    try {
      const c = config(),
        added = useSaved.getState().save(c);
      setNotice(
        added
          ? "配置已保存；尚未设为当前。"
          : "相同内容与配套版本已保存，无需重复添加。",
      );
    } catch (e) {
      setNotice(importNotice(e, 'save'));
    }
  };
  const activate = async (c: Configuration) => {
    setBusy(true);
    try {
      await activateConfiguration(c);
      useSaved.getState().save(c);
      navigate(
        `/workspace?dataset=${encodeURIComponent(c.manifest.dataset_id)}`,
      );
    } catch (e) {
      setNotice('当前数据仍可使用。' + importNotice(e, 'activate'));
    } finally {
      setBusy(false);
    }
  };
  const activateSaved = async (entry: SavedEntry) => {
    if (entry.sessionOnly && !entry.config) {
      setNotice("本次会话文件已失效，请重新选择文件及配套配置。");
      return;
    }
    setBusy(true);
    try {
      const file = trustedAssets.find((a) => a.digest === entry.digest)?.file;
      if (!entry.config && !file) throw Error("样例引用不存在");
      const c = entry.config || (await loadBuiltin(file!, regions));
      await activate(c);
    } catch (e) {
      setNotice(importNotice(e, 'load'));
      setBusy(false);
    }
  };
  return (
    <main className="page data-configuration">
      <div className="page-heading">
        <div>
          <h1>数据接入与配置</h1>
          <p>接入车流数据、关联车辆属性与研究区域，并应用到地图。</p>
        </div>
      </div>
      <section className="active-config" aria-label="当前生效配置">
        <div>
          <small>当前生效</small>
          <strong>{current?.name || "正在加载本地演示配置"}</strong>
        </div>
        <div>
          <span className="dataset-badge">{current?.localObservations?current.name:"演示数据"}</span>
          <p>{current ? timeRange(current.manifest) : "尚无可用时间范围"}</p>
        </div>
        <div>
          <small>区域配置</small>
          <span>
            {current?.regionVersion.startsWith("research")
              ? "研究参考边界 · 待核验"
              : current
                ? "会话区域版本 · 待核验"
                : "尚未加载"}
          </span>
          <small>{current ? "可用" : "准备中"}</small>
        </div>
        <div className="inline-actions">
          <button
            onClick={() => {
              cancel();
              setDraft(emptyDraft());
              setStep(0);
              if (step === 0) work.current?.scrollIntoView({ block: "start" });
            }}
          >
            接入新数据
          </button>
          <Link
            className="button"
            to={`/workspace?dataset=${current?.manifest.dataset_id || "demo_wuhan_v1"}`}
          >
            前往地图 <ArrowRight size={14} />
          </Link>
        </div>
      </section>
      <nav className="data-tools" aria-label="数据接入工具"><a href="#trajectory-import">导入轨迹包</a><a href="#table-import" onClick={openTable}>导入表格或地理文件</a><a href="#advanced-data" onClick={()=>{if(advanced.current)advanced.current.open=true;}}>高级数据处理</a></nav>
      <section id="trajectory-import" className="import-workspace" ref={work}>
        <ol className="import-steps">
          {steps.map((label, i) => (
            <li
              key={label}
              className={step === i ? "active" : step > i ? "complete" : ""}
            >
              <button disabled={busy || i > step} onClick={() => setStep(i)}>
                <span>{step > i ? <Check size={15} /> : i + 1}</span>
                {label}
              </button>
            </li>
          ))}
        </ol>
        <div className="import-columns">
          <div className="import-main">
            {step === 0 && (
              <>
                <h2>选择来源与数据用途</h2>
                <div className="source-choice">
                  <span className="dataset-badge">
                    <FileJson size={17} />
                    本机文件导入
                  </span>
                </div>
                <div className="field-label wf-choice-row">
                  数据用途
                  <ChoiceMenu label="数据用途" value={useType} choose={setUseType}
                    options={[["trips","轨迹回放数据"],["points","车辆定位点"],["flows","道路分时流量"]]}/>
                </div>
                {useType === "trips" ? (
                  <>
                    <div
                      className="drop-zone"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files[0];
                        if (f) void choose(f);
                      }}
                    >
                      <Upload size={26} />
                      <h3>
                        {draft.text ? "已选择轨迹文件" : "选择或拖入合成轨迹包"}
                      </h3>
                      <p>标准轨迹 JSON v1 · 最大 32 MiB</p>
                      <button
                        className="accent"
                        onClick={() => fileInput.current?.click()}
                      >
                        选择文件
                      </button>
                      <input
                        ref={fileInput}
                        type="file"
                        accept=".json"
                        aria-label="选择轨迹文件"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void choose(f);
                          e.target.value = "";
                        }}
                        hidden
                      />
                      {draft.text && (
                        <button
                          onClick={() => {
                            change({ text: "", filename: "" });
                            setStep(0);
                          }}
                        >
                          移除待导入文件
                        </button>
                      )}
                    </div>
                    <div className="sample-links">
                      {trustedAssets
                        .filter((a): a is typeof a & { label: string } => a.kind === "trajectory" && !!a.label)
                        .map((a) => (
                          <a key={a.file} href={a.file} download>
                            <Download size={14} aria-hidden="true" /> {a.label.replace(/^合成样例/, "样例")}
                          </a>
                        ))}
                    </div>
                  </>
                ) : (
                  <div className="inline-notice">
                    {useType === "points"
                      ? <>使用已有表格入口导入逐点定位文件。只回放已登记的样例或本机授权数据。<button onClick={openTable}>前往表格导入</button></>
                      : "道路分时流量需要有向路段、时间桶、通过事件与权重契约；当前暂未开放文件适配，不从流量伪造车辆轨迹。"}
                  </div>
                )}
                <div className="wizard-actions">
                  <button
                    className="accent"
                    disabled={!draft.text || useType !== "trips" || busy}
                    onClick={() => setStep(1)}
                  >
                    下一步：核对字段
                  </button>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                <h2>核对数据字段</h2>
                <p>
                  标准 JSON
                  自动识别以下字段，可调整映射。非登记资产不会因此获得启用权限。
                </p>
                <div className="mapping-grid">
                  {fieldNames.map((field) => (
                    <label key={field}>
                      {labels[field]}
                      <FieldMenu
                        aria-label={labels[field]}
                        value={draft.mapping[field]}
                        onChange={(e) =>
                          change({
                            mapping: {
                              ...draft.mapping,
                              [field]: e.target.value,
                            },
                          })
                        }
                      >
                        <option value="">
                          {["energy", "vehicle_class", "operation"].includes(
                            field,
                          )
                            ? "不映射 · 未知"
                            : "请选择必填字段"}
                        </option>
                        {fieldNames.map((key) => (
                          <option key={key} value={key}>
                            {labels[key]}
                          </option>
                        ))}
                      </FieldMenu>
                    </label>
                  ))}
                </div>
                <div className="inline-notice">
                  时间按北京时间计算，填入相对起始时刻的秒数。
                  <br />
                  坐标：已登记样例的
                  WGS84，经度在前、纬度在后。不会通过改标签执行坐标转换。
                </div>
                <div className="wizard-actions">
                  <button onClick={() => setStep(0)}>上一步</button>
                  <button
                    className="accent"
                    disabled={
                      busy ||
                      fieldNames.slice(0, 5).some((k) => !draft.mapping[k])
                    }
                    onClick={() => void validate()}
                  >
                    {busy ? "正在校验…" : "校验当前草稿"}
                  </button>
                  {busy && (
                    <button
                      onClick={() => {
                        cancel();
                        setNotice("已取消校验");
                      }}
                    >
                      取消校验
                    </button>
                  )}
                </div>
              </>
            )}
            {step === 2 && draft.report && (
              <>
                <h2>本次校验报告</h2>
                <div className="report-counts">
                  <span>
                    通过检查的记录（条） <b>{draft.report.valid.toLocaleString()}</b>
                  </span>
                  <span>
                    未通过的记录（条） <b>{draft.report.invalid.toLocaleString()}</b>
                  </span>
                  <span>
                    模拟车辆去重数（辆） <b>{draft.report.vehicles.toLocaleString()}</b>
                  </span>
                </div>
                <p>
                  能源覆盖 {(draft.report.energyCoverage * 100).toFixed(1)}% ·
                  车型覆盖 {(draft.report.classCoverage * 100).toFixed(1)}%
                </p>
                <p>
                  文件中的轨迹覆盖时段：
                  {draft.report.coverage && draft.report.manifest
                    ? timeRange({
                        ...draft.report.manifest,
                        coverage: draft.report.coverage,
                      })
                    : "—"}
                </p>
                {!valid && <p role="alert">存在未通过校验的记录，暂不能启用。请检查下方原因，修改映射或修正文件后再校验。</p>}
                <ul className="validation-issues">
                  {draft.report.issues.slice(0, 40).map((i, index) => (
                    <li key={index} className={i.severity}>
                      <strong>
                        {i.severity === "error"
                          ? "阻断"
                          : i.severity === "warning"
                            ? "提示"
                            : "信息"}
                      </strong>
                      <details><summary>字段位置</summary><code>{i.path}</code></details>
                      <span>{readableError(i.message, "该字段未能识别，请按样例核对。")}</span>
                    </li>
                  ))}
                </ul>
                {draft.report.issues.length > 40 && (
                  <p>
                    共 {draft.report.issues.length} 项，显示前 40
                    项。未删除问题记录。
                  </p>
                )}
                {draft.report.valid > 0 && (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>合成标识</th>
                          <th>起止（相对秒）</th>
                          <th>能源</th>
                          <th>车型</th>
                        </tr>
                      </thead>
                      <tbody>
                        {draft.report.segments.slice(0, 4).map((s) => (
                          <tr key={s.render_id}>
                            <td>{s.vehicle_token}</td>
                            <td>
                              {s.start.toFixed(1)}—{s.end.toFixed(1)}
                            </td>
                            <td>{energyLabels[s.energy]}</td>
                            <td>{classLabels[s.vehicle_class]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="wizard-actions">
                  <button onClick={() => setStep(1)}>修改映射</button>
                  <button
                    className="accent"
                    disabled={!valid || busy}
                    onClick={() => setStep(3)}
                  >
                    下一步：确认启用
                  </button>
                  {!valid && (
                    <button
                      onClick={() =>
                        setNotice(
                          "不可用草稿已保留在本次会话；未登记为可用配置。",
                        )
                      }
                    >
                      保留草稿
                    </button>
                  )}
                </div>
              </>
            )}
            {step === 3 && (
              <>
                <h2>确认配置并应用</h2>
                <dl className="config-details">
                  <dt>数据集</dt>
                  <dd>{draft.report?.manifest?.name}</dd>
                  <dt>来源性质</dt>
                  <dd>工程登记的独立合成数据</dd>
                  <dt>覆盖时间</dt>
                  <dd>
                    {draft.report?.manifest && timeRange(draft.report.manifest)}
                  </dd>
                  <dt>研究区域</dt>
                  <dd>
                    {draft.regions ? "本次会话草稿区域" : "现有研究参考边界"} ·
                    待核验
                  </dd>
                  <dt>属性版本</dt>
                  <dd>{draft.attributes ? "关联属性草稿" : "包内合成属性"}</dd>
                  <dt>可用功能</dt>
                  <dd>轨迹 / 聚合、筛选、回放与统计</dd>
                  <dt>保存行为</dt>
                  <dd>
                    {draft.regions ||
                    draft.attributes ||
                    JSON.stringify(draft.mapping) !==
                      JSON.stringify(standardMapping)
                      ? "本次会话；刷新后需要重新选择文件及配套配置"
                      : "保存内置演示包引用，可从本地资产恢复；不存储文件内容"}
                  </dd>
                </dl>
                <div className="inline-notice">
                  启用将重置分析范围为当前数据覆盖、查询时间为新覆盖区间、能源/车型/模式为新数据可选项；游标定位到有效时段并暂停。颜色、粒子比例和尾迹偏好保留。
                </div>
                <p className="micro">
                  导入成功不等于真实发布审核。用于功能展示，不代表实际交通量；未连接真实数据库。
                </p>
                <div className="wizard-actions">
                  <button onClick={() => setStep(2)}>返回校验</button>
                  <button disabled={!valid || busy} onClick={save}>
                    保存配置
                  </button>
                  <button
                    className="accent"
                    disabled={!valid || busy}
                    onClick={() => {
                      try {
                        void activate(config());
                      } catch (e) {
                        setNotice(importNotice(e, 'activate'));
                      }
                    }}
                  >
                    设为当前并前往地图
                  </button>
                </div>
              </>
            )}
          </div>
          <aside className="import-preview">
            <h3>导入预览</h3>
            <p>{draft.report?.manifest?.name || "校验后显示安全预览"}</p>
            {draft.report?.segments.length ? (
              <PreviewPanel
                segments={draft.report.segments}
                regions={draft.regions || undefined}
              />
            ) : (
              <div className="preview-placeholder">
                <FileJson size={30} />
                <span>选择文件 → 核对字段 → 预览检查</span>
                <small>当前生效数据不会被草稿覆盖</small>
              </div>
            )}
            <dl>
              <dt>文件</dt>
              <dd>{draft.filename ? "已选择本地文件" : "未选择"}</dd>
              <dt>草稿版本</dt>
              <dd>{draft.revision}</dd>
              <dt>校验状态</dt>
              <dd>
                {busy
                  ? "处理中"
                  : valid
                    ? "可进入确认"
                    : draft.report
                      ? "存在阻断错误"
                      : "尚未校验"}
              </dd>
            </dl>
          </aside>
        </div>
      </section>
      {notice && (
        <div className="config-notice" role="status">
          {readableError(notice,"数据配置未通过检查，本次操作未完成。请核对文件和映射后重试。")}
        </div>
      )}
      <div id="table-import"><TabularImport /></div>
      <details id="advanced-data" ref={advanced} className="content-card"><summary>高级数据处理 · 卫星定位记录、候选起终点与属性关联</summary>
      <RelatedAssetsPanel draft={draft} change={change} />
      <div id="gps-processing"><LocalGpsResults /><GpsLab /></div>
      <div id="od-modes"><OdRouteModePanel /></div>
      </details>
      <section className="saved-configurations">
        <h2>已保存配置</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>配置名称 / 用途</th>
                <th>覆盖时间</th>
                <th>保存时间</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    <b>{e.name}</b>
                    <small>轨迹回放 · {e.config?.localObservations ? "会话批次 "+e.id.slice(-8) : "演示数据"}</small>
                  </td>
                  <td>{e.coverage}</td>
                  <td>{new Date(e.savedAt).toLocaleString("zh-CN")}</td>
                  <td>
                    {current?.id === e.id
                      ? "当前配置"
                      : e.sessionOnly
                        ? e.config
                          ? "本次会话"
                          : "需重新选择文件"
                        : e.config
                          ? "可用"
                          : "可恢复内置引用"}
                  </td>
                  <td>
                    <div className="inline-actions">
                      <button onClick={() => setDetails(e)}>详情</button>
                      <button
                        disabled={
                          busy ||
                          current?.id === e.id ||
                          (e.sessionOnly && !e.config)
                        }
                        onClick={() => void activateSaved(e)}
                      >
                        设为当前
                      </button>
                      <button
                        aria-label={`移除 ${e.name}`}
                        disabled={current?.id === e.id}
                        onClick={() => setRemoving(e.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!entries.length && <p>还没有保存的配置。完成校验后可保存。</p>}
      </section>
      {details && (
        <div className="config-modal-backdrop">
          <section
            className="config-modal"
            role="dialog"
            aria-modal="true"
            aria-label="配置详情"
          >
            <h2>{details.name}</h2>
            <p>{details.coverage}</p>
            <p>
              {details.sessionOnly
                ? "仅会话文件，刷新后需重新选择"
                : "内置演示包引用，可恢复"}
            </p>
            <p>{details.config?.localObservations?details.config.warnings.join(" "):"研究参考边界待核验；合成数据不代表实际交通量。"}</p>
            <details>
              <summary>技术信息</summary>
              <p>批次 {details.config?.manifest.data_version ?? "待恢复"} · {details.config?.validationReport?.valid ?? "—"} 个有效区间</p>
              <p>
                {details.config?.localObservations?"本机指纹已核验，仅本次会话。":"仅允许已登记的公开演示数据，真实来源受发布限制。"}区域版本：
                {details.config?.regionVersion || "恢复后读取"}
              </p>
            </details>
            <button autoFocus onClick={() => setDetails(null)}>
              关闭详情
            </button>
          </section>
        </div>
      )}
      {removing && (
        <div className="config-modal-backdrop">
          <section
            className="config-modal"
            role="alertdialog"
            aria-label="确认移除配置"
          >
            <h2>移除这份配置？</h2>
            <p>仅删除平台配置引用，不删除源文件、内置样例或数据库。</p>
            <div className="inline-actions">
              <button autoFocus onClick={() => setRemoving(null)}>
                取消
              </button>
              <button
                onClick={() => {
                  if (current?.id !== removing)
                    useSaved.getState().remove(removing);
                  setRemoving(null);
                }}
              >
                确认移除
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
