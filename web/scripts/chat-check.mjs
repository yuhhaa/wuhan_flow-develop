import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import { preview } from "vite";
import { chromium } from "@playwright/test";
import { chatMiddleware } from "./chat-local.mjs";

const dir = "../docs/ai-assistant/evidence",
  capture = process.argv.includes("--browser");
const token = "local-fixture-only",
  calls = [],
  checks = [];
const confirm = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};
const launch = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, url: "http://127.0.0.1:" + server.address().port };
};
let cancelled = 0;
const upstream = await launch(async (req, res) => {
  if (req.headers.authorization !== "Bearer " + token) {
    res.writeHead(401).end();
    return;
  }
  if (req.url === "/v1/models") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ data: [{ id: "fixture" }] }));
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const msg = JSON.parse(Buffer.concat(chunks)).messages;
  calls.push(msg);
  const last = msg.at(-1).content;
  if (
    last === "模拟故障" ||
    (last === "可重试故障" &&
      calls.filter((m) => m.at(-1).content === last).length === 1)
  ) {
    res.writeHead(503).end();
    return;
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.flushHeaders();
  const text =
    last === "长回复测试"
      ? "分段回答。\n\n".repeat(110)
      : last === "承接上文"
        ? "测试服务收到上文：" + msg.at(-3)?.content
        : "【本机测试服务】\n\n**流式回答样例**\n\n```js\nconsole.log('fixture');\n```\n\n<img src=x onerror=alert(1)>";
  let i = 0;
  const timer = setInterval(
    () => {
      if (i >= text.length) {
        clearInterval(timer);
        res.end("data: [DONE]\n\n");
        return;
      }
      res.write(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { content: text.slice(i, i + 8) } }],
          }) +
          "\r\n\r\n",
      );
      i += 8;
    },
    last === "慢速测试" ? 800 : 10,
  );
  res.on("close", () => {
    clearInterval(timer);
    if (!res.writableEnded) cancelled++;
  });
});
const cfg = {
  WF_AI_API_KEY: token,
  WF_AI_BASE_URL: upstream.url + "/v1",
  WF_AI_MODEL: "fixture",
};
const servers = [upstream.server];
let app, browser;
try {
  const expose = async (env, options) => {
    const handler = chatMiddleware(env, options);
    const s = await launch((req, res) =>
      handler(req, res, () => res.writeHead(404).end()),
    );
    servers.push(s.server);
    return s.url;
  };
  const plain = await expose({}),
    api = await expose(cfg),
    expired = await expose(cfg, { timeoutMs: 30 }),
    limit = await expose(cfg, { rate: 1 });
  const post = (url, text, session = crypto.randomUUID(), extras = {}) =>
    fetch(url + "/api/ai/chat", {
      method: "POST",
      headers: { Origin: url, "Content-Type": "application/json" },
      body: JSON.stringify({
        session,
        turn: crypto.randomUUID(),
        text,
        ...extras,
      }),
    });
  const packets = async (r) =>
    (await (await r).text())
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
  confirm(
    "无配置没有连接成功",
    (await (await fetch(plain + "/api/ai/status")).json()).status ===
      "unconfigured",
  );
  confirm(
    "目录中实际匹配模型",
    (await (await fetch(api + "/api/ai/status")).json()).status === "available",
  );
  const id = crypto.randomUUID();
  let response = await packets(post(api, "你好", id));
  confirm("多段流式回复与终止", response.length > 4 && response.at(-1).done);
  response = await packets(post(api, "承接上文", id, { continued: true }));
  confirm(
    "服务器上下文保留两轮",
    response
      .map((x) => x.delta)
      .join("")
      .includes("你好") && calls.at(-1).length === 4,
  );
  confirm(
    "系统提示包含实时访问边界",
    calls.at(-1)[0].content.includes("没有实时统计"),
  );
  const prior = calls.length;
  for (const text of [
    "测试车牌 鄂A12345",
    "实例 114.12345,30.23456",
    "示例有限责任公司",
    "VIN: TEST0000000000001",
  ])
    assert.equal((await post(api, text)).status, 422);
  confirm("身份与坐标样式输入在外发前拦截", prior === calls.length);
  confirm(
    "客户端不能附加业务字段",
    (await post(api, "你好", id, { dataset: "fake" })).status === 400,
  );
  confirm(
    "无同源来源拒绝",
    (await fetch(api + "/api/ai/chat", { method: "POST" })).status === 403,
  );
  confirm(
    "上游错误可区分",
    (await packets(post(api, "模拟故障", id))).at(-1).error === "unavailable",
  );
  confirm(
    "超时终止",
    (await packets(post(expired, "慢速测试"))).at(-1).error === "timeout",
  );
  await packets(post(limit, "问候"));
  confirm("限流", (await post(limit, "问候")).status === 429);
  confirm(
    "过期会话不会假装保留上文",
    (await post(api, "继续", crypto.randomUUID(), { continued: true }))
      .status === 409,
  );
  if (capture) {
    browser = await chromium.launch({ channel: "msedge" });
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    const start = async (port) => {
      app = await preview({
        preview: { host: "127.0.0.1", port, strictPort: true },
        logLevel: "error",
      });
      await page.goto("http://127.0.0.1:" + port + "/routing");
      await page.getByRole("button", { name: "AI 智能助手" }).click();
    };
    const shot = async (name) =>
      page.screenshot({ path: dir + "/" + name + ".png" });
    await start(5346);
    await page.getByText("尚未配置模型服务", { exact: true }).waitFor();
    await shot("未配置");
    await app.close();
    app = null;
    Object.assign(process.env, cfg);
    await start(5347);
    const btn = (name) => page.getByRole("button", { name, exact: true }),
      input = page.getByLabel("聊天问题"),
      dialog = page.getByRole("dialog", { name: "AI 智能助手" });
    const send = async (t) => {
      await input.fill(t);
      await input.press("Enter");
    };
    await page.getByText("模型接口可访问", { exact: true }).waitFor();
    await send("什么是低排放区？");
    await btn("复制回答").waitFor();
    confirm(
      "安全 Markdown 和代码块",
      (await dialog.locator("pre code").count()) === 1 &&
        (await dialog.locator("img,script").count()) === 0,
    );
    await send("承接上文");
    await dialog
      .getByText("测试服务收到上文：什么是低排放区？", { exact: true })
      .waitFor();
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [680, 800],
    ]) {
      await page.setViewportSize({ width, height });
      const b = await dialog.boundingBox();
      assert.ok(
        b.x >= 0 &&
          b.y >= 0 &&
          b.x + b.width <= width + 1 &&
          b.y + b.height <= height + 1,
      );
      await shot("测试对话-" + width);
    }
    await btn("收起聊天").click();
    await btn("AI 智能助手").click();
    confirm(
      "收起再展开保留本次会话",
      (await dialog.locator("article").count()) === 2,
    );
    await send("慢速测试");
    await page.waitForTimeout(160);
    await btn("停止回答").click();
    await page.getByText("已停止回答。", { exact: true }).waitFor();
    await page.waitForTimeout(250);
    confirm("停止能中断上游", cancelled >= 2);
    await send("模拟故障");
    await dialog.getByText("服务暂不可用，请稍后重试。").waitFor();
    await btn("编辑问题").click();
    confirm(
      "故障保留问题与重试",
      (await input.inputValue()) === "模拟故障" &&
        (await btn("重试回答").isVisible()),
    );
    await send("可重试故障");
    await dialog.getByRole("button", { name: "重试回答" }).click();
    await dialog.locator("article").last().getByLabel("复制回答").waitFor();
    confirm(
      "重试成功且问题未重复",
      (await dialog
        .locator("article")
        .last()
        .locator(".wf-question")
        .textContent()) === "可重试故障",
    );
    await send("长回复测试");
    await dialog.locator("article").last().getByLabel("复制回答").waitFor();
    confirm(
      "长回答正文可滚动",
      await dialog
        .locator(".wf-messages")
        .evaluate((el) => el.scrollHeight > el.clientHeight),
    );
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await dialog.locator("article").last().getByLabel("复制回答").click();
    confirm(
      "复制保留完整正文",
      (await page.evaluate(() => navigator.clipboard.readText())).includes(
        "分段回答。",
      ),
    );
    await btn("新建对话").click();
    confirm(
      "新建对话清空记录",
      (await dialog.locator("article").count()) === 0,
    );
    confirm("网页不接收服务密钥", !(await page.content()).includes(token));
  }
  const evidence = {
    upstream: "local deterministic test fixture",
    realModelVerified: false,
    checks,
  };
  await fs.writeFile(
    dir + "/checks" + (capture ? "-browser" : "") + ".json",
    JSON.stringify(evidence, null, 2),
  );
  console.log(checks.length + " checks passed");
} finally {
  await browser?.close();
  await app?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
}
