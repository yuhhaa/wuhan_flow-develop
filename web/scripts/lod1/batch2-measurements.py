"""Summarize finished, named Edge pairs only. MiB=2**20 bytes; no background subtraction."""
import csv
import json
from pathlib import Path

root=Path(__file__).resolve().parents[3]/"docs/3d-city-sandbox"
out=root/"lod1-2a"
records=root/"lod1-memory"
versions={"A":"P1","B":"R2","F":"F","G":"仅几何","H":"仅属性","J":"首批+2A","K":"首批材质分组",
          "M":"2A材质字典","N":"首批预分配","Q":"2A预分配","S":"2A全市预览","T":"2A固定瓦片级别","U":"首批固定瓦片级别",
          "V":"2A紧凑网格","W":"首批紧凑网格","X":"2A单层整数属性","Y":"2A单层原生属性"}
def read(p):
    return json.loads(p.read_text("utf8"))
def save(file,header,rows):
    with (out/file).open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f);w.writerow(header);w.writerows(rows)

rows=[]
for folder in sorted(records.glob("batch2-*")):
    p=folder/"workspace-A.json"
    if not p.exists(): continue
    baseline=read(p)
    if not baseline.get("complete") or not baseline["residentMeasurement"]: continue
    for file in sorted(folder.glob("workspace-?.json")):
        j=read(file)
        if not j.get("complete") or not j["residentMeasurement"]:continue
        assert j["browser"]==baseline["browser"] and j["viewport"]==baseline["viewport"]==[1440,900]
        for name,stage in j["stages"].items():
            b=baseline["stages"][name]["os"]
            o=stage["os"];w=next((v for v in stage["workers"] if "maplibre" in v["target"]),{})
            t=stage.get("tiles") or {};active=t.get("active",{});ret=t.get("retired",{})
            d=[(o[k]-b[k])/2**20 for k in ("renderer","gpu")]
            cam=next((v for v in j["views"] if v["id"]==name),{})
            gl=stage["resources"]["gl"]
            cache=w.get("buildingCache",{})
            rows.append([folder.name,j["variant"],versions[j["variant"]],name,*[round(o[k]/2**20,3) for k in ("renderer","gpu")],
                *[round(q,3) for q in d],d[0]<=128 and d[1]<=64,gl["Buffer"],gl["Texture"],
                w.get("usedSize"),w.get("backingStorageSize"),cache.get("loaded"),cache.get("overzoom"),cache.get("observableBackingBytes"),
                active.get("count"),ret.get("count"),json.dumps(ret.get("zooms",{})),active.get("extrusionMeshBytes"),
                active.get("extrusionPaintBytes"),active.get("vertices"),active.get("indices"),cam.get("p50"),cam.get("p95"),
                json.dumps(active.get("channels",{})),stage["main"]["usedSize"],o["dedicated"],o["shared"]])
save("memory-pairs.csv",["series","version","meaning","stage","renderer_private_MiB","gpu_private_MiB","delta_renderer_MiB",
     "delta_gpu_MiB","both_within_limits_unrounded","GL_buffers","GL_textures","mapworker_heap_bytes","mapworker_backing_bytes",
     "worker_loaded_building_tiles","worker_overzoom_entries","worker_observable_tile_bytes","active_tiles","retired_tiles","retired_zooms",
     "active_mesh_bytes","active_paint_bytes","vertices","indices","frame_p50_ms","frame_p95_ms","paint_channels_bytes","page_heap_bytes",
     "wddm_dedicated_bytes","wddm_shared_bytes"],rows)

gallery=read(records/"batch2-grid-gallery/workspace-T.json")
assert gallery["complete"] and gallery["combinedFilter"] and gallery["switches"]==10 and gallery["pageReturns"]==4
d=gallery["views"][0]["camera"]["bounds"]
assert d[0][0]<113.696653 and d[0][1]<29.9728728 and d[1][0]>115.076933 and d[1][1]>31.362241
save("views.csv",["view","zoom","visible_unique_all","visible_mvt","visible_2A","decoded_fragments","frame_p50_ms","frame_p95_ms","wire_requests","wire_bytes"],
     ([v["id"],v["camera"]["zoom"],v["visibleUnique"],v["visibleMvt"],v["visible2A"],v["decodedTileFragments"],v["p50"],v["p95"],v["wireRequests"],v["wireBytes"]] for v in gallery["views"]))
for scene in ("overview","core"):
    frozen=next(v for v in read(records/"batch2-census/workspace-F.json")["views"] if v["id"]==scene)
    for series,variant in [("batch2-census","G"),("batch2-census","H"),("batch2-rendered","K")]:
        j=read(records/series/("workspace-"+variant+".json"))
        new=next(v for v in j["views"] if v["id"]==scene)
        assert new["visibleUidSha256"]==frozen["visibleUidSha256"],(scene,variant)
def view_sets(record):
    assert record["complete"] and record["combinedFilter"]
    assert record["switches"] == 10 and record["pageReturns"] == 4
    return {v["id"]: (v["camera"], v["visibleUidSha256"], v["visible2A"]) for v in record["views"]}

reference = view_sets(gallery)
assert len(reference) == 7
for folder, variant in [("batch2-city-gallery", "S"), ("batch2-packed-gallery", "V"), ("batch2-flat-gallery", "X")]:
    assert view_sets(read(records/folder/f"workspace-{variant}.json")) == reference, variant
for folder, a, b in [("batch2-gpu-verify", "T", "V"), ("batch2-flat-gpu", "Y", "X")]:
    for scene in ("overview", "core"):
        left = read(records/folder/f"{a}-{scene}-gpu.json")
        assert left and left == read(records/folder/f"{b}-{scene}-gpu.json"), (folder, scene)
print(len(rows), "paired stage samples; seven camera/ID sets and four GPU comparisons verified")
