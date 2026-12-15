"""Offline audit. Run from the repository root with the dated Hubei PBF as argument."""
import csv
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import osmium
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, shape

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
GEO = ROOT / "web/public/geo"
PBF = Path(sys.argv[1])
NAMES = "江岸区 江汉区 硚口区 汉阳区 武昌区 青山区 洪山区 东西湖区 汉南区 蔡甸区 江夏区 黄陂区 新洲区".split()
FACTORY = osmium.geom.WKBFactory()
metric = Transformer.from_crs(4326, 32650, always_xy=True).transform
def project(g):
    return shapely.transform(g, metric, interleaved=False)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def areas(*keys, source=None):
    return (osmium.FileProcessor(source or PBF).with_areas(osmium.filter.KeyFilter(*keys))
            .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
            .with_filter(osmium.filter.KeyFilter(*keys)))


def geom(a):
    return shapely.from_wkb(FACTORY.create_multipolygon(a))

def valid_geom(a, rejected):
    try:
        g = geom(a)
        if g.is_valid and not g.is_empty:
            return g
        reason = shapely.is_valid_reason(g) if not g.is_empty else "empty"
    except RuntimeError as e:
        reason = str(e)
    rejected.append(["way" if a.from_way() else "relation", a.orig_id(),reason])
    return None


def rings_extent(items):
    return list(shapely.total_bounds(items))


