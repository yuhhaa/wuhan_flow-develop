import { expect, it, vi } from "vitest";
import type { Geometry } from "geojson";
import type { LayerSpecification, Map as GLMap } from "maplibre-gl";
import type { RegionFeature } from "../src/contracts";
import { defaultStyle, displayRecord, migrateDisplay } from "../src/stores/displaySettings";
import { regionDisplayFeatures } from "../src/map/RegionGeometry";
import { regionDisplayData, restoreRegionLayers } from "../src/map/SelectedRegionLayers";

const ring = (x = 0) => [[x,0],[x+4,0],[x+4,4],[x,4],[x,0]];
const feature = (code: string, geometry: Geometry): RegionFeature => ({
  type:"Feature", geometry, properties:{ code, name:code, alias:[], parent_code:code,
    type:"验证夹具（非政策）", source_version:"fixture-v1", verification:"pending" },
});

it("preserves Polygon holes, independent MultiPolygon faces and linear/point controls without inventing a face", () => {
  const hole = [[1,1],[1,2],[2,2],[2,1],[1,1]];
  const regions = [
    feature("A",{type:"Polygon",coordinates:[ring(),hole]}),
    feature("B",{type:"MultiPolygon",coordinates:[[ring(6),hole.map(p=>[p[0]+6,p[1]])],[ring(12)]]}),
    feature("L",{type:"MultiLineString",coordinates:[[[1,2],[3,4]],[[6,7],[8,9]]]}),
    feature("P",{type:"MultiPoint",coordinates:[[2,3],[4,5]]}),
  ];
  const original = structuredClone(regions);
  const result = regionDisplayData(regions,["A","B","L","P"]);
  expect(result.features.map(f=>f.geometry)).toEqual(original.map(f=>f.geometry));
  expect(result.features.map(f=>f.properties.source_version)).toEqual(original.map(f=>f.properties.source_version));
  expect(regions).toEqual(original);
  expect(regionDisplayFeatures([feature("broken",{type:"Polygon",coordinates:[ring().slice(0,-1)]})])[0].geometry.type).toBe("Point");
});

it("bounds overlapping selected tint without changing identity, geometry or disjoint tint", () => {
  const regions = [feature("A",{type:"Polygon",coordinates:[ring()]}),feature("B",{type:"Polygon",coordinates:[ring(2)]}),feature("C",{type:"Polygon",coordinates:[ring(12)]})];
  const result = regionDisplayData(regions,["A","B","C"]);
  expect(result.features.map(f=>f.properties.display_fill_fraction)).toEqual([0.5,0.5,1]);
  const alpha = result.features.slice(0,2).map(f=>1-Math.pow(1-0.12,f.properties.display_fill_fraction!));
  expect(1-(1-alpha[0])*(1-alpha[1])).toBeCloseTo(0.12,10);
  expect(result.features.map(f=>f.properties.code)).toEqual(["A","B","C"]);
  expect(regionDisplayData(regions,["A"]).features[0].properties.display_fill_fraction).toBe(1);
});

function fakeMap() {
  const layers: LayerSpecification[] = [{id:"ground",type:"background"},{id:"buildings",type:"fill-extrusion",source:"buildings"}];
  const source = { setData:vi.fn() };
  let registered = false;
  const map = {
    getStyle:()=>({layers}),
    getSource:()=>registered ? source : undefined,
    addSource:vi.fn(()=>{registered=true;}),
    getLayer:(id:string)=>layers.find(l=>l.id===id),
    addLayer:vi.fn((layer:LayerSpecification,before?:string)=>{
      const i=before ? layers.findIndex(l=>l.id===before) : -1;
      layers.splice(i<0 ? layers.length : i,0,layer);
    }),
    moveLayer:vi.fn((id:string,before?:string)=>{
      const i=layers.findIndex(l=>l.id===id),layer=layers.splice(i,1)[0];
      const b=before ? layers.findIndex(l=>l.id===before) : -1;
      layers.splice(b<0 ? layers.length : b,0,layer);
    }),
    setFilter:vi.fn(), setLayoutProperty:vi.fn(), setPaintProperty:vi.fn(),
  };
  return {map:map as unknown as GLMap,raw:map,source,layers};
}

it("restores distinct region layers idempotently and keeps the current boundary visible with reference/fill off", () => {
  const {map,raw,source,layers}=fakeMap();
  const regions=[feature("A",{type:"Polygon",coordinates:[ring()]})];
  const style={...defaultStyle,regions:false,selectedRegionFill:false};
  restoreRegionLayers(map,regions,["A"],style);
  restoreRegionLayers(map,regions,["A"],{...style,regionFillOpacity:0.18});
  expect(source.setData).toHaveBeenCalledTimes(1);
  expect(new Set(layers.map(l=>l.id)).size).toBe(layers.length);
  expect(layers.findIndex(l=>l.id==="selected-fill")).toBeLessThan(layers.findIndex(l=>l.id==="buildings"));
  expect(layers.findIndex(l=>l.id==="selected-line")).toBeGreaterThan(layers.findIndex(l=>l.id==="buildings"));
  expect(raw.setLayoutProperty).toHaveBeenCalledWith("selected-fill","visibility","none");
  expect(raw.setLayoutProperty).toHaveBeenCalledWith("selected-line","visibility","visible");
  expect(raw.setLayoutProperty).toHaveBeenCalledWith("region-boundary","visibility","none");
  expect(raw.setFilter).toHaveBeenCalledWith("region-boundary",["all",["in",["geometry-type"],["literal",["Polygon","LineString"]]],["!",["in",["get","code"],["literal",["A"]]]]]);
  restoreRegionLayers(map,regions,[],style);
  expect(source.setData).toHaveBeenCalledTimes(2);
  expect(raw.setFilter).toHaveBeenCalledWith("selected-line",["all",["in",["geometry-type"],["literal",["Polygon","LineString"]]],["in",["get","code"],["literal",[]]]]);
});

it("migrates old display records without clearing camera, road, particle or carbon preferences", () => {
  const old=migrateDisplay({visualVersion:5,regions:false,buildingOpacity:0.4,roadLightingMode:"manual",particleDisplayScale:2,carbonVisible:false});
  expect(old).toMatchObject({selectedRegionFill:true,regionFillOpacity:0.12,buildingOpacity:0.4,roadLightingMode:"manual",particleDisplayScale:2,carbonVisible:false});
  expect(migrateDisplay(displayRecord({...old,selectedRegionFill:false,regionFillOpacity:0.16}))).toMatchObject({selectedRegionFill:false,regionFillOpacity:0.16});
  expect(migrateDisplay({regionFillOpacity:9}).regionFillOpacity).toBe(0.18);
});
