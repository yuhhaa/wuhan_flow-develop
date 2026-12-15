import { afterEach, expect, it, vi } from "vitest";
import { DemoResourceCache } from "../src/simulation/resourceCache";
import { gzipSync } from "node:zlib";

async function asset(value: unknown) {
  const text = JSON.stringify(value);
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((n) => n.toString(16).padStart(2, "0")).join("");
  return { text, digest };
}
afterEach(() => vi.unstubAllGlobals());

const policyIndex = "/demo/daily-v2.0.2-citywide-independent-demand-2000/policy-index.json.gz";
it("accepts transparently decoded day-index bytes without caching detached buffers", async () => {
  const data=await asset({name:"合成索引",rows:[1,2]});
  const {entries}=mockIndexStorage();
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(data.text)));
  await expect(new DemoResourceCache().json(policyIndex,data.digest)).resolves.toEqual({name:"合成索引",rows:[1,2]});
  expect(entries.size).toBe(0);
});
function mockIndexStorage() {
  const entries = new Map<string, Response>();
  const disk = {
    match: async (key: string) => entries.get(key)?.clone(),
    put: async (key: string, response: Response) => { entries.set(key, response); },
    keys: async () => [...entries.keys()],
    delete: async (key: string) => entries.delete(key),
  };
  const open = vi.fn().mockResolvedValue(disk);
  vi.stubGlobal("caches", { open });
  return { entries, open };
}

it("persists verified public index bytes across instances and repairs a corrupted copy", async () => {
  const { entries } = mockIndexStorage();
  const source = await asset({ revision: 2 });
  const fetcher = vi.fn(async () => new Response(new Uint8Array(gzipSync(source.text))));
  vi.stubGlobal("fetch", fetcher);
  const read = () => new DemoResourceCache().json(policyIndex, source.digest);
  await expect(read()).resolves.toEqual({ revision: 2 });
  await expect(read()).resolves.toEqual({ revision: 2 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  entries.set(policyIndex + "?content_sha256=" + source.digest, new Response("{}"));
  await expect(read()).resolves.toEqual({ revision: 2 });
  await expect(read()).resolves.toEqual({ revision: 2 });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("keeps at most two compressed public indices and ignores unrelated datasets", async () => {
  const { entries, open } = mockIndexStorage();
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const keys = [];
  for (const revision of [1, 2, 3]) {
    const data = await asset({ revision });
    fetcher.mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(data.text))));
    await new DemoResourceCache().json(policyIndex, data.digest);
    keys.push(policyIndex + "?content_sha256=" + data.digest);
  }
  expect([...entries.keys()]).toEqual(keys.slice(1));
  const other = await asset({ synthetic: true });
  fetcher.mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(other.text))));
  await new DemoResourceCache().json("/imports/local.json.gz", other.digest);
  expect(open).toHaveBeenCalledTimes(3);
  expect([...entries.keys()]).toEqual(keys.slice(1));
});

it("merges resource requests while one caller can cancel independently", async () => {
  const data = await asset({ day: "2026-10-18" });
  let respond!: (value: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const cache = new DemoResourceCache(), a = new AbortController();
  const first = cache.json("/demo/index.json", data.digest, a.signal);
  const second = cache.json("/demo/index.json", data.digest);
  a.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  respond(new Response(data.text));
  await expect(second).resolves.toEqual({ day: "2026-10-18" });
  await expect(cache.json("/demo/index.json", data.digest)).resolves.toEqual({ day: "2026-10-18" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("enforces the LRU capacity and includes immutable digest in its cache identity", async () => {
  const one = await asset({ value: 1 }), two = await asset({ value: 2 });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(one.text))
    .mockResolvedValueOnce(new Response(two.text))
    .mockResolvedValueOnce(new Response(one.text));
  vi.stubGlobal("fetch", fetcher);
  const cache = new DemoResourceCache(1);
  await cache.json("/demo/index.json", one.digest);
  await cache.json("/demo/index.json", two.digest);
  expect(cache.size).toBe(1);
  await cache.json("/demo/index.json", one.digest);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("rejects mismatched assets and retries a failed immutable resource", async () => {
  const valid = await asset({ source_kind: "synthetic" });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('{"source_kind":"observed"}'))
    .mockResolvedValueOnce(new Response(valid.text));
  vi.stubGlobal("fetch", fetcher);
  const cache = new DemoResourceCache();
  await expect(cache.json("/demo/index.json", valid.digest)).rejects.toThrow("摘要不匹配");
  expect(cache.size).toBe(0);
  await expect(cache.json("/demo/index.json", valid.digest)).resolves.toEqual({ source_kind: "synthetic" });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("does not request arbitrary remote or traversal paths", async () => {
  const data = await asset({ ok: true }), fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const cache = new DemoResourceCache();
  await expect(cache.json("https://example.org/input.json", data.digest)).rejects.toThrow("路径");
  await expect(cache.json("//example.org/input.json", data.digest)).rejects.toThrow("路径");
  await expect(cache.json("/demo/../input.json", data.digest)).rejects.toThrow("路径");
  expect(fetcher).not.toHaveBeenCalled();
});

it("verifies identical decoded content through raw gzip and transparently decoded HTTP responses", async () => {
  const data = await asset({ source_kind: "synthetic", day: "2026-10-18" });
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(data.text))))
    .mockResolvedValueOnce(new Response(data.text, { headers: { "content-encoding": "gzip" } })));
  const cache = new DemoResourceCache();
  await expect(cache.json("/demo/raw.json.gz", data.digest)).resolves.toEqual({ source_kind: "synthetic", day: "2026-10-18" });
  await expect(cache.json("/demo/http.json.gz", data.digest)).resolves.toEqual({ source_kind: "synthetic", day: "2026-10-18" });
});
