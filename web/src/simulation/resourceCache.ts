// These buffers are owned by the loader. An older engine can reclaim them by GC.
function releaseBytes(buffer: ArrayBuffer) {
  const owned = buffer as ArrayBuffer & { transfer?: (length: number) => ArrayBuffer };
  if (owned.byteLength) owned.transfer?.(0);
}

/** A bounded cache for immutable, versioned demo assets. Aborting one reader
 * never cancels another reader of the same resource. Failed assets are retried. */
export class DemoResourceCache {
  private completed = new Map<string, { value: unknown; bytes: number }>();
  private pending = new Map<string, { promise: Promise<unknown>; controller: AbortController; readers: number }>();
  constructor(private maxEntries = 10, private maxBytes = 48 * 1024 * 1024) {}

  get size() { return this.completed.size; }
  get bytes() { return [...this.completed.values()].reduce((n, item) => n + item.bytes, 0); }
  drop(url: string, sha256: string) { this.completed.delete(`${url}#${sha256}`); }
  clear() {
    this.pending.forEach((item) => item.controller.abort());
    this.pending.clear();
    this.completed.clear();
  }

  async json<T>(url: string, sha256: string, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw new DOMException("读取已取消", "AbortError");
    if (!validResource(url, sha256))
      throw Error("演示资源路径或校验摘要无效");
    const key = `${url}#${sha256}`;
    const hit = this.completed.get(key);
    if (hit) {
      this.completed.delete(key);
      this.completed.set(key, hit);
      return hit.value as T;
    }
    let entry = this.pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      const promise = this.read(url, sha256, controller.signal).then(({ value, bytes }) => {
        this.completed.set(key, { value, bytes });
        // Insertion order implements LRU. One over-size asset is usable by its
        // current reader but is not retained forever in the cache.
        while (this.completed.size > this.maxEntries || this.bytes > this.maxBytes) {
          const first = this.completed.keys().next().value;
          if (first === undefined) break;
          this.completed.delete(first);
        }
        return value;
      }).finally(() => {
        if (this.pending.get(key)?.promise === promise) this.pending.delete(key);
      });
      entry = { promise, controller, readers: 0 };
      this.pending.set(key, entry);
    }
    const current = entry;
    current.readers++;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const release = () => {
        if (settled) return false;
        settled = true;
        signal?.removeEventListener("abort", abort);
        current.readers--;
        return true;
      };
      const abort = () => {
        if (!release()) return;
        if (!current.readers && this.pending.get(key) === current) {
          this.pending.delete(key);
          current.controller.abort();
        }
        reject(new DOMException("读取已取消", "AbortError"));
      };
      signal?.addEventListener("abort", abort, { once: true });
      current.promise.then(
        (value) => { if (release()) resolve(value as T); },
        (error) => { if (release()) reject(error); },
      );
    });
  }

  private async read(url: string, expected: string, signal: AbortSignal) {
    // Only the two shipped synthetic fleet configurations qualify; never cache
    // local research inputs, API responses or unknown datasets on disk.
    const eligible = /^\/demo\/daily-v2\.0\.2-citywide-independent-demand-(384|2000)\/(policy|baseline)-index\.json\.gz$/.test(url);
    const disk = eligible && typeof caches !== "undefined"
      ? await caches.open("wuhan-flow-demo-index-v1").catch(() => null) : null;
    const key = url + "?content_sha256=" + expected;
    if (disk) {
      const hit = await disk.match(key).catch(() => undefined);
      if (hit) {
        try {
          const raw = await hit.arrayBuffer();
          try { return await this.verify(raw, expected, signal, url, true); }
          finally { releaseBytes(raw); }
        } catch (error) {
          if (signal.aborted) throw error;
          await disk.delete(key).catch(() => false);
        }
      }
    }
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error(`演示资源读取失败（${response.status}）`);
    const raw = await response.arrayBuffer();
    const prefix = new Uint8Array(raw, 0, Math.min(raw.byteLength, 2));
    const keepForDisk = disk && raw.byteLength <= 64 * 1024 * 1024 && prefix[0] === 0x1f && prefix[1] === 0x8b;
    const value = await this.verify(raw, expected, signal, url, eligible);
    if (disk && keepForDisk) {
      const store = async () => {
        if (signal.aborted) return;
        await disk.put(key, new Response(raw));
        const keys = await disk.keys();
        for (const old of keys.slice(0, -2)) await disk.delete(old);
      };
      try {
        if (globalThis.navigator?.locks) await navigator.locks.request("wf-demo-index-write", store);
        else await store();
      } catch { /* Storage quota/private browsing: the validated result remains usable. */ }
    }
    if (eligible && raw.byteLength) releaseBytes(raw);
    return value;
  }

  private async verify(data: ArrayBuffer, expected: string, signal: AbortSignal, url: string, dayIndex = false) {
    data = await verifiedBytes(data,expected,signal,url);
    const text = new TextDecoder().decode(data);
    if (dayIndex) releaseBytes(data);
    if (signal.aborted) throw new DOMException("读取已取消", "AbortError");
    return { value: JSON.parse(text) as unknown, bytes: text.length * 2 };
  }
}

export function validResource(url:string, sha256:string) {
  return /^\/[a-zA-Z0-9/_.-]+$/.test(url) && !url.startsWith("//") &&
    !url.split("/").some(part => part === ".." || part === ".") && /^[a-f0-9]{64}$/.test(sha256);
}

// Both foreground reads and background transfers use the same decoded digest.
export async function verifiedBytes(data:ArrayBuffer, expected:string, signal:AbortSignal, url:string, times?:Record<string,number>) {
    signal.throwIfAborted();
    // Static servers commonly supply .json.gz as Content-Encoding:gzip, which
    // fetch transparently decodes. Other hosts send the original gzip file.
    // Hash the exact decoded UTF-8 content in either case, never the transport.
    const prefix = new Uint8Array(data, 0, Math.min(2, data.byteLength));
    if (prefix[0] === 0x1f && prefix[1] === 0x8b) {
      const input = new Uint8Array(data);
      const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) { controller.enqueue(input); controller.close(); },
      }).pipeThrough(new DecompressionStream("gzip"));
      data = await new Response(stream).arrayBuffer();
    }
    signal.throwIfAborted();
    if (times) times.inflated = performance.timeOrigin + performance.now();
    const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))]
      .map((n) => n.toString(16).padStart(2, "0")).join("");
    if (actual !== expected) throw Error(`演示资源摘要不匹配，未启用数据（${url}）`);
    signal.throwIfAborted();
    if (times) times.verified = performance.timeOrigin + performance.now();
    return data;
}
