"""All 1,188 OD, original denominator. Structural witnesses are deliberately separate from confirmed access."""
import csv
import gzip
import json
from collections import Counter
from functools import lru_cache
from itertools import product
from network import HERE, ROOT, SOURCE, XY, connect, choices, diagnosis
from topology import Topology
import osmium
import shapely
from shapely.geometry import shape, LineString
from shapely.ops import transform

class SourceAudit(osmium.SimpleHandler):
    """Second decoder of source way geometry, structure and directional tags."""
    def __init__(self, wanted):
        super().__init__();self.wanted=wanted;self.ways={}
    def way(self,w):
        if w.id in self.wanted:
            self.ways[w.id]=(dict(w.tags),[(n.ref,n.lon,n.lat) for n in w.nodes])

def source_errors(src,c):
    tags,nodes=src[c["way"]]
    ow=tags.get("oneway")
    if ow is None:ow="yes" if tags["highway"]=="motorway" or tags.get("junction")=="roundabout" else "no"
    dirs={"yes":(1,),"true":(1,),"1":(1,),"-1":(-1,),"reverse":(-1,),
          "no":(-1,1),"false":(-1,1),"0":(-1,1)}.get(ow,())
    direction_error=c["direction"] not in dirs
    level_error=any(tags.get(k,"")!=c[k] for k in ("bridge","tunnel","layer")) or tags.get("level")!=c["level"]
    i=c["seq"]
    geometry_error=(i+1>=len(nodes) or c["u"]>0 and c["u"]!=nodes[i][0] or c["v"]>0 and c["v"]!=nodes[i+1][0])
    return direction_error,level_error,geometry_error

def reference_candidates(candidates,row,side):
    ref=row[side+"Ref"];src=row[side+"Source"]
    if src=="production":
        wid=int(ref.split(":")[0].split("-")[1])
        return [c for c in candidates if c["way"]==wid and c["meters"]<=2]
    if src=="research-node":
        node=int(ref)
        return [c for c in candidates if node in (c["u"],c["v"]) and c["meters"]<=2]
    return []

def find_pair(graph,a,b):
    return next(((x,y) for x,y in product(a,b) if graph.reaches(x,y)),None)

