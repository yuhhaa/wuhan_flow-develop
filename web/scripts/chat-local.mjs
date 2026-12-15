import { loadEnv } from "vite";
import { configFrom, probe, reply, ChatError } from "./chat-provider.mjs";

const sensitive =
  /(?:[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}|\b[A-HJ-NPR-Z0-9]{17}\b|[\p{Script=Han}A-Za-z0-9]{2,}(?:有限公司|有限责任公司|集团公司)|(?:VIN|车牌号|企业名称|公司名称|经度|纬度|longitude|latitude)\s*[:：=]\s*\S+|[-+]?\d{1,3}\.\d{2,}\s*[,，;\s]\s*[-+]?\d{1,3}\.\d{2,}|(?:coordinates|FeatureCollection|<trkpt)\b)/iu;
export const privateText = (s) => sensitive.test(s.normalize("NFKC"));
const idPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let s = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 10000) throw new ChatError("invalid");
  }
  try {
    return JSON.parse(s);
  } catch {
    throw new ChatError("invalid");
  }
}
export function chatMiddleware(env, { timeoutMs = 60000, rate = 20 } = {}) {
  const sessions = new Map(),
    calls = [];
  let health = null,
    probing = null,
    active = 0;
  const now = () => Date.now();
  const mark = (status) => {
    health = { status, until: now() + 30000 };
    return status;
  };
  return async (req, res, next) => {
    const path = req.url?.split("?")[0];
    if (!["/api/ai/status", "/api/ai/chat", "/api/ai/reset"].includes(path))
      return next();
    const host = req.headers.host ?? "";
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      req.headers["sec-fetch-site"] === "cross-site" ||
      (req.method === "POST" &&
        req.headers.origin !== "http://" + host &&
        req.headers.origin !== "https://" + host)
    )
      return json(res, 403, { code: "forbidden" });
    let config;
    try {
      config = configFrom(env);
    } catch {
      return json(res, 400, { code: "configuration" });
    }
    if (path === "/api/ai/status" && req.method === "GET") {
      if (!config) return json(res, 200, { status: "unconfigured" });
      if (!health || now() >= health.until) {
        probing ??= probe(config, AbortSignal.timeout(5000))
          .catch((e) =>
            e.name === "TimeoutError"
              ? "timeout"
              : e.code === "configuration"
                ? "unverified"
                : "unavailable",
          )
          .then(mark)
          .finally(() => {
            probing = null;
          });
        await probing;
      }
      return json(res, 200, { status: health.status });
    }
    if (req.method !== "POST" || path === "/api/ai/status")
      return json(res, 405, { code: "invalid" });
    if (req.headers["content-type"]?.split(";")[0] !== "application/json")
      return json(res, 415, { code: "invalid" });
    let data;
    try {
      data = await body(req);
    } catch {
      return json(res, 400, { code: "invalid" });
    }
    if (!data || !idPattern.test(data.session ?? ""))
      return json(res, 400, { code: "invalid" });
    for (const [id, s] of sessions)
      if (!s.busy && s.at < now() - 3600000) sessions.delete(id);
    let s = sessions.get(data.session);
    if (path === "/api/ai/reset") {
      s?.busy?.abort();
      sessions.delete(data.session);
      return json(res, 200, { ok: true });
    }
    if (!config) return json(res, 503, { code: "unconfigured" });
    if (
      !idPattern.test(data.turn ?? "") ||
      typeof data.text !== "string" ||
      !data.text.trim() ||
      data.text.length > 3000 ||
      Object.keys(data).some(
        (k) => !["text", "session", "turn", "continued"].includes(k),
      )
    )
      return json(res, 400, { code: "invalid" });
    if (privateText(data.text)) return json(res, 422, { code: "private" });
    if (!s && data.continued) return json(res, 409, { code: "expired" });
    while (calls.length && calls[0] < now() - 60000) calls.shift();
    if (
      s?.busy ||
      active >= 3 ||
      calls.length >= rate ||
      (!s && sessions.size >= 128)
    )
      return json(res, 429, { code: "limited" });
    if (!s) {
      s = { history: [], at: now() };
      sessions.set(data.session, s);
    }
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    });
    const emit = (packet) => {
      if (!res.destroyed) res.write(JSON.stringify(packet) + "\n");
    };
    if (s.last?.turn === data.turn && s.last.text === data.text) {
      emit({ delta: s.last.answer });
      emit({ done: true });
      return res.end();
    }
    const c = new AbortController();
    s.busy = c;
    s.at = now();
    active++;
    calls.push(now());
    const closed = () => {
      if (!res.writableEnded) c.abort();
    };
    res.on("close", closed);
    let timed = false,
      answer = "";
    const timer = setTimeout(() => {
      timed = true;
      c.abort();
    }, timeoutMs);
    try {
      const history = s.history.slice();
      while (history.reduce((n, m) => n + m.content.length, 0) > 22000)
        history.splice(0, 2);
      const user = { role: "user", content: data.text.trim() };
      for await (const delta of reply(config, [...history, user], c.signal)) {
        answer += delta;
        if (answer.length > 24000) throw new ChatError("length");
        emit({ delta });
      }
      c.signal.throwIfAborted();
      s.last = { turn: data.turn, text: data.text, answer };
      const safeAnswer = privateText(answer)
        ? "[上轮答复含身份或位置格式，已从上下文移除]"
        : answer;
      s.history = [
        ...history,
        user,
        { role: "assistant", content: safeAnswer },
      ].slice(-16);
      mark("connected");
      emit({ done: true });
    } catch (e) {
      const code = timed
        ? "timeout"
        : e instanceof ChatError
          ? e.code
          : c.signal.aborted
            ? "stopped"
            : "unavailable";
      if (code !== "stopped")
        mark(
          code === "configuration"
            ? "unverified"
            : code === "timeout"
              ? "timeout"
              : "unavailable",
        );
      emit({ error: code });
    } finally {
      clearTimeout(timer);
      res.off("close", closed);
      active--;
      s.busy = null;
      s.at = now();
      res.end();
    }
  };
}
export function chatLocal() {
  let env;
  function attach(server) {
    server.middlewares.use(chatMiddleware(env));
  }
  return {
    name: "local-model-chat",
    configResolved(config) {
      env = loadEnv(config.mode, config.envDir, "WF_AI_");
    },
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
