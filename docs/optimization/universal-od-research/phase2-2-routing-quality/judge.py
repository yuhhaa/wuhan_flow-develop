"""Read original SQLite rows for every witness. Geometry uses crossings/ray parity, independent of GEOS search."""
import json
import math
from datetime import date,timedelta
from study import LL,network
from functools import lru_cache
from access import HELD, node_holds, turning_nodes, way_evidence, admitted

def det(a,b):return a[0]*b[1]-a[1]*b[0]
def sub(a,b):return (a[0]-b[0],a[1]-b[1])
def mid(a,b,t):return tuple(x+t*(y-x) for x,y in zip(a,b))
def ring_position(p,ring):
    inside=False
    for a,b in zip(ring,ring[1:]):
        ab=sub(b,a);ap=sub(p,a)
        if det(ab,ap)==0 and min(a[0],b[0])<=p[0]<=max(a[0],b[0]) and min(a[1],b[1])<=p[1]<=max(a[1],b[1]):return 0
        if (a[1]>p[1])!=(b[1]>p[1]) and p[0]<a[0]+(p[1]-a[1])*ab[0]/ab[1]:inside=not inside
    return 1 if inside else -1

def clip(a,b,g):
    if a==b:return []
    d=sub(b,a);axis=0 if abs(d[0])>=abs(d[1]) else 1
    polys=[g["coordinates"]] if g["type"]=="Polygon" else g["coordinates"]
    cuts={0.,1.}
    for poly in polys:
        for ring in poly:
            for c,e in zip(ring,ring[1:]):
                v=sub(e,c);w=sub(c,a);den=det(d,v)
                if den:
                    t=det(w,v)/den;u=det(w,d)/den
                    if 0<t<1 and 0<=u<=1:cuts.add(t)
                elif det(w,d)==0:
                    for p in (c,e):
                        t=(p[axis]-a[axis])/d[axis]
                        if 0<t<1:cuts.add(t)
    out=[];points=sorted(cuts)
    for x,y in zip(points,points[1:]):
        p=mid(a,b,(x+y)/2)
        if any(ring_position(p,poly[0])==1 and all(ring_position(p,h)==-1 for h in poly[1:]) for poly in polys):
            out.append((x,y))
    return out

def conflict(r,day,enter,leave,continuation):
    if continuation and r["mode"]=="entry":return False
    for n in range(math.floor(enter/86400)-2,math.floor(leave/86400)+1):
        opening=date.fromordinal(day.toordinal()+n)
        if not(r["from"]<=opening.isoformat()<=r["to"]) or opening.weekday() not in r["weekdays"]:continue
        low=n*86400+r["start"];high=n*86400+r["end"]+r["margin"]
        if r["end"]<r["start"]:high+=86400
        if (low<=enter<high) if r["mode"]=="entry" else (enter<high and low<leave):return True
    return False

class Rejected(Exception):pass
def require(value,message):
    if not value:raise Rejected(message)

@lru_cache(100000)
def source_segment(db,sid):
    return db.execute("select s.*,w.highway,w.tags,w.reason,w.name,w.bridge,w.tunnel from seg s join way w on w.id=s.way where s.id=?",(sid,)).fetchone()

@lru_cache(1)
def held_ways(db):
    from turn_rules import inventory
    return inventory(db)[2]

@lru_cache(100000)
def permitted_turns(db,way,node):
    return list(db.execute("select rule,to_way from restriction where supported=1 and from_way=? and via_node=?",(way,node)))

@lru_cache(32)
def polygon_data(encoded):
    g=json.loads(encoded)
    polys=[g["coordinates"]] if g["type"]=="Polygon" else g["coordinates"]
    xs,ys=zip(*(pt for poly in polys for ring in poly for pt in ring))
    return g,(min(xs),min(ys),max(xs),max(ys))

@lru_cache(100000)
def independent_spans(a,b,encoded):
    geom,(w,s,e,n)=polygon_data(encoded)
    if max(a[0],b[0])<w or min(a[0],b[0])>e or max(a[1],b[1])<s or min(a[1],b[1])>n:return ()
    return clip(a,b,geom)

