"""Companion maps with original fallback layers on identical city bounds; buildings are context only."""
import csv
import json
import math
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from shapely.geometry import shape
import shapely as sh
from prepare import D,ROOT,PUB,OUT,readgeo,parts

plt.rcParams["font.sans-serif"]=["Microsoft YaHei","SimHei","DejaVu Sans"]
boundaries=[shape(g) for g in json.loads((OUT/"districts.json").read_bytes()).values()]
city=sh.union_all(boundaries)
fig,axs=plt.subplots(2,3,figsize=(14,10))
titles=["离线绿地面 · 28","沙盘公园面 · 10","蛇山、龟山走廊 · 示意林地范围","本地道路 · 线几何","首批与 2A · 建筑位置参考","OSM 山峰点 · 171"]
for ax,title in zip(axs.flat,titles):
    for g in boundaries:
        for p in parts(g,"Polygon"):ax.fill(*p.exterior.xy,fc="#f1f1ed",ec="#a1ada5",lw=.5)
    w,s,e,n=city.bounds
    ax.set(xlim=(w-.03,e+.03),ylim=(s-.03,n+.03),aspect=1/math.cos(math.radians(30.6)),xticks=[],yticks=[])
    ax.set_title(title,loc="left")
for idx,file in [(0,"green.geojson"),(1,"city-sandbox/parks.geojson")]:
    for f in readgeo(PUB/file):
        for p in parts(shape(f["geometry"]),"Polygon"):axs.flat[idx].fill(*p.exterior.xy,color="#2a7651")
env=json.loads((ROOT/"web/scripts/city-sandbox/corridor-environment.json").read_bytes())
for obj in env["elements"]:
    t=obj["tags"];c=obj["coordinates"]
    if obj["type"]=="way" and c[0]==c[-1] and (t.get("natural")=="wood" or t.get("landuse")=="forest"):
        axs.flat[2].fill(*zip(*c),color="#ba6a43")
axs.flat[3].add_collection(LineCollection([f["geometry"]["coordinates"] for f in readgeo(PUB/"citywide-roads.geojson")],colors="#354e60",linewidths=.22))
pts=[]
for fa in ["lod1-first","lod1-2a-input"]:
    for item in json.loads((ROOT/"tmp"/fa/"features.json").read_bytes()):
        p=shape(item["geometry"]).representative_point();pts.append((p.x,p.y))
axs.flat[4].scatter(*zip(*pts),s=.28,color="#665177",linewidths=0)
with (D/"peaks.csv").open(encoding="utf-8-sig") as stream:
    peaks=list(csv.DictReader(stream));axs.flat[5].scatter([float(p["lon"]) for p in peaks],[float(p["lat"]) for p in peaks],s=5,color="#946b46")
fig.suptitle("武汉现有图层与空间参照",fontsize=18)
fig.text(.05,.018,"建筑以面内代表点显示；山峰点仅作定位。示意林地面不能提供真实高程。© OpenStreetMap contributors · ODbL 1.0",fontsize=10)
fig.tight_layout(rect=(0,.035,1,.97));fig.savefig(D/"maps/context.png",dpi=140)
