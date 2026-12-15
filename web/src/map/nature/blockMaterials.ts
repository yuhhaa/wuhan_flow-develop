import type {Map as GLMap} from 'maplibre-gl';
import templates from '../../../scripts/city-procedural/templates.json';

// Power-of-two repeat units share a single MapLibre image atlas. All openings are illustrative.
export function mountBlockMaterials(map:GLMap){
 const added:string[]=[];
 if(!map.style)return ()=>{};
 for(const [type,spec] of Object.entries(templates)){
  const id='facade-v1-'+type;if(map.hasImage(id))continue;
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
  const c=canvas.getContext('2d');if(!c)continue;
  c.fillStyle=spec.walls[1];c.fillRect(0,0,64,64);
  if(type==='works'){
   for(let x=0;x<64;x+=8){c.fillStyle='#909997';c.fillRect(x,0,1,64);}
   c.fillStyle='#697c7d';c.fillRect(4,16,54,10);c.fillStyle='#c0c1ae';c.fillRect(0,39,64,2);
  }else{
   const glass=type==='business', step=glass?16:32;
   for(let x=0;x<64;x+=step)for(let y=0;y<64;y+=32){
    c.fillStyle=glass?'#819b9e':'#828b87';c.fillRect(x+4,y+8,step-10,13);
    c.fillStyle=glass?'#a4b9b8':'#a2a8a1';c.fillRect(x+5,y+9,step-12,4);
    c.fillStyle='#d0c5b1';c.fillRect(x+2,y+22,step-6,2);
    if(type==='housing'){c.fillStyle='#ad9f8c';c.fillRect(x,y+25,step,3);}
   }
  }
  map.addImage(id,c.getImageData(0,0,64,64),{pixelRatio:2});added.push(id);
 }
 // A route change can unmount the overlay while WebGL is still unavailable.
 return ()=>{if(map.style)for(const id of added)if(map.hasImage(id))map.removeImage(id);};
}
