import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  defaults,
  endpoints,
  validateRequest,
  type Experiment,
} from "../src/competition/planner";
import {
  recordedResultMatches,
  type Assessment,
} from "../src/competition/assessment";

it("keeps fixed tasks compatible and validates independently selected OSM nodes", () => {
  expect(endpoints(defaults)).toEqual({
    origin: "4739304773",
    destination: "1230843748",
  });
  const custom = {
    ...defaults,
    origin: "1230843748",
    destination: "1877156670",
  };
  expect(() => validateRequest(custom)).not.toThrow();
  expect(() =>
    validateRequest({ ...custom, origin: custom.destination }),
  ).toThrow();
  expect(() =>
    validateRequest({ ...custom, destination: "unknown" }),
  ).toThrow();
});
it("rejects a mismatched model, network, feasibility or task result before attaching archived labels", () => {
  const report: Assessment = JSON.parse(
    readFileSync("public/competition/assessment-round2.json", "utf8"),
  );
  const task = report.variants.reference.tasks["0/light/fuel/24600"];
  const result = {
    networkVersion: report.network,
    method: report.model,
    request: task.request,
    outcomes: task.outcomes.map((m, i) => ({
      name: "S" + i,
      plan: m && {
        distanceKm: m.km,
        driveS: m.driveS,
        waitS: m.waitS,
        energy: m.fuelL,
        kg: m.kg,
      },
    })),
  } as Experiment;
  expect(recordedResultMatches(report, task, result)).toBe(true);
  expect(
    recordedResultMatches(report, task, { ...result, method: "other" }),
  ).toBe(false);
  expect(
    recordedResultMatches(report, task, { ...result, networkVersion: "other" }),
  ).toBe(false);
  expect(
    recordedResultMatches(report, task, {
      ...result,
      request: { ...task.request, departure: task.request.departure + 60 },
    }),
  ).toBe(false);
  expect(
    recordedResultMatches(report, task, {
      ...result,
      request: { ...task.request, origin: "1877156670" },
    }),
  ).toBe(false);
  result.outcomes[1].plan!.kg += 1;
  expect(recordedResultMatches(report, task, result)).toBe(false);
  result.outcomes[1].plan = null;
  expect(recordedResultMatches(report, task, result)).toBe(false);
});
