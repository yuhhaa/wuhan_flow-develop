"""Build the isolated D1 pack. Geometry units are local Mercator metres, glTF east/up/south."""
import csv, gzip, hashlib, io, json, math, struct
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import shape, box
from shapely.affinity import affine_transform, rotate
from shapely.geometry.polygon import orient
from PIL import Image
from pyproj import Transformer

ROOT=Path(__file__).resolve().parents[3]
ASSETS=ROOT/'tmp/industrial-d1-assets'
DOC=ROOT/'docs/3d-city-sandbox/industrial-lod2'
REGISTERED_HEIGHTS={'way/615187815':5.0,'way/615187816':6.0,'way/615187822':10.0}
UIDS=tuple(REGISTERED_HEIGHTS)
ANCHOR=[114.1802,30.4774]
VERSION='dunkou-panel/1'
ASSETS.mkdir(exist_ok=True); DOC.mkdir(exist_ok=True,parents=True)

def read(path): return json.loads(path.read_bytes())
def binary_gltf(model, data):
    model['buffers']=[{'byteLength':len(data)}]
    data+=bytes(-len(data)%4)
    js=json.dumps(model,separators=(',',':')).encode()
    js+=b' '*(-len(js)%4)
    return struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(data),len(js),b'JSON')+js+struct.pack('<I4s',len(data),b'BIN\0')+data

class Surface:
    def __init__(self):
        self.vertices=[]; self.cache={}; self.indices=[]
    def face(self,points,swatch):
        p=np.asarray([(x,h,-y) for x,y,h in points],dtype=float)
        n=np.cross(p[1]-p[0],p[2]-p[0]);length=np.linalg.norm(n)
        if length<1e-8:return
        nx,ny,nz=n/length
        for x,y,z in p:
            v=tuple(round(float(c),6) for c in (x,y,z,nx,ny,nz,(swatch+.5)/8,.5))
            if v not in self.cache:
                self.cache[v]=len(self.vertices);self.vertices.append(v)
            self.indices.append(self.cache[v])
    def quad(self,a,b,c,d,swatch):
        self.face([a,b,c],swatch);self.face([a,c,d],swatch)

