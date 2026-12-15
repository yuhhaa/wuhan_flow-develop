import { it, expect } from "vitest";
import { singleRoadHighlight } from "../src/map/SingleRoadHighlight";
import type { Roads } from "../src/contracts";
import type { RoutingNetwork } from "../src/demo/DemoOdSchedule";
const road = (id: string, coordinates: number[][], extra = {}): Roads["features"][number] => ({
  type: "Feature" as const,
  properties: { edge_id: id, name: "测试大道", highway: "primary", length: 1000,
    oneway: "yes", region_ids: [], ...extra },
  geometry: { type: "LineString" as const, coordinates },
});
it("fills only an unambiguous display corridor name from both source endpoint IDs",()=>{
  const original=fc(road("a",a,{layer:"1",bridge:"viaduct"}),road("b",b,{name:"",layer:"1",bridge:"viaduct"}),
    road("before",[[114.011,30.00015],b[0]],{length:100}),road("after",[b.at(-1)!,[113.999,30.00015]],{length:100}));
  const network: RoutingNetwork={version:"test",sourceSha256:"fixture",restrictionCoverage:"fixture",restrictions:[],ways:original.features.map(r=>({id:r.properties.edge_id,coordinates:r.geometry.coordinates,
    nodes:r.properties.edge_id==="b"?["north","mid","south"]:r.properties.edge_id==="before"?["x","north"]:r.properties.edge_id==="after"?["south","y"]:["a1","a2","a3"],
    tags:{highway:r.properties.highway,layer:r.properties.layer||"0",bridge:r.properties.bridge||"no"}}))};
  expect(singleRoadHighlight(original,network).features.some(r=>r.properties.edge_id==="b")).toBe(false);
  expect(original.features.find(r=>r.properties.edge_id==="b")!.properties.name).toBe("");
  network.ways.find(w=>w.id==="after")!.nodes=["unrelated","y"];
  expect(singleRoadHighlight(original,network).features.some(r=>r.properties.edge_id==="b")).toBe(true);
});
const a = [[114,30],[114.005,30],[114.01,30]];
const b = [[114.01,30.00015],[114.005,30.00015],[114,30.00015]];
const fc = (...features: ReturnType<typeof road>[]) => ({type:"FeatureCollection",features}) as Roads;
it("opposing same-name carriageways produce one existing line and never a fabricated centre line",()=>{
  const input=fc(road("a",a),road("b",b));
  const before=JSON.stringify(input),result=singleRoadHighlight(input);
  expect(result.features).toHaveLength(1);
  expect(result.features[0].geometry.coordinates).toEqual(a);
  expect(JSON.stringify(input)).toBe(before);
  expect(singleRoadHighlight(fc(...input.features.slice().reverse() as ReturnType<typeof road>[]))).toEqual(result);
});
it("keeps differently named roads, grade separation, nonparallel branches and nonpaired bends",()=>{
  for(const extra of [{name:"另一条路"},{layer:"1"},{bridge:"yes"},{tunnel:"yes"},{oneway:"no"}])
    expect(singleRoadHighlight(fc(road("a",a),road("b",b,extra))).features).toHaveLength(2);
  const bend=[[114.01,30.00015],[114.005,30.00015],[114.005,30.005]];
  const result=singleRoadHighlight(fc(road("a",a),road("b",bend)));
  expect(result.features.some(f=>f.geometry.coordinates.some(p=>p[1]===30.005))).toBe(true);
});
it("does not alternate carriageways when differently sized source fragments meet",()=>{
  const result=singleRoadHighlight(fc(
    road("east1",[[114,30],[114.007,30]],{length:700}),
    road("east2",[[114.007,30],[114.01,30]],{length:300}),
    road("west1",[[114.006,30.00015],[114,30.00015]],{length:600}),
    road("west2",[[114.01,30.00015],[114.006,30.00015]],{length:400}),
  ));
  expect(result.features.map(f=>f.properties.edge_id).sort()).toEqual(["east1","east2"]);
  expect(result.features.find(f=>f.properties.edge_id==="east1")!.geometry.coordinates.at(-1))
    .toEqual(result.features.find(f=>f.properties.edge_id==="east2")!.geometry.coordinates[0]);
});
