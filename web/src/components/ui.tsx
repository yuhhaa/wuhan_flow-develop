import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useApp } from "../stores/app";
export const energyLabels = {
  electric: "新能源",
  fuel: "燃油",
  unknown: "未知",
};
export const classLabels = {
  light: "轻型",
  medium: "中型",
  heavy: "重型",
  unknown: "未知",
};
export function Section({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: string;
}) {
  return (
    <section className="control-section">
      <div className="section-title">
        {title}
        {note && <small>{note}</small>}
      </div>
      {children}
    </section>
  );
}
export function Chips<T extends string>({
  values,
  selected,
  onChange,
  labels,
}: {
  values: T[];
  selected: T[];
  onChange: (v: T[]) => void;
  labels?: Record<T, string>;
}) {
  return (
    <div className="chips">
      {values.map((v) => (
        <button
          key={v}
          aria-pressed={selected.includes(v)}
          className={selected.includes(v) ? "selected" : ""}
          onClick={() =>
            onChange(
              selected.includes(v)
                ? selected.filter((x) => x !== v)
                : [...selected, v],
            )
          }
        >
          {labels?.[v] || v}
        </button>
      ))}
    </div>
  );
}
export function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="range-field">
      <span>
        {label}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        aria-label={label}
        type="range"
        style={{ "--range-fill": `${Math.min(100, Math.max(0, 100 * (value - min) / (max - min || 1)))}%` } as React.CSSProperties}
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      className="toggle-row"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
    >
      {label}
      <span className={checked ? "switch on" : "switch"} />
    </button>
  );
}
export function Drawer({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const old = document.activeElement as HTMLElement;
    const first = ref.current?.querySelector<HTMLElement>(
      "button,input,select",
    );
    first?.focus();
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") useApp.setState({ drawer: null });
      if (e.key === "Tab") {
        const items = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input,select,textarea,a[href]",
          ) || [],
        );
        if (e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault();
          items.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
          e.preventDefault();
          items[0]?.focus();
        }
      }
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
      old?.focus();
    };
  }, []);
  return (
    <aside ref={ref} className="drawer panel" role="dialog" aria-label={title}>
      <div className="panel-title">
        <h2>{title}</h2>
        <button
          aria-label="关闭抽屉"
          onClick={() => useApp.setState({ drawer: null })}
        >
          <X size={18} />
        </button>
      </div>
      <div className="drawer-scroll">{children}</div>
    </aside>
  );
}
