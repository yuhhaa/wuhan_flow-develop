import { describe, it, expect } from "vitest";
import {
  batchFromRequest,
  linkedPair,
  tasks,
} from "../src/competition/customBatch";
import { newRequest } from "../src/competition/planner";
import { defaultPolicy } from "../src/competition/customPolicy";

describe("single trip to batch", () => {
  it("keeps the split road, parameters, dispatch and original daily policy", () => {
    const q = {
      ...newRequest(),
      pair: 3,
      origin: "pick:osm-28908192:1:350000",
      destination: "node:1230843737",
      energy: "electric" as const,
      vehicleClass: "heavy" as const,
      baseRate: 92,
      idleRate: 1.5,
      carbonFactor: 0.55,
      startHour: 22,
      endHour: 3,
      applicability: "heavy" as const,
      departure: 82812,
      releaseMarginS: 60,
    };
    const s = batchFromRequest(q);
    expect(s.pairs).toEqual([linkedPair]);
    expect(s.policy.rules[0]).toMatchObject({
      start: 1320,
      end: 180,
      classes: ["heavy"],
    });
    expect(tasks(s)).toEqual([q]);
    const mixed = tasks({ ...s, pairs: [linkedPair, 0] });
    expect(mixed[1]).toMatchObject({
      pair: 0,
      origin: undefined,
      destination: undefined,
    });
  });
  it("preserves explicit policies and uses the selected preset only", () => {
    const q = {
      ...newRequest(),
      pair: 5,
      customPolicy: defaultPolicy("2026-10-18"),
    };
    q.customPolicy.rules[0].enabled = false;
    expect(tasks(batchFromRequest(q))).toEqual([q]);
  });
  it("counts the same OD only once across map and preset representations", () => {
    const s = batchFromRequest({
      ...newRequest(),
      origin: "node:4739304773",
      destination: "node:1230843748",
    });
    expect(() => tasks({ ...s, pairs: [linkedPair, 0] })).toThrow(/重复/);
  });
});
