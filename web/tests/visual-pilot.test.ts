import {expect,it,vi} from 'vitest';
import {createExpression} from '@maplibre/maplibre-gl-style-spec';
import type {ExpressionSpecification,Map as GLMap} from 'maplibre-gl';
import {mountAppearance,pilotScenes} from '../src/map/nature/visualPilot';

it('colors the selected part of a relation and preserves its adjacent sibling',()=>{
  const setPaintProperty=vi.fn();
  const map={getCenter:()=>({lng:114.277,lat:30.557}),getZoom:()=>17,
    getLayer:(id:string)=>id==='buildings',getPaintProperty:()=>'#8293a6',setPaintProperty} as unknown as GLMap;
  pilotScenes.set(map,vi.fn());
  const appearance=mountAppearance(map);
  appearance.apply('B');
  const expression=setPaintProperty.mock.calls[0][2] as ExpressionSpecification;
  const parsed=createExpression(expression,'layers[0].paint.fill-extrusion-color');
  if(parsed.result==='error')throw Error(parsed.value.map(e=>e.message).join(', '));
  const color=(part:string)=>parsed.value.evaluate({zoom:17},{type:'Polygon',properties:{
    osm_type:'relation',osm_id:'12662151',part,visual_height:18,category:'unknown',
  }});
  expect(color('675102158')).toBe('#bdb6a9');
  expect(color('675102157')).toBe('#8293a6');
  appearance.restore();
  expect(setPaintProperty).toHaveBeenLastCalledWith('buildings','fill-extrusion-color','#8293a6');
});
