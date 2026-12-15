import { expect, it } from "vitest";
import { reduction, taskLedger } from "../src/competition/batchLedger";
import { csvCell } from "../src/competition/download";
import { batchFromRequest, summarize, tasks, type Row } from "../src/competition/customBatch";
import { newRequest } from "../src/competition/planner";
import { parseDeparture, secondClock } from "../src/competition/presentation";
import { queryDistanceKm } from "../src/demo/queryDistance";
import { pathKm } from "../src/emissions/DemoEmissionProvider";
import { clipSegment } from "../src/traffic/engine";
import type { QueryFilter, TripSegment } from "../src/contracts";

it("retains exact clipped distance for shared shapes, partial trips and duplicate endpoint times", () => {
  const filter = { start: 10, end: 50 } as QueryFilter;
  const path = [[114.1,30.5],[114.12,30.49],[114.13,30.5]];
  const distance = queryDistanceKm(filter);
  for (const timestamps of [[12,20,30],[31,35,40],[1,9,30],[45,50,65],[20,20,40],[20,40,40]]) {
    const segment = { path, timestamps, start: timestamps[0], end: timestamps[2] } as TripSegment;
    expect(distance(segment)).toBe(pathKm(clipSegment(segment,filter.start,filter.end).path));
  }
});

function group(pairs: (number|null)[][]) {
  const rows: Row[] = pairs.map((pair,index)=>({
    id:String(index),request:newRequest(),
    outcomes:[...pair,null].map(kg=>({
      plan:kg===null ? null : {kg,energy:2,distanceKm:3,driveS:6,waitS:1,waitEnergy:0,depart:1,arrive:7},
      routeHash:null,reasons:[],
    })),
  }));
  return {label:"参考参数",rows,summary:summarize(rows)};
}

it("uses unrounded paired totals and keeps missing results out of the rate denominator",()=>{
  const batch=group([[100,90],[1,1.5],[999,null],[NaN,2]]);
  expect(reduction(batch,0)).toMatchObject({"估算排放减少量（kg CO₂）":9.5,"减少率（比例）":9.5/101});
  expect(reduction(group([[0,3]]),0)).toMatchObject({"减少率（比例）":null,"估算排放减少量（kg CO₂）":-3});
  expect(reduction(group([[null,3]]),0)).toMatchObject({"减少率（比例）":null,"估算排放减少量（kg CO₂）":null});
  expect(taskLedger(batch).find(r=>r.任务ID==="2" && r.方案==="S1")).toMatchObject({里程km:null,估算排放kgCO2:null,状态:"未得到方案，原因未记录"});
  expect(csvCell('缺少,"因子"')).toBe('"缺少,""因子"""');
});

it("retains second boundaries and an unknown vehicle class across the batch handoff",()=>{
  for(const value of ["00:00:00","18:45:17","23:59:59"])expect(secondClock(parseDeparture(value))).toBe(value);
  expect(parseDeparture("24:00")).toBeNaN();
  expect(parseDeparture("12:30:60")).toBeNaN();
  const q={...newRequest(),vehicleClass:"unknown" as const,departure:67517};
  expect(tasks(batchFromRequest(q))[0]).toMatchObject(q);
});
