// Server-only adapter for OpenAI-compatible Chat Completions. No business-data imports.
export const instructions =
  "你是 WUHAN FLOW 的通用问答助手，使用用户的语言回答。可解释交通、物流、低排放区、路径、GPS、OD、压缩和碳排放知识。顶部导航有地图工作台、路径规划、对比分析、节能减排评估、数据配置。演示车辆和运输任务为合成数据，政策为假设，能耗与CO₂为参考参数估算。你只能看到聊天文字，没有实时统计、地图选区、路线、政策、工具或数据库权限；涉及实时数据时明确说明无法读取，不得猜数或宣称已执行操作。不要索取、复述或推算车辆或企业身份、原始坐标。";
export class ChatError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
export function configFrom(env) {
  const base = env.WF_AI_BASE_URL?.trim(),
    model = env.WF_AI_MODEL?.trim(),
    key = env.WF_AI_API_KEY?.trim();
  if (!base || !model || !key) return null;
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new ChatError("configuration");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" && !(local && url.protocol === "http:"))
  )
    throw new ChatError("configuration");
  return { base: url.href.replace(/\/$/, ""), model, key };
}
function upstreamError(status) {
  return new ChatError(
    status === 401 || status === 403 || status === 404
      ? "configuration"
      : status === 429
        ? "limited"
        : status >= 500
          ? "unavailable"
          : "failed",
  );
}
export async function* reply(config, messages, signal) {
  const r = await fetch(config.base + "/chat/completions", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + config.key,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: "system", content: instructions }, ...messages],
      stream: true,
    }),
    signal,
  });
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    throw upstreamError(r.status);
  }
  if (!r.headers.get("content-type")?.includes("text/event-stream")) {
    await r.body.cancel();
    throw new ChatError("protocol");
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "",
    data = [],
    size = 0,
    hasText = false,
    finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += value;
      let end;
      while ((end = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, end).replace(/\r$/, "");
        pending = pending.slice(end + 1);
        if (line.startsWith("data:")) {
          data.push(line.slice(5).trimStart());
          size += line.length;
          if (size > 65536) throw new ChatError("protocol");
        }
        if (line !== "" || !data.length) continue;
        const packet = data.join("\n");
        data = [];
        size = 0;
        if (packet === "[DONE]") {
          if (!hasText) throw new ChatError("empty");
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(packet);
        } catch {
          throw new ChatError("protocol");
        }
        if (parsed.error) throw new ChatError("failed");
        const choice = parsed.choices?.[0],
          text = choice?.delta?.content;
        if (typeof text === "string" && text) {
          hasText = true;
          yield text;
        }
        if (choice?.finish_reason) finished = true;
      }
      if (pending.length > 65536) throw new ChatError("protocol");
    }
    if (!finished || !hasText) throw new ChatError("interrupted");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function probe(config, signal) {
  const r = await fetch(config.base + "/models", {
    redirect: "error",
    headers: { Authorization: "Bearer " + config.key },
    signal,
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw upstreamError(r.status);
  }
  const catalog = await r.json();
  return Array.isArray(catalog.data) &&
    catalog.data.some((m) => m.id === config.model)
    ? "available"
    : "unverified";
}
