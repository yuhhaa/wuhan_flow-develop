import {it,expect} from 'vitest';
// @ts-expect-error Build-time asset utility is plain JavaScript, not client code.
import {heightMeters,buildingProperties} from '../scripts/prepare-buildings.mjs';
import {buildingHeight} from '../src/map/Buildings';
it('normalizes explicit units, retains unknown/invalid provenance and separates estimates',()=>{
 expect(heightMeters('100 ft')).toBeCloseTo(30.48);expect(heightMeters('45 m')).toBe(45);
 expect(heightMeters('-2')).toBeNull();expect(heightMeters('9999')).toBeNull();expect(heightMeters('18;22')).toBeNull();
 expect(buildingProperties({height:'0'})).toMatchObject({height:18,height_status:'invalid_estimated'});
 expect(buildingProperties({'building:levels':'10'})).toMatchObject({height:30,height_source:'OSM levels × 3m'});
 expect(buildingProperties({height:'100 ft',min_height:'10 ft'}).base).toBeCloseTo(3.048);
 expect(buildingHeight(false).at(-1)).toBe(0);expect(buildingHeight(true).at(-1)).not.toBe(0);
});
