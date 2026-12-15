import type { RegionFeature } from '../contracts';
import { booleanIntersects } from '@turf/boolean-intersects';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import type { Polygon, MultiPolygon } from 'geojson';
import { isArea } from './RegionGeometry';

export const REGION_MEMBERSHIP_VERSION='geometry-intersection-corridor-v1';
export const DEFAULT_CORRIDOR_HALF_WIDTH_METERS=30;
const mx=111195*Math.cos(30.6*Math.PI/180),my=111195,cell=150;
type P=[number,number];
type Box=[number,number,number,number];
const xy=(p:number[]):P=>[p[0]*mx,p[1]*my];
const box=(p:number[][]):Box=>p.reduce<Box>((b,q)=>[Math.min(b[0],q[0]),Math.min(b[1],q[1]),Math.max(b[2],q[0]),Math.max(b[3],q[1])],[Infinity,Infinity,-Infinity,-Infinity]);
const overlaps=(a:Box,b:Box,r=0)=>a[0]<=b[2]+r&&a[2]>=b[0]-r&&a[1]<=b[3]+r&&a[3]>=b[1]-r;
const pointDistance=(p:P,a:P,b:P)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
  return (p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2;
};
const cross=(a:P,b:P,c:P)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function segmentDistance(a:P,b:P,c:P,d:P){
  if(overlaps(box([a,b]),box([c,d]))&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)return 0;
  return Math.min(pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b));
}
function keys(bounds:Box,r=0){
  const result:string[]=[];
  for(let x=Math.floor((bounds[0]-r)/cell);x<=Math.floor((bounds[2]+r)/cell);x++)
    for(let y=Math.floor((bounds[1]-r)/cell);y<=Math.floor((bounds[3]+r)/cell);y++)result.push(`${x}:${y}`);
  return result;
}
export function regionSemantic(region:RegionFeature):'area'|'corridor'|'facility'|'area_missing'{
  if(isArea(region.geometry))return 'area';
  if(region.properties.semantic_type==='area_missing'||region.properties.boundary_status==='policy_roads_partial'&&!region.properties.code.startsWith('SD-'))return 'area_missing';
  return ['LineString','MultiLineString'].includes(region.geometry.type)?'corridor':'facility';
}
/** Compiled once per region collection. Distance is an explicit analysis
 * tolerance, not a replacement official polygon. Each source part stays separate. */
export function createRegionMatcher(regions:RegionFeature[]){
  const targets=regions.flatMap(region=>{
    const kind=regionSemantic(region),g=region.geometry;
    if(kind==='area_missing')return [];
    const width=Math.max(2,Math.min(100,region.properties.corridor_half_width_m??DEFAULT_CORRIDOR_HALF_WIDTH_METERS));
    const lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:g.type==='Point'?[[g.coordinates,g.coordinates]]:g.type==='MultiPoint'?g.coordinates.map(p=>[p,p]):[];
    const pieces=lines.flatMap(line=>line.slice(1).map((p,i)=>[xy(line[i]),xy(p)] as [P,P]));
    const grid=new Map<string,number[]>();
    pieces.forEach((piece,i)=>keys(box(piece)).forEach(k=>{const ids=grid.get(k)||[];ids.push(i);grid.set(k,ids);}));
    const geometry=kind==='area'?g as Polygon|MultiPolygon:null;
    const coords=geometry?(geometry.type==='Polygon'?geometry.coordinates.flat():geometry.coordinates.flat(2)):lines.flat();
    return [{region,kind,width,pieces,grid,geometry,bounds:box(coords)}];
  });
  return (path:number[][]):string[]=>{
    if(!path.length)return [];
    const bounds=box(path),projected=path.map(xy);
    return targets.filter(t=>{
      const radius=t.kind==='area'?0:t.width/Math.min(mx,my);
      if(!overlaps(bounds,t.bounds,radius))return false;
      if(t.geometry){
        if(booleanPointInPolygon(path[0],t.geometry)||booleanPointInPolygon(path.at(-1)!,t.geometry))return true;
        return path.length>1&&booleanIntersects({type:'LineString',coordinates:path},t.geometry);
      }
      const query=projected.length===1?[projected[0],projected[0]]:projected;
      for(let i=1;i<query.length;i++){
        const a=query[i-1],b=query[i];
        const candidates=new Set(keys(box([a,b]),t.width).flatMap(k=>t.grid.get(k)||[]));
        for(const index of candidates){const[c,d]=t.pieces[index];if(segmentDistance(a,b,c,d)<=t.width*t.width)return true;}
      }
      return false;
    }).map(t=>t.region.properties.code);
  };
}
