import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeIndependentWindow } from "../src/simulation/prebuiltCodec";
import { stateAt } from "../src/demo/DemoOdSchedule";
import { pathKm } from "../src/emissions/DemoEmissionProvider";
import { zoomTraffic, type ZoomParticle } from "../src/traffic/zoomTraffic";

it("compares independently decoded neighboring policy windows for the complete published fleet", () => {
  const timeline = {
    joins: 0,
    unexpectedGaps: 0,
    overlaps: 0,
    positionJumps: 0,
    maxJoinMeters: 0,
  };
  function checkInterior(
    schedule: ReturnType<typeof decodeIndependentWindow>,
    hour: number,
  ) {
    for (const v of schedule.vehicles) {
      const segments = v.stages.flatMap((stage) => stage.segments);
      for (let i = 1; i < segments.length; i++) {
        const a = segments[i - 1],
          b = segments[i];
        if (b.start < hour * 3600 || b.start >= (hour + 1) * 3600) continue;
        const gap = b.start - a.end;
        if (gap > 1e-6) timeline.unexpectedGaps++;
        if (gap < -1e-6) timeline.overlaps++;
        const meters = pathKm([a.path.at(-1)!, b.path[0]]) * 1000;
        if (meters > 0.05) timeline.positionJumps++;
        timeline.maxJoinMeters = Math.max(timeline.maxJoinMeters, meters);
        timeline.joins++;
      }
    }
  }
  function load(hour: number) {
    const url =
      "public/demo/daily-v2.0.2-citywide-independent-demand-2000/independent-windows-v1/policy-" +
      String(hour).padStart(2, "0") +
      ".json.gz";
    return decodeIndependentWindow(
      JSON.parse(gunzipSync(readFileSync(url)).toString()),
    );
  }
  const rows = [];
  let before = load(0);
  checkInterior(before, 0);
  for (let hour = 1; hour < 24; hour++) {
    const t = hour * 3600,
      after = load(hour),
      byId = new Map(after.vehicles.map((v) => [v.id, v]));
    checkInterior(after, hour);
    expect(before.vehicles.length).toBe(2000);
    expect(byId.size).toBe(2000);
    const row = {
      hour,
      ids: byId.size,
      lost: 0,
      appeared: 0,
      geometryMismatch: 0,
      duplicateRows:
        after.segments.length -
        new Set(after.segments.map((s) => s.render_id)).size,
      maxMetersPerStep: 0,
    };
    for (const a of before.vehicles) {
      const b = byId.get(a.id)!;
      for (const time of [t - 1, t, t + 1]) {
        const x = stateAt(a, time),
          y = stateAt(b, time);
        if (x && !y) row.lost++;
        else if (!x && y) row.appeared++;
        else if (
          x &&
          y &&
          (x.segment.render_id !== y.segment.render_id ||
            pathKm([x.position, y.position]) * 1000 > 0.001)
        )
          row.geometryMismatch++;
      }
      const last = stateAt(a, t - 1 / 60),
        next = stateAt(b, t);
      if (last && next)
        row.maxMetersPerStep = Math.max(
          row.maxMetersPerStep,
          pathKm([last.position, next.position]) * 1000,
        );
    }
    rows.push(row);
    before = after;
  }
  if (process.env.P0_EVIDENCE)
    writeFileSync(
      "../docs/optimization/p0-continuity/evidence/hour-joins.json",
      JSON.stringify(rows, null, 2),
    );
  if (process.env.P0_EVIDENCE)
    writeFileSync(
      "../docs/optimization/p0-continuity/evidence/stage-joins.json",
      JSON.stringify(timeline, null, 2),
    );
  expect(timeline).toMatchObject({
    unexpectedGaps: 0,
    overlaps: 0,
    positionJumps: 0,
  });
  for (const row of rows) {
    expect(row, row.hour.toString()).toMatchObject({
      lost: 0,
      appeared: 0,
      geometryMismatch: 0,
      duplicateRows: 0,
    });
    expect(row.maxMetersPerStep).toBeLessThan(1);
  }
}, 120000);

it("retains the same moving representatives when another vehicle enters their group", () => {
  const make = (id: string): ZoomParticle => ({
    id,
    path: [
      [0, 0],
      [1, 0],
    ],
    timestamps: [0, 100],
    start: 0,
    end: 100,
    speed: 20,
    energy: "fuel",
    weight: 1,
    operation: "Cruise",
    edgeId: "road:f",
  });
  const vehicles = ["b", "c", "d", "e", "f", "g"].map(make);
  const initial = zoomTraffic(vehicles, 13, 20, 3, "set", "query").heads;
  const previous = new Set(initial.map((p) => p.id));
  const next = zoomTraffic(
    [make("a"), ...vehicles],
    13,
    21,
    3,
    "set",
    "query",
    { previous },
  ).heads;
  expect(initial.every((p) => next.some((other) => p.id === other.id))).toBe(
    true,
  );
  expect(next.reduce((n, p) => n + p.weight, 0)).toBe(7);
  expect(next.every((p) => p.weight <= 3)).toBe(true);
});
