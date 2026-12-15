"""Read frozen inputs and write the two classification tables beside this file."""
import csv
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

import osmium
import shapely as sh
from pyproj import Transformer
from shapely.geometry import box, shape

out = Path(__file__).resolve().parent
root = out.parents[2]
base = out.parent

def read(path):
    return json.loads(path.read_bytes())

def rows(path):
    with path.open(encoding="utf-8-sig") as file:
        return list(csv.DictReader(file))

def write(name, headers, records):
    with (out / name).open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(headers)
        writer.writerows(records)

def num(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0

features = read(root / "tmp/lod1-first/features.json") + read(root / "tmp/lod1-2a-input/features.json")
attrs = {a["uid"]: a for folder in ["lod1-release/buildings.csv","lod1-2a/2a-objects.csv"] for a in rows(base / folder)}
assert len(features) == len(attrs) == len({f["id"] for f in features}) == 37283
pbf = root / "tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf"
assert hashlib.sha256(pbf.read_bytes()).hexdigest() == read(base / "lod1-2a/city-2a.json")["source"]
tags = {}
for obj in osmium.FileProcessor(pbf, osmium.osm.WAY | osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building")):
    uid = ("way/" if obj.is_way() else "relation/") + str(obj.id)
    if uid in attrs:
        assert obj.version == int(attrs[uid]["ver"])
        tags[uid] = dict(obj.tags)
assert tags.keys() == attrs.keys()

sites = {s["key"]: box(*s["bounds"]) for s in read(root / "web/src/map/nature/landformSites.json")}
forward = Transformer.from_crs(4326,32650,always_xy=True).transform
rules = {
    "待核空间关系": ("review 非空；先于所有形态规则", "待核"),
    "仓库": ("building=warehouse", "标签确认用途；屋型待核"),
    "工业大屋面候选": ("工业标签且面积≥800㎡、矩形填充率≥0.70", "用途有标签；跨度与结构待核"),
    "其他工业主体": ("工业标签；未命中大屋面规则", "用途有标签；形体待核"),
    "紧凑高层候选": ("明确住宅/办公/商业，登记高≥36m或1–60有效层数≥12；长宽比≤1.8、填充率≥0.65", "用途有标签；塔式形态推断"),
    "板式住宅候选": ("住宅标签、长宽比≥2.3、填充率≥0.65、面积≥200㎡、有效层数≥4或登记高≥12m", "用途有标签；板式形态推断"),
    "低层候选": ("明确住宅，且1–3层或登记高≤11m；高低证据矛盾则暂缓", "用途有标签；低层推断"),
    "其他住宅": ("明确住宅且未命中以上形态", "用途有标签；形体未分"),
    "商业或办公主体": ("building=office/commercial/retail；未命中紧凑高层", "建筑标签；裙房关系待核"),
    "公共建筑主体": ("建筑本体标签为学校、医院、场馆、宗教或公共设施", "用途有标签；布局待核"),
    "专用构筑物或过渡状态": ("屋盖、储罐、温室、车棚、在建等排除普通楼体模板", "本体标签；另行建模"),
    "证据不足或其他": ("仅有POI、用途不明、未收录的小类等；保留外壳", "形态待核"),
    "商业裙房（独立确认）": ("需有塔座部件、各自上下标高及商业用途依据；本次未逐部件核准", "未确认；不从大底面自动产生"),
}
homes = set("residential apartments appartment house dormitory detached bungalow semidetached_house terrace".split())
public = set("school university college kindergarten hospital public civic stadium sports_hall train_station church chapel mosque temple cathedral library".split())
special = set("roof storage_tank greenhouse carport parking construction ruins grandstand".split())
def classify(a,t,area,ratio,fill):
    b = t["building"]
    if a["review"]: return "待核空间关系"
    if b in special: return "专用构筑物或过渡状态"
    if b == "warehouse": return "仓库"
    if b in {"industrial","factory","manufacture"}:
        return "工业大屋面候选" if area>=800 and fill>=.70 else "其他工业主体"
    levels = num(t.get("building:levels"))
    if not 0 < levels <= 60: levels = 0
    h = float(a["h"]) if a["src"] == "height" else 0
    if b in homes | {"office","commercial","retail"} and (levels >= 12 or h >= 36) and ratio<=1.8 and fill>=.65:
        return "紧凑高层候选"
    if b in homes:
        if ratio>=2.3 and fill>=.65 and area>=200 and (levels>=4 or h>=12): return "板式住宅候选"
        if (levels or h) and levels<=3 and h<=11: return "低层候选"
        return "其他住宅"
    if b in {"office","commercial","retail"}: return "商业或办公主体"
    if b in public: return "公共建筑主体"
    return "证据不足或其他"

detail = []
counts = {k:Counter() for k in rules}
for f in features:
    uid=f["id"]; a=attrs[uid]; t=tags[uid]
    g=shape(f["geometry"]); m=sh.transform(g,forward,interleaved=False)
    poly=max(sh.get_parts(m),key=lambda p:p.area)
    rec=poly.minimum_rotated_rectangle
    pts=list(rec.exterior.coords)
    sides=[math.dist(p,q) for p,q in zip(pts,pts[1:])]
    ratio=max(sides)/min(sides); fill=poly.area/rec.area
    family=classify(a,t,poly.area,ratio,fill)
    loc=[k for k,bounds in sites.items() if g.intersects(bounds)]
    rings=sum(len(p.interiors) for p in sh.get_parts(m))
    detail.append([uid,a["ver"],a["district"],"|".join(loc),t["building"],a["kind"],a["h"],a["src"],a["basis"],t.get("building:levels",""),t.get("roof:shape",""),round(m.area,2),round(poly.area,2),round(ratio,3),round(fill,4),rings,a["review"],family])
    c=counts[family];c.update(["all",a["src"],*loc])
write("building-ids.csv",["uid","version","district","window","OSM_building","render_kind","height_m","height_source","basis","raw_levels","raw_roof","area_m2","largest_part_m2","aspect","rectangularity","holes","review","candidate_class"],detail)
write("building-classification.csv",["互斥形态类别","判据（按正文优先级）","形态证据等级","已入瓦主体","OSM高度","层数换算","示意高度","汉口窗","磨山窗","沌口汉南窗"],[[k,*v,*[counts[k][a] for a in ("all","height","levels","illustrative","hankou","moshan","outer")]] for k,v in rules.items()])
assert sum(c["all"] for c in counts.values()) == 37283
print("Source tags", {k:sum(k in t for t in tags.values()) for k in ["roof:shape","roof:height","roof:material","building:material","building:levels","height","building:use","building:colour","start_date","building:part"]})
