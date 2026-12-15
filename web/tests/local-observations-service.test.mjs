import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const record = vi.hoisted(() => ({
  sha256: "a".repeat(64),
  points: 4,
  vehicles: 1,
  crs: "unknown",
  privateSource: "must-not-be-returned",
  additionalFiles: [
    { sha256: "b".repeat(64), points: 3, vehicles: 1, crs: "unknown" },
  ],
}));
vi.mock("node:fs", () => ({ readFileSync: () => JSON.stringify(record) }));
import { localObservations } from "../scripts/local-observations.mjs";
beforeEach(() => vi.stubEnv("WF_LOCAL_GPS_MANIFEST", "private-test-only.json"));
afterEach(() => vi.unstubAllEnvs());
function call({
  origin = "http://127.0.0.1:5390",
  address = "127.0.0.1",
  hash = "a".repeat(64),
} = {}) {
  let middleware;
  localObservations().configureServer({
    middlewares: {
      use: (_path, handler) => {
        middleware = handler;
      },
    },
  });
  const req = new EventEmitter();
  Object.assign(req, {
    headers: { host: "127.0.0.1:5390", origin },
    socket: { remoteAddress: address },
    method: "POST",
    url: "/",
  });
  const response = {
    code: 200,
    body: "",
    setHeader() {},
    writeHead(code) {
      this.code = code;
    },
    end(body) {
      this.body = body;
    },
  };
  middleware(req, response);
  req.emit("data", JSON.stringify({ sha256: hash }));
  req.emit("end");
  return response;
}
it("authorizes only a registered digest and returns counts without source fields", () => {
  const result = call();
  expect(result.code).toBe(200);
  expect(Object.keys(JSON.parse(result.body)).sort()).toEqual([
    "authorized",
    "crs",
    "points",
    "sha256",
    "vehicles",
  ]);
  expect(result.body).not.toContain("must-not-be-returned");
  expect(call({ hash: "b".repeat(64) }).code).toBe(200);
});
it("rejects cross-origin, non-loopback and unregistered data", () => {
  expect(call({ origin: "https://outside.invalid" }).code).toBe(403);
  expect(call({ address: "192.168.1.2" }).code).toBe(403);
  expect(call({ hash: "c".repeat(64) }).code).toBe(403);
});
