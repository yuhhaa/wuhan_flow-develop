"""Evidence contract shared by snap and search; the verifier rereads source tags."""
import gzip
import hashlib
import json
from functools import lru_cache
from study import HERE, ROOT, network, pick
from shapely.geometry import LineString, shape
from shapely import STRtree, make_valid

PREVIOUS = HERE.parent / "phase2-routing-quality"
CONFLICTS = json.loads((PREVIOUS / "conflicts.json").read_text("utf8"))
HELD = set(map(int, CONFLICTS["segments"]))
@lru_cache(1)
def node_holds():
    data=(HERE / "node-holds.json").read_bytes()
    if hashlib.sha256(data).hexdigest()!="5cb071a5fa3ca16dc1e9e2418917057ed1d888561bf855c349228cd30777a46d":raise ValueError("节点隔离清单校验失败")
    return {n for n in json.loads(data) if not documented_gate_access(source_nodes()[n]["tags"])}

def documented_gate_access(tags):
    # Whitelist plain, unqualified node evidence. Payment, permits, hours,
    # other vehicle restrictions and unknown tag forms stay isolated.
    if tags.get("barrier") not in {"gate","lift_gate","entrance"}:return False
    allowed_keys={"barrier","name","name:en","name:zh","source","ref","foot","bicycle","access","vehicle","motor_vehicle","hgv","goods","locked"}
    if set(tags)-allowed_keys or tags.get("locked","no")!="no":return False
    positives={"yes","permissive","designated"}
    return (any(tags.get(k) in positives for k in ("access","vehicle","motor_vehicle")) and
            all(tags[k] in positives for k in ("access","vehicle","motor_vehicle","hgv","goods") if k in tags))

@lru_cache(1)
def source_nodes():
    data=(HERE/"source-nodes.json").read_bytes()
    if hashlib.sha256(data).hexdigest()!="8fef10baa27664897a86f0752733df46da54ae1839de41156b5880b24b5f4711":raise ValueError("源节点清单校验失败")
    return {int(k):v for k,v in json.loads(data).items()}

@lru_cache(1)
def turning_nodes():
    return {n for n,v in source_nodes().items() if v["tags"].get("highway")=="turning_circle" and n not in node_holds()}

@lru_cache(1)
def waters():
    with gzip.open(ROOT / "tmp/terrain-water-audit/osm.geojson.gz", "rt", encoding="utf8") as file:
        return STRtree([make_valid(shape(f["geometry"])) for f in json.load(file)["features"]
                        if f["properties"].get("class") == "water"])

def way_evidence(tags, reason, vehicle, mass):
    if tags.get("motor_vehicle") in {"no","private"} or tags.get("access") == "private":
        return "denied"
    if any(k.split(":")[0] in {"goods","construction","disused","motorcar","maxspeed","impassable","smoothness","locked"} and
           (":" in k and k.startswith("goods:") or k in {"construction","disused","locked","impassable"} and tags[k] not in {"no","false","0"} or
            k=="smoothness" and tags[k]=="impassable" or k=="maxspeed" and tags[k]=="0") for k in tags):
        return "unresolved_clause"
    if mass is not None and "maxweight" in tags:
        import re
        match=re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:t)?\s*",tags["maxweight"])
        if not match:return "unresolved_clause"
        if mass>float(match[1]):return "denied"
        tags={k:v for k,v in tags.items() if k!="maxweight"}
    state, raw = network.access(tags, reason=="unsupported_turn_relation")
    if state=="allowed": return "common_positive"
    if state=="unknown" and raw=="no_explicit_motor_permission": return "truck_positive_missing"
    if raw=="vehicle_specific_or_qualified_access":
        # Weight is needed to distinguish OSM goods and hgv at 3.5 t.
        if mass is None: return "vehicle_weight_required"
        value = next((tags[k] for k in (("goods" if mass<=3.5 else "hgv"),"motor_vehicle","vehicle","access") if k in tags),None)
        if value in {"yes","designated","permissive"}: return "vehicle_positive"
        if value in {"no","private","agricultural","forestry"}: return "denied"
        if value is None: return "truck_positive_missing"
    return {"excluded":"outside_motor_profile","denied":"denied"}.get(state,"unresolved_clause")

def admitted(reason, mode):
    return reason in {"common_positive","vehicle_positive"} or mode=="simulation" and reason=="truck_positive_missing"

def segment_evidence(sid,u,v,fraction,way_state):
    if sid in HELD: return "building_or_water_conflict"
    if (fraction==0 and u in node_holds()) or (fraction==1 and v in node_holds()): return "node_constraint"
    return way_state

def options(db,point,mode,vehicle,mass=None):
    res=pick(db,point)
    for c in res["options"]:
        from turn_rules import inventory
        reason="decoded_same_way_turn" if c["way"] in inventory(db)[1] and c["reason"]=="unsupported_turn_relation" else c["reason"]
        ev=segment_evidence(c["sid"],c["u"],c["v"],c["fraction"],way_evidence(c["tags"],reason,vehicle,mass))
        if admitted(ev,mode) and c["meters"]>0.25:
            line=LineString([point,c["snapped"]])
            if any(line.relate_pattern(waters().geometries[i],"T********") for i in waters().query(line,predicate="intersects")):
                ev="water_separates_click"
        c.update(commonStrict=c["status"]=="allowed" and c["sid"] not in HELD,
                 roadAccessEvidence=ev,selectable=admitted(ev,mode))
    if any(c["selectable"] for c in res["options"]):
        res["diagnosis"]="confirmation_required"
    return res

