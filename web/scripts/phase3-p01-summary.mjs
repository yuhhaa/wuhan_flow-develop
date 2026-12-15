import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const dir = "../docs/3d-city-sandbox/evidence-p01/";
const json = (f) => JSON.parse(readFileSync(f));
const mib = (x) => Math.round(x / 1048576);
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const results = {};
for (const name of readdirSync(dir).filter((f) =>
  /^(baseline|compare1|final(?:-first)?|accept[12]|release[12]|intl-(?:count|share))-(A|C|P0)\.json$/.test(
    f,
  ),
)) {
  const r = json(dir + name),
    peak = (ss) =>
      ss.length ? mib(Math.max(...ss.map((s) => s.renderer))) : null;
  const src = r.variant === "A" ? r.pageLogs : r.workerLogs;
  const take = (type, size) =>
    src.find((e) => e.phase === type && (!size || e.bytes >= size))?.epoch -
    r.start;
  const range = (a, b) => peak(r.samples.filter((s) => s.t >= a && s.t <= b));
  const finish = r.stages.find((s) => s.name === "first-statistics");
  const unpack = take("response-buffer", 50196053),
    decode = take("utf8-start", 3e8),
    parse = take("json-end", 3e8);
  const open = take("open-response");
  const stages = r.stages.map((s) => ({
    stage: s.name,
    renderer: mib(s.os.renderer),
    workingSet: mib(s.os.rendererWS),
    gpuProcess: mib(s.os.gpuProcess),
    pageUsed: mib(s.main.usedSize),
    pageCommitted: mib(s.main.totalSize),
    pageBacking: mib(s.main.backingStorageSize),
    workers: s.workers.map((w) => ({
      script: w.target,
      used: mib(w.usedSize),
      committed: mib(w.totalSize),
      backing: mib(w.backingStorageSize),
    })),
    gl: Object.fromEntries(
      Object.entries(s.gl || {}).map(([k, c]) => [k, c.create - c.del]),
    ),
  }));
  const dateTimes = r.windows.map((w) => w.ms).sort((a, b) => a - b);
  results[name] = {
    start: r.start,
    firstHourMs: r.firstHourMs,
    statsMs: r.statsMs,
    medianDateMs: (dateTimes[3] + dateTimes[4]) / 2,
    fullParses: src.filter((e) => e.phase === "json-end" && e.bytes > 3e8)
      .length,
    startupMax: peak(
      r.samples.filter((s) => ["cold", "index", "play"].includes(s.phase)),
    ),
    dateMax: peak(r.samples.filter((s) => s.phase.startsWith("date-"))),
    sampledMiB: {
      first: r.samples[0] && mib(r.samples[0].renderer),
      firstWindow: range(0, r.firstHourMs),
      inflateAndHash: range(unpack, decode),
      textAndParse: range(decode, parse),
      expandAndBind: range(parse, Number.isFinite(open) ? open : r.statsMs),
      firstQuery: Number.isFinite(open) ? range(open, r.statsMs) : null,
    },
    statsHeapCheckpoint: finish.t,
    stages,
  };
}
const old = "../docs/3d-city-sandbox/evidence-p0/parity-A.json";
const parity = json(dir + "parity-B.json");
assert.deepEqual(parity, json(old));
assert.equal(parity.full.trips.value, 18154);
const routes = json(dir + "after-1.json"),
  reference = json("../docs/optimization/round3/after-1.json");
assert.deepEqual(
  routes.records.map((r) => [r.task, r.solutionDigest]),
  reference.records.map((r) => [r.task, r.solutionDigest]),
);
const memory = json(dir + "memory-repeat.json").variants,
  comparable = {};
for (const [v, r] of Object.entries(memory))
  comparable[v] = {
    startupPrivatePeak: mib(r.rendererPrivatePeak),
    startupWorkingSetPeak: mib(r.rendererWorkingSetPeak),
    beforePausePageUsed: mib(r.mainHeapAtPause.usedSize),
    datePeak: mib(
      Math.max(...r.samples.slice(r.sampleCount).map((s) => s.rendererPrivate)),
    ),
    totalPeak: mib(Math.max(...r.samples.map((s) => s.rendererPrivate))),
    cycles: r.cycles.map((c) => ({
      date: c.date,
      reused: c.reused,
      workers: c.liveActivity,
      renderer: mib(c.rendererPrivate),
    })),
  };
writeFileSync(
  dir + "summary.json",
  JSON.stringify(
    {
      unit: "MiB except labeled times",
      results,
      comparable,
      parity: {
        ...parity.totals,
        vehicles: parity.vehicleCount,
        trips: parity.full.trips.value,
        ids: parity.vehicleIdsSha256,
      },
      routing: {
        tasks: routes.records.length,
        plans: routes.summary.successes,
        allSolutionDigestsMatch: true,
        archive: sha("../docs/algorithm-correction/evidence/experiment.json"),
      },
    },
    null,
    2,
  ),
);
