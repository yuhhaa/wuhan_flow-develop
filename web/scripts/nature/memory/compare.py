"""Compare the frozen candidate and the optimized build at the same cameras."""
from pathlib import Path
import csv
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import uniform_filter

root=Path(__file__).resolve().parents[4]/"docs/3d-city-sandbox/nature-p11"
evidence=root/"evidence"
def read(name):
    return json.loads((evidence/(name+".json")).read_bytes())
def save(name,rows):
    with (root/name).open("w",encoding="utf-8-sig",newline="") as f:
        out=csv.DictWriter(f,fieldnames=list(rows[0]));out.writeheader();out.writerows(rows)

def agreement(a,b):
    # Use one fixed central crop for every camera; floating controls can overlap it.
    a,b=[im.crop((450,250,1000,530)).convert("RGB") for im in (a,b)]
    x,y=[np.asarray(im.convert("L"),dtype=float) for im in (a,b)]
    mx,my=[uniform_filter(v,7) for v in (x,y)]
    vx,vy=uniform_filter(x*x,7)-mx*mx,uniform_filter(y*y,7)-my*my
    cov=uniform_filter(x*y,7)-mx*my
    ssim=((2*mx*my+6.5025)*(2*cov+58.5225))/((mx*mx+my*my+6.5025)*(vx+vy+58.5225))
    delta=abs(np.array(a,dtype=int)-np.array(b,dtype=int))
    return {"ssim":round(float(ssim.mean()),5),"rgb_mae_255":round(float(delta.mean()),3),
            "max_channel_diff_over_12_pct":round(100*float((delta.max(axis=2)>12).mean()),3)}
def gallery(variant="M"):
    suffix="" if variant=="M" else "-"+variant
    old,new=read("N-gallery"),read(variant+"-gallery");assert old["complete"] and new["complete"]
    rows=[]
    for a,b in zip(old["scenes"],new["scenes"],strict=True):
        assert a["key"]==b["key"]
        key=b["key"];im_a=Image.open(evidence/("N-"+key+".png"));im_b=Image.open(evidence/(variant+"-"+key+".png"))
        rows.append({"view":key,"center_delta_deg":max(abs(x-y) for x,y in zip(a["center"],b["center"])),
                     "zoom_delta":b["zoom"]-a["zoom"],"same_uids":a["identity"]==b["identity"],
                     "same_dem":a["terrain"]==b["terrain"] and a["elevation"]==b["elevation"],
                     "N_crowns":a["crowns"],variant+"_crowns":b["crowns"],**agreement(im_a,im_b)})
        if key=="huangpi":
            panel=Image.new("RGB",(1440,622),"#172331");draw=ImageDraw.Draw(panel)
            font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",18)
            for i,(im,label) in enumerate([(im_a,"N · 优化前"),(im_b,variant+" · P1.1 候选")]):
                panel.paste(im.crop((360,100,1080,680)),(i*720,42));draw.text((i*720+16,9),label,font=font)
            panel.save(root/("mulan-comparison"+suffix+".png"))
    save("visual"+suffix+".csv",rows)
    names={s["key"]:s["label"] for s in json.loads((root.parents[2]/"web/src/map/nature/views.json").read_bytes())}
    names["forest"]="木兰山林地近景"
    lines=["# 样区浏览器验收","",
           "在两个生产构建中使用相同取景。可见水绿六类和建筑分别按源 ID 集合计算 SHA-256。图像比较使用相同的中央截图范围 (450,250)–(1000,530)，覆盖范围内可能含悬浮控件。","",
           f"|取景|水面 / 池盆边界 / 河渠|林地 / 低植被 / 公园边界|建筑|N/{variant} 可见 ID 一致|中央区域 SSIM|原始截图|",
           "|---|---:|---:|---:|---|---:|---|"]
    for row,s in zip(rows,new["scenes"],strict=True):
        key=s["key"];counts=s["counts"]
        def display(*ids):return " / ".join(str(counts["nature-"+i]) for i in ids)
        lines.append(f"|{names[key]}|{display('water','basin','channel')}|{display('wood','green','park')}|{s['buildings']}|{'是' if row['same_uids'] else '需复核'}|{row['ssim']:.5f}|[N](evidence/N-{key}.png) · [{variant}](evidence/{variant}-{key}.png)|")
    (root/("samples"+suffix+".md")).write_text("\n".join(lines)+"\n",encoding="utf8")

