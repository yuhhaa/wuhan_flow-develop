"""Municipal DSM sample census, district maps and bounded scene fixtures for real browser checks."""
import csv
import gzip
import json
import math
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection, PatchCollection
from matplotlib.path import Path as MPath
from matplotlib.patches import PathPatch
from matplotlib.colors import LinearSegmentedColormap
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
import shapely as sh
from shapely.geometry import shape, mapping, box, Point
from prepare import D, OUT, PUB, parts, dump, writecsv, readgeo, project

SITES=[
 ("jiangan","汉口江岸 · 两江交汇",114.300,30.580,13.3),("jianghan","江汉 · 汉口中心",114.270,30.615,13.1),
 ("qiaokou","硚口 · 汉江北岸",114.205,30.590,13.2),("hanyang","汉阳 · 龟山桥头",114.278,30.557,14.2),
 ("wuchang","武昌 · 蛇山与沙湖",114.316,30.554,13.1),("eastlake","东湖 · 湖心与磨山",114.414,30.552,12.5),
 ("tangxun","汤逊湖 · 北岸",114.377,30.411,12.7),("guanggu","洪山 · 光谷与南湖",114.391,30.488,13.0),
 ("qingshan","青山 · 江岸",114.410,30.635,13.0),("dunkou","沌口 · 经开区",114.166,30.478,13.0),
 ("hannan","汉南 · 纱帽",114.081,30.312,12.8),("huangpi","黄陂 · 木兰山",114.3918751,31.0978099,13.1),
 ("xinzhou","新洲 · 阳逻江岸",114.567,30.651,12.8),("jiangxia","江夏 · 纸坊",114.319,30.355,12.8),
 ("caidian","蔡甸 · 汉江",114.030,30.578,12.8),("dongxihu","东西湖 · 金银湖",114.197,30.666,12.8)]