def check_original_way(db,way,tags,sign):
    value=tags.get("oneway")
    if value is None:
        value="yes" if tags.get("junction")=="roundabout" or tags.get("highway")=="motorway" else "no"
    directions={"yes":(1,),"true":(1,),"1":(1,),"-1":(-1,),"reverse":(-1,),"no":(-1,1),"false":(-1,1),"0":(-1,1)}
    require(sign in directions.get(value,()),"原始 OSM 单向标签不支持该方向")
    require(way not in held_ways(db),"涉及未支持的 OSM 限制关系")

def verify(db,q,scenario,picks,legs,wait,cap):
    require(legs and type(wait)==int and 0<=wait<=(q["window"] if scenario=="S2" else 0),"发车或路径为空")
    day=date.fromisoformat(q["date"]);drive=meters=kg=0.;rows=[];last_zones=set();turns=0
    rules=[(r,json.dumps(r["geometry"],separators=(",",":"))) for r in q["rules"]]
    conflicts=[]
    if wait:
        from shapely.geometry import Point,shape
        for r,_ in rules:
            sign=legs[0].sid*legs[0].sign
            if sign in r.get("excludeSegments",[]):continue
            inside=sign in r.get("includeSegments",[]) or shape(r["geometry"]).contains(Point(legs[0].a))
            if inside and r["mode"]=="occupancy" and q["vehicle"] in r["vehicles"] and q["energy"] not in r["exempt"]:
                require(not conflict(r,day,q["depart"],q["depart"]+wait,False),"等待点禁占用")
    for i,e in enumerate(legs):
        s=source_segment(db,e.sid)
        require(s and e.sid not in HELD and s["way"]==e.way and s["seq"]==e.seq,"未核实路段")
        tags=json.loads(s["tags"])
        check_original_way(db,s["way"],tags,e.sign)
        from turn_rules import inventory
        source_reason="decoded_same_way_turn" if s["way"] in inventory(db)[1] and s["reason"]=="unsupported_turn_relation" else s["reason"]
        evidence=way_evidence(tags,source_reason,q["vehicle"],q.get("massT"))
        require(admitted(evidence,q.get("mode","strict")) and e.sign in (-1,1) and s["mask"]&(1 if e.sign==1 else 2),"车型准入或方向错误")
        f=picks[0]["fraction"] if i==0 else (0. if e.sign==1 else 1.)
        t=picks[1]["fraction"] if i==len(legs)-1 else (1. if e.sign==1 else 0.)
        require(not (min(f,t)==0 and s["u"] in node_holds() or max(f,t)==1 and s["v"] in node_holds()),"经过隔离节点")
        if i==0:require((e.sid,e.sign)==(picks[0]["sid"],picks[0]["direction"]),"起点不符")
        if i==len(legs)-1:require((e.sid,e.sign)==(picks[1]["sid"],picks[1]["direction"]),"终点不符")
        require((t-f)*e.sign>=0,"反向切分")
        u,v=(s["u"],s["v"]) if e.sign==1 else (s["v"],s["u"])
        if i:
            old=rows[-1];specific=inventory(db)[0].get((old["way"],u))
            reversing=old["from"]==v and old["sid"]==e.sid
            if specific=="only_u_turn":require(reversing,"唯一掉头关系")
            if specific=="no_u_turn":require(not reversing,"原始关系禁止掉头")
            require(old["to"]==u and (old["from"]!=v or reversing and (u in turning_nodes() or specific=="only_u_turn")),"转向节点或折返错误")
            for rule,target in permitted_turns(db,old["way"],u):
                require((s["way"]==target)==rule.startswith("only_"),"转向禁止")
            turns+=old["way"]!=s["way"]
        p=LL.transform(s["ax"],s["ay"]);end=LL.transform(s["bx"],s["by"])
        a=mid(p,end,f);b=mid(p,end,t)
        require(max(abs(v-w) for v,w in zip(a+b,tuple(e.a)+tuple(e.b)))<1e-11,"路线几何偏离登记中心线")
        lo=s["lo"]+f*(s["hi"]-s["lo"]);hi=s["lo"]+t*(s["hi"]-s["lo"])
        require(abs(e.lo-lo)<1e-11 and abs(e.hi-hi)<1e-11,"原始分数不一致")
        length=abs(t-f)*math.hypot(s["bx"]-s["ax"],s["by"]-s["ay"])
        require(abs(e.meters-length)<1e-7,"路段长度不符")
        velocity={"motorway":45,"trunk":45,"primary":35,"secondary":30,"tertiary":25,"service":12}.get(s["highway"].split("_")[0],18)
        ds=length*3.6/velocity;fuel=q["energy"]=="fuel"
        delta=length/100000*(24 if fuel else 100)*(1+.00065*(velocity-35)**2)*(2.65 if fuel else .55)
        start=q["depart"]+wait+drive;zones=[];ends=set()
        for r,encoded in rules:
            signed=e.sid*e.sign
            spans=() if not length or signed in r.get("excludeSegments",[]) else [(0.,1.)] if signed in r.get("includeSegments",[]) else independent_spans(a,b,encoded)
            for x,y in spans:
                tin=start+x*ds;tout=start+y*ds
                active=q["vehicle"] in r["vehicles"] and q["energy"] not in r["exempt"]
                continuation=x==0 and r["id"] in last_zones
                hit=active and conflict(r,day,tin,tout,continuation)
                if hit:
                    for d in range(math.floor(tin/86400)-2,math.floor(tout/86400)+1):
                        on=date.fromordinal(day.toordinal()+d)
                        if not r["from"]<=on.isoformat()<=r["to"] or on.weekday() not in r["weekdays"]:continue
                        low=d*86400+r["start"];high=d*86400+r["end"]+r["margin"]+(86400 if r["end"]<r["start"] else 0)
                        if (low<=tin<high) if r["mode"]=="entry" else max(tin,low)<min(tout,high):
                            conflicts.append(dict(sid=e.sid,rule=r["id"],enter=max(tin,low),leave=tin if r["mode"]=="entry" else min(tout,high)))
                require(scenario=="S0" or not (hit or q.get("avoid",False)),"独立裁判发现政策冲突 "+r["id"])
                zones.append(dict(rule=r["id"],fraction=[lo+x*(hi-lo),lo+y*(hi-lo)],enter=tin,leave=tout,
                    active=active,decision="基准冲突" if hit else "不适用或豁免" if not active else "区内延续" if continuation and r["mode"]=="entry" else "放行"))
                if y==1:ends.add(r["id"])
        last_zones=ends
        rows.append(dict(sid=e.sid,direction=e.sign,way=s["way"],seq=s["seq"],**{"from":u,"to":v},fraction=[lo,hi],
            roadAccessEvidence=evidence,name=s["name"],bridge=s["bridge"],tunnel=s["tunnel"],coordinates=[a,b],enter=start,leave=start+ds,meters=length,kg=delta,highway=s["highway"],zones=zones))
        drive+=ds;meters+=length;kg+=delta
    require(drive+wait<=q["deadline"]+1e-8 and meters<=cap+1e-7,"资源超限")
    ways=[v["way"] for v in rows];signed=[v["sid"]*v["direction"] for v in rows]
    bearings=[math.atan2((v["coordinates"][1][0]-v["coordinates"][0][0])*math.cos(math.radians(v["coordinates"][0][1])),v["coordinates"][1][1]-v["coordinates"][0][1]) for v in rows if v["meters"]>0]
    bends=sum(abs(math.remainder(b-a,2*math.pi))>math.radians(150) for a,b in zip(bearings,bearings[1:]))
    pending=[r for r in rows if r["roadAccessEvidence"]=="truck_positive_missing" and r["meters"]>0]
    pending_m=sum(r["meters"] for r in pending)
    return dict(edges=rows,policyConflicts=conflicts,pendingSegments=len(pending),pendingMeters=pending_m,
        pendingFraction=pending_m/meters if meters else 0,repeatedDirected=len(signed)-len(set(signed)),
        reverseRetraces=len(set(signed))-len(set(map(abs,signed))),serviceMeters=sum(r["meters"] for r in rows if r["highway"]=="service"),
        meters=meters,drive=drive,wait=wait,kg=kg,wayChanges=turns,
        turns=sum(abs(math.remainder(b-a,2*math.pi))>math.radians(30) for a,b in zip(bearings,bearings[1:])),
        hairpins=bends,repeatedSegments=len(signed)-len(set(map(abs,signed))),roadClasses=sorted({v["highway"] for v in rows}))
