import type { Map as GLMap } from "maplibre-gl";
import landmarks from "./landmarks.json";
import districts from "./districts.json";
import waterReview from "../../../scripts/lod1/legacy-water.json";
import sites from '../nature/landformSites.json';

import {factoryTrial,factoryWanted,factoryAnchor,factoryUrl} from "./industrial";
export type SceneSettings = {
  buildings: boolean;
  illustrativeBuildings: boolean;
  buildingOpacity: number;
  lod1WaterReview?: boolean;
  landmarks?: boolean;
  vegetation?: boolean;
  factoryFilter?: {district:string;kind:string;minHeight:number};
};
export interface DetailAsset {
  url: string;
  anchor: number[];
  landmark?: string;
  block?: boolean;
}
export function visibleDetails(
  map: GLMap,
  settings: SceneSettings,
): DetailAsset[] {
  const b = map.getBounds(),
    zoom = map.getZoom(),
    center = map.getCenter();
  const intersects = ([w, s, e, n]: number[]) =>
    w <= b.getEast() &&
    e >= b.getWest() &&
    s <= b.getNorth() &&
    n >= b.getSouth();
  const list: DetailAsset[] = [];
  if (settings.vegetation!==false && zoom >= 11.5 && intersects([114.255, 30.54, 114.315, 30.593]))
    list.push({
      url: "/geo/city-sandbox/woodland.glb",
      anchor: [114.283, 30.552],
    });
  for (const a of landmarks) {
    if (settings.landmarks===false || (settings.landmarks===undefined && a.key !== "bridge" && !settings.buildings)) continue;
    if (zoom < (a.key === "bridge" ? 15 : 16.4)) continue;
    const visible =
      a.key === "bridge"
        ? intersects([114.2744, 30.5471, 114.2954, 30.5569])
        : b.contains([a.anchor[0], a.anchor[1]]);
    if (visible)
      list.push({ url: a.detailUrl, anchor: a.anchor, landmark: a.key });
  }
  if(factoryTrial && settings.buildings && settings.lod1WaterReview && settings.buildingOpacity>0 &&
      map.getContainer().dataset.factoryMode!=='lod1' && factoryWanted(map)){
    const f=settings.factoryFilter;
    if(!f || ((!f.district||f.district==='汉南区')&&(!f.kind||f.kind==='industrial')&&f.minHeight<=10))
      list.push({url:factoryUrl,anchor:factoryAnchor,block:true});
  }
  if (
    !settings.buildings ||
    !settings.illustrativeBuildings ||
    settings.buildingOpacity <= 0 ||
    zoom < 15.2
  )
    return list;
  const distance = ({ anchor: [x, y] }: { anchor: number[] }) =>
    ((x - center.lng) * 0.86) ** 2 + (y - center.lat) ** 2;
  if(import.meta.env.VITE_LANDFORM_PILOT==='1'&&zoom>=15.2){
    for(const s of sites.filter(site=>site.key!=='moshan')){
      const [x,y]=s.cameras[2];
      if(intersects([x-.005,y-.004,x+.005,y+.004]))list.push({url:'/geo/landform-r1/detail/'+s.key+'.glb',anchor:[x,y],block:true});
    }
  }
  const tiles = districts
    .filter((t) => intersects(t.bounds))
    .sort((a, b) => distance(a) - distance(b) || a.key.localeCompare(b.key))
    .slice(0, 8);
  tiles.forEach((t, i) => {
    const url = settings.lod1WaterReview && t.key === waterReview.district ? waterReview.replacement : t.url;
    list.push({ url: url + "-roof.glb", anchor: t.anchor, block: true });
    if (zoom >= 17 && i < 4)
      list.push({ url: url + "-faces.glb", anchor: t.anchor, block: true });
  });
  return list;
}
