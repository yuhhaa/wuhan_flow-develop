import {
  AmbientLight,
  MeshStandardMaterial,
  Camera,
  DirectionalLight,
  Group,
  Matrix4,
  Mesh,
  InstancedMesh,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type Map as GLMap,
  type Point,
} from "maplibre-gl";
import {adjustFactoryMaterial,prepareYardMaterials} from '../nature/yardMaterial';
import {factoryTrial,factoryUrl,factoryOwner,factoryIds} from './industrial';
import landmarks from "./landmarks.json";
import {pilotMaterials} from './pilotMaterials';
import {mountCrowns} from '../nature/crowns';
import {trialNature} from '../nature/layers';
import {
  visibleDetails,
  type SceneSettings,
  type DetailAsset,
} from "./detailAssets";

import {terrainD3,d3Maps,d3Source,groundChanged,bridgeDatum} from '../nature/terrainD3';
export const cityLayerId = "wuhan-city-landmarks";
const origin = MercatorCoordinate.fromLngLat([114.283, 30.552]);
const unit = origin.meterInMercatorCoordinateUnits();
// A Three renderer allocates context-level fallback textures. Recreating it on
// every style/mode switch leaves those allocations to the driver's GC.
const renderers = new WeakMap<GLMap, WebGLRenderer>();
function sharedRenderer(map: GLMap, gl: WebGL2RenderingContext) {
  let renderer = renderers.get(map);
  if (renderer) return renderer;
  renderer = new WebGLRenderer({
    canvas: map.getCanvas(),
    context: gl,
    antialias: true,
  });
  renderer.autoClear = false;
  renderers.set(map, renderer);
  const dispose = () => {
    map.off("remove", dispose);
    map.off("webglcontextlost", dispose);
    renderer?.dispose();
    renderers.delete(map);
  };
  map.on("remove", dispose);
  map.on("webglcontextlost", dispose);
  return renderer;
}
// glTF is east/up/south. MapLibre's normalized Mercator axes are east/south/up.
const modelToWorld = new Matrix4().set(
  unit,
  0,
  0,
  origin.x,
  0,
  0,
  unit,
  origin.y,
  0,
  unit,
  0,
  0,
  0,
  0,
  0,
  1,
);
function release(group: Group) {
  group.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (obj instanceof InstancedMesh) obj.dispose();
    obj.geometry.dispose();
    const materials = Array.isArray(obj.material)
      ? obj.material
      : [obj.material];
    for (const mat of materials) {
      if (mat instanceof MeshStandardMaterial && mat.map) {mat.map.dispose();mat.map.source.data?.close?.();}
      mat.dispose();
    }
  });
  group.removeFromParent();
}
export function createCityLayer(
  map: GLMap,
  onReady: () => void,
  onFailure: () => void,
  settings: () => SceneSettings,
) {
  const scene = new Scene(),
    camera = new Camera(),
    models = new Group();
  const controller = new AbortController(),
    detail = new Group();
  const pending = new Map<string, AbortController>(),
    loaded = new Map<string, Group>(),
    failed = new Set<string>();
  const loader = new GLTFLoader();
  const canopy=new Group();
  let trees:ReturnType<typeof mountCrowns>|undefined;
  function position(node: Group, anchor: number[]) {
    node.userData.terrainAnchor=anchor;
    const activeGround=terrainD3&&map.getTerrain()?.source===d3Source;
    const bridgeRaised=terrainD3&&d3Maps.has(map)&&map.getZoom()>=12;
    const woodland=node.name==='/geo/city-sandbox/woodland.glb';
    const coord = MercatorCoordinate.fromLngLat([anchor[0], anchor[1]]);
    node.position.set(
      (coord.x - origin.x) / unit,
      (node.name==='bridge'&&bridgeRaised?bridgeDatum:activeGround&&!woodland?(map.queryTerrainElevation([anchor[0],anchor[1]])??0):0)*coord.meterInMercatorCoordinateUnits()/unit,
      (coord.y - origin.y) / unit,
    );
    const metres=coord.meterInMercatorCoordinateUnits();
    node.scale.setScalar(metres/unit);
    if(terrainD3&&woodland){
      for(const child of node.children){
        if(!(child instanceof Mesh))continue;
        if(!(child instanceof InstancedMesh)){child.visible=!activeGround;continue;}
        const arr=child.instanceMatrix.array;
        const original=child.userData.rootY??=Array.from({length:child.count},(_,i)=>arr[i*16+13]);
        const isTrunk=child.geometry.boundingBox&&child.geometry.boundingBox.max.y>1.3;
        let changed=false;
        for(let i=0;i<child.count;i++){
          const j=i*16;
          const p=new MercatorCoordinate(coord.x+arr[j+12]*metres,coord.y+arr[j+14]*metres).toLngLat();
          const y=activeGround?(map.queryTerrainElevation(p)??0)+(isTrunk?1.4:4.4):original[i];
          if(Math.abs(arr[j+13]-y)>.02){arr[j+13]=y;changed=true;}
        }
        if(changed){child.instanceMatrix.needsUpdate=true;child.computeBoundingSphere();}
      }
    }
    if(terrainD3&&node.name==='bridge'){
      for(const part of node.children){
        if(!(part instanceof Mesh)||part instanceof InstancedMesh)continue;
        const geo=part.geometry,verts=geo.getAttribute('position');
        // The ten mapped piers / abutments share a -24 m bottom in the D2 detail GLB.
        const bottom:number[]=part.userData.pierBottom??=Array.from({length:verts.count},(_,i)=>i).filter(i=>Math.abs(verts.getY(i)+24)<.001);
        const target=bridgeRaised?-Math.max(24,bridgeDatum+.5):-24;
        if(bottom.length&&Math.abs(verts.getY(bottom[0])-target)>.001){
          for(const i of bottom)verts.setY(i,target);verts.needsUpdate=true;geo.computeBoundingBox();geo.computeBoundingSphere();
        }
      }
    }
    if(terrainD3&&node.name===factoryUrl){
      const raised=map.getTerrain()?.source===d3Source;
      for(const part of node.children){
        if(!(part instanceof Mesh)||!part.userData.uid)continue;
        // Actual footprint vertices from the registered factory mesh, including concavities.
        let samples=part.userData.footSamples as [number,number][]|undefined;
        if(!samples){
          const pos=part.geometry.getAttribute('position'),base:[number,number][]=[];
          for(let i=0;i<pos.count;i++)if(Math.abs(pos.getY(i))<.01)base.push([pos.getX(i),pos.getZ(i)]);
          samples=base.filter((_,i)=>i%Math.max(1,Math.floor(base.length/24))===0).map(([x,z])=>{
            const p=new MercatorCoordinate(coord.x+x*metres,coord.y+z*metres).toLngLat();return [p.lng,p.lat];
          });part.userData.footSamples=samples;
        }
        const levels=raised?samples.map(p=>map.queryTerrainElevation(p)??0).sort((a,b)=>a-b):[];
        part.position.y=levels.length?levels[Math.floor(levels.length/2)]-node.position.y*unit/metres:0;
      }
    }
  }
  function stamp(stage:string){const key='factory:'+stage;performance.clearMarks(key);performance.mark(key);}
  async function loadDetail(asset: DetailAsset, cancel: AbortController) {
    try {
      const factory=factoryTrial&&asset.url===factoryUrl;
      if(factory)stamp('request');
      const res = await fetch(asset.url, { signal: cancel.signal });
      if (!res.ok) throw Error("detail unavailable");
      const bytes=await res.arrayBuffer();
      if(factory)stamp('downloaded');
      const node=(await loader.parseAsync(bytes,"")).scene;
      if(factory)stamp('parsed');
      if (cancel.signal.aborted) {
        release(node);
        return;
      }
      if(factory){
        const ids=node.children.map(child=>child.userData.uid);
        if(ids.length!==factoryIds.length||!factoryIds.every(uid=>ids.includes(uid))){release(node);throw Error('Factory UID mismatch');}
        if(import.meta.env.VITE_FACTORY_YARD==='1')prepareYardMaterials(node);
        node.userData.firstFrame=true;
        factoryOwner(map,true,settings().buildingOpacity);
      }
      node.name = asset.landmark || asset.url;
      position(node, asset.anchor);
      node.userData.landmark = asset.landmark;
      node.userData.block = asset.block;
      detail.add(node);
      pilot?.paint(node);
      loaded.set(asset.url, node);
    } catch {
      if (!cancel.signal.aborted) {
        failed.add(asset.url);
        if(factoryTrial&&asset.url===factoryUrl)factoryOwner(map,false,settings().buildingOpacity);
      }
    } finally {
      if (pending.get(asset.url) === cancel) pending.delete(asset.url);
      if (!cancel.signal.aborted) map.triggerRepaint();
    }
  }
  function sync() {
    if (controller.signal.aborted) return;
    trees?.sync();
    const wanted = visibleDetails(map, settings()),
      urls = new Set(wanted.map((a) => a.url));
    for (const [url, c] of pending)
      if (!urls.has(url)) {
        pending.delete(url);
        c.abort();
      }
    for (const [url, node] of loaded)
      if (!urls.has(url)) {
        loaded.delete(url);
        if(factoryTrial&&url===factoryUrl){factoryOwner(map,false,settings().buildingOpacity);stamp('released');}
        release(node);
      }
    for (const url of failed) if (!urls.has(url)) failed.delete(url);
    for (const a of wanted) {
      if (loaded.has(a.url) || pending.has(a.url) || failed.has(a.url))
        continue;
      const c = new AbortController();
      pending.set(a.url, c);
      void loadDetail(a, c);
    }
    map.triggerRepaint();
  }
  const factorySourceReady=(event:{sourceId?:string,isSourceLoaded?:boolean})=>{
    if(event.sourceId==='wuhan-lod1-first'&&event.isSourceLoaded&&!loaded.has(factoryUrl)&&!failed.has(factoryUrl)&&!pending.has(factoryUrl)&&visibleDetails(map,settings()).some(a=>a.url===factoryUrl))sync();
  };
  function adjustGround(){
    for(const node of [...models.children,...detail.children])if(node instanceof Group&&node.userData.terrainAnchor)position(node,node.userData.terrainAnchor);
    sync();
  }
  const demReady=(e:{sourceId?:string,isSourceLoaded?:boolean})=>{if(e.sourceId===d3Source&&e.isSourceLoaded)adjustGround();};
  const ambient = new AmbientLight(0xffffff, 1.9),
    sun = new DirectionalLight(0xfff4dd, 2.4);
  sun.position.set(-0.7, 1, 0.45);
  const pilot=import.meta.env.VITE_VISUAL_PILOT==='1'||import.meta.env.VITE_LANDFORM_PILOT==='1'?pilotMaterials(map,detail,ambient,sun):undefined;
  scene.add(models, detail, ambient, sun);
  let renderer: WebGLRenderer | undefined;
  let hasFrame = false,
    complete = false,
    announced = false;
  const layer: CustomLayerInterface = {
    id: cityLayerId,
    type: "custom",
    renderingMode: "3d",
    onAdd(_map, gl) {
      renderer = sharedRenderer(map, gl);
      if(trialNature){scene.add(canopy);trees=mountCrowns(map,canopy,origin,unit,()=>settings().vegetation!==false);}
      if(terrainD3){map.getContainer().addEventListener(groundChanged,adjustGround);map.on('sourcedata',demReady);}
      map.on("moveend", sync);
      if(factoryTrial){map.getContainer().addEventListener('factory-mode',sync);map.on('sourcedata',factorySourceReady);}
      sync();
      const load = async (asset: (typeof landmarks)[number]) => {
        const res = await fetch(asset.url, { signal: controller.signal });
        if (!res.ok) throw new Error("地标读取失败");
        const gltf = await loader.parseAsync(await res.arrayBuffer(), "");
        const node = gltf.scene;
        if (controller.signal.aborted) {
          release(node);
          return;
        }
        node.name = asset.key;
        position(node, asset.anchor);
        models.add(node);
      };
      Promise.all(landmarks.map(load))
        .then(() => {
          if (!controller.signal.aborted) {
            complete = true;
            map.triggerRepaint();
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) onFailure();
        });
    },
    render(gl, args) {
      if (!renderer || !complete || controller.signal.aborted) return;
      camera.projectionMatrix
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(modelToWorld);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      for (const a of landmarks) {
        const model = models.getObjectByName(a.key);
        if (model)
          model.visible =
            (settings().landmarks ?? (a.key === "bridge" || settings().buildings)) &&
            !loaded.has(a.detailUrl);
      }
      for (const node of detail.children)
        node.visible = node.userData.block
          ? settings().buildings && settings().illustrativeBuildings
          : !node.userData.landmark || (settings().landmarks ?? (node.name === "bridge" || settings().buildings));
      const factory=factoryTrial?loaded.get(factoryUrl):undefined;
      if(factory){
        const state=settings(),f=state.factoryFilter;
        factory.visible=state.buildings && state.buildingOpacity>0;
        for(const child of factory.children){
          child.visible=!f||((!f.district||f.district===child.userData.district)&&(!f.kind||f.kind===child.userData.kind)&&f.minHeight<=child.userData.h);
          if(child instanceof Mesh && child.material instanceof MeshStandardMaterial){
            child.material.opacity=state.buildingOpacity;
            child.material.transparent=state.buildingOpacity<1;
            child.material.forceSinglePass=true;
            if(import.meta.env.VITE_FACTORY_YARD==='1')adjustFactoryMaterial(child.material,child.userData.uid,map.getContainer().dataset.yardGround==='on',map.getZoom());
          }
        }
      }
      const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),
        read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array;
      try {
        renderer.resetState();
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
        renderer.setViewport(
          viewport[0],
          viewport[1],
          viewport[2],
          viewport[3],
        );
        if(factory?.userData.firstFrame)stamp('uploadStart');
        renderer.render(scene, camera);
        if(factory?.userData.firstFrame){stamp('drawSubmitted');factory.userData.firstFrame=false;}
        if (import.meta.env.DEV)
          Object.assign(map.getContainer(), {
            __sandboxResources: {
              details: loaded.size,
              pending: pending.size,
              failed: [...failed],
              urls: [...loaded.keys()],
              geometries: renderer.info.memory.geometries,
              textures: renderer.info.memory.textures,
              triangles: renderer.info.render.triangles,
              drawCalls: renderer.info.render.calls,
            },
          });
        hasFrame = true;
        if (!announced) {
          announced = true;
          onReady();
        }
      } catch {
        if (!controller.signal.aborted) onFailure();
      } finally {
        renderer.resetState();
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
        gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
      }
    },
    onRemove() {
      if(factoryTrial){
        map.getContainer().removeEventListener('factory-mode',sync);map.off('sourcedata',factorySourceReady);
        if(loaded.has(factoryUrl)){factoryOwner(map,false,settings().buildingOpacity);stamp('released');}
      }
      if(terrainD3){map.getContainer().removeEventListener(groundChanged,adjustGround);map.off('sourcedata',demReady);}
      pilot?.remove();
      controller.abort();
      trees?.remove();
      map.off("moveend", sync);
      for (const c of pending.values()) c.abort();
      pending.clear();
      loaded.clear();
      release(detail);
      release(models);
      renderer?.renderLists.dispose();
      renderer = undefined;
      if (import.meta.env.DEV)
        Reflect.deleteProperty(map.getContainer(), "__sandboxResources");
      hasFrame = false;
    },
  };
  function pick(p: Point) {
    if (!hasFrame) return;
    const canvas = map.getCanvas();
    const x = (2 * p.x) / canvas.clientWidth - 1,
      y = 1 - (2 * p.y) / canvas.clientHeight;
    const near = new Vector3(x, y, -1).applyMatrix4(
      camera.projectionMatrixInverse,
    );
    const far = new Vector3(x, y, 1).applyMatrix4(
      camera.projectionMatrixInverse,
    );
    const ray=new Raycaster(near,far.sub(near).normalize());
    const factory=factoryTrial?loaded.get(factoryUrl):undefined;
    if(factory?.visible){
      const hit=ray.intersectObjects(factory.children.filter(c=>c.visible),true)[0];
      let owner=hit?.object;
      while(owner && !owner.userData.uid && owner.parent)owner=owner.parent;
      if(owner?.userData.uid){
        const p=owner.userData;
        return {name:'工业厂房',datum:p.district+' · '+p.uid+' · v'+p.ver+' · OSM 登记高度 '+p.h+' m · 屋面板带与墙缝为程序化示意'};
      }
    }
    const hit = ray.intersectObjects(
      [
        ...models.children,
        ...detail.children.filter((m) => m.userData.landmark),
      ].filter((m) => m.visible),
      true,
    )[0];
    let object = hit?.object;
    while (
      object?.parent &&
      object.parent !== models &&
      object.parent !== detail
    )
      object = object.parent;
    return landmarks.find((a) => a.key === object?.name);
  }
  return { layer, pick, sync };
}
