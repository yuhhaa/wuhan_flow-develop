"""Offline inventory only. From repo root pass the dated Hubei PBF."""
import csv
import hashlib
import importlib.util
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import osmium
import shapely
from matplotlib.collections import PolyCollection
from matplotlib.colors import LogNorm
from matplotlib.patches import Patch

root = Path(__file__).resolve().parents[3]
docs = root / "docs/3d-city-sandbox"
out = docs / "lod1-memory"
out.mkdir(exist_ok=True)
spec = importlib.util.spec_from_file_location("coverage", docs / "citywide-lod1/audit.py")
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
source = Path(sys.argv[1])
inventory = audit.read(docs / "citywide-lod1/statistics.json")
digest = hashlib.sha256(source.read_bytes()).hexdigest()
assert digest == inventory["source_sha256"]

def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))

def write(name, header, rows):
    with (out / name).open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)

names = audit.NAMES
relations = {v: k for k, v in inventory["district_relations"].items()}
boundaries = {relations[a.orig_id()]: audit.geom(a) for a in audit.areas("boundary")
              if not a.from_way() and a.orig_id() in relations}
districts = shapely.STRtree([boundaries[n] for n in names])
members = {r.id: [f"way/{m.ref}" for m in r.members if m.type == "w" and m.role in ("outer", "")]
           for r in osmium.FileProcessor(source, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building"))}
release = docs / "lod1-release"
first = {r["uid"] for r in csv_rows(release / "buildings.csv")} | {"way/128400530", "way/81641900"}
records = {}
rejected = []
for a in audit.areas("building"):
    if a.tags.get("building") in ("no", "0") or a.tags.get("building:part") not in (None, "no"):
        continue
    g = audit.valid_geom(a, rejected)
    if g is None:
        continue
    p = g.representative_point()
    match = districts.query(p, predicate="intersects")
    if not len(match):
        continue
    assert len(match) == 1
    uid = ("way/" if a.from_way() else "relation/") + str(a.orig_id())
    records[uid] = (names[match[0]], g, p, dict(a.tags), a.version)
for rid, ways in members.items():
    if f"relation/{rid}" in records:
        for way in ways:
            records.pop(way, None)
assert first <= records.keys() and len(first) == 24953
overlap_ids = set()
for row in csv_rows(release / "overlaps.csv"):
    overlap_ids.update([row["first"], row["second"]])
assert overlap_ids <= records.keys()
duplicate = audit.read(release / "processing.json")["duplicates"]
levels = audit.read(release / "manifest.json")["levels"]
cells = defaultdict(Counter)
counts = defaultdict(Counter)
tile_sets = defaultdict(set)
fragments = Counter()
vertices = Counter()
heights = []
group_points = {}
for name, t in inventory["new_town_samples"].items():
    group_points[t["node"]] = name
centers = {group_points[n.id]: audit.metric(n.location.lon,n.location.lat)
           for n in osmium.FileProcessor(source,osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(group_points)))}
samples = {name: Counter() for name in centers}

def xy(x, y, z):
    scale = 2**z
    return (x + 180)/360*scale, (1-math.asinh(math.tan(math.radians(y)))/math.pi)/2*scale

for uid, (n, g, p, tags, ver) in records.items():
    group = "first" if uid in first else "additional"
    c = counts[n]
    c[group] += 1
    x, y = audit.metric(p.x, p.y)
    cells[n, int(x//1000), int(y//1000)][group] += 1
    for name, (cx, cy) in centers.items():
        if (x-cx)**2 + (y-cy)**2 <= 2000**2:
            samples[name][group] += 1
    if uid in duplicate or uid in ("way/128400530", "way/81641900"):
        c["alias"] += uid in duplicate
        continue
    if group == "additional":
        raw = tags.get("height", "").strip()
        match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|')?", raw, re.I)
        h = float(match[1]) * (0.3048 if (match[2] or "").lower() in ("ft","feet","'") else 1) if match else 0
        try:
            floors = float(tags.get("building:levels", 0))
        except ValueError:
            floors = 0
        c["height" if 0<h<=500 else "levels" if 0<floors<=60 else "illustrative"] += 1
        issues = [k for k, flag in [("invalid-height",raw and not 0<h<=500),
                  ("invalid-levels",tags.get("building:levels") and not 0<floors<=60),
                  ("high-rise",150<=h<=500)] if flag]
        if issues:
            heights.append([n,uid,ver,raw,tags.get("building:levels"),"|".join(issues)])
        c["height-review"] += bool(issues)
        c["overlap-review"] += uid in overlap_ids
    west,south,east,north = g.bounds
    vertices[group] += int(shapely.get_num_coordinates(g))
    for z in range(9,16):
        left,top = xy(west,north,z)
        right,bottom = xy(east,south,z)
        for tx in range(math.floor(left-64/8192),math.floor(right+64/8192)+1):
            for ty in range(math.floor(top-64/8192),math.floor(bottom+64/8192)+1):
                tile_sets[group,z].add((tx,ty))
                fragments[group,z] += 1

write("districts.csv", ["行政区","边界relation","快照主体","首批","首批快照收录率%","可新增源ID","同形别名","新增规范ID","登记高度","楼层估算","仅示意","新增重叠复核ID","高度复核ID"],
      ([n,inventory["district_relations"][n],c["first"]+c["additional"],c["first"],round(100*c["first"]/(c["first"]+c["additional"]),2),
        c["additional"],c["alias"],c["additional"]-c["alias"],c["height"],c["levels"],c["illustrative"],c["overlap-review"],c["height-review"]]
       for n in names for c in [counts[n]]))
write("planning-grid.csv", ["区","UTM50N_E_km","UTM50N_N_km","首批","新增源ID","快照对象密度每平方公里"],
      ([*key,v["first"],v["additional"],v.total()] for key,v in sorted(cells.items())))
write("new-height-review.csv",["区","uid","版本","height","levels","原因"],heights)
write("towns.csv", ["街道或组团","2km快照主体","首批","新增源ID"],([n,c.total(),c["first"],c["additional"]] for n,c in samples.items()))
scale = []
for z in range(9,16):
    a, b = tile_sets["first",z],tile_sets["additional",z]
    size = levels[str(z)]["bytes"]
    scale.append([z,len(a),len(b),len(a & b),len(a | b),levels[str(z)]["tiles"]-levels[str(z)]["empty"],
                  round(size*fragments["additional",z]/fragments["first",z]),round(size*vertices["additional"]/vertices["first"])])
write("capacity.csv",["z","首批bbox非空候选","新增bbox非空候选","共用XYZ","并集候选","首批实测非空","按片段估新增字节","按坐标数估新增字节"],scale)
waves = defaultdict(Counter)
items = []
for uid, (n, g, p, tags, ver) in sorted(records.items()):
    if uid in first:
        continue
    x, y = audit.metric(p.x, p.y)
    e, north = int(x // 1000), int(y // 1000)
    density = cells[n,e,north].total()
    if uid in duplicate:
        wave = "alias"
    elif n in names[:6] or (n in ("洪山区","汉南区") and density >= 50):
        wave = "2A"
    elif density >= 5:
        wave = "2B"
    else:
        wave = "2C"
    waves[n][wave] += 1
    items.append([wave,n,e,north,uid,ver,tags.get("building"),int(uid in overlap_ids),duplicate.get(uid,"")])
write("batch2-ids.csv",["波次","区","UTM50N_E_km","UTM50N_N_km","uid","version","OSM建筑类型","关联重叠台账","同形主ID"],items)
write("waves.csv",["区","2A","2B","2C","同形别名"],([n,*[waves[n][w] for w in ("2A","2B","2C","alias")]] for n in names))
assert sum(c["height"]+c["levels"]+c["illustrative"]+c["alias"] for c in counts.values()) == len(records)-len(first)

# Ground the gap assessment in independently tagged land use, including
# polygons whose cells have no building record at all.
points = shapely.STRtree([r[2] for r in records.values()])
context = defaultdict(Counter)
context_rows = []
urban = {"residential","commercial","retail","industrial"}
for a in audit.areas("landuse","natural","waterway"):
    land, natural = a.tags.get("landuse"), a.tags.get("natural")
    physical = land if land in urban | {"farmland","forest"} else natural if natural in {"wood","water"} else None
    if not physical:
        continue
    g = audit.valid_geom(a,rejected)
    if g is None:
        continue
    p = g.representative_point()
    match = districts.query(p,predicate="intersects")
    if len(match) != 1:
        continue
    n = names[match[0]]
    count = len(points.query(g,predicate="covers"))
    if physical in urban:
        context[n]["urban"] += 1
        if count:
            continue
        label = "住商工用地内未命中建筑代表点"
        context[n]["missing"] += 1
    else:
        label = "水面林地或耕地支持低记录密度"
    area = audit.project(g).area / 1e6
    if physical not in urban:
        if area < .25 or count / area > 4:
            continue
        context[n]["rural"] += 1
    x,y = audit.metric(p.x,p.y)
    uid = ("way/" if a.from_way() else "relation/")+str(a.orig_id())
    context_rows.append([n,uid,a.version,physical,label,int(x//1000),int(y//1000),round(area,4),count])
write("landuse-context.csv",["区","用地UID","版本","地类","解释","UTM50N_E_km","UTM50N_N_km","面积km2","建筑源代表点"],
      sorted(context_rows,key=lambda row:(row[0],row[4],-row[7],row[1])))
write("landuse-districts.csv",["区","住商工用地面","其中未命中建筑代表点","符合低密度筛选的水面林地或耕地面"],
      ([n,context[n]["urban"],context[n]["missing"],context[n]["rural"]] for n in names))

# Map true kilometre squares in UTM, pooling cross-district cells only for
# display. The ID ledger retains exact district membership and wave.
grid = defaultdict(Counter)
for (_,e,n), values in cells.items():
    grid[e,n].update(values)
for wave,_,e,n,*_ in items:
    if wave != "alias":
        grid[e,n][wave] += 1
plt = audit.plt
plt.rcParams.update({"font.sans-serif":["Microsoft YaHei","SimHei","DejaVu Sans"],"axes.unicode_minus":False})
fig,axes = plt.subplots(1,2,figsize=(11.5,6.5))
for ax in axes:
    for g in boundaries.values():
        for poly in audit.project(g).geoms:
            xs,ys = poly.exterior.xy
            ax.fill([v/1000 for v in xs],[v/1000 for v in ys],color="#f7f7f3",ec="#a1a8a5",lw=.45)
    ax.set_aspect("equal")
    ax.axis("off")
squares = [[(x,y),(x+1,y),(x+1,y+1),(x,y+1)] for x,y in grid]
density = PolyCollection(squares,cmap="viridis",norm=LogNorm(),edgecolors="none")
density.set_array(audit.np.array([v["first"]+v["additional"] for v in grid.values()]))
axes[0].add_collection(density)
colors = {"首批已有":"#909997","2A":"#c85b3d","2B":"#167b83","2C":"#ba9c58"}
def color(v):
    choices = {key:v[key] for key in ("2A","2B","2C")}
    return colors[max(choices,key=choices.get)] if any(choices.values()) else colors["首批已有"]
axes[1].add_collection(PolyCollection(squares,facecolors=[color(v) for v in grid.values()],edgecolors="none"))
for name in ("纸坊街道","盘龙城经济开发区","吴家山街道","阳逻街道"):
    x,y = [v/1000 for v in centers[name]]
    axes[1].plot(x,y,"o",ms=3,color="#13242b")
    axes[1].annotate(name.replace("街道","").replace("经济开发区",""),(x,y),xytext=(3,4),textcoords="offset points",fontsize=8)
axes[0].set_title("快照建筑记录密度",loc="left")
axes[1].set_title("首批与第二批制作波次",loc="left")
fig.colorbar(density,ax=axes[0],orientation="horizontal",fraction=.038,pad=.015,label="每个 1 km 格内的主体数（对数刻度）")
axes[1].legend(handles=[Patch(color=c,label=k) for k,c in colors.items()],loc="lower center",ncol=4,fontsize=8,frameon=False)
fig.suptitle("武汉建筑轮廓覆盖与制作顺序",x=.07,ha="left",fontsize=17)
fig.text(.07,.025,"© OpenStreetMap contributors · 湖北 2026-12-01 · ODbL 1.0   |   右图按格内新增规范 ID 最多的波次着色。空白格未计得主体代表点。",fontsize=8)
fig.subplots_adjust(left=.045,right=.98,top=.89,bottom=.13,wspace=.10)
fig.savefig(out/"batch2-grid.png",dpi=150,bbox_inches="tight")
plt.close(fig)
print("source",digest,"snapshot",len(records),"first",len(first),"remaining",len(records)-len(first),"duplicate aliases",duplicate)