def structure(poly,h,seed):
    s=Surface();ranges=[]
    def mark(part,start):
        ranges.append({'part':part,'first_index':start,'index_count':len(s.indices)-start})
    poly=orient(poly,sign=1)
    rec=list(poly.minimum_rotated_rectangle.exterior.coords)
    ends=max(zip(rec,rec[1:]),key=lambda ab:math.dist(*ab))
    angle=math.degrees(math.atan2(ends[1][1]-ends[0][1],ends[1][0]-ends[0][0]))%180
    ca,sa=math.cos(math.radians(angle)),math.sin(math.radians(angle))
    rot=rotate(poly,-angle,origin=(0,0));x0,y0,x1,y1=rot.bounds
    def xyz(x,y,z):return (x*ca-y*sa,x*sa+y*ca,z)
    count=max(1,round((y1-y0)/(4.6+.3*(seed%5))))
    pitch=(y1-y0)/count
    fascia=h-min(.62,.1*h)
    seam_depth=min(.27,.045*h)
    for band in range(count):
        y=y0+pitch*band
        for a,b,ha,hb,swatch in [(0,.045,h,h,1),(.045,.11,h,h-seam_depth,2),(.11,.89,h-seam_depth,h-seam_depth,3+band%2),(.89,.955,h-seam_depth,h,2),(.955,1,h,h,1)]:
            lo=y+a*pitch;hi=y+b*pitch
            clipped=rot.intersection(box(x0-1,lo,x1+1,hi))
            def top(x,v):return xyz(x,v,ha+(hb-ha)*(v-lo)/(hi-lo))
            for piece in sh.get_parts(clipped):
                if piece.geom_type!='Polygon' or piece.area<1e-8:continue
                for tri in sh.get_parts(sh.constrained_delaunay_triangles(piece)):
                    pts=list(orient(tri,sign=1).exterior.coords)[:3]
                    s.face([top(*q) for q in pts],swatch)
            # Close the cut edge of the roof down to the continuous fascia datum.
            for ring in [rot.exterior,*rot.interiors]:
                for line in sh.get_parts(ring.intersection(box(x0-1,lo,x1+1,hi))):
                    if line.geom_type!='LineString':continue
                    for u,v in zip(line.coords,list(line.coords)[1:]):
                        s.quad(xyz(*u,fascia),xyz(*v,fascia),top(*v),top(*u),1)
    mark('roof_and_fascia',0)
    start=len(s.indices)
    # Each cladding seam recedes into its own segment. Corners stay at the original XY.
    for ring in [poly.exterior,*poly.interiors]:
        for a,b in zip(ring.coords,list(ring.coords)[1:]):
            length=math.dist(a,b)
            if length<.001:continue
            ux,uy=(b[0]-a[0])/length,(b[1]-a[1])/length
            count=max(1,round(length/(4.2+.25*(seed%4))))
            width=length/count
            def wall(t,inset,z):return (a[0]+ux*t-uy*inset,a[1]+uy*t+ux*inset,z)
            plinth=min(.62,h*.11); cap=fascia-.25
            for k in range(count):
                # A recessed joint returns to the boundary at each end. Validate the inset on tight concavities.
                steps=[(0,0),(.065,0),(.10,min(.14,width*.04)),(.90,min(.14,width*.04)),(.935,0),(1,0)]
                for (p,d),(q,e) in zip(steps,steps[1:]):
                    t,v=(k+p)*width,(k+q)*width
                    if not poly.buffer(.00001).covers(sh.LineString([wall(t,d,0)[:2],wall(v,e,0)[:2]])):d=e=0
                    s.quad(wall(t,0,0),wall(v,0,0),wall(v,0,plinth),wall(t,0,plinth),6)
                    if d or e:s.quad(wall(t,0,plinth),wall(v,0,plinth),wall(v,e,plinth),wall(t,d,plinth),5)
                    s.quad(wall(t,d,plinth),wall(v,e,plinth),wall(v,e,cap),wall(t,d,cap),5 if d and e else 7)
                    if d or e:s.quad(wall(t,d,cap),wall(v,e,cap),wall(v,0,cap),wall(t,0,cap),6)
                    s.quad(wall(t,0,cap),wall(v,0,cap),wall(v,0,fascia),wall(t,0,fascia),7)
    mark('recessed_wall_panels_and_plinth',start)
    return s,ranges,angle,pitch

def background():
    # Retain the other 24 meshes' exact vertex records from the frozen expanded triangle stream.
    old=(ROOT/'tmp/landform-assets/detail/outer.glb').read_bytes();n=struct.unpack_from('<I',old,12)[0]
    g=json.loads(old[20:20+n]);data=old[28+n:]; keep=[];offset=0
    for row in csv.DictReader((ROOT/'docs/3d-city-sandbox/landform-pilot/detail-faces.csv').open(encoding='utf-8-sig')):
        if row['site']!='outer':continue
        end=offset+3*int(row['detail_triangles'])
        if row['uid'] not in UIDS:keep.extend(range(offset,end))
        offset=end
    result=b''
    for acc in g['accessors']:
        assert acc['count']==offset
        view=g['bufferViews'][acc['bufferView']]
        vals=np.frombuffer(data,dtype='<f4',count=offset*3,offset=view.get('byteOffset',0)).reshape(-1,3)[keep]
        view.update(byteOffset=len(result),byteLength=vals.nbytes);result+=vals.tobytes()
        acc.update(count=len(vals),min=vals.min(0).tolist(),max=vals.max(0).tolist())
    (ASSETS/'outer-background.glb').write_bytes(binary_gltf(g,result))

