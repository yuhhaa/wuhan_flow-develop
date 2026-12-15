import {Color,Group,Mesh,MeshStandardMaterial,ShaderChunk} from 'three';
import palette from '../../../scripts/industrial-d2/palette.json';
const tones:Record<string,string>=palette;
export function prepareYardMaterials(group:Group){
  const seen=new Set<MeshStandardMaterial>();
  for(const child of group.children){
    if(!(child instanceof Mesh)||!(child.material instanceof MeshStandardMaterial))continue;
    if(seen.has(child.material))child.material=child.material.clone();
    else seen.add(child.material);
  }
}
const uniforms=new WeakMap<MeshStandardMaterial,{value:number}>();
export function adjustFactoryMaterial(material:MeshStandardMaterial,uid:string,enabled:boolean,zoom:number){
  let mix=uniforms.get(material);
  if(!mix){
    if(!enabled)return;
    mix={value:1};uniforms.set(material,mix);
    const scale=mix;
    material.onBeforeCompile=shader=>{
      shader.uniforms.yardContrast=scale;
      shader.uniforms.yardTone={value:new Color(tones[uid]??'#a0a5a2')};
      shader.fragmentShader='uniform float yardContrast; uniform vec3 yardTone;\n'+shader.fragmentShader.replace('#include <map_fragment>',
        ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',
          'if(vMapUv.x < 0.625) sampledDiffuseColor.rgb = mix(yardTone * (0.60 + sampledDiffuseColor.rgb / vec3(0.34,0.36,0.35) * 0.40), sampledDiffuseColor.rgb, yardContrast); diffuseColor *= sampledDiffuseColor;'));
    };
    material.needsUpdate=true;
  }
  mix.value=enabled?Math.min(.22,Math.max(.04,.04+(zoom-16)*.075)):1;
}
