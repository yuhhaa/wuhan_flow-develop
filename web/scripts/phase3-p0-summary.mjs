import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { createHash } from "node:crypto";
const dir = "../docs/3d-city-sandbox/evidence-p0/";
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (f, x) => fs.writeFileSync(dir + f, JSON.stringify(x, null, 2));
const sha = (f) =>
  createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const data = json(dir + "startup.json"),
  summary = {};
for (const mode of ["new-process", "new-context"]) {
  const metrics = {};
  for (const variant of ["A", "B"]) {
    const rows = data.rows.filter(
      (r) => r.variant === variant && r.mode === mode,
    );
    assert.equal(new Set(rows.map((r) => r.i)).size, 20);
    for (const k of [
      "button",
      "clickToMove",
      "visible",
      "statistics",
      "firstMove",
    ]) {
      const sorted = rows.map((r) => r[k]).sort((a, b) => a - b);
      (metrics[k] ??= {})[variant] = Object.fromEntries(
        [0.5, 0.95].map((p) => [
          "p" + Math.round(p * 100),
          sorted[Math.ceil(p * sorted.length) - 1],
        ]),
      );
    }
  }
  summary[mode] = metrics;
}
const catalog = json("src/simulation/prebuiltCatalog.json").manifests.find(
  (e) => e.input.fleet === 2000,
);
const manifest = json("public" + catalog.url);
save("startup-summary.json", {
  browser: data.browser,
  viewport: data.viewport,
  os: os.release(),
  cpu: os.cpus()[0].model,
  physicalRamGiB: os.totalmem() / 1024 ** 3,
  nPerCell: 20,
  summary,
});
const baseline = json("../private/phase3-p0-before/before.json");
const changes = [];
for (const [name, oldHash] of Object.entries(baseline)) {
  if (name.startsWith("web/dist/")) continue;
  const current = sha("../" + name);
  if (oldHash !== current)
    changes.push({ file: name, before: oldHash, after: current });
}
const newFiles = [
  "src/simulation/activity.worker.ts",
  "src/simulation/activityClient.ts",
  "src/simulation/activityProtocol.ts",
  "scripts/city-sandbox/p0-osm-review.json",
  "tests/activity-client.test.ts",
  ...fs
    .readdirSync("scripts")
    .filter((n) => n.startsWith("phase3-p0-"))
    .map((n) => "scripts/" + n),
];
changes.push(
  ...newFiles.map((n) => ({ file: "web/" + n, before: null, after: sha(n) })),
);
const packaged = [];
for (const ref of [
  catalog,
  manifest.scenarios.policy.index,
  ...manifest.scenarios.policy.windows,
]) {
  const a = sha("public" + ref.url),
    b = sha("dist" + ref.url);
  assert.equal(a, b);
  packaged.push({
    url: ref.url,
    transportSHA256: a,
    decodedSHA256: ref.sha256,
  });
}
save("changes.json", {
  changes,
  backupEntries: Object.keys(baseline).length,
  productionEntryA: baseline["web/dist/index.html"],
  productionEntryB: sha("dist/index.html"),
  samePublicTraffic: packaged,
});
console.log(summary);
