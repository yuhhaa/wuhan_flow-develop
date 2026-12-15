"""One EPSG:32650 5 km lattice, clipped independently to all 13 district polygons."""
import csv,json,gzip,math
from collections import Counter
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import shape,box
from pyproj import Transformer
from PIL import Image
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PatchCollection
from matplotlib.patches import Polygon
from matplotlib.colors import Normalize
from matplotlib.cm import ScalarMappable
R=Path(__file__).resolve().parents[3];D=R/'docs/3d-city-sandbox/landform-pilot';S=R/'tmp/terrain-water-audit'
def read(p):return json.loads(p.read_bytes())
def save(name,rows):
 with (D/name).open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
forward=Transformer.from_crs(4326,32650,always_xy=True).transform
def metric(g):return sh.transform(g,forward,interleaved=False)
def load():
 fs=sum([read(R/'tmp'/k/'features.json') for k in ['lod1-first','lod1-2a-input']],[])
 nature=json.load(gzip.open(S/'osm.geojson.gz'))['features']
 attrs={r['uid']:r for fn in ['lod1-release/buildings.csv','lod1-2a/2a-objects.csv'] for r in csv.DictReader((D.parent/fn).open(encoding='utf-8-sig'))}
 return fs,nature,attrs
if __name__=='__main__':
 fs,nature,attrs=load()
 ds={k:metric(shape(g)) for k,g in read(S/'districts.json').items()};assert len(ds)==13
 # Count footprint hits and dissolved surface area separately; overlapping lake/park tags cannot inflate area.
 themes={'building':[metric(shape(f['geometry'])) for f in fs]}
 for key,classes in [('water',['water']),('veg',['wood','green']),('park',['park']),('channel',['channel'])]:
  themes[key]=[metric(shape(f['geometry'])) for f in nature if f['properties']['class'] in classes and
   not (key=='water' and (f['properties'].get('intermittent')=='yes' or f['properties'].get('landuse')=='basin' or f['properties'].get('seasonal','no')!='no'))]
 trees={k:sh.STRtree(v) for k,v in themes.items()}
 # Read original PixelIsPoint posts and actual no-data tags rather than treating a bounding rectangle as valid.
 xs=[];ys=[];hs=[]
 for meta in read(D.parent/'terrain-water-audit/dem-files.json'):
  sy,sx=meta['cell'];im=Image.open(S/'dem'/meta['url'].split('/')[-1]);a=np.asarray(im);no=float(im.tag_v2.get(42113,-32767))
  yy,xx=np.indices(a.shape);gx,gy=forward(sx+xx.ravel()/1200,sy+1-yy.ravel()/1200)
  xs.append(gx);ys.append(gy);hs.append(np.where(a.ravel()==no,np.nan,a.ravel()))
 X,Y,H=map(np.concatenate,[xs,ys,hs])
 dc=[];grid=[];polys=[]
 previous={x['行政区']:x for x in csv.DictReader((D.parent/'lod1-memory/districts.csv').open(encoding='utf-8-sig'))}
 for name,g in ds.items():
  w,s,e,n=g.bounds;mask=(X>=w)&(X<=e)&(Y>=s)&(Y<=n);x,y,h=X[mask],Y[mask],H[mask];inside=sh.contains_xy(g,x,y);x,y,h=x[inside],y[inside],h[inside]
  cellIDs=(x//5000).astype(int)*1000+(y//5000).astype(int)
  local=[]
  for i in range(math.floor(w/5000),math.ceil(e/5000)):
   for j in range(math.floor(s/5000),math.ceil(n/5000)):
    part=g.intersection(box(5000*i,5000*j,5000*(i+1),5000*(j+1)))
    if part.area<=0:continue
    row=dict(district=name,e_km=i*5,n_km=j*5,km2=round(part.area/1e6,5));polys.append(part)
    for key in themes:
     idx=trees[key].query(part,predicate='intersects')
     if len(idx):
      clipped=sh.intersection(trees[key].geometries.take(idx),part)
      size=sh.length(clipped) if key=='channel' else sh.area(clipped)
      row[key+'_objects']=int(np.sum(size>.000001))
      if key!='channel':row[key+'_km2']=round(sh.union_all(clipped[size>0]).area/1e6,7)
     else:
      row[key+'_objects']=0
      if key!='channel':row[key+'_km2']=0
    z=h[cellIDs==i*1000+j];row.update(dsm_posts=len(z),valid_posts=int(np.isfinite(z).sum()),min_m=round(float(z.min()),2) if len(z) else '',max_m=round(float(z.max()),2) if len(z) else '')
    grid.append(row);local.append(row)
  buildings=[f for f in fs if f['n']==name];sources=Counter(attrs[f['id']]['src'] for f in buildings)
  dc.append(dict(district=name,area_km2=round(g.area/1e6,2),grid_fragments=len(local),raw_snapshot_ids=previous[name]['快照主体'],mvt_subjects=len(buildings),height=sources['height'],levels=sources['levels'],illustrative=sources['illustrative'],**{k+'_empty':sum(r[k+'_objects']==0 for r in local) for k in themes},water_km2=round(sum(r['water_km2'] for r in local),2),veg_km2=round(sum(r['veg_km2'] for r in local),2),dsm_posts=len(h),valid_posts=int(np.isfinite(h).sum())))
 save('districts.csv',dc);save('grid.csv',grid)
 plt.rcParams['font.family']='Microsoft YaHei';plt.rcParams['axes.unicode_minus']=False
 for k,title,cmap in [('building','入瓦建筑轮廓','copper'),('water','常年水面','Blues'),('veg','林地与低植被','Greens'),('dsm','有效 DSM 格点','viridis')]:
  fig,ax=plt.subplots(figsize=(8,8));items=[];vals=[]
  for part,r in zip(polys,grid):
   v=(100*r['valid_posts']/r['dsm_posts'] if r['dsm_posts'] else np.nan) if k=='dsm' else 100*r[k+'_km2']/max(r['km2'],.0000001)
   for p in sh.get_parts(part):
    if p.geom_type=='Polygon':items.append(Polygon(np.array(p.exterior.coords)/1000,closed=True));vals.append(v)
  vmax=100 if k=='dsm' else max(1,np.percentile(vals,98))
  pc=PatchCollection(items,cmap=cmap,norm=Normalize(0,vmax));pc.set_array(np.asarray(vals));ax.add_collection(pc)
  if k=='dsm':
   for label,bounds,color in [('木兰山原生地形激活窗',[114.258,31.07,114.55,31.29],'#763894'),('磨山相对地形激活窗',[114.392,30.540,114.432,30.567],'#b7412b')]:
    line=np.asarray(metric(box(*bounds)).exterior.coords)/1000
    ax.plot(*line.T,color=color,lw=1.8,label=label)
   ax.legend(loc='upper right',fontsize=7)
  for name,g in ds.items():
   for p in sh.get_parts(g):
    a=np.array(p.exterior.coords)/1000;ax.plot(*a.T,color='#586775',lw=.55)
   pt=g.representative_point();ax.text(pt.x/1000,pt.y/1000,name.replace('区',''),ha='center',fontsize=7,bbox=dict(facecolor='white',alpha=.7,edgecolor='none',pad=.7))
  ax.autoscale();ax.set_aspect('equal');ax.set_xlabel('UTM 50N 东距 / km');ax.set_ylabel('北距 / km')
  fig.colorbar(ScalarMappable(norm=pc.norm,cmap=cmap),ax=ax,shrink=.65,label='有效格点 / 区内格点 (%)' if k=='dsm' else '实录地物面积 / 格内区片面积 (%)',extend='neither' if k=='dsm' else 'max')
  ax.set_title('武汉 13 区 · '+title+'｜5 km 网格');fig.text(.06,.02,'© OpenStreetMap contributors · Copernicus WorldDEM-90 / DLR / Airbus / EU / ESA',fontsize=7)
  fig.savefig(D/(k+'-coverage.png'),dpi=140,bbox_inches='tight');plt.close(fig)
 print('districts',len(dc),'district-cell intersections',len(grid),'MVT',sum(r['mvt_subjects'] for r in dc))
 fig,ax=plt.subplots(figsize=(9,6));left=np.zeros(len(dc))
 for k,label,color in [('height','OSM 高度','#48796e'),('levels','楼层换算','#b19b69'),('illustrative','示意高度','#8596a6')]:
  values=[100*r[k]/r['mvt_subjects'] if r['mvt_subjects'] else 0 for r in dc]
  ax.barh([r['district'] for r in dc],values,left=left,label=label,color=color);left+=values
 ax.set_xlim(0,100);ax.set_xlabel('本区已入瓦建筑数占比（%）');ax.set_title('37,283 个入瓦主体的高度依据');ax.legend(loc='lower center',bbox_to_anchor=(.5,-.24),ncol=3)
 fig.savefig(D/'height-sources.png',dpi=140,bbox_inches='tight');plt.close(fig)
