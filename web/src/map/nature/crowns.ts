import {Color,Group,IcosahedronGeometry,InstancedMesh,MeshLambertMaterial,Object3D} from 'three';
import {MercatorCoordinate,type Map as GLMap} from 'maplibre-gl';
import {natureRoot} from './layers';

type Crown=[number,number,number];
export function mountCrowns(map:GLMap,parent:Group,origin:MercatorCoordinate,unit:number,visible:()=>boolean){
  const geometry=new IcosahedronGeometry(1,1),material=new MeshLambertMaterial(),dummy=new Object3D();
  const pending=new Map<string,AbortController>(),live=new Map<string,{mesh:InstancedMesh,rows:Crown[],raised:boolean}>(),empty=new Set<string>();
  function position(mesh:InstancedMesh,rows:Crown[],raised:boolean){
    rows.forEach(([x,y,seed],i)=>{
      const c=MercatorCoordinate.fromLngLat([x,y]),s=c.meterInMercatorCoordinateUnits()/unit;
      const h=3+seed%5,alt=raised?(map.queryTerrainElevation([x,y])??0):0;
      dummy.position.set((c.x-origin.x)/unit,(alt+h+1.5)*s,(c.y-origin.y)/unit);
      dummy.scale.set((2.8+seed%3)*s,h*s,(3+(seed>>2)%3)*s);dummy.rotation.y=seed;
      dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      mesh.setColorAt(i,new Color().setHSL(.36+seed/8500,.18+seed%7/100,.21+seed%12/100));
    });
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
  }
  function drop(key:string){
    pending.get(key)?.abort();pending.delete(key);empty.delete(key);
    const group=live.get(key);if(group){group.mesh.removeFromParent();group.mesh.dispose();live.delete(key);}
  }
  async function load(key:string,controller:AbortController){
    try{
      const res=await fetch(natureRoot+'/trees/'+key+'.json',{signal:controller.signal});
      if(!res.ok)throw Error('tree tile');
      const rows:Crown[]=await res.json();
      if(controller.signal.aborted)return;
      if(!rows.length){empty.add(key);return;}
      const mesh=new InstancedMesh(geometry,material,rows.length);mesh.name='nature-trees/'+key;
      const raised=!!map.getTerrain()&&map.isSourceLoaded(map.getTerrain()!.source);
      position(mesh,rows,raised);mesh.visible=!map.getTerrain()||raised;
      parent.add(mesh);live.set(key,{mesh,rows,raised});map.triggerRepaint();
    }catch{if(!controller.signal.aborted)empty.add(key);}
    finally{if(pending.get(key)===controller)pending.delete(key);}
  }
  function sync(){
    const wanted=new Set<string>();
    if(visible()&&map.getZoom()>=15){
      const b=map.getBounds(),n=2**14;
      const xx=(x:number)=>Math.floor((x+180)*n/360);
      const yy=(y:number)=>Math.floor((1-Math.asinh(Math.tan(y*Math.PI/180))/Math.PI)*n/2);
      for(let x=xx(Math.max(113.69,b.getWest()));x<=xx(Math.min(115.08,b.getEast()));x++)
        for(let y=yy(Math.min(31.37,b.getNorth()));y<=yy(Math.max(29.97,b.getSouth()));y++)wanted.add('14/'+x+'/'+y);
    }
    for(const key of [...pending.keys(),...live.keys(),...empty])if(!wanted.has(key))drop(key);
    for(const key of wanted)if(!pending.has(key)&&!live.has(key)&&!empty.has(key)){
      const c=new AbortController();pending.set(key,c);void load(key,c);
    }
  }
  function settle(force=false){
    const terrain=!!map.getTerrain();
    if(terrain&&!map.isSourceLoaded(map.getTerrain()!.source))return;
    for(const g of live.values())if(force||g.raised!==terrain||!g.mesh.visible){
      position(g.mesh,g.rows,terrain);g.raised=terrain;g.mesh.visible=true;map.triggerRepaint();
    }
  }
  const idle=()=>settle();
  const refreshed=(e:{sourceId?:string,isSourceLoaded?:boolean})=>{if(e.sourceId==='terrain-d3-dem'&&e.isSourceLoaded)settle(true);};
  map.on('idle',idle);map.on('sourcedata',refreshed);
  return {sync,remove(){map.off('idle',idle);map.off('sourcedata',refreshed);for(const key of [...live.keys(),...pending.keys()])drop(key);geometry.dispose();material.dispose();}};
}
