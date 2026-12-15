import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { build } from "esbuild";
const source =
  "export {decodeIndependentWindow} from './src/simulation/prebuiltCodec'; export {stateAt} from './src/demo/DemoOdSchedule'; export {pathKm} from './src/emissions/DemoEmissionProvider';";
const bundle = await build({
  stdin: { contents: source, resolveDir: process.cwd(), loader: "ts" },
  write: false,
  bundle: true,
  format: "esm",
  platform: "node",
});
const { decodeIndependentWindow, stateAt, pathKm } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const dir =
  "public/demo/daily-v2.0.2-citywide-independent-demand-2000/independent-windows-v1/";
const manifest = JSON.parse(fs.readFileSync(dir + "manifest.json"));
let previous = new Map();
const report = [],
  trace = [];
let chosen = [];
for (const item of manifest.scenarios.policy.windows) {
  const schedule = decodeIndependentWindow(
    JSON.parse(gunzipSync(fs.readFileSync("public" + item.url))),
  );
  if (item.start === 8 * 3600)
    chosen = schedule.vehicles
      .filter((v) => (stateAt(v, 32399)?.speed ?? 0) > 8)
      .slice(0, 16)
      .map((v) => v.id);
  if (item.start === 8 * 3600 || item.start === 9 * 3600) {
    const cars = new Map(schedule.vehicles.map((v) => [v.id, v]));
    for (
      let frame = item.start === 8 * 3600 ? 0 : 60;
      frame < (item.start === 8 * 3600 ? 60 : 121);
      frame++
    ) {
      const time = 32399 + frame / 60;
      for (const id of chosen) {
        const s = stateAt(cars.get(id), time);
        assert.ok(s);
        trace.push([
          id,
          frame,
          time,
          s.stage.tripId,
          s.position[0],
          s.position[1],
        ]);
      }
    }
  }
  let maxStepMeters = 0,
    common = 0;
  const ending = new Map();
  for (const v of schedule.vehicles) {
    const first = stateAt(v, item.start),
      last = stateAt(v, item.end - 1 / 60);
    if (first && previous.has(v.id)) {
      common++;
      maxStepMeters = Math.max(
        maxStepMeters,
        pathKm([first.position, previous.get(v.id)]) * 1000,
      );
    }
    if (last) ending.set(v.id, last.position);
  }
  report.push({
    hour: item.start / 3600,
    vehicles: schedule.vehicles.length,
    common,
    maxStepMeters,
    ending: ending.size,
  });
  assert.ok(maxStepMeters < 1, JSON.stringify(report.at(-1)));
  previous = ending;
}
assert.equal(report.length, 24);
fs.writeFileSync(
  "../docs/reliability-and-ux/evidence/synthetic-frame-trace.csv",
  [
    "vehicle,frame,seconds,task,longitude,latitude",
    ...trace.map((r) => r.join(",")),
  ].join("\n"),
);
fs.writeFileSync(
  "../docs/reliability-and-ux/evidence/day-windows.json",
  JSON.stringify(report, null, 2),
);
console.log(
  JSON.stringify({
    windows: report.length,
    common: report.reduce((s, r) => r.common + s, 0),
    maxStepMeters: Math.max(...report.map((r) => r.maxStepMeters)),
  }),
);