def main():
    db=connect()
    data=list(csv.DictReader((HERE.parent/"od-inputs.csv").open(encoding="utf8")))
    assert len(data)==1188
    motor=Topology(db,False); strict=Topology(db,True)
    @lru_cache(None)
    def lookup(lon,lat):return choices(db,float(lon),float(lat))
    ends={}
    wanted=set()
    for r in data:
        for side in ("origin","destination"):
            pts=lookup(r[side+"Lon"],r[side+"Lat"])
            wanted.update(c["way"] for c in pts)
            ends[r["id"],side]=pts
    source=SourceAudit(wanted);source.apply_file(str(SOURCE),locations=True,idx="flex_mem")
    stats=Counter();rows=[];cross_records=[]
    water_file=ROOT/"tmp/terrain-water-audit/osm.geojson.gz"
    with gzip.open(water_file,"rt",encoding="utf8") as f:features=json.load(f)["features"]
    river_aliases={"长江":{"长江"},"汉江":{"汉江","汉水"}}
    rivers={name:shapely.union_all([transform(XY.transform,shape(f["geometry"])) for f in features
        if f["properties"].get("name") in aliases and f["properties"].get("waterway")=="river"]) for name,aliases in river_aliases.items()}
    if any(g.is_empty for g in rivers.values()):raise ValueError("missing independent river axis")
    @lru_cache(32768)
    def details(sid):
        return db.execute("select s.*,w.bridge,w.tunnel from seg s join way w on w.id=s.way where s.id=?",(abs(sid),)).fetchone()
    turns={}
    for rule,f,v,t in db.execute("select rule,from_way,via_node,to_way from restriction where supported=1"):
        turns.setdefault((f,v),[]).append((rule,t))
    for r in data:
        row={"id":r["id"],"pair":r["pair"],"stratum":r["stratum"],"vehicleClass":r["vehicleClass"]}
        pools=[];matches=[];permitted=[]
        for side in ("origin","destination"):
            cs=ends[r["id"],side]; raw_m=[c for c in cs if motor.index(c)>=0]
            m=reference_candidates(raw_m,r,side); s=[c for c in cs if c["status"]=="allowed"]
            audit=[source_errors(source.ways,c) for c in cs]
            errors=[sum(x[k] for x in audit) for k in range(3)]
            for key,num in zip(("dirErrors","layerErrors","nodeRefErrors"),errors):stats[key]+=num
            stats["sourceComparisonCount"]+=len(cs)
            row.update({side+"District":r[side+"District"],side+"Ref":r[side+"Ref"],side+"Lon":r[side+"Lon"],side+"Lat":r[side+"Lat"],
              side+"RawCandidates":len(cs),side+"MotorCandidates":len(raw_m),side+"StrictCandidates":len(s),side+"ReferenceMatched":len(m),
              side+"Diagnosis":diagnosis(db,float(r[side+"Lon"]),float(r[side+"Lat"]),cs),
              side+"DirectionErrors":errors[0],side+"LevelErrors":errors[1],side+"NodeRefErrors":errors[2]})
            pools.append(raw_m);matches.append(m);permitted.append(s)
        row["bothMappedMotor"]=int(all(pools));row["bothStrictAvailable"]=int(all(permitted))
        row["bothReferenceMatched"]=int(all(matches))
        row["structuralPairExists"]=int(bool(find_pair(motor,*pools)))
        strict_pair=find_pair(strict,*permitted)
        row["strictPairExists"]=int(bool(strict_pair))
        row["strictReferencePairExists"]=int(bool(find_pair(strict,*[[c for c in cs if c["status"]=="allowed"] for cs in matches])))
        row["connectivityReason"]=("requires_user_confirmation" if strict_pair else
            "strict_network_disconnected" if all(permitted) else "permission_or_road_missing")
        row["crossCheck"]=""
        if r["stratum"]=="three-towns-cross-bank":
            river="长江" if "武昌区" in (r["originDistrict"],r["destinationDistrict"]) else "汉江"
            pair=find_pair(motor,*matches);path=motor.witness(*pair) if pair else []
            crossings=[];errors=[];previous=None
            for i,signed in enumerate(path):
                seg=details(signed);u,v=(seg["u"],seg["v"]) if signed>0 else (seg["v"],seg["u"])
                if previous:
                    prev_way,prev_u,prev_v=previous
                    if prev_v!=u or prev_u==v:errors.append("adjacency")
                    for rule,target in turns.get((prev_way,u),[]):
                        if (seg["way"]==target)==rule.startswith("no_"):errors.append("turn")
                previous=seg["way"],u,v
                a,b=(0.,1.) if signed>0 else (1.,0.)
                if i==0:a=pair[0]["fraction"]
                if i==len(path)-1:b=pair[1]["fraction"]
                pts=[(seg["ax"]+t*(seg["bx"]-seg["ax"]),seg["ay"]+t*(seg["by"]-seg["ay"])) for t in (a,b)]
                if (seg["bridge"] not in ("","no") or seg["tunnel"] not in ("","no")) and LineString(pts).intersects(rivers[river]):
                    crossings.append((signed,seg["way"]))
            outcome="registered_structure_crosses_river" if crossings and not errors else "path_without_verified_crossing" if path else "no_reference_path"
            row["crossCheck"]=outcome
            cross_records.append(dict(id=r["id"],river=river,structuralOnly=True,origin=pair[0] if pair else None,
                destination=pair[1] if pair else None,segmentSequence=path,crossings=crossings,errors=errors,outcome=outcome))
        rows.append(row)
    with (HERE/"od-access-results.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=rows[0].keys());writer.writeheader();writer.writerows(rows)
    with gzip.open(HERE/"od-candidates.json.gz","wt",encoding="utf8") as f:
        unique={(r[k+"Lon"],r[k+"Lat"]) for r in data for k in ("origin","destination")}
        json.dump({",".join(k):lookup(*k) for k in sorted(unique)},f,ensure_ascii=False,separators=(",",":"))
    with gzip.open(HERE/"crossings.json.gz","wt",encoding="utf8") as f:json.dump(cross_records,f,ensure_ascii=False)
    for k in ("bothMappedMotor","bothStrictAvailable","bothReferenceMatched","structuralPairExists","strictPairExists","strictReferencePairExists"):
        stats[k]=sum(r[k] for r in rows)
    stats.update(dict(rows=len(rows),endpoints=2*len(rows),motorStates=len(motor.u),strictStates=len(strict.u),
        motorStrongComponents=motor.count,strictStrongComponents=strict.count,
        xinzhouOrigins=sum(r["originDistrict"]=="新洲区" for r in rows),
        xinzhouMotor=sum(r["originDistrict"]=="新洲区" and r["originMotorCandidates"]>0 for r in rows),
        xinzhouReference=sum(r["originDistrict"]=="新洲区" and r["originReferenceMatched"]>0 for r in rows),
        crossChecked=len(cross_records),crossPassed=sum(r["outcome"]=="registered_structure_crosses_river" for r in cross_records)))
    (HERE/"od-summary.json").write_text(json.dumps(dict(stats),indent=2),"utf8")
    print(stats,flush=True)
if __name__=="__main__":main()

