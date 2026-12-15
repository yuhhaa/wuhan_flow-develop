import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ActivityClient } from "../src/simulation/activityClient";
import type { ActivityCommand } from "../src/simulation/activityProtocol";

class MockWorker {
  static last: MockWorker;
  onmessage?: (message: {
    data: { id: number; value: Map<string, number> };
  }) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    MockWorker.last = this;
  }
  reply(id: number) {
    this.onmessage?.({ data: { id, value: new Map() } });
  }
}
const score: ActivityCommand = {
  kind: "scores",
  filter: {
    start: 0,
    end: 300,
    regions: [],
    classes: [],
    energies: [],
    operations: [],
  },
  selected: [],
  time: 0,
};
beforeEach(() => vi.stubGlobal("Worker", MockWorker));
afterEach(() => vi.unstubAllGlobals());

it("drops superseded queued requests and rejects an obsolete in-flight result", async () => {
  const client = new ActivityClient(),
    first = new AbortController(),
    second = new AbortController();
  const a = client.request(score, first.signal),
    b = client.request(score, second.signal),
    latest = client.request(score);
  const old = Promise.allSettled([a, b]);
  first.abort();
  second.abort();
  expect(
    (await old).map((r) => r.status === "rejected" && r.reason.name),
  ).toEqual(["AbortError", "AbortError"]);
  expect(MockWorker.last.postMessage).toHaveBeenCalledTimes(1);
  MockWorker.last.reply(1);
  expect(
    MockWorker.last.postMessage.mock.calls.map((args) => args[0].id),
  ).toEqual([1, 3]);
  MockWorker.last.reply(3);
  await expect(latest).resolves.toEqual(new Map());
  client.close();
});
it("terminates a discarded configuration and settles every pending request", async () => {
  const client = new ActivityClient();
  const pending = Promise.allSettled([
    client.request(score),
    client.request(score),
  ]);
  client.close();
  MockWorker.last.reply(1);
  expect((await pending).map((r) => r.status)).toEqual([
    "rejected",
    "rejected",
  ]);
  expect(MockWorker.last.terminate).toHaveBeenCalledOnce();
  expect(MockWorker.last.postMessage).toHaveBeenCalledTimes(1);
  await expect(client.request(score)).rejects.toMatchObject({
    name: "AbortError",
  });
});
