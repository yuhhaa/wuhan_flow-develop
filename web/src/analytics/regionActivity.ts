import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { QueryFilter, RegionFeature, TripSegment } from '../contracts';
import { clipRoad } from '../map/StructuralRoads';
import { clipSegment } from '../traffic/engine';
import { pathKm } from '../emissions/DemoEmissionProvider';

/** Statistics-only intersection. Never submit these fragments to the renderer. */
export function regionActivity(segments: TripSegment[], regions: RegionFeature[], filter: QueryFilter, allSegments: TripSegment[] = segments) {
  const selected=regions.filter(r=>filter.regions.includes(r.properties.code));
  const areas=selected.filter(r=>r.geometry.type==='Polygon'||r.geometry.type==='MultiPolygon') as Feature<Polygon|MultiPolygon>[];
  if(!areas.length || areas.length!==selected.length) return undefined;
  let distanceKm=0, movingSeconds=0;
  for(const source of segments) {
    const s=clipSegment(source,filter.start,filter.end);
    for(let i=1;i<s.path.length;i++) {
      const line=[s.path[i-1],s.path[i]], km=pathKm(line);
      if(!km) continue;
      const inside=clipRoad(line,areas).reduce((sum,p)=>sum+pathKm(p),0);
      distanceKm+=inside;
      movingSeconds+=(s.timestamps[i]-s.timestamps[i-1])*Math.min(1,inside/km);
    }
  }
  const trips=new Set(segments.flatMap(s=>s.trip_id?[s.trip_id]:[]));
  let fullTripDistanceKm=0;
  for(const s of allSegments)if(s.trip_id&&trips.has(s.trip_id))fullTripDistanceKm+=pathKm(s.path);
  return {distanceKm,movingSeconds,fullTripDistanceKm:allSegments.some(s=>s.trip_id)?fullTripDistanceKm:null,method:'polygon-union-linear-time-intersection-v1'};
}
