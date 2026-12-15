"""Plot the four published windows in WGS84, retaining exterior and interior rings."""
import csv
import json
import math
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.font_manager import FontProperties
from shapely.geometry import box, shape

repo = Path(__file__).resolve().parents[3]
release = repo / "docs/3d-city-sandbox/lod1-release"
def load(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))

with (release/"buildings.csv").open(encoding="utf-8-sig") as file:
    lookup = {r["uid"]: r for r in csv.DictReader(file)}
windows = load(release/"manifest.json")["windows"]
objects = [(shape(f["geometry"]),lookup[f["id"]]) for f in load(repo/"tmp/lod1-first/features.json")]
font = FontProperties(family="Microsoft YaHei")
fig,axes = plt.subplots(2,2,figsize=(11.6,7.6))
fig.patch.set_facecolor("#f6f8f7")
for ax,(name,bounds) in zip(axes.flat,windows.items()):
    extent = box(*bounds)
    outlines,colors = [],[]
    n = 0
    for geom,p in objects:
        if not extent.intersects(geom):
            continue
        n+=1
        for part in geom.geoms:
            for ring in [part.exterior,*part.interiors]:
                outlines.append(ring.coords[:])
                colors.append("#ab622c" if p["review"] else "#196859")
    ax.add_collection(LineCollection(outlines,colors=colors,linewidths=.42))
    ax.set(xlim=(bounds[0],bounds[2]),ylim=(bounds[1],bounds[3]))
    ax.set_aspect(1/math.cos(math.radians((bounds[1]+bounds[3])/2)))
    ax.set_title(f"{name}   {n:,} 个入瓦片对象",loc="left",fontproperties=font,fontsize=13)
    ax.set_facecolor("#ffffff")
    ax.tick_params(labelsize=7,colors="#57706b")
    for spine in ax.spines.values():
        spine.set_color("#c7d4cf")
fig.suptitle("武汉首批 LOD1 建筑覆盖",x=.08,ha="left",fontproperties=font,fontsize=21)
fig.text(.08,.035,"青绿色为可挤出主体，棕色为待核验轮廓。各图独立比例尺，坐标单位为度。两栋独立地标另计。",fontproperties=font,fontsize=10)
fig.text(.08,.013,"© OpenStreetMap contributors · ODbL 1.0 · Geofabrik Hubei 2026-12-01 · 20261201-r2",fontsize=9)
fig.subplots_adjust(top=.89,bottom=.11,wspace=.12,hspace=.29)
fig.savefig(release/"coverage.png",dpi=150)
