"""Summarize measured observations, keeping absent observations out of denominators."""
import csv,json
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[3]
docs=root/"docs/3d-city-sandbox/nature-p1";ev=docs/"evidence"
g=json.loads((ev/"gallery.json").read_bytes())
assert g.get("complete") and len(g["scenes"])==18
views=g["scenes"][1:17]
gallery=["# 武汉自然地理样区验收","","Edge "+g["version"]+"，1440 × 900。通过工作台的“自然地理取景”选择各区域。数字为当前视口去重源 ID 的数量，地形列说明实际渲染模式。所有截图均为候选生产构建。","","|区域|地形|水面 / 可变水面 / 水路|林地 / 低植被 / 公园边界|建筑 ID|","|---|---|---:|---:|---:|"]
sheet=Image.new("RGB",(1280,820),"#12212d");draw=ImageDraw.Draw(sheet)
font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",16)
for i,s in enumerate(views):
    k=s["counts"];key=s["key"];name=s["label"]
    gallery.append(f'|[{name}](evidence/{key}.png)|'+("DSM 实体地形 ×1" if s["terrain"] else "DSM 晕渲 / 平面")+f'|{k["nature-water"]} / {k["nature-basin"]} / {k["nature-channel"]}|{k["nature-wood"]} / {k["nature-green"]} / {k["nature-park"]}|{s["buildings"]}|')
    with Image.open(ev/(key+".png")) as im:thumb=im.crop((300,70,1110,710)).resize((320,177),Image.Resampling.LANCZOS)
    x,y=i%4*320,i//4*205;sheet.paste(thumb,(x,y));draw.text((x+8,y+180),name,fill="#e1ebe7",font=font)
sheet.save(docs/"sample-overview.jpg",quality=90)
gallery+=["","[全市鸟瞰](evidence/city.png) · [木兰山近景树冠](evidence/forest.png) · [浏览器状态及故障注入](evidence/gallery.json)","","![16 个样区](sample-overview.jpg)"]
(docs/"samples.md").write_text("\n".join(gallery)+"\n",encoding="utf8")
rows=[];keys=["tag","variant","view","renderer_MiB","gpu_MiB","main_used_MiB","worker_used_MiB","GL_buffers","GL_textures","frames","frame_P50_ms","frame_P95_ms","page_observed_environment_bytes_excludes_worker","cursor_advanced"]
for tag in ["forward","reverse"]:
    for variant in ["P1","T","N"]:
        path=ev/(variant+"-"+tag+".json")
        if not path.exists():continue
        r=json.loads(path.read_bytes())
        for s in r["scenes"]:
            if "memory" not in s:continue
            m=s["memory"];f=s["frames"];mb=1024**2
            rows.append([tag,variant,s["key"],round(m["renderer"]/mb,2),round(m["gpu"]/mb,2),round(m["main"]["usedSize"]/mb,2),round(sum(w["usedSize"] for w in m["worker"])/mb,2),s["gl"]["Buffer"],s["gl"]["Texture"],f["count"],round(f["p50"],2),round(f["p95"],2),r["firstEnvironmentBody"],s["playbackMoved"]])
with (docs/"performance-samples.csv").open("w",encoding="utf-8-sig",newline="") as fp:
    out=csv.writer(fp);out.writerow(keys);out.writerows(rows)
with (docs/"entry-transfer.csv").open("w",encoding="utf-8-sig",newline="") as fp:
    out=csv.writer(fp);out.writerow(["case","vector_B","relief_B","dem_B","trees_B","environment_total_B","UI_asset_B","all_response_bodies_B","completed_responses","unfinished_at_snapshot"])
    for name in ["T-entry","N-entry","N-city-entry","N-mountain-entry"]:
        p=ev/(name+".json")
        if not p.exists():continue
        r=json.loads(p.read_bytes());wire=r["wire"]
        categories=[sum(v["body"] for v in wire if "/20261210-r1/"+kind+"/" in v["path"]) for kind in ("vector","relief","dem","trees")]
        out.writerow([name,*categories,sum(categories),sum(v["body"] for v in wire if v["path"].startswith("/assets/")),sum(v["body"] for v in wire),sum(v["done"] for v in wire),sum(not v["done"] for v in wire)])
