"""Render a time-sampled, private map replay from one continuous observation fragment."""
import argparse
import bisect
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw
import gps


def render(folder, track_index=None, candidate=None):
    folder=folder.resolve()
    if not folder.is_relative_to(gps.PRIVATE.resolve()):
        raise ValueError("回放文件须留在 private/competition")
    data=json.loads((folder/"tracks.json").read_text(encoding="utf8"))
    matched=json.loads((folder/"roads.json").read_text(encoding="utf8"))
    if candidate is None and track_index is None and data["candidates"]:
        candidate=0
    if candidate is not None:
        if not 0<=candidate<len(data["candidates"]):raise ValueError("无对应候选")
        c=data["candidates"][candidate]
        track_index=c["track"];lo,hi=c["start"],c["end"]
        route=matched["routes"][candidate]["path"]
    else:
        track_index=0 if track_index is None else track_index
        if not 0<=track_index<len(data["tracks"]):raise ValueError("无对应片段")
        lo,hi=0,len(data["tracks"][track_index]["times"])-1
        route=[]
    t=data["tracks"][track_index];obs=t["observed"];rec=t["restored"];times=t["times"]
    cloud=obs[lo:hi+1]+rec[lo:hi+1]+route
    lon=[p[0] for p in cloud];lat=[p[1] for p in cloud]
    cx=(min(lon)+max(lon))/2;cy=(min(lat)+max(lat))/2
    mx=111200*math.cos(math.radians(cy))
    scale=min(740/max(150,(max(lon)-min(lon))*mx),365/max(150,(max(lat)-min(lat))*111200))
    def pixel(p):return (400+(p[0]-cx)*mx*scale,248-(p[1]-cy)*111200*scale)
    base=Image.new("RGB",(800,500),"#101d2c");draw=ImageDraw.Draw(base)
    xmin,xmax=cx-400/mx/scale,cx+400/mx/scale
    ymin,ymax=cy-248/111200/scale,cy+248/111200/scale
    road_count=0
    geo=json.loads((gps.ROOT/"web/public/geo/citywide-roads.geojson").read_text(encoding="utf8"))
    for feature in geo["features"]:
        coords=feature["geometry"]["coordinates"]
        if len(coords)>1 and any(xmin<=x<=xmax and ymin<=y<=ymax for x,y in coords):
            draw.line([pixel(p) for p in coords],fill="#425461",width=2);road_count+=1
    if route:draw.line([pixel(p) for p in route],fill="#c3a3ff",width=3)
    for part in matched["matched"][track_index]:
        if lo<=part["from"] and part["to"]<=hi:
            draw.line([pixel(p) for p in part["path"]],fill="#66a773",width=3)
    if candidate is not None:
        for name,pos in [("O",rec[lo]),("D",rec[hi])]:
            x,y=pixel(pos);draw.rectangle((x-5,y-5,x+5,y+5),outline="white");draw.text((x+7,y-8),name,fill="white")
    frames=[];steps=min(64,max(2,hi-lo+1));interval=(times[hi]-times[lo])/max(steps-1,1)
    for n in range(steps):
        moment=times[hi] if n==steps-1 else times[lo]+n*interval
        index=bisect.bisect_right(times,moment,lo,hi+1)-1
        im=base.copy();d=ImageDraw.Draw(im)
        for p in obs[lo:index+1]:
            x,y=pixel(p);d.point((x,y),fill="#a2bdcc")
        for p,r,color in [(rec[index],6,"#ffce80"),(obs[index],3,"#7ce1ec")]:
            x,y=pixel(p);d.ellipse((x-r,y-r,x+r,y+r),outline=color,width=2)
        d.rectangle((0,0,800,48),fill="#0e1825");d.text((12,5),"PRIVATE RESEARCH  |  "+data["source"]+"  |  sample-and-hold",fill="white")
        d.text((12,25),f"Elapsed {(moment-times[lo])/1e6:.1f}s   observation {index-lo+1}/{hi-lo+1}   local OSM ways {road_count}",fill="#bdd4dd")
        d.rectangle((0,452,800,500),fill="#0e1825")
        d.text((12,455),"Cyan: observed   Gold: B4 recovered   Green: provisional road association",fill="white")
        d.text((12,474),"O/D: candidate   Violet: inferred road route   |   Map data: OpenStreetMap contributors",fill="#d7c2ef")
        frames.append(im)
    name=f"candidate-{candidate}" if candidate is not None else f"fragment-{track_index}"
    dest=folder/(name+".gif");frames[0].save(dest,save_all=True,append_images=frames[1:],duration=140,loop=0,disposal=2)
    with Image.open(dest) as image:
        count=image.n_frames
        for i in range(count):image.seek(i);image.load()
    return {"file":dest.name,"framesDecoded":count,"observationCount":hi-lo+1,"mapWays":road_count,"inferredOverlay":bool(route),"source":data["source"]}


if __name__=="__main__":
    ap=argparse.ArgumentParser();ap.add_argument("folder",type=Path)
    group=ap.add_mutually_exclusive_group();group.add_argument("--candidate",type=int);group.add_argument("--track",type=int)
    a=ap.parse_args();print(json.dumps(render(a.folder,a.track,a.candidate)))
