"""Shared immutable research data and request contract. No production network fallback."""
import json
import math
import sys
from pathlib import Path
from datetime import date, timedelta, timezone
from dataclasses import dataclass, replace
from collections import defaultdict
from pyproj import Transformer

HERE=Path(__file__).resolve().parent
PHASE1=HERE.parent/"phase1-road-network"
ROOT=HERE.parents[3]
sys.path.insert(0,str(PHASE1))
import network
from shapely.geometry import shape
VERSION="phase2.1-simulation-20261211-v1"
SH=timezone(timedelta(hours=8),"Asia/Shanghai")
LL=Transformer.from_crs(32650,4326,always_xy=True)
def jsonfile(path):return json.loads(path.read_text(encoding="utf8"))
def speed(level):
    return next((v for k,v in (("motorway",45),("trunk",45),("primary",35),("secondary",30),("tertiary",25),("service",12)) if level.startswith(k)),18)
def mix(a,b,t):return tuple(x+(y-x)*t for x,y in zip(a,b))

@dataclass(frozen=True)
class Arc:
    sid:int
    sign:int
    way:int
    seq:int
    u:int|str
    v:int|str
    a:tuple
    b:tuple
    lo:float
    hi:float
    meters:float
    level:str
    def cut(self,a,b,u,v):
        return replace(self,u=u,v=v,a=mix(self.a,self.b,a),b=mix(self.a,self.b,b),
            lo=self.lo+a*(self.hi-self.lo),hi=self.lo+b*(self.hi-self.lo),meters=self.meters*(b-a))

class Dataset:
    def __init__(self,db):
        self.arcs={};self.out=defaultdict(list);self.turns=defaultdict(list)
        for r in db.execute("""select s.*,w.highway from seg s join way w on s.way=w.id where s.status='allowed'"""):
            a,b=LL.transform(r["ax"],r["ay"]),LL.transform(r["bx"],r["by"])
            meters=math.hypot(r["bx"]-r["ax"],r["by"]-r["ay"])
            for sign,bit in ((1,1),(-1,2)):
                if r["mask"]&bit:
                    u,v,pa,pb,lo,hi=(r["u"],r["v"],a,b,r["lo"],r["hi"]) if sign==1 else (r["v"],r["u"],b,a,r["hi"],r["lo"])
                    e=Arc(r["id"],sign,r["way"],r["seq"],u,v,pa,pb,lo,hi,meters,r["highway"])
                    self.arcs[e.sid*sign]=e;self.out[u].append(e)
        for rule,f,v,t in db.execute("select rule,from_way,via_node,to_way from restriction where supported=1"):
            self.turns[f,v].append((rule,t))
    def can_turn(self,a,b):
        if a.v!=b.u or a.sid==b.sid and a.sign!=b.sign:return False
        pa=self.arcs[a.sid*a.sign];pb=self.arcs[b.sid*b.sign]
        if pa.u==pb.v:return False
        return all((b.way==target)==rule.startswith("only_") for rule,target in self.turns.get((a.way,a.v),[]))

class QueryGraph:
    def __init__(self,data,o,d):
        self.data=data
        a=data.arcs[o["sid"]*o["direction"]];b=data.arcs[d["sid"]*d["direction"]]
        x=o["fraction"] if a.sign==1 else 1-o["fraction"]
        y=d["fraction"] if b.sign==1 else 1-d["fraction"]
        self.first=[a.cut(x,1,"O",a.v)]
        self.last=b.cut(0,y,b.u,"D")
        if a==b and x<=y:self.first.append(a.cut(x,y,"O","D"))
    def next(self,e):
        if e is None:return self.first
        rest=self.data.out.get(e.v,[])
        if e.v==self.last.u:rest=[*rest,self.last]
        return [b for b in rest if self.data.can_turn(e,b)]

def pick(db,point):
    x,y=point
    if not all(isinstance(v,(float,int)) and math.isfinite(v) for v in point) or not(112<x<117 and 28<y<33):
        raise ValueError("坐标超出武汉研究范围")
    cs=network.choices(db,x,y)
    for c in cs:
        w=db.execute("select tags,reason,state,ax,ay,bx,by from seg s join way w on w.id=s.way where s.id=?",(c["sid"],)).fetchone()
        a,b=LL.transform(w["ax"],w["ay"]),LL.transform(w["bx"],w["by"])
        c["snapped"]=mix(a,b,c["fraction"])
        c["coordinates"]=[a,b] if c["direction"]==1 else [b,a]
        c["tags"]=json.loads(w["tags"]);c["reason"]="node_constraint" if w["state"]=="allowed" and c["status"]!="allowed" else w["reason"]
    return {"options":cs,"diagnosis":network.diagnosis(db,x,y,cs)}

