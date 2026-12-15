import { useEffect, useState } from "react";
import { endpoints, type Request, type Experiment } from "./planner";

interface Metrics {
  km: number;
  driveS: number;
  waitS: number;
  kg: number;
  fuelL: number;
  electricKwh: number;
}
export interface RecordedTask {
  geography: string;
  request: Request;
  outcomes: (Metrics | null)[];
}
export interface Assessment {
  source: "synthetic_fixed_factorial";
  sourceSha256: Record<string, string>;
  model: string;
  network: string;
  count: number;
  pairs: { origin: string; destination: string }[];
  variants: Record<
    string,
    {
      label: string;
      scenarios: (Metrics & {
        completed: number;
        infeasible: number;
        totalS: number;
      })[];
      delta: {
        paired: number;
        excluded: number;
        unpairedGain: number;
        kg: number;
      }[];
      tasks: Record<string, RecordedTask>;
    }
  >;
}
let pending: Promise<Assessment> | undefined;
function load() {
  pending ??= fetch("/competition/assessment-round2.json")
    .then(async (response) => {
      if (!response.ok) throw Error();
      const data = await response.json();
      if (
        data.source !== "synthetic_fixed_factorial" ||
        !data.variants?.reference ||
        !(data.count > 0)
      )
        throw Error();
      return data as Assessment;
    })
    .catch((error) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
export function useAssessment() {
  const [report, setReport] = useState<Assessment>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    load()
      .then((value) => {
        if (active) setReport(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return {
    report,
    failed,
    retry: () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    },
  };
}
export function recordedResultMatches(
  report: Assessment,
  task: RecordedTask,
  result: Experiment,
) {
  const pair = report.pairs[task.request.pair],
    nodes = endpoints(result.request);
  const fields = Object.keys(task.request) as (keyof Request)[];
  if (
    report.model !== result.method ||
    report.network !== result.networkVersion ||
    fields.some((key) => task.request[key] !== result.request[key]) ||
    !pair ||
    nodes.origin !== pair.origin ||
    nodes.destination !== pair.destination ||
    result.outcomes.length !== task.outcomes.length
  )
    return false;
  return task.outcomes.every((record, i) => {
    if (result.outcomes[i].name !== "S" + i) return false;
    const plan = result.outcomes[i].plan;
    if (!plan || !record) return !plan && !record;
    const expectedEnergy =
      result.request.energy === "electric" ? record.electricKwh : record.fuelL;
    return [
      [plan.distanceKm, record.km],
      [plan.driveS, record.driveS],
      [plan.waitS, record.waitS],
      [plan.energy, expectedEnergy],
      [plan.kg, record.kg],
    ].every(([x, y]) => Math.abs(x - y) <= 1e-6);
  });
}
export const assessmentPath = "/assessment?view=energy";
export const timeLabel = (s: number) =>
  [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export function taskLabel(task: RecordedTask) {
  const q = task.request;
  return [
    task.geography,
    timeLabel(q.departure),
    { light: "轻型", medium: "中型", heavy: "重型", unknown: "未知" }[
      q.vehicleClass
    ],
    q.energy === "fuel" ? "柴油" : "纯电",
  ].join(" · ");
}
