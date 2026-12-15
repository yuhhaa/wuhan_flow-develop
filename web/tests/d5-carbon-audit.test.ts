import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  archiveInput,
  auditCsv,
  batchInput,
  carbonAudit,
} from "../src/competition/carbonAudit";
import type { Assessment } from "../src/competition/assessment";
import type { BatchResult } from "../src/competition/customBatch";
const load = () =>
  batchInput(
    JSON.parse(
      readFileSync("../docs/optimization/d4/ordinary/multi-batch.json", "utf8"),
    ) as BatchResult,
    0,
  );
describe("planning carbon audit", () => {
  it("exports absent optional request fields consistently and leaves inconsistent results traceable", () => {
    const input=load();
    input.tasks[0].request.origin=undefined;
    input.tasks[0].outcomes[0].kg=17;
    input.tasks[1].outcomes[1].km=null;
    const a=carbonAudit(input);
    expect(a.ledger[0]).toMatchObject({reportedKg:17,kg:null,accounting:"排除"});
    expect(a.ledger[4].reason).toBe("缺少行程里程或时间");
    expect(auditCsv(a)).not.toContain("request,"+input.tasks[0].id+",origin,");
  });
  it("keeps signed reductions at D4 precision and reconciles all three decompositions", () => {
    const a = carbonAudit(load());
    expect(a.comparisons.map((p) => p.common)).toEqual([4, 4, 4]);
    expect(a.comparisons[0].reductionKg).toBeCloseTo(-5.867071192534269, 10);
    expect(a.comparisons[1].reductionKg).toBeCloseTo(5.926461802601304, 10);
    for (const p of a.comparisons)
      expect(p.distanceKg! + p.speedMixKg! + p.waitKg!).toBeCloseTo(
        p.reductionKg!,
        10,
      );
    expect(a.comparisons[2].reductionKg).toBeCloseTo(0.059390610067035, 10);
  });
  it("retains failures, raw results without factors, and pair-specific denominators", () => {
    const input = load();
    input.tasks[0].request.carbonFactor = NaN;
    input.tasks[1].outcomes[1] = {
      ...input.tasks[1].outcomes[1],
      completed: false,
      status: "搜索超时",
      kg: null,
      energy: null,
    };
    const a = carbonAudit(input);
    expect(a.scenarios[1]).toMatchObject({
      demand: 4,
      completed: 3,
      accounted: 2,
      coverage: 0.5,
    });
    expect(a.comparisons.map((p) => p.accounted)).toEqual([2, 2, 3]);
    expect(a.ledger[0]).toMatchObject({ kg: null, reason: "缺少有效排放因子" });
    expect(a.ledger[0].reportedKg).toBeGreaterThan(0);
    const p = a.comparisons[0];
    expect(p.reductionRate).toBeCloseTo(p.reductionKg! / p.baselineKg!, 12);
  });
  it("retains zero baseline mass but withholds the percentage and empty totals", () => {
    const input = load();
    for (const t of input.tasks)
      Object.assign(t.outcomes[0], { kg: 0, energy: 0, km: 0 });
    expect(carbonAudit(input).comparisons[0]).toMatchObject({
      baselineKg: 0,
      reductionRate: null,
      rateReason: "基准合计为零",
    });
    const empty = carbonAudit(input, "unknown");
    expect(empty.scenarios[0]).toMatchObject({
      demand: 0,
      kg: null,
      completionRate: null,
    });
    expect(empty.comparisons[0]).toMatchObject({
      common: 0,
      reductionKg: null,
      waitKg: null,
    });
  });
  it("keeps driving and waiting energy separate on the archived idle assumption", () => {
    const report = JSON.parse(
      readFileSync("public/competition/assessment-round2.json", "utf8"),
    ) as Assessment;
    const a = carbonAudit(archiveInput(report, "idleUse"));
    expect(a.scenarios[0].demand).toBe(192);
    expect(a.ledger.some((r) => (r.waitKg ?? 0) > 0)).toBe(true);
    for (const r of a.ledger.filter((r) => r.completed)) {
      expect(r.kg).toBeCloseTo(r.energy! * r.factor!, 7);
      expect(r.distanceKg! + r.speedMixKg! + r.waitKg!).toBeCloseTo(r.kg!, 7);
    }
  });
});
