"""Render study-only observations, without interpolating failed/missing stages."""
import csv
import json
from pathlib import Path

out = Path(__file__).resolve().parents[3] / "docs/3d-city-sandbox/lod1-memory"
def mib(value):
    return round(value / (1024**2), 2)
rows = []
for path in sorted(out.glob("*/*.json")):
    run = json.loads(path.read_text(encoding="utf-8"))
    for k, s in run.get("stages", {}).items():
        g = s["resources"]["gl"]
        three = s["resources"].get("three") or {}
        cache = s.get("tiles") or {}
        active = cache.get("active", {})
        retired = cache.get("retired", {})
        w = s["workers"]
        rows.append([path.parent.name, run["variant"], bool(run.get("complete")), k,
                     mib(s["os"]["renderer"]),mib(s["os"]["gpu"]),mib(s["main"]["usedSize"]),
                     mib(sum(t["usedSize"] for t in w)),mib(sum(t["backingStorageSize"] for t in w)),
                     mib(s["os"]["dedicated"]),mib(s["os"]["shared"]),g["Buffer"],g["Texture"],
                     three.get("geometries",0),three.get("textures",0),active.get("count",0),
                     retired.get("count",0),active.get("rawBytes",0),retired.get("rawBytes",0),
                     retired.get("buckets",0),s.get("clock",""),str(path.relative_to(out))])
with (out / "stage-observations.csv").open("w", encoding="utf-8-sig",newline="") as f:
    writer = csv.writer(f)
    writer.writerow(["系列","版本","流程完成","阶段","渲染私有MiB","GPU私有MiB","页面JS堆MiB",
                     "WorkerJS堆MiB","Worker后备MiB","WDDM专用MiB","WDDM共享MiB",
                     "GLBuffer","GLTexture","Three几何","Three纹理","建筑当前瓦片","建筑视口外瓦片",
                     "当前原始MVT字节","视口外原始MVT字节","视口外绘制批次","游标","原始文件"])
    writer.writerows(rows)

# Compare observations produced by the same profile in the same series.
# Do not combine screenshots and the normal-view arm, or discard overages.
pairs = []
for directory in sorted(out.iterdir()):
    baseline = directory / "workspace-A.json"
    if not baseline.exists():
        continue
    a = json.loads(baseline.read_text(encoding="utf-8"))
    for other in sorted(directory.glob("workspace-*.json")):
        b = json.loads(other.read_text(encoding="utf-8"))
        if b["variant"] == "A" or not a.get("complete") or not b.get("complete"):
            continue
        assert bool(a.get("residentMeasurement")) == bool(b.get("residentMeasurement"))
        for stage in ("overview","core","hanyang"):
            if stage not in a["stages"] or stage not in b["stages"]:
                continue
            av,bv = a["stages"][stage]["os"],b["stages"][stage]["os"]
            renderer = (bv["renderer"]-av["renderer"])/2**20
            gpu = (bv["gpu"]-av["gpu"])/2**20
            pairs.append([directory.name,"正常观看" if a.get("residentMeasurement") else "截图与整图查询",
                          b["variant"],stage,round(renderer,3),round(gpu,3),renderer<=128,gpu<=64])
with (out / "paired-stages.csv").open("w",encoding="utf-8-sig",newline="") as f:
    writer = csv.writer(f)
    writer.writerow(["系列","探针","相对P1的版本","阶段","渲染增量MiB","GPU增量MiB","渲染不超128","GPU不超64"])
    writer.writerows(pairs)

r2 = json.loads((out/"zoom-1/workspace-B.json").read_text(encoding="utf-8"))
sparse = json.loads((out/"sparse-full/workspace-F.json").read_text(encoding="utf-8"))
assert r2["complete"] and sparse["complete"]
assert [v["id"] for v in r2["views"]] == [v["id"] for v in sparse["views"]]
with (out / "visible-buildings.csv").open("w",encoding="utf-8-sig",newline="") as f:
    writer = csv.writer(f)
    writer.writerow(["镜头","可见唯一ID","两版排序ID的SHA256","首批累计请求","优化累计请求","首批帧P95毫秒","优化帧P95毫秒"])
    for old,new in zip(r2["views"],sparse["views"]):
        assert old["visibleUidSha256"] == new["visibleUidSha256"]
        assert old["visibleUnique"] == new["visibleUnique"]
        writer.writerow([new["id"],new["visibleUnique"],new["visibleUidSha256"],old["wireRequests"],
                         new["wireRequests"],round(old["p95"],2),round(new["p95"],2)])