def main():
    boundary={n:shape(g) for n,g in json.loads((OUT/"districts.json").read_bytes()).items()}
    city=sh.union_all(list(boundary.values()))
    # PixelIsPoint: grid node (0,0) is the geographic tiepoint, not a half-pixel corner.
    data=np.full((3600,3600),np.nan,dtype="float32")
    for r in json.loads((D/"dem-files.json").read_bytes()):
        y,x=r["cell"]
        with Image.open(OUT/"dem"/r["url"].split("/")[-1]) as im:
            assert im.size==(1200,1200) and im.tag_v2[33922][3:5]==(x,y+1)
            assert np.allclose(im.tag_v2[33550][:2],1/1200) and (1025,0,1,2) in list(zip(*[iter(im.tag_v2[34735][4:])]*4))
            a=np.array(im)
            if 42113 in im.tag_v2: a[a==float(im.tag_v2[42113])]=np.nan
            a[a==-32767]=np.nan
            data[(31-y)*1200:(32-y)*1200,(x-113)*1200:(x-112)*1200]=a
    lon=113+np.arange(3600)/1200; lat=32-np.arange(3600)/1200
    counts=[]
    for n,g in {**boundary,"全市":city}.items():
        w,s,e,h=g.bounds
        xi=np.where((lon>=w)&(lon<=e))[0]; yi=np.where((lat>=s)&(lat<=h))[0]
        mask=sh.contains_xy(g,lon[xi][None,:],lat[yi][:,None]); vals=data[np.ix_(yi,xi)][mask]
        valid=vals[np.isfinite(vals)]
        counts.append([n,len(vals),len(valid),round(100*len(valid)/len(vals),5),round(float(valid.min()),2),round(float(valid.max()),2)])
    writecsv("dem-districts.csv",[["区","区内格点","有效格点","有效率_pct","最低_m","最高_m"],*counts])
    def sample(xs,ys):
        xx,yy=np.broadcast_arrays(xs,ys)
        return map_coordinates(data,np.array([(32-yy)*1200,(xx-113)*1200]),order=1,mode="constant",cval=np.nan,prefilter=False)
    fs=json.load(gzip.open(OUT/"osm.geojson.gz"))["features"]
    gs=[shape(f["geometry"]) for f in fs]
    tree=sh.STRtree(gs)
    # Check exact lake and river points separately from names (OSM riverbanks are frequently unnamed).
    hydro=[]; water=sh.union_all([g for f,g in zip(fs,gs) if f["properties"]["class"]=="water"])
    for label,x,y in [("长江桥中心",114.2818,30.5530),("汉江河湾",114.210,30.568),("东湖",114.395,30.564),
                       ("汤逊湖",114.376,30.405),("沙湖",114.338,30.571),("南湖",114.356,30.482)]:
        pt=Point(x,y); hits=[fs[i]["properties"] for i in tree.query(pt,predicate="intersects") if fs[i]["properties"]["class"]=="water"]
        hydro.append([label,x,y,"|".join(p["uid"] for p in hits),"|".join(p.get("name","") for p in hits)])
    writecsv("water-probes.csv",[["取样点","lon","lat","覆盖水面ID","OSM原名"],*hydro])
    rivers=[]
    for name in ("长江","汉江","汉水"):
        ls=[g for f,g in zip(fs,gs) if f["properties"]["class"]=="channel" and name in (f["properties"].get("name"),f["properties"].get("name:zh"))]
        if ls:
            line=sh.union_all(ls); total=project(line).length
            inside=project(line.intersection(water)).length
            rivers.append([name,len(ls),round(total/1000,3),round(inside/1000,3),round(100*inside/total,3)])
    writecsv("river-check.csv",[["精确名称","源线数","市内去重km","落水面km","占比_pct"],*rivers])
    # Prepare test windows. Keep undissolved source data in the audit. Thin geometry only in these display copies.
    out=OUT/"views"; out.mkdir(exist_ok=True)
    manifests=[]
    for key,label,x,y,z in SITES:
        window=box(x-.14,y-.10,x+.14,y+.10); features=[]
        for i in tree.query(window,predicate="intersects"):
            p=fs[i]["properties"]; kind="LineString" if p["class"]=="channel" else "Polygon"
            cut=sh.union_all(parts(gs[i].intersection(window),kind))
            if cut.is_empty: continue
            simplified=cut.simplify(.000018,preserve_topology=True)
            features.append({"type":"Feature","geometry":mapping(simplified),"properties":p})
        dump(out/(key+".json"),{"type":"FeatureCollection","features":features})
        # Raster image quads in MapLibre interpolate in Mercator. Sample rows at equal Mercator Y.
        west,south,east,north=window.bounds
        merc=np.linspace(np.arcsinh(np.tan(np.radians(north))),np.arcsinh(np.tan(np.radians(south))),449)
        ys=np.degrees(np.arctan(np.sinh((merc[:-1]+merc[1:])/2)))[:,None]
        xs=(west+(np.arange(512)+.5)*(east-west)/512)[None,:]
        surface=sample(xs,ys)
        dy,dx=np.gradient(surface,abs(ys[0,0]-ys[1,0])*111200,(east-west)/512*111200*math.cos(math.radians(y)))
        light=np.clip((.64-dx*.50+dy*.58)/np.sqrt(1+dx*dx+dy*dy),.12,1.0)
        rgb=np.clip((np.nan_to_num(light)[:,:,None]-.64)*162+np.array([48,62,73]),0,255)
        mask=np.isfinite(surface)&sh.contains_xy(city,xs,ys)
        Image.fromarray(np.dstack((rgb,mask*255)).astype("uint8")).save(out/(key+".png"))
        manifests.append(dict(key=key,label=label,center=[x,y],z=z,features=len(features),bounds=list(window.bounds),
                              district=[n for n,g in boundary.items() if g.covers(Point(x,y))]))
    assert {n for site in manifests for n in site["district"]} == set(boundary)
    dump(out/"index.json",manifests)
    # Finite LOD trial over the northern mountain window. All exported tiles require valid source support.
    tilefiles=[]; tilebounds=[114.23,31.07,114.55,31.29]
    for z in range(9,13):
        n=2**z
        def tile(x,y):
            return math.floor((x+180)/360*n),math.floor((1-np.arcsinh(np.tan(np.radians(y)))/math.pi)/2*n)
        x0,y0=tile(tilebounds[0],tilebounds[3]); x1,y1=tile(tilebounds[2],tilebounds[1])
        for x in range(x0,x1+1):
            for y in range(y0,y1+1):
                xs=((x+(np.arange(256)+.5)/256)/n*360-180)[None,:]
                ys=np.degrees(np.arctan(np.sinh(math.pi*(1-2*(y+(np.arange(256)+.5)/256)/n))))[:,None]
                h=sample(xs,ys)
                if not np.isfinite(h).all(): continue
                enc=np.rint((h+32768)*256).astype("uint32")
                rgb=np.stack([enc>>16,enc>>8&255,enc&255],axis=-1).astype("uint8")
                path=OUT/"tiles"/str(z)/str(x)/f"{y}.png"; path.parent.mkdir(parents=True,exist_ok=True)
                Image.fromarray(rgb).save(path)
                reread=np.asarray(Image.open(path),dtype="float32")
                decode=reread[:,:,0]*256+reread[:,:,1]+reread[:,:,2]/256-32768
                tilefiles.append([z,x,y,path.stat().st_size,round(float(np.max(np.abs(decode-h))),5)])
    writecsv("tile-check.csv",[["z","x","y","bytes","max_decode_error_m"],*tilefiles])
    make_maps(city,boundary,fs,gs,sample)