def confirmed(db,p):
    opts=pick(db,p["point"])
    hit=next((c for c in opts["options"] if (c["sid"],c["direction"])==(p.get("sid"),p.get("direction"))),None)
    if not hit:
        states={c["status"] for c in opts["options"]}
        if not states:return None,opts["diagnosis"]
        if any(c["sid"]==p.get("sid") for c in opts["options"]):return None,"direction_not_admitted"
        if "allowed" in states or "sid" in p:return None,"confirmation_required"
        if "unknown" in states:return None,"permission_unknown"
        if states.intersection({"conditional","missing"}):return None,"unsupported_data"
        return None,"explicitly_prohibited" if states=={"denied"} else "outside_motor_profile"
    if hit["status"]!="allowed":
        return None,{"denied":"explicitly_prohibited","conditional":"unsupported_data","missing":"unsupported_data","excluded":"outside_motor_profile"}.get(hit["status"],"permission_unknown")
    return hit,None

def normalize(raw):
    fields={"date","depart","window","deadline","maxDetour","vehicle","energy","objective","origin","destination","rules"}
    if not isinstance(raw,dict):raise ValueError("无效请求")
    raw={"mode":"strict","massT":None,"avoid":False,**raw}
    fields.update(("mode","massT","avoid"))
    if raw["mode"] not in ("strict","simulation") or type(raw["avoid"])!=bool:raise ValueError("计算模式无效")
    if raw["massT"] is not None and (type(raw["massT"]) not in (float,int) or not 0<raw["massT"]<=150):raise ValueError("总质量超出范围")
    if set(raw)!=fields:raise ValueError("查询字段缺失或含有未支持的约束")
    def civil(value):
        if not isinstance(value,str) or date.fromisoformat(value).isoformat()!=value:raise ValueError("日期必须使用 YYYY-MM-DD")
        return value
    q={**raw}
    civil(q["date"])
    for key in ("origin","destination"):
        p=q[key]
        if not isinstance(p,dict) or "point" not in p or set(p)-{"point","sid","direction"}:raise ValueError("接入点约束不受支持")
        if not isinstance(p["point"],(list,tuple)) or len(p["point"])!=2:raise ValueError("接入点需要经纬度")
        if ("sid" in p)!=("direction" in p) or "sid" in p and (type(p["sid"])!=int or type(p["direction"])!=int or p["direction"] not in (-1,1)):raise ValueError("段号及方向无效")
    for key,lo,hi in (("depart",0,86399),("window",0,7200),("deadline",1,14400),("maxDetour",0,500)):
        if type(q[key])!=int or not lo<=q[key]<=hi:raise ValueError("无效查询参数 "+key)
    if q["vehicle"] not in ("light","medium","heavy") or q["energy"] not in ("fuel","electric") or q["objective"] not in ("distance","time"):raise ValueError("不支持的车辆、能源或目标")
    if not isinstance(q["rules"],list) or len(q["rules"])>12:raise ValueError("政策数量不受支持")
    ids=set()
    for r in q["rules"]:
        required={"id","geometry","from","to","weekdays","start","end","margin","vehicles","exempt","mode"}
        for key in ("includeSegments","excludeSegments"):
            if key in r and (not isinstance(r[key],list) or any(type(v)!=int or v==0 for v in r[key])):raise ValueError("边界须指定有向段 ID")
        if set(r.get("includeSegments",[])) & set(r.get("excludeSegments",[])):raise ValueError("同一规则的纳入与例外冲突")
        if set(r)-{"includeSegments","excludeSegments"}!=required:raise ValueError("政策字段缺失或不受支持")
        if r["id"] in ids or not isinstance(r["id"],str) or not r["id"]:raise ValueError("政策编号必须唯一")
        ids.add(r["id"]); g=shape(r["geometry"])
        if g.geom_type not in ("Polygon","MultiPolygon") or not g.is_valid or g.is_empty:raise ValueError("政策需要有效的 Polygon / MultiPolygon")
        west,south,east,north=g.bounds
        if g.has_z or not (-180<=west<=east<=180 and -90<=south<=north<=90):raise ValueError("政策必须使用二维 WGS84 经纬度")
        if civil(r["from"])>civil(r["to"]):raise ValueError("政策日期倒置")
        if r["mode"] not in ("entry","occupancy") or r["start"]==r["end"]:raise ValueError("政策类型或时间窗不明确")
        if any(type(r[k])!=int or not 0<=r[k]<=limit for k,limit in (("start",86399),("end",86400),("margin",120))):raise ValueError("政策时刻或余量无效")
        for key,domain in (("weekdays",range(7)),("vehicles",("light","medium","heavy")),("exempt",("fuel","electric"))):
            if not isinstance(r[key],list) or any(v not in domain for v in r[key]):raise ValueError("政策适用范围无效")
    return q
