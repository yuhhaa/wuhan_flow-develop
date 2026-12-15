import { expect, it } from "vitest";
import { sameEnvironmentContext, type EnvironmentContext } from "../src/emissions/environmentContext";

const context: EnvironmentContext = {
  datasetId: "synthetic-fixture",
  datasetVersion: "v1",
  queryId: "q-1",
  regionVersion: "geometry-v1",
  policyVersion: "demo-policy-v1",
  filterKey: '{"start":0,"end":86400}',
};

it("retains a calculation only for its committed dataset, geometry, policy and query", () => {
  expect(sameEnvironmentContext(context, { ...context })).toBe(true);
  for (const key of Object.keys(context) as (keyof EnvironmentContext)[]) {
    expect(sameEnvironmentContext(context, { ...context, [key]: "changed" })).toBe(false);
  }
});

it("does not reuse results while a query is loading, failed or without paired activities", () => {
  expect(sameEnvironmentContext(context, null)).toBe(false);
  expect(sameEnvironmentContext(null, context)).toBe(false);
});