def make_maps(city,boundary,fs,gs,sample):
    plt.rcParams.update({"font.sans-serif":["Microsoft YaHei","SimHei","DejaVu Sans"],"axes.unicode_minus":False})
    plots=D/"maps"; plots.mkdir(exist_ok=True)
    fig,axes=plt.subplots(2,4,figsize=(17,10))
    w,s,e,n=city.bounds
    def paint(ax,geom,color):
        poly=[]; lines=[]
        for g in geom:
            for p in parts(g,"Polygon"):
                p=sh.orient_polygons(p)
                rings=[np.asarray(r.coords) for r in [p.exterior,*p.interiors]]
                poly.append(PathPatch(MPath.make_compound_path(*[MPath(a,closed=True) for a in rings])))
            lines.extend(np.asarray(l.coords) for l in parts(g,"LineString"))
        if poly: ax.add_collection(PatchCollection(poly,facecolor=color,edgecolor="none",zorder=2))
        if lines: ax.add_collection(LineCollection(lines,colors=color,linewidths=.35,zorder=2))
    local=lambda file:[shape(f["geometry"]) for f in readgeo(PUB/file)]
    hills=json.loads((D.parents[2]/"web/scripts/city-sandbox/corridor-environment.json").read_bytes())
    hillgs=[shape({"type":"Polygon","coordinates":[q["coordinates"]]}) for q in hills["elements"] if q["type"]=="way" and
          (q["tags"].get("natural")=="wood" or q["tags"].get("landuse")=="forest") and q["coordinates"][0]==q["coordinates"][-1]]
    panels=[
      ("dem","①  GLO-90 地表高程","米 / EGM2008；按有效格点绘制",[]),
      ("local-water","②  工作台离线水面","蓝色为现有 4 个水面",[(local("water.geojson"),"#177898")]),
      ("water","③  快照水面","水面并集；岛屿内环留空",[([g for f,g in zip(fs,gs) if f["properties"]["class"]=="water"],"#177898")]),
      ("channel","④  快照河道中心线","线宽仅用于制图",[([g for f,g in zip(fs,gs) if f["properties"]["class"]=="channel"],"#177898")]),
      ("legacy","⑤  现有绿地、公园与示意山体","绿：绿地   黄：公园边界范围   红：林地灰模范围",[(local("green.geojson"),"#327f5e"),(local("city-sandbox/parks.geojson"),"#b68535"),(hillgs,"#aa443d")]),
      ("wood","⑥  林地","natural=wood 或 landuse=forest",[([g for f,g in zip(fs,gs) if f["properties"]["class"]=="wood"],"#357659")]),
      ("green","⑦  低植被","草地、草甸、灌丛等有记录的面",[([g for f,g in zip(fs,gs) if f["properties"]["class"]=="green"],"#579047")]),
      ("park","⑧  公园与花园","管理边界；内部可能是水、道路或建筑",[([g for f,g in zip(fs,gs) if f["properties"]["class"]=="park"],"#ab7528")])]
    for ax,(key,title,sub,layers) in zip(axes.flat,panels):
        ax.set_facecolor("white"); ax.set(xlim=(w-.04,e+.04),ylim=(s-.06,n+.05),aspect=1/math.cos(math.radians(30.6)))
        paint(ax,[city],"#edf0ed")
        if key=="dem":
            xx=np.linspace(w,e,750); yy=np.linspace(n,s,850); masked=sample(xx[None,:],yy[:,None])
            inside=sh.contains_xy(city,xx[None,:],yy[:,None]); masked[~inside]=np.nan
            topo=LinearSegmentedColormap.from_list("elevation",["#e4e4d1","#b7b395","#867965","#664b3e","#332724"])
            im=ax.imshow(masked,extent=(w,e,s,n),aspect=1/math.cos(math.radians(30.6)),zorder=3,cmap=topo,vmin=0,vmax=760)
            cb=fig.colorbar(im,ax=ax,shrink=.52,pad=.015); cb.ax.tick_params(labelsize=7)
        for polys,color in layers: paint(ax,polys,color)
        for g in boundary.values():
            for poly in parts(g,"Polygon"): ax.plot(*poly.exterior.xy,color="#667872",lw=.35,zorder=4)
        ax.set_title(title+"\n"+sub,fontsize=10,loc="left"); ax.set_xticks([]); ax.set_yticks([])
    fig.suptitle("武汉 13 区环境数据覆盖  |  源几何、区界与高程格点",fontsize=20)
    fig.text(.04,.018,"统一为 WGS84 经纬度显示。灰色为审查市界；未着专题色表示该类数据未命中。DSM 为地表高程。© OpenStreetMap contributors · Copernicus DEM",fontsize=10)
    fig.subplots_adjust(bottom=.06,top=.89,left=.025,right=.99,hspace=.25,wspace=.07)
    fig.savefig(D/"coverage-map.png",dpi=160)
    fig.canvas.draw()
    for ax,panel in zip(axes.flat,panels):
        extent=ax.get_tightbbox(fig.canvas.get_renderer()).transformed(fig.dpi_scale_trans.inverted()).expanded(1.05,1.05)
        fig.savefig(plots/(panel[0]+".png"),dpi=170,bbox_inches=extent)
    plt.close(fig)
if __name__=="__main__":main()
