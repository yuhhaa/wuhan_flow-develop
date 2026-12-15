import {FieldMenu} from '../components/FieldMenu'
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  defaultPolicy,
  storageKey,
  validatePolicy,
  type Policy,
  type Rule,
} from "./customPolicy";
import { downloadJson } from "./download";

import {
  areas,
  ways,
  minuteText,
  parseMinute,
  scopeName,
  summary,
  weekSets,
  weekMode,
  userReason,
} from "./presentation";
export function Checks<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <fieldset className="policy-checks">
      <legend>{label}</legend>
      {options.map(([id, name]) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={value.includes(id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...value, id]
                  : value.filter((x) => x !== id),
              )
            }
          />
          {name}
        </label>
      ))}
    </fieldset>
  );
}
export const classOptions = [
  ["light", "轻型"],
  ["medium", "中型"],
  ["heavy", "重型"],
] as const;
export function PolicyDrawer({
  initial,
  date,
  onApply,
  onClose,
  batch = false,
}: {
  batch?: boolean;
  initial?: Policy;
  date: string;
  onApply: (p: Policy) => void;
  onClose: () => void;
}) {
  const [p, setP] = useState<Policy>(() => initial ?? defaultPolicy(date)),
    [notice, setNotice] = useState("");
  const [customDays, setCustomDays] = useState<Record<string, boolean>>({});
  const [openRule, setOpenRule] = useState<string | undefined>(p.rules[0]?.id);
  const dirty =
    JSON.stringify(p) !== JSON.stringify(initial ?? defaultPolicy(date));
  const [atlas, setAtlas] = useState<
    Record<string, { area: boolean; shape: string; streets: string }>
  >({});
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/competition/policy-previews.json", { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((data) => {
        if (!abort.signal.aborted) setAtlas(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setPreviewFailed(true);
      });
    return () => abort.abort();
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    const opener = document.activeElement;
    el?.showModal();
    return () => {
      el?.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  const setRule = (i: number, patch: Partial<Rule>) => {
    setNotice("");
    setP({
      ...p,
      rules: p.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    });
  };
  const policyIssue = (error: unknown) => {
    if (error instanceof Error && ["QuotaExceededError", "SecurityError"].includes(error.name))
      return "浏览器存储不可用，政策配置未能保存或读取。请检查站点权限和可用空间后重试。";
    if (error instanceof SyntaxError)
      return "配置文件格式有误，当前政策未更改。请按导出文件的格式检查后重试。";
    const reason = error instanceof Error ? userReason(error.message, p) : "";
    return (reason || "未能读取有效规则") + "。政策操作未完成，请核对规则、时间和适用范围后重试。";
  };
  const act = (f: () => void) => {
    try {
      f();
    } catch (e) {
      setNotice(policyIssue(e));
    }
  };
  const load = (s: string | null) => {
    if (!s) throw Error("本机没有已保存的政策，请先保存配置或导入文件");
    const value = JSON.parse(s);
    validatePolicy(value);
    setCustomDays({});
    setP(value);
    setOpenRule(value.rules[0]?.id);
    setNotice("配置已载入，应用后重新计算。");
  };
  return (
    <dialog
      ref={dialog}
      className="policy-drawer wf-lab"
      aria-labelledby="policy-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="lab-head">
        <div>
          <small>
            {dirty
              ? "假设政策 · 更改尚未生效"
              : "假设政策 · 与当前配置一致"}
          </small>
          <h2 id="policy-title">政策设置</h2>
        </div>
        <button onClick={onClose}>关闭</button>
      </header>
      <div className="drawer-body">
        <p>
          假设政策用于本次运输实验。结束时刻不含在限行时段内，跨午夜按开始日判断。
        </p>
        {p.rules.map((r, i) => (
          <section className="policy-rule" key={r.id}>
            <div className="lab-head">
              <h3>
                <button
                  className="rule-toggle"
                  aria-expanded={openRule === r.id}
                  onClick={() =>
                    setOpenRule(openRule === r.id ? undefined : r.id)
                  }
                >
                  <ChevronDown size={16} />
                  <span>
                    限行规则 {i + 1} · {scopeName(r)}
                    <small>
                      {weekMode(r.weekdays)} · {minuteText(r.start)}–
                      {r.end < r.start ? "次日 " : ""}
                      {minuteText(r.end)}
                    </small>
                  </span>
                </button>
              </h3>
              <div>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => setRule(i, { enabled: e.target.checked })}
                  />
                  启用
                </label>
                <button
                  onClick={() =>
                    setP({ ...p, rules: p.rules.filter((_, j) => j !== i) })
                  }
                >
                  删除
                </button>
              </div>
            </div>
            {openRule === r.id && (
              <div className="rule-editor">
                <h4>限制哪里</h4>
                <div className="policy-fields">
                  <label>
                    范围类型
                    <FieldMenu
                      value={r.scope}
                      onChange={(e) =>
                        setRule(
                          i,
                          e.target.value === "way"
                            ? {
                                scope: "way",
                                target: ways[0][0],
                                direction: "both",
                              }
                            : {
                                scope: "region",
                                target: areas[0][0],
                                direction: "both",
                              },
                        )
                      }
                    >
                      <option value="region">区域地面道路</option>
                      <option value="way">指定道路段</option>
                    </FieldMenu>
                  </label>
                  {r.scope === "region" ? (
                    <label>
                      限行区域
                      <FieldMenu
                        value={r.target}
                        onChange={(e) => setRule(i, { target: e.target.value })}
                      >
                        {areas.map(([k, n]) => (
                          <option key={k} value={k}>
                            {n}
                          </option>
                        ))}
                      </FieldMenu>
                    </label>
                  ) : (
                    <label>
                      登记道路
                      <FieldMenu
                        value={
                          ways.some(([id]) => id === r.target)
                            ? r.target
                            : "other"
                        }
                        onChange={(e) =>
                          setRule(i, {
                            target:
                              e.target.value === "other" ? "" : e.target.value,
                          })
                        }
                      >
                        {ways.map(([k, n]) => (
                          <option key={k} value={k}>
                            {n}（登记段）
                          </option>
                        ))}
                        <option value="other">其他登记道路段</option>
                      </FieldMenu>
                    </label>
                  )}
                </div>
                {atlas[r.target] ? (
                  <figure className="scope-preview">
                    <svg
                      viewBox="0 0 320 108"
                      role="img"
                      aria-label={scopeName(r) + "空间范围预览"}
                    >
                      <path
                        d={atlas[r.target].streets}
                        fill="none"
                        stroke="#486066"
                        strokeWidth=".7"
                      />
                      <path
                        d={atlas[r.target].shape}
                        fill={atlas[r.target].area ? "#b49ae633" : "none"}
                        fillRule="evenodd"
                        stroke="#c6b3ee"
                        strokeWidth="2"
                      />
                    </svg>
                    <figcaption>
                      {scopeName(r)} ·{" "}
                      {r.scope === "region" ? "政策参考面" : "登记路段"}
                      <small>© OpenStreetMap contributors</small>
                    </figcaption>
                  </figure>
                ) : (
                  <p>
                    {previewFailed
                      ? "区域图形未能加载，暂时无法预览。请检查本地资源后重新打开政策面板。"
                      : Object.keys(atlas).length
                        ? "此道路段暂无空间预览，应用时按路网核验。"
                        : "正在读取空间预览…"}
                  </p>
                )}
                <details
                  key={r.scope}
                  open={
                    r.scope === "way" && !ways.some(([k]) => k === r.target)
                      ? true
                      : undefined
                  }
                >
                  <summary>范围与方向详情</summary>
                  {r.scope === "region" ? (
                    <p>
                      研究区编码 {r.target}
                      。此规则覆盖参考面内的地面路段。桥隧、高架可使用指定道路段单独设置。
                    </p>
                  ) : (
                    <div className="policy-fields">
                      <label>
                        OSM way ID
                        <input
                          value={r.target}
                          onChange={(e) =>
                            setRule(i, { target: e.target.value.trim() })
                          }
                        />
                      </label>
                      <label>
                        限制方向
                        <FieldMenu
                          value={r.direction}
                          onChange={(e) =>
                            setRule(i, {
                              direction: e.target.value as Rule["direction"],
                            })
                          }
                        >
                          <option value="both">全部可通行方向</option>
                          <option value="forward">OSM 节点顺序正向</option>
                          <option value="reverse">OSM 节点顺序反向</option>
                        </FieldMenu>
                      </label>
                    </div>
                  )}
                </details>
                <h4>限制什么时候</h4>
                <div className="policy-fields">
                  <label>
                    开始日期
                    <input
                      type="date"
                      value={r.from}
                      onChange={(e) => setRule(i, { from: e.target.value })}
                    />
                  </label>
                  <label>
                    结束日期
                    <input
                      type="date"
                      value={r.to}
                      onChange={(e) => setRule(i, { to: e.target.value })}
                    />
                  </label>
                  <label>
                    每日开始
                    <input
                      type="time"
                      value={minuteText(r.start)}
                      onChange={(e) =>
                        setRule(i, { start: parseMinute(e.target.value) })
                      }
                    />
                  </label>
                  <div>
                    每日结束
                    <EndTime
                      value={r.end}
                      change={(end) => setRule(i, { end })}
                    />
                  </div>
                  <label>
                    重复日期
                    <FieldMenu
                      value={customDays[r.id] ? "自定义" : weekMode(r.weekdays)}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setCustomDays({
                          ...customDays,
                          [r.id]: mode === "自定义",
                        });
                        if (mode !== "自定义")
                          setRule(i, {
                            weekdays: [
                              ...weekSets[mode as keyof typeof weekSets],
                            ],
                          });
                      }}
                    >
                      {["每天", "工作日", "周末", "自定义"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </FieldMenu>
                  </label>
                </div>
                {(customDays[r.id] || weekMode(r.weekdays) === "自定义") && (
                  <Checks
                    label="选择星期"
                    options={weekSets.每天.map(
                      (n) => [n, "周" + "日一二三四五六"[n]] as const,
                    )}
                    value={r.weekdays}
                    onChange={(weekdays) => {
                      setCustomDays({ ...customDays, [r.id]: true });
                      setRule(i, { weekdays });
                    }}
                  />
                )}
                <h4>限制哪些车</h4>
                <Checks
                  label="车辆类型"
                  options={classOptions}
                  value={r.classes}
                  onChange={(classes) => setRule(i, { classes })}
                />
                <Checks
                  label="动力类型"
                  options={[
                    ["fuel", "燃油"],
                    ["electric", "纯电"],
                  ]}
                  value={r.energies}
                  onChange={(energies) => setRule(i, { energies })}
                />
                <h4>如何限制</h4>
                <label>
                  通行限制方式
                  <FieldMenu
                    value={r.access}
                    onChange={(e) =>
                      setRule(i, { access: e.target.value as Rule["access"] })
                    }
                  >
                    <option value="entry">禁止进入</option>
                    <option value="occupancy">禁止在受限路段通行</option>
                  </FieldMenu>
                </label>
                <p>
                  {r.access === "entry"
                    ? "只检查车辆进入的时刻。限行前已进入的车辆可以继续驶离。"
                    : "检查车辆在路段内的整个行驶时段。即使提前进入，限行开始后仍在路段内也会受限。"}
                </p>
                <p className="policy-preview">
                  {r.enabled ? summary(r) : "此规则已停用。"}
                </p>
              </div>
            )}
          </section>
        ))}
        <div className="lab-controls">
          <button
            disabled={p.rules.length >= 12}
            onClick={() => {
              let n = 1;
              while (p.rules.some((r) => r.id === "R" + n)) n++;
              setOpenRule("R" + n);
              setP({
                ...p,
                rules: [
                  ...p.rules,
                  { ...defaultPolicy(date).rules[0], id: "R" + n },
                ],
              });
            }}
          >
            添加规则
          </button>
        </div>
        <details>
          <summary>保存、加载与高级配置</summary>
          <div className="lab-controls">
            <button
              onClick={() => {
                setCustomDays({});
                const restored = defaultPolicy(date);
                setP(restored);
                setOpenRule(restored.rules[0]?.id);
                setNotice("已恢复本日默认假设，请应用。");
              }}
            >
              恢复默认
            </button>
            <button
              onClick={() =>
                act(() => {
                  validatePolicy(p);
                  localStorage.setItem(storageKey, JSON.stringify(p));
                  setNotice("已保存在此浏览器。");
                })
              }
            >
              保存配置
            </button>
            <button
              onClick={() => act(() => load(localStorage.getItem(storageKey)))}
            >
              加载配置
            </button>
            <button
              onClick={() =>
                act(() => {
                  validatePolicy(p);
                  downloadJson("假设政策.json", p);
                })
              }
            >
              导出配置
            </button>
            <label>
              导入配置
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    if (f.size > 100000) throw Error("配置文件超过 100,000 字节，请选择较小的文件");
                    load(await f.text());
                  } catch (err) {
                    setNotice(policyIssue(err));
                  }
                }}
              />
            </label>
          </div>
        </details>
      </div>
      <footer>
        <div>
          <small>
            {batch
              ? "应用后请点击「开始分析」重新计算任务。"
              : "应用后将立即按当前运输需求重新计算路线。"}
          </small>
          <output role="status">{userReason(notice, p)}</output>
        </div>
        <button
          className="lab-primary"
          onClick={() =>
            act(() => {
              validatePolicy(p);
              onApply(p);
            })
          }
        >
          {batch ? "应用政策到实验" : "应用政策并重新计算"}
        </button>
      </footer>
    </dialog>
  );
}
function EndTime({
  value,
  change,
}: {
  value: number;
  change: (n: number) => void;
}) {
  // A native time input represents midnight as 00:00; a separate choice supports 24:00.
  return (
    <span className="policy-end-time">
      <input
        aria-label="每日结束"
        type="time"
        value={minuteText(value === 1440 ? 0 : value)}
        onChange={(e) => change(parseMinute(e.target.value))}
      />
      <label className="inline-check">
        <input
          type="checkbox"
          checked={value === 1440}
          onChange={(e) => change(e.target.checked ? 1440 : 0)}
        />
        24:00
      </label>
    </span>
  );
}
