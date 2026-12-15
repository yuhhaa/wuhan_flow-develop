import { describe, it, expect } from "vitest";
import {
  metrics,
  queryNotice,
  passageLabel,
  scenarioNames,
  signedValue,
  readableError,
  stateText,
} from "../src/components/terminology";
import { compareTrips } from "../src/simulation/tripComparison";
import { dailyCarbonFactor, type DailyTrip } from "../src/simulation/daily";
import type { QueryFilter } from "../src/contracts";
const filter: QueryFilter = {
  start: 0,
  end: 86400,
  classes: ["light"],
  energies: ["fuel", "unknown"],
  regions: [],
  operations: ["Idle", "Cruise", "Accel", "Decel", "unknown"],
};
const trip = (
  id: string,
  km: number,
  patch: Partial<DailyTrip> = {},
): DailyTrip => ({
  tripId: id,
  demandId: id,
  vehicleId: "demo",
  originNodeId: "o",
  destinationNodeId: "d",
  requestedDeparture: 0,
  departureTime: 0,
  arrivalTime: 600,
  distanceKm: km,
  pathEdgeIds: [],
  waitingSeconds: 0,
  status: "completed",
  regions: ["LT-01"],
  returnJourney: false,
  vehicle: {
    vehicleClass: "light",
    energyType: "fuel",
    vehicleBodyType: "box",
  },
  ...patch,
});
const failed = {
  status: "infeasible" as const,
  arrivalTime: null,
  regions: [],
};
describe("customer-facing terms and comparison scope", () => {
  it("keeps dimensions and reference direction explicit", () => {
    expect([passageLabel(true), passageLabel(false), passageLabel(false,true)]).toEqual(["路段通过次数", "轨迹片段事件次数", "推演路段通过次数"]);
    expect(metrics.passages.unit).toBe("次");
    expect(metrics.drivingHours.unit).toBe("车·小时");
    expect(metrics.emissionsKg.unit).toBe("kg CO₂");
    expect(scenarioNames).toEqual([
      "无政策基准",
      "执行假设政策",
      "路线与发车时间优化",
    ]);
    expect([
      signedValue(5),
      signedValue(-5),
      signedValue(-0.001),
      signedValue(null),
    ]).toEqual(["+5", "-5", "0", "无法比较"]);
  });
  it("separates unavailable data from an empty filtered query and failed reads", () => {
    expect(
      new Set([
        queryNotice("ready", "no_coverage"),
        queryNotice("empty", "filtered_empty"),
        queryNotice("error"),
        queryNotice("loading"),
      ]).size,
    ).toBe(4);
    expect(stateText("cancelled")).toBe("已取消");
    expect(readableError("Unexpected token from input", "失败")).not.toContain(
      "input",
    );
    expect(readableError("超出用户设定到达时限", "失败")).toBe(
      "超出用户设定到达时限",
    );
  });
  it("uses stable trip identity, keeps signed mileage and positive-only detours separate", () => {
    const a = [trip("1", 5), trip("2", 10), trip("3", 3), trip("4", 0, failed)];
    const b = [
      trip("4", 4),
      trip("3", 0, failed),
      trip("2", 6),
      trip("1", 8, { arrivalTime: 1200, departureTime: 300 }),
    ];
    const d = compareTrips(a, b, filter);
    expect(d).toMatchObject({
      common: 2,
      longerKm: 3,
      netKm: -1,
      newlyFailed: 1,
      restored: 1,
      withFactors: 2,
    });
    expect(d.elapsedHours).toBeCloseTo(1 / 6);
    expect(d.kg).toBeCloseTo(-0.32);
  });
  it("uses the half-open requested departure window and never invents region membership for missed trips", () => {
    const t = trip("1", 1, { requestedDeparture: 500 });
    expect(compareTrips([t], [t], { ...filter, end: 500 }).common).toBe(0);
    expect(
      compareTrips([t], [t], { ...filter, regions: ["LT-02"] }),
    ).toMatchObject({
      common: 0,
      netKm: null,
      elapsedHours: null,
      kg: null,
      newlyFailed: null,
      restored: null,
    });
  });
  it("excludes unknown factors only from the carbon cohort", () => {
    const t = trip("unknown", 1, {
      vehicle: {
        vehicleClass: "light",
        energyType: "unknown",
        vehicleBodyType: "box",
      },
    });
    expect(compareTrips([t], [t], filter)).toMatchObject({
      netKm: 0,
      common: 1,
      withFactors: 0,
      kg: null,
    });
    expect(dailyCarbonFactor("electric", "heavy")).toBe(0.48);
  });
});
