import {Mesh,MeshStandardMaterial,type AmbientLight,type DirectionalLight,type Group,type Color} from 'three';
import type {Map as GLMap} from 'maplibre-gl';
import {pilotScenes,sunAzimuth,sunElevation,type Appearance} from '../nature/visualPilot';

const tile=/\/(47995-12833|47996-12833|47996-12834|47997-12834)-(roof|faces)\.glb$/;
export function pilotMaterials(map:GLMap,group:Group,ambient:AmbientLight,sun:DirectionalLight){
  const originals=new WeakMap<MeshStandardMaterial,{color:Color;roughness:number}>();
  const initial={ambient:ambient.intensity,sun:sun.intensity,position:sun.position.clone()};
  let mode:Appearance='A';
  function paint(node:Group){
    const match=tile.exec(node.name);
    if(!match)return;
    node.traverse(child=>{
      if(!(child instanceof Mesh))return;
      for(const mat of Array.isArray(child.material)?child.material:[child.material]){
        if(!(mat instanceof MeshStandardMaterial))continue;
        let original=originals.get(mat);
        if(!original){if(mode==='A')continue;original={color:mat.color.clone(),roughness:mat.roughness};originals.set(mat,original);}
        mat.color.copy(original.color);mat.roughness=original.roughness;
        if(mode==='A')continue;
        const roof=match[2]==='roof';
        mat.color.r*=roof?1.22:1.12;mat.color.g*=roof?0.98:1.01;mat.color.b*=roof?0.79:0.89;
        mat.roughness=roof?0.92:0.96;
      }
    });
  }
  function update(value:Appearance){
    if(value===mode)return;
    mode=value;
    group.children.forEach(n=>paint(n as Group));
    ambient.intensity=value==='C'?1.45:initial.ambient;
    sun.intensity=value==='C'?2.8:initial.sun;
    if(value==='C'){
      const az=sunAzimuth*Math.PI/180,el=sunElevation*Math.PI/180;
      sun.position.set(Math.sin(az)*Math.cos(el),Math.sin(el),-Math.cos(az)*Math.cos(el));
    }else sun.position.copy(initial.position);
    map.triggerRepaint();
  }
  pilotScenes.set(map,update);
  return {paint,remove:()=>pilotScenes.delete(map)};
}
