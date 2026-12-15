import { it, expect, vi } from "vitest";
import { preview, type Tables } from "../../src/dispatch/DispatchBoard";
import { follow } from "../../src/map/carbonFlow/follow";
import { segments } from "../../src/map/carbonFlow/overlay";
const base = {
  id: "BASE-V01",
  vehicleId: "V01",
  scenario: "BASE",
  stops: ["A", "B", "A"],
  activities: [],
  meters: 24000,
};
const t: Tables = {
  Vehicle: [],
  Order: [],
  TransportActivity: [],
  RoadCarbonAggregate: [],
  RouteResult: [
    base,
    {
      ...base,
      id: "COOP-V01",
      scenario: "COOP",
      stops: ["A", "B", "C", "D", "A"],
    },
  ],
  MatchResult: ["yes", "no", "conditional", "unknown"].map((status, i) => ({
    id: String(i),
    status,
    vehicleId: "V01",
    orderId: ["O01", "O03", "O08", "O09"][i],
    before: base.id,
    after: "COOP-V01",
    reason: "",
    replaces: null,
  })),
};
it("previews the return leg", () =>
  expect(preview(t, "V01", "O01").candidate?.stops.slice(1)).toEqual([
    "B",
    "C",
    "D",
    "A",
  ]));
it.each(["O03", "O08", "O09", "missing"])(
  "blocks %s even with an after id",
  (id) => expect(preview(t, "V01", id).candidate).toBeUndefined(),
);
const a = {
  id: "leg",
  source_type: "synthetic" as const,
  start: "B",
  end: "C",
  roadId: "BC",
  enterS: 0,
  leaveS: 10,
  state: "empty",
  kgCO2e: 1.8,
};
const anchors = { B: [0, 0], C: [2, 2] };
it("links BC by activity id", () =>
  expect(
    segments(
      [
        {
          id: "COOP-BC",
          source_type: "synthetic" as const,
          scenario: "COOP",
          roadId: "BC",
          activityIds: ["leg"],
          passes: 1,
          lengthM: 3000,
          kgCO2e: 1.8,
          kgPerKm: 0.6,
          startS: 0,
          endS: 10,
          network: "mock",
        },
      ],
      [a],
      anchors,
    )[0],
  ).toMatchObject({ dash: true, kgPerKm: 0.6, width: 4 }));
it("restores camera and releases clock", () => {
  const off = vi.fn(),
    map = { mount: vi.fn(), cursor: vi.fn(), restore: vi.fn() };
  const stop = follow(
    map,
    {
      subscribe: (tick) => {
        tick(5);
        return off;
      },
    },
    [a],
    anchors,
  );
  expect(map.cursor).toHaveBeenCalledWith([1, 1]);
  stop();
  expect(off).toHaveBeenCalledTimes(1);
  expect(map.restore).toHaveBeenCalledTimes(1);
});
import { createCarbonController } from "../../src/map/carbonFlow/overlay";
it("retains the cursor but suppresses camera movement in reduced mode", () => {
  const map = {
    getSource: () => undefined,
    addSource: vi.fn(),
    addLayer: vi.fn(),
    jumpTo: vi.fn(),
  };
  const ctl = createCarbonController(
    map as unknown as Parameters<typeof createCarbonController>[0],
    () => false,
  );
  ctl.cursor([114.2, 30.5]);
  expect(map.addLayer).toHaveBeenCalledTimes(1);
  expect(map.jumpTo).not.toHaveBeenCalled();
});
it("holds at the stop during service and supports rewinding", () => {
  const map = { mount: vi.fn(), cursor: vi.fn(), restore: vi.fn() };
  const off = follow(
    map,
    {
      subscribe(fn) {
        [15, 25, 0].forEach(fn);
        return vi.fn();
      },
    },
    [a, { ...a, start: "C", end: "B", enterS: 20, leaveS: 30 }],
    anchors,
  );
  expect(map.cursor.mock.calls).toEqual([[[2, 2]], [[1, 1]], [[0, 0]]]);
  off();
});
it("does not draw a segment without its anchor", () => {
  const map = { mount: vi.fn(), cursor: vi.fn(), restore: vi.fn() };
  const off = follow(
    map,
    {
      subscribe(fn) {
        fn(2);
        return vi.fn();
      },
    },
    [a],
    {},
  );
  expect(map.cursor).not.toHaveBeenCalled();
  off();
});
import { PlaybackClock } from "../../src/timeline/clock";
it("renders paused platform time immediately and detaches after follow", () => {
  const clock = new PlaybackClock();
  clock.seek(5);
  const map = { mount: vi.fn(), cursor: vi.fn(), restore: vi.fn() };
  const off = follow(map, clock, [a], anchors);
  expect(map.cursor).toHaveBeenLastCalledWith([1, 1]);
  clock.seek(10);
  expect(map.cursor).toHaveBeenLastCalledWith([2, 2]);
  off();
  clock.seek(0);
  expect(map.cursor).toHaveBeenCalledTimes(2);
});
