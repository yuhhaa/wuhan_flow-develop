import { useEffect, useRef, useState } from "react";
import {RouteContext} from '../platform/RouteContext'
import {
  ArrowUp,
  Check,
  Copy,
  MessageSquarePlus,
  Square,
  X,
  Sparkles,
} from "lucide-react";
import "./chat.css";

const statuses: Record<string, string> = {
  checking: "正在连接",
  unconfigured: "尚未配置模型服务",
  available: "模型接口可访问",
  unverified: "模型连接待验证",
  connected: "连接正常",
  unavailable: "服务暂不可用",
  timeout: "连接超时",
  configuration: "配置有误",
};
const errors: Record<string, string> = {
  unconfigured: "模型服务尚未配置，暂时无法回答。请联系管理员完成配置后重新打开助手。",
  configuration: "模型配置未通过验证，暂时无法回答。请联系管理员核对服务配置。",
  forbidden: "当前访问地址未通过检查，无法发送问题。请从本机统一平台打开助手。",
  unavailable: "未能连接模型，本次无法取得回答。服务暂不可用，请稍后重试。",
  expired: "会话已过期，无法继续当前对话。请复制问题并新建对话。",
  limited: "请求较频繁或服务繁忙，本次未得到回答。请稍后重试。",
  timeout: "模型响应超时，未收到完整回答。请缩短问题后重试。",
  private: "问题可能包含车辆身份、企业名称或原始位置，已暂停回答。请删除具体信息再提问。",
  invalid: "问题格式有误，无法处理。请改为简短的文字后再发送。",
  empty: "模型未返回内容，本次没有可用回答。请换一种问法重试。",
  protocol: "模型返回的内容格式不兼容，无法显示完整回答。请联系管理员检查模型服务。",
  interrupted: "连接中断，回答可能不完整。请检查网络后重试。",
  length: "回复已达长度上限，内容可能不完整。请拆分问题后重试。",
  failed: "未收到有效响应，暂时无法回答。请检查连接后重试。",
  stopped: "已停止回答。",
};
type Turn = {
  id: string;
  text: string;
  answer: string;
  state: "pending" | "done" | "error";
  error?: string;
};
const examples = [
  "什么是低排放区？",
  "怎样选择更合适的运输路线？",
  "为什么绕行后排放反而可能减少？",
  "怎么计算运输碳排放？",
];
function inline(text: string) {
  return text
    .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
    .map((t, i) =>
      t.startsWith("**") ? (
        <strong key={i}>{t.slice(2, -2)}</strong>
      ) : t.startsWith("`") ? (
        <code key={i}>{t.slice(1, -1)}</code>
      ) : (
        t
      ),
    );
}
function Markdown({ text }: { text: string }) {
  return (
    <>
      {text.split(/^`{3}[^\n]*\n?/gm).map((block, i) =>
        i % 2 ? (
          <pre key={i}>
            <code>{block.replace(/\n$/, "")}</code>
          </pre>
        ) : (
          block
            .split(/\n\s*\n/)
            .filter(Boolean)
            .map((p, j) =>
              /^#{1,6} /.test(p) ? (
                <h4 key={i + "h" + j}>{inline(p.replace(/^#{1,6} /, ""))}</h4>
              ) : p.split("\n").every((l) => /^[-*] /.test(l)) ? (
                <ul key={i + "u" + j}>
                  {p.split("\n").map((l, k) => (
                    <li key={k}>{inline(l.slice(2))}</li>
                  ))}
                </ul>
              ) : (
                <p key={i + "p" + j}>{inline(p)}</p>
              ),
            )
        ),
      )}
    </>
  );
}
export function Chat({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]),
    [input, setInput] = useState(""),
    [health, setHealth] = useState("checking"),
    [copied, setCopied] = useState("");
  const id = useRef(""),
    active = useRef<AbortController | null>(null),
    box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLTextAreaElement>(null),
    follow = useRef(true);
  const busy = turns.at(-1)?.state === "pending";
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    setHealth("checking");
    field.current?.focus();
    fetch("/api/ai/status", { signal: c.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((v) => {
        if (!c.signal.aborted) setHealth(v.status ?? v.code ?? "unavailable");
      })
      .catch(() => {
        if (!c.signal.aborted) setHealth("unavailable");
      });
    return () => c.abort();
  }, [open]);
  useEffect(() => {
    if (open && follow.current && box.current)
      box.current.scrollTop = turns.length ? box.current.scrollHeight : 0;
  }, [open, turns]);
  const change = (key: string, values: Partial<Turn>) =>
    setTurns((all) => all.map((t) => (t.id === key ? { ...t, ...values } : t)));
  async function ask(text: string, retry?: string) {
    if (active.current || !text.trim() || health === "unconfigured") return;
    id.current ||= crypto.randomUUID();
    const c = new AbortController();
    active.current = c;
    const key = retry ?? crypto.randomUUID();
    follow.current = true;
    if (retry) change(key, { state: "pending", answer: "", error: undefined });
    else {
      setTurns((all) => [
        ...all,
        { id: key, text, answer: "", state: "pending" },
      ]);
      setInput("");
    }
    try {
      const r = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: id.current,
          turn: key,
          text,
          continued: turns.some((t) => t.state === "done"),
        }),
        signal: c.signal,
      });
      if (!r.ok) throw Error((await r.json()).code ?? "failed");
      if (!r.body || !r.headers.get("content-type")?.includes("ndjson"))
        throw Error("unavailable");
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "",
        answer = "",
        complete = false;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          buffer += part.value;
          let end;
          while ((end = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, end);
            buffer = buffer.slice(end + 1);
            if (!line) continue;
            const v = JSON.parse(line);
            if (v.error) throw Error(v.error);
            if (typeof v.delta === "string") {
              answer += v.delta;
              change(key, { answer });
            }
            if (v.done === true) complete = true;
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!complete) throw Error("interrupted");
      setHealth("connected");
      change(key, { state: "done" });
    } catch (e) {
      const code = c.signal.aborted
        ? "stopped"
        : e instanceof Error && Object.hasOwn(errors, e.message)
          ? e.message
          : "failed";
      change(key, { state: "error", error: code });
      if (code === "timeout" || code === "unconfigured") setHealth(code);
      if (
        ["failed", "unavailable", "interrupted", "configuration"].includes(code)
      )
        setHealth(code === "configuration" ? code : "unavailable");
    } finally {
      if (active.current === c) active.current = null;
    }
  }
  function reset() {
    active.current?.abort();
    active.current = null;
    if (id.current)
      void fetch("/api/ai/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session: id.current }),
      }).catch(() => {});
    id.current = crypto.randomUUID();
    setTurns([]);
    setInput("");
    setCopied("");
    field.current?.focus();
  }
  if (!open) return null;
  return (
    <aside
      className="wf-chat"
      role="dialog"
      aria-label="AI 智能助手"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        <Sparkles size={20} />
        <div>
          <h2>AI 智能助手</h2>
          <small role="status">{Object.hasOwn(statuses, health) ? statuses[health] : "连接状态待确认"}</small>
        </div>
        <button title="新建对话" aria-label="新建对话" onClick={reset}>
          <MessageSquarePlus size={18} />
        </button>
        <button aria-label="收起聊天" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div
        className="wf-messages"
        ref={box}
        onScroll={() => {
          const el = box.current;
          if (el)
            follow.current =
              el.scrollHeight - el.clientHeight - el.scrollTop < 64;
        }}
      >
        {!turns.length && (
          <section className="wf-welcome">
            <h3>想了解什么？</h3>
              {import.meta.env.VITE_UNIFIED==='1'&&<RouteContext/>}
            <p>可以询问运输路线、减排估算或平台用法。</p>
            {examples.map((t) => (
              <button
                key={t}
                onClick={() => {
                  setInput(t);
                  field.current?.focus();
                }}
              >
                {t}
              </button>
            ))}
          </section>
        )}
        {["unconfigured", "unavailable", "timeout", "configuration"].includes(health) && !turns.at(-1)?.error && (
          <div className="wf-config" role="status">
            {health === "timeout" ? "模型连接超时，暂时无法确认服务状态。请检查网络后重新打开助手。" : errors[health]}
            {["unconfigured", "configuration"].includes(health) && (
              <details>
                <summary>管理员配置说明</summary>
                请参照 web/.env.example 在服务端配置模型地址、名称和密钥，重启后重新打开助手。请勿在聊天中填写密钥。
              </details>
            )}
          </div>
        )}
        {turns.map((t, i) => (
          <article key={t.id}>
            <div className="wf-question">{t.text}</div>
            <b className="wf-author">AI 助手</b>
            <div className="wf-answer">
              <Markdown text={t.answer} />
            </div>
            {t.state === "pending" && !t.answer && (
              <small role="status">正在等待模型回答…</small>
            )}
            {t.error && <p role="status">{errors[t.error]}</p>}
            {t.state === "error" && i === turns.length - 1 && (
              <div>
                <button
                  onClick={() => void ask(t.text, t.id)}
                  disabled={health === "unconfigured"}
                >
                  重试回答
                </button>{" "}
                <button
                  onClick={() => {
                    setInput(t.text);
                    field.current?.focus();
                  }}
                >
                  编辑问题
                </button>
              </div>
            )}
            {t.answer && t.state !== "pending" && (
              <button
                aria-label="复制回答"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(t.answer);
                    setCopied(t.id);
                  } catch {
                    setCopied("error");
                  }
                }}
              >
                {copied === t.id ? <Check size={14} /> : <Copy size={14} />}{" "}
                {copied === t.id ? "已复制" : "复制"}
              </button>
            )}
          </article>
        ))}
        {copied === "error" && (
          <small>浏览器未允许复制，可选中回答手动复制。</small>
        )}
      </div>
      <footer>
        <small>仅发送聊天文字。请勿输入车牌、企业信息或精确定位记录。</small>
        <textarea
          ref={field}
          maxLength={3000}
          aria-label="聊天问题"
          placeholder="输入问题…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void ask(input);
            }
          }}
        />
        <div>
          <small>Shift + Enter 换行</small>
          {busy ? (
            <button onClick={() => active.current?.abort()}>
              <Square size={13} />
              停止回答
            </button>
          ) : (
            <button
              disabled={!input.trim() || health === "unconfigured"}
              onClick={() => void ask(input)}
            >
              <ArrowUp size={15} />
              发送
            </button>
          )}
        </div>
      </footer>
    </aside>
  );
}
