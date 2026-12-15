import { setDimension, orient, orientationSnapshot } from "../map/orientation";
import { useState } from "react";
import { Drawer } from "../components/ui";
import { useApp } from "../stores/app";
import { parseCommand } from "./actions";
import type { AssistantAction, QueryFilter } from "../contracts";
export function Assistant() {
  const [input, setInput] = useState("只看新能源"),
    [plan, setPlan] = useState<AssistantAction | null>(null),
    [message, setMessage] = useState(""),
    [undo, setUndo] = useState<(() => void) | null>(null),
    [version, setVersion] = useState("");
  const state = useApp();
  function preview() {
    const action = parseCommand(input, state.regions);
    setPlan(action);
    setVersion(JSON.stringify(state.filter));
    setMessage(
      action
        ? "请检查操作预览，应用后可撤销。"
        : "暂不支持这条指令。请从下方示例中选择。",
    );
  }
  function apply() {
    if (!plan) return;
    if (version !== JSON.stringify(state.filter)) {
      setMessage("查询条件已变化，请重新预览。");
      setPlan(null);
      return;
    }
    const before = {
      filter: structuredClone(state.filter),
      style: structuredClone(state.style),
      camera: { ...orientationSnapshot() },
    };
    setUndo(() => () => {
      state.setFilter(before.filter as QueryFilter);
      state.setStyle(before.style);
      if (plan.type === "dimension") orient(before.camera);
      if (plan.type === "region")
        state.focus(before.filter.regions[0] || "__detail");
      setMessage("已撤销上次操作");
      setUndo(null);
    });
    if (plan.type === "energy") state.setFilter({ energies: plan.value });
    if (plan.type === "dimension") setDimension(plan.value);
    if (plan.type === "trail") state.setStyle({ trail: plan.value });
    if (plan.type === "region") {
      state.setFilter({ regions: [plan.value] });
      state.focus(plan.value);
    }
    setMessage(`已应用：${input}`);
    setPlan(null);
  }
  return (
    <Drawer title="本地操作助手">
      <span className="status-label amber">尚未连接模型服务</span>
      <h3>本地指令演示</h3>
      <p className="muted">
        选择示例或输入支持的指令，可以调整筛选、视角、尾迹和定位。
      </p>
      <div className="suggestions">
        {[
          "只看新能源",
          "切二维",
          "缩短尾迹",
          `定位${state.regions[0]?.properties.code || "LT-01"}`,
        ].map((t) => (
          <button
            key={t}
            onClick={() => {
              setInput(t);
              setPlan(null);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <label className="field-label">
        操作指令
        <textarea
          aria-label="操作指令"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setPlan(null);
          }}
          maxLength={120}
        />
      </label>
      <button className="accent wide" onClick={preview}>
        生成操作预览
      </button>
      {plan && (
        <div className="action-preview">
          <span className="eyebrow">待应用操作</span>
          <h3>{input}</h3>
          <details><summary>指令技术详情</summary><code>{JSON.stringify(plan)}</code></details>
          <button className="accent wide" onClick={apply}>
            应用操作
          </button>
        </div>
      )}
      <p role="status">{message}</p>
      {undo && <button onClick={undo}>撤销上次操作</button>}
      <details className="dependency-box">
        <summary>模型服务与权限</summary>
        <p>
          缺受控模型网关、使用授权、费用预算与数据发送范围。接口：AssistantAction
          白名单；模型输出也需校验与预览。
        </p>
      </details>
    </Drawer>
  );
}