def generate():
    fs={f['id']:f for f in read(ROOT/'tmp/lod1-first/features.json') if f['id'] in UIDS}
    attrs={r['uid']:r for r in csv.DictReader((ROOT/'docs/3d-city-sandbox/lod1-release/buildings.csv').open(encoding='utf-8-sig'))}
    proj=Transformer.from_crs(4326,3857,always_xy=True).transform
    X,Y=proj(*ANCHOR);scale=math.cos(math.radians(ANCHOR[1]))*6371008.8/6378137
    blob=bytearray();views=[];access=[];meshes=[];nodes=[];ledger=[]
    def view(data):
        blob.extend(bytes(-len(blob)%4));views.append(dict(buffer=0,byteOffset=len(blob),byteLength=len(data)));blob.extend(data);return len(views)-1
    def array(vals,kind):
        acc=dict(bufferView=view(vals.tobytes()),count=len(vals),componentType=5126 if vals.dtype.kind=='f' else 5123,type=kind)
        if kind=='VEC3':acc.update(min=vals.min(0).tolist(),max=vals.max(0).tolist())
        access.append(acc);return len(access)-1
    image=Image.new('RGB',(8,1));image.putdata([(108,116,116),(176,186,182),(135,150,150),(153,166,166),(156,168,166),(143,153,153),(99,109,109),(168,175,170)])
    png=io.BytesIO();image.save(png,format='PNG');img=view(png.getvalue())
    for uid in UIDS:
        a=attrs[uid];f=fs[uid];h=float(a['h'])
        if (a['review'] or a['src']!='height' or a['use']!='industrial' or float(a['base'])!=0
                or a['ver']!='1' or a['owner']!='tile' or h!=REGISTERED_HEIGHTS[uid]
                or f['tags'].get('building')!='industrial' or float(f['tags'].get('height',-1))!=h):
            raise ValueError(f'{uid}: source differs from the approved industrial pilot record')
        g=affine_transform(sh.transform(shape(f['geometry']),proj,interleaved=False),[scale,0,0,scale,-X*scale,-Y*scale])
        primitives=[]
        for i,poly in enumerate(sh.get_parts(g)):
            seed=int.from_bytes(hashlib.sha256(f'{VERSION}/{uid}/{i}'.encode()).digest()[:4],'big')
            s,parts,angle,pitch=structure(poly,h,seed);v=np.asarray(s.vertices,dtype='<f4')
            assert len(v)<65536
            attr={k:array(v[:,cols].copy(),typ) for k,cols,typ in [('POSITION',slice(0,3),'VEC3'),('NORMAL',slice(3,6),'VEC3'),('TEXCOORD_0',slice(6,8),'VEC2')]}
            prim=dict(attributes=attr,indices=array(np.array(s.indices,dtype='<u2'),'SCALAR'),material=0)
            primitives.append(prim)
            ledger.append(dict(uid=uid,version=a['ver'],height=h,source=a['src'],part=i,seed=seed,area_m2=poly.area,angle_deg=angle,panel_pitch_m=pitch,vertices=len(v),triangles=len(s.indices)//3,ranges=parts))
        nodes.append(dict(mesh=len(meshes),name=uid.replace('/','_'),extras=dict(uid=uid,h=h,src=a['src'],ver=a['ver'],district=a['district'],kind='industrial')))
        meshes.append(dict(primitives=primitives))
    model=dict(asset=dict(version='2.0',generator=VERSION,copyright='OSM contributors / ODbL 1.0; WUHAN FLOW illustrative cladding'),scene=0,scenes=[dict(nodes=list(range(len(nodes))))],nodes=nodes,meshes=meshes,materials=[{'doubleSided':True,'pbrMetallicRoughness':{'baseColorTexture':{'index':0},'metallicFactor':0,'roughnessFactor':.90}}],textures=[dict(source=0,sampler=0)],images=[dict(bufferView=img,mimeType='image/png')],samplers=[dict(magFilter=9728,minFilter=9728)],bufferViews=views,accessors=access)
    glb=binary_gltf(model,bytes(blob));(ASSETS/'factories.glb').write_bytes(glb)
    (ASSETS/'factories.glb.gz').write_bytes(gzip.compress(glb,mtime=0))
    (DOC/'parts.json').write_text(json.dumps(dict(rule=VERSION,anchor=ANCHOR,buildings=ledger),indent=2),encoding='utf8')
    background()
    print(len(glb),'bytes;',sum(o['triangles'] for o in ledger),'triangles')
if __name__=='__main__':generate()