def pairs(variant="M"):
    rows=[]
    for tag in ("forward","reverse"):
        runs={v:read(v+"-"+tag+("2" if variant=="M2" else "")) for v in ("P1","T","N",variant)}
        assert all(r["complete"] for r in runs.values())
        for group in zip(*(r["scenes"] for r in runs.values()),strict=True):
            obs=dict(zip(runs,group));m=obs[variant];row={"order":tag,"view":m["key"]}
            for v,s in obs.items():
                assert s["key"]==m["key"] and s["playbackMoved"]
                for k in ("renderer","gpu"):row[v+"_"+k]=round(s["memory"][k]/2**20,2)
                row[v+"_p95_ms"]=round(s["frames"]["p95"],2)
            for v in ("P1","T","N"):
                for k in ("renderer","gpu"):row[variant+"_minus_"+v+"_"+k]=round((m["memory"][k]-obs[v]["memory"][k])/2**20,2)
            row["pass"]=all(m["memory"][k]-obs["P1"]["memory"][k]<=n*2**20 for k,n in (("renderer",128),("gpu",64))) and m["frames"]["p95"]<=33
            rows.append(row)
    save("paired"+("" if variant=="M" else "-"+variant)+".csv",rows)

def attribution():
    rows=[]
    for variant,name in [('P1','control'),('T','control')]+[('N','group-'+g) for g in "ABCDEFG"]:
        run=read(variant+'-'+name);assert run["complete"] and len(run["scenes"])==5
        for s in run["scenes"]:
            mem=s["memory"];res=s["resources"];t=res["terrain"]
            rows.append({"variant":variant,"group":name,"view":s["key"],
                **{k+"_private_MiB":round(mem[k]/2**20,2) for k in ("renderer","gpu")},
                "wddm_dedicated_MiB":round(mem["wddm"]["dedicated"]/2**20,2) if mem["wddm"]["instances"] else None,
                "wddm_shared_MiB":round(mem["wddm"]["shared"]/2**20,2) if mem["wddm"]["instances"] else None,
                "main_used_MiB":round(mem["main"]["usedSize"]/2**20,2),"workers_used_MiB":round(sum(w["usedSize"] for w in mem["worker"])/2**20,2),
                "buffers":res["gl"]["Buffer"],"textures":res["gl"]["Texture"],"rtt_slots":t["slots"],
                "rtt_color_est_MiB":round(t["colorEstimateBytes"]/2**20,2),"shared_fbo_px":t["sharedFbo"],
                "active_tiles":sum(c["active"] for c in res["caches"].values()),"trees":res["trees"]["instances"],
                "P95_ms":round(s["frames"]["p95"],2)})
    save("attribution.csv",rows)

def endurance(variant="M"):
    run=read(variant+"-continuity")
    assert run["complete"] and len(run["switches"])==10 and len(run["minutes"])==10
    rows=[]
    for i,s in enumerate(run["minutes"],1):
        mem=s["memory"];res=s["resources"]
        rows.append({"minute":i,"elapsed_s":round(s["elapsedMs"]/1000,2),"cursor":s["cursor"],
                     "p95_ms":round(s["frames"]["p95"],2),
                     **{k+"_private_MiB":round(mem[k]/2**20,2) for k in ("renderer","gpu")},
                     "dedicated_MiB":round(mem["wddm"]["dedicated"]/2**20,2) if mem["wddm"]["instances"] else None,
                     "shared_MiB":round(mem["wddm"]["shared"]/2**20,2) if mem["wddm"]["instances"] else None,
                     "main_used_MiB":round(mem["main"]["usedSize"]/2**20,2),
                     "worker_used_MiB":round(sum(w["usedSize"] for w in mem["worker"])/2**20,2),
                     **res["gl"],"active_tiles":sum(c["active"] for c in res["caches"].values())})
    save("endurance"+("" if variant=="M" else "-"+variant)+".csv",rows)

def retained_heap():
    rows=[]
    for variant in ("P1","N","M2"):
        run=read(variant+"-heap")
        assert run["complete"] and run["scenes"][-1]["key"]=="bridge"
        diagnostic=run["heapDiagnostic"]
        for stage in ("before","after"):
            m=diagnostic[stage];gl=diagnostic["gl"+stage.title()]["gl"]
            rows.append({"variant":variant,"stage":stage,"renderer_private_MiB":round(m["renderer"]/2**20,2),
                         "gpu_private_MiB":round(m["gpu"]/2**20,2),"main_used_MiB":round(m["main"]["usedSize"]/2**20,2),
                         "main_capacity_MiB":round(m["main"]["totalSize"]/2**20,2),
                         "worker_used_MiB":round(sum(w["usedSize"] for w in m["worker"])/2**20,2),**gl})
    save("retained-heap.csv",rows)

if __name__=="__main__":
    import sys
    for task in sys.argv[1:]:
        if task=="attribution":attribution();continue
        if task=="heap":retained_heap();continue
        action,_,variant=task.partition(":")
        {"gallery":gallery,"pairs":pairs,"endurance":endurance}[action](variant or "M")