def main():
    district, relations = {}, {}
    for a in areas("boundary"):
        name = a.tags.get("name:zh", a.tags.get("name", ""))
        if a.orig_id() == 3076294 and name == "武汉经济技术开发区（汉南区）":
            name = "汉南区"
        if name not in NAMES or a.from_way() or a.tags.get("boundary") != "administrative":
            continue
        g = geom(a)
        p = g.representative_point()
        if 113.5 < p.x < 115.2 and 29.7 < p.y < 31.5:
            assert name not in district and g.is_valid, name
            district[name], relations[name] = g, a.orig_id()
    assert set(district) == set(NAMES), (set(NAMES) - district.keys(), relations)
    polys = [district[n] for n in NAMES]
    tree = shapely.STRtree(polys)
    west, south, east, north = rings_extent(polys)
    def assign(g):
        p = g.representative_point()
        hits = tree.query(p, predicate="intersects")
        if len(hits) > 1:
            raise ValueError(("ambiguous district", p))
        return (NAMES[int(hits[0])] if len(hits) else None), p

    members = {}
    for r in osmium.FileProcessor(PBF, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building")):
        members[r.id] = [m.ref for m in r.members if m.type == "w" and m.role in ("outer", "")]
    assembled = {}
    reference_geometries = {}
    suppressed = set()
    rejected = defaultdict(list)
    for a in areas("building"):
        if a.tags.get("building") in ("no","0") or a.tags.get("building:part") not in (None, "no"):
            continue
        g = valid_geom(a,rejected["province_buildings"])
        if g is None:
            continue
        x0, y0, x1, y1 = g.bounds
        if x1 < west or x0 > east or y1 < south or y0 > north:
            continue
        name, p = assign(g)
        if name:
            typ, oid = ("way" if a.from_way() else "relation"), a.orig_id()
            if typ == "relation":
                suppressed.update(("way", m) for m in members.get(oid, []))
            assembled[(typ, oid)] = (name, p.x, p.y, a.tags.get("building"), a.tags.get("height"),
                                      a.tags.get("building:levels"), len(g.geoms), sum(len(s.interiors) for s in g.geoms))
            reference_geometries[(typ,oid)] = g
    for key in suppressed:
        assembled.pop(key, None)
        reference_geometries.pop(key,None)

    features = read(GEO / "city-sandbox/blocks.geojson")["features"]
    two = read(GEO / "buildings.geojson")["features"]
    gs = [shape(f["geometry"]) for f in features]
    old = [shape(f["geometry"]) for f in two]
    rows = {n: Counter() for n in NAMES}
    present = defaultdict(set)
    source_cells, local_cells = defaultdict(set), defaultdict(set)
    def cell(x,y):
        e,n = metric(x,y)
        return (math.floor(e/1000),math.floor(n/1000))
    for (kind, oid), (n, x, y, usage, height, levels, pieces, holes) in assembled.items():
        c = rows[n]
        c["reference"] += 1
        c["parts"] += pieces
        c["holes"] += holes
        c["height_tag"] += bool(height)
        c["levels_tag"] += bool(levels)
        c["specific_building_tag"] += usage not in ("yes","true","1")
        source_cells[n].add(cell(x,y))
    local_xy = []
    for g in old:
        n, _ = assign(g)
        rows[n]["two"] += 1
    for f,g in zip(features, gs):
        n, p = assign(g)
        rows[n]["three"] += 1
        k = f["properties"]
        present[n].add((k["osm_type"],int(k["osm_id"])))
        local_xy.append((p.x,p.y))
        local_cells[n].add(cell(p.x,p.y))
    for n in NAMES:
        rows[n]["matched"] = sum(k in assembled and assembled[k][0] == n for k in present[n])
        rows[n]["local_objects"] = len(present[n])
        rows[n]["snapshot_cells_1km"] = len(source_cells[n])
        rows[n]["published_cells_1km"] = len(local_cells[n])
        rows[n]["matched_cells_1km"] = len(source_cells[n] & local_cells[n])

    # Road acquisition used rectangular OSM map extracts. These also contain
    # building primitives absent from the published road-only index.
    xmls = sorted((ROOT/"tools/geo-source").rglob("*.osm"))
    archived, member_ids, source_files = {}, {}, {}
    for path in xmls:
        objects = 0
        for r in osmium.FileProcessor(path, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building")):
            member_ids[r.id] = [m.ref for m in r.members if m.type=="w" and m.role in ("outer","")]
        for a in areas("building",source=path):
            if a.tags.get("building") in ("no","0") or a.tags.get("building:part") not in (None,"no"):
                continue
            g = valid_geom(a,rejected["archived_buildings"])
            if g is None:
                continue
            objects += 1
            ident = ("way" if a.from_way() else "relation",a.orig_id())
            if ident not in archived or archived[ident][0] < a.version:
                n,p = assign(g)
                archived[ident] = (a.version,n,p.x,p.y)
        source_files[str(path.relative_to(ROOT))] = objects
    for kind,oid in list(archived):
        if kind=="relation":
            for way in member_ids.get(oid,[]):
                archived.pop(("way",way),None)
    current_ids = set.union(*present.values())
    archive_xy = []
    for k,(_,n,x,y) in archived.items():
        if n:
            rows[n]["archive_objects"] += 1
            rows[n]["archive_not_in_published"] += k not in current_ids
            rows[n]["archive_also_in_reference"] += k in assembled
            archive_xy.append((x,y))

    xy = np.array([(r[1],r[2]) for r in assembled.values()])
    points = shapely.STRtree(shapely.points(xy))
    targets = {1192374692:"纸坊街道",8774823740:"阳逻街道",8909155002:"盘龙城经济开发区",
               13564392637:"吴家山街道",2387624241:"沌口街道",1188922910:"豹澥街道",1188922892:"左岭街道"}
    sample_counts = {}
    groups = [xy,np.array(archive_xy),np.array(local_xy)]
    coordinates = [metric(arr[:,0],arr[:,1]) for arr in groups]
    for node in osmium.FileProcessor(PBF,osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(targets))):
        name = targets[node.id]
        assert node.tags.get("name:zh",node.tags.get("name")) == name
        x,y = metric(node.location.lon,node.location.lat)
        sample_counts[name] = {"node":node.id,"radius_m":2000,**{label:int(np.count_nonzero((xs-x)**2+(ys-y)**2 <= 2000**2))
             for (xs,ys),label in zip(coordinates,["reference_objects","archive_objects","published_faces"])}}
    assert len(sample_counts)==len(targets)
    land_tags = {"residential","commercial","retail","industrial"}
    for a in areas("landuse"):
        if a.tags.get("landuse") not in land_tags:
            continue
        g = valid_geom(a,rejected["province_landuse"])
        if g is None:
            continue
        n,_ = assign(g)
        if n:
            rows[n]["osm_landuse_objects"] += 1
            if len(points.query(g, predicate="covers")) == 0:
                rows[n]["osm_landuse_without_building_point"] += 1

    geo = [project(g) for g in gs]
    indexes = shapely.STRtree(geo)
    overlaps = []
    for i, g in enumerate(geo):
        for k in indexes.query(g, predicate="intersects"):
            if i < k and g.is_valid and geo[k].is_valid:
                area = g.intersection(geo[k]).area
                if area > 1:
                    overlaps.append([str(features[i]["id"]),str(features[k]["id"]),round(area,2)])
    props = [f["properties"] for f in features]
    def tally(field):
        return dict(Counter(str(p[field]) for p in props))
    def identical_count(geoms):
        return len(geoms) - len({shapely.normalize(g).wkb for g in geoms})
    ref_keys = list(reference_geometries)
    ref_polys = list(reference_geometries.values())
    projected = np.asarray([project(g) for g in ref_polys],dtype=object)
    pairs = shapely.STRtree(projected).query(projected,predicate="intersects")
    left,right = pairs[:,pairs[0]<pairs[1]]
    areas_m2 = shapely.area(shapely.intersection(projected[left], projected[right]))
    selected = np.where(areas_m2>1)[0]
    def object_id(key):
        return "/".join(map(str,key))
    reviews = [["湖北快照","轮廓相交",object_id(ref_keys[left[i]]),object_id(ref_keys[right[i]]),round(float(areas_m2[i]),2),"m²"]
               for i in sorted(selected,key=lambda i:-areas_m2[i])]
    reviews.extend([["本地发布","轮廓相交",a,b,area,"m²"] for a,b,area in overlaps])
    reference_checks = {"duplicate_geometry":identical_count(ref_polys),"overlap_pairs_gt_1m2":len(selected),
                        "top_overlap_pairs":[[ref_keys[left[i]],ref_keys[right[i]],round(float(areas_m2[i]),2)]
                        for i in sorted(selected,key=lambda i:-areas_m2[i])[:20]]}
    existing = {
        "bounds_2d":rings_extent(old),"bounds_3d":rings_extent(gs),
        "invalid_2d":[i for i,g in enumerate(old) if not g.is_valid],
        "invalid_3d":[str(f["id"]) for f,g in zip(features,gs) if not g.is_valid],
        "duplicate_geometry_2d":identical_count(old),"duplicate_geometry_3d":identical_count(gs),
        "shared_geometry_count":len({g.normalize().wkb for g in old} & {g.normalize().wkb for g in gs}),
        "overlap_pairs_gt_1m2":sorted(overlaps,key=lambda r:-r[2]),
        "heights":tally("visual_source"),"category":tally("category"),"roofs":tally("roof"),
        "raw_height":sum(bool(p["height_raw"]) for p in props),"raw_levels":sum(bool(p["levels_raw"]) for p in props),
        "raw_roof":sum(bool(p["roof_raw"]) for p in props),"height_range_m":[min(p["visual_height"] for p in props),max(p["visual_height"] for p in props)],
        "local_holes":sum(len(g.interiors) for g in gs),
    }
    # Compare against the public, local water, green and road masks. Quantify
    # candidates in metres; a flag alone does not establish a bad footprint.
    for filename in ("water","green","city-sandbox/parks"):
        surfaces = [project(shape(f["geometry"])) for f in read(GEO/(filename+".geojson"))["features"]]
        surfaces = [g for g in surfaces if g.geom_type in ("MultiPolygon","Polygon") and g.is_valid]
        mask = shapely.union_all(surfaces)
        affected = []
        for f,g in zip(features,geo):
            amount = g.intersection(mask).area if g.is_valid else 0
            if amount > 1:
                affected.append(f["id"])
                reviews.append(["本地发布","面掩膜相交",f["id"],filename,round(amount,2),"m²"])
        existing[filename+"_mask"] = {"valid_polygons":len(surfaces),"faces_over_1m2":len(affected)}
    road_hits = Counter()
    impacted = set()
    for w in read(GEO/"citywide-network.json")["ways"]:
        line = LineString(w["coordinates"])
        if not line.envelope.intersects(shapely.box(*existing["bounds_3d"])):
            continue
        line = project(line)
        t = w["tags"]
        kind = ("passage" if t.get("tunnel")=="building_passage" else
                "grade_separated" if t.get("bridge","no")!="no" or t.get("tunnel","no")!="no" or t.get("layer","0")!="0" else "surface_candidate")
        for i in indexes.query(line,predicate="intersects"):
            length = geo[i].intersection(line).difference(geo[i].boundary).length if geo[i].is_valid else 0
            if length > 1:
                road_hits[kind] += 1
                impacted.add(str(features[i]["id"]))
                reviews.append(["本地发布",kind,features[i]["id"],w["id"],round(length,2),"m"])
    existing["road_pairs_gt_1m"] = dict(road_hits)
    existing["road_affected_faces"] = sorted(impacted)

    snapshots = {str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in [
        GEO/"buildings.geojson", GEO/"city-sandbox/blocks.geojson", GEO/"citywide-network.json",GEO/"water.geojson",GEO/"green.geojson",
        GEO/"city-sandbox/parks.geojson",*xmls]}
    data = {"source":PBF.name,"source_sha256":hashlib.sha256(PBF.read_bytes()).hexdigest(),
            "source_timestamp":osmium.io.Reader(str(PBF)).header().get("osmosis_replication_timestamp"),
            "input_sha256":snapshots,"district_relations":relations,"districts":rows,"existing":existing,
            "reference_checks":reference_checks,"new_town_samples":sample_counts,
            "archive_files_assembled_candidates":source_files,"archive_point_extent":rings_extent(shapely.points(np.array(archive_xy))),
            "rejected_emitted_areas_before_district_assignment":rejected}
    (OUT/"statistics.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    with (OUT/"review-candidates.csv").open("w",encoding="utf-8-sig",newline="") as out:
        writer=csv.writer(out)
        writer.writerow(["范围","现象","建筑对象","另一对象或掩膜","相交量","单位"])
        writer.writerows(reviews)
    with (OUT/"districts.csv").open("w",encoding="utf-8-sig",newline="") as out:
        writer = csv.writer(out)
        writer.writerow(["行政区","OSM边界关系","二维面","三维面","三维唯一对象","快照匹配对象","快照建筑对象","匹配率(%)","快照原始高度标签","快照原始楼层标签","快照有建筑1km格","发布有建筑1km格","两者均有建筑1km格","OSM住商工用地对象","未命中建筑代表点的用地对象","本地XML有效建筑对象","其中三维资产未收录"])
        for n,c in rows.items():
            writer.writerow([n,relations[n],c["two"],c["three"],c["local_objects"],c["matched"],c["reference"],
                             round(100*c["matched"]/c["reference"],3) if c["reference"] else "",c["height_tag"],c["levels_tag"],
                             c["snapshot_cells_1km"],c["published_cells_1km"],c["matched_cells_1km"],
                             c["osm_landuse_objects"],c["osm_landuse_without_building_point"],c["archive_objects"],c["archive_not_in_published"]])
    draw(polys,xy,np.array(archive_xy),np.array(local_xy),old)
    print("districts, snapshot objects, local faces, matched IDs:",len(rows),len(assembled),len(gs),sum(c["matched"] for c in rows.values()))


def draw(polys,xy,archive_xy,local_xy,old):
    plt.rcParams.update({"font.sans-serif":["Microsoft YaHei","SimHei","DejaVu Sans"],"axes.unicode_minus":False})
    fig,(a,m,b) = plt.subplots(1,3,figsize=(15.7,6.3),gridspec_kw={"width_ratios":[1,1,.82]})
    for g,n in zip(polys,NAMES):
        for part in g.geoms:
            for ax in (a,m):
                ax.fill(*part.exterior.xy,color="#f2f3ee",ec="#a2afa9",lw=.65,zorder=0)
        pt=g.representative_point()
        if n in NAMES[7:]:
            a.text(pt.x,pt.y,n[:-1],fontsize=7,color="#38423f",ha="center",zorder=4,
                   bbox=dict(facecolor="white",edgecolor="none",alpha=.68,pad=.6))
    hb = a.hexbin(*xy.T,gridsize=140,mincnt=1,bins="log",cmap="YlGnBu",linewidths=0)
    fig.colorbar(hb,ax=a,orientation="horizontal",fraction=.05,pad=.035,label="每个六边格的 OSM 建筑对象数（对数色阶）")
    box=shapely.box(local_xy[:,0].min()-.004,local_xy[:,1].min()-.004,local_xy[:,0].max()+.004,local_xy[:,1].max()+.004)
    a.plot(*box.exterior.xy,color="#bf4131",lw=1.3)
    m.scatter(*archive_xy.T,s=.6,c="#25766e",alpha=.5,linewidths=0)
    m.plot(*box.exterior.xy,color="#bf4131",lw=1.3)
    m.set_xlim(a.get_xlim());m.set_ylim(a.get_ylim())
    for i,g in enumerate(polys):
        for part in g.geoms:
            b.plot(*part.exterior.xy,color="#9daaa4",lw=.8)
    b.scatter(*local_xy.T,s=9,c="#da6c45",label="三维资产（850 面）",alpha=.8)
    op=np.array([[p.x,p.y] for p in [g.representative_point() for g in old]])
    b.scatter(*op.T,s=3,c="#135a73",label="二维资产（548 面）",alpha=.9)
    bounds=box.bounds
    b.set(xlim=(bounds[0]-.003,bounds[2]+.003),ylim=(bounds[1]-.003,bounds[3]+.003))
    b.legend(loc="upper left",frameon=True,fontsize=9)
    for ax,title in [(a,"湖北月度快照 · 武汉 13 区"),(m,"本地 OSM 原始归档 · 建筑对象"),(b,"本地发布资产 · 红框放大")]:
        ax.set_aspect(1/math.cos(math.radians(30.6)))
        ax.set_title(title,loc="left",fontsize=13)
        ax.set_xticks([]);ax.set_yticks([])
        for sp in ax.spines.values(): sp.set_visible(False)
    fig.suptitle("武汉建筑轮廓覆盖：公开来源与当前发布资产",x=.06,ha="left",fontsize=20)
    fig.text(.06,.018,"© OpenStreetMap contributors · ODbL 1.0 · Geofabrik 湖北 2026-12-01 快照。空白表示该格未计得对象，不能据此判断实际无建筑。",fontsize=9)
    fig.subplots_adjust(top=.87,bottom=.12,wspace=.12)
    fig.savefig(OUT/"coverage.png",dpi=170,bbox_inches="tight")
    plt.close(fig)


if __name__=="__main__":
    main()
