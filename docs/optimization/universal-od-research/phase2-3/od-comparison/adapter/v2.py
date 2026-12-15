"""Read-only schema bridge; call before importing 2.2 planner consumers, in a fresh process."""
from .paths import *
from functools import lru_cache
import shapely
from shapely.geometry import shape
from study import network
import access,turn_rules

def connect():
    d=ro(DB)
    d.executescript("""
    create temp view way as select id,name,highway,layer,bridge,tunnel,mask,access_state as state,
      case when id in (select way from main.held_way) then 'held_relation' else access_state end reason,tags,version from main.way;
    create temp view seg as select s.id,s.way,s.seq,s.u,s.v,s.lo,s.hi,s.ax,s.ay,s.bx,s.by,
      d.name district,w.mask,w.access_state status from main.seg s join main.way w on w.id=s.way join main.district d on d.id=s.owner;
    create temp view restriction as select id,rule,(status='supported' and f!=t) supported,f from_way,via via_node,t to_way,members,tags
      from main.restriction where scope='city';
    """)
    return d

def install():
    raw=ro(DB);held={r[0] for r in raw.execute("select way from held_way")}
    turns={(r[0],r[1]):r[2] for r in raw.execute("select f,via,rule from restriction where status='supported' and f=t")}
    nodes={r["id"]:dict(tags=json.loads(r["tags"]),lon=r["lon"],lat=r["lat"]) for r in raw.execute("select * from node where hold or json_extract(tags,'$.highway')='turning_circle'")}
    hold={r[0] for r in raw.execute("select id from node where hold")}
    spatial=load(OUT/"adapter/conflicts.json")
    network.DB=DB;network.connect=connect
    access.CONFLICTS=spatial;access.HELD=set(map(int,spatial["segments"]))
    access.node_holds=lambda:hold;access.source_nodes=lambda:nodes
    circles={n for n,v in nodes.items() if v["tags"].get("highway")=="turning_circle" and n not in hold}
    access.turning_nodes=lambda:circles
    access.waters=lru_cache(1)(lambda:shapely.STRtree([shape(g) for g in load(OUT/"adapter/waters.json.gz")]))
    original=access.way_evidence
    def evidence(tags,state,vehicle,mass):
        if state=="held_relation":return "unsupported_turn_relation"
        if state in ("denied","excluded","conditional","missing","unparsed"):
            return {"denied":"denied","excluded":"outside_motor_profile"}.get(state,"unresolved_clause")
        value=original(tags,"",vehicle,mass)
        if state=="unknown" and value in ("common_positive","vehicle_positive"):return "truck_positive_missing"
        return value
    access.way_evidence=evidence
    turn_rules.inventory=lambda db:(turns,set(),held)
    import service
    service.VERSION=META["version"]
    service.model_hash=lru_cache(1)(lambda:service.digest([sha(OUT/"adapter/v2.py"),sha(OLD/"changes.csv"),sha(OUT/"adapter/conflicts.json"),sha(OUT/"adapter/waters.json.gz")]))
    raw.close()
