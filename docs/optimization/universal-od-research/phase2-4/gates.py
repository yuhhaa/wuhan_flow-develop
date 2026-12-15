"""Gate evidence affects the explicitly hypothetical mode only."""
from local import *
from functools import lru_cache
import json

FOCUS={6314640882:"OD0290",4742253119:"OD0445",1140523187:"OD0446",11240777076:"OD0877"}
@lru_cache(1)
def ledger():
    previous=load(OLD/"source-nodes.json")
    d=ro(DB);rows={}
    for n,encoded in d.execute("select id,tags from node where hold order by id"):
        t=json.loads(encoded);old=previous.get(str(n),{}).get("tags")
        barrier=t.get("barrier")
        permitted={"yes","permissive","designated"}
        simple=set(t)<={"name","name:zh","name:en","barrier","motor_vehicle","access","vehicle","bicycle","foot","locked","source","ref"}
        explicit=(t.get("motor_vehicle") in permitted and all(t.get(k,"yes") in permitted for k in ("access","vehicle")))
        if barrier in {"block","bollard","cycle_barrier","obstacle"}:state="A_physical_obstacle_mapped"
        elif any(t.get(k) in {"no","private","agricultural","forestry"} for k in ("access","hgv","goods","vehicle","motor_vehicle")):state="B_restricted"
        elif barrier:state="D_gate_pending"
        else:state="C_insufficient_or_qualified"
        simulate=bool(state=="D_gate_pending" and barrier in {"gate","lift_gate","entrance"} and old==t and simple and explicit and t.get("locked","no")=="no")
        rows[n]=dict(node=n,case=FOCUS.get(n,""),state=state,oldTags=json.dumps(old,ensure_ascii=False),newTags=encoded,identical=int(old==t),
            generalMotorEvidence=t.get("motor_vehicle",""),hgv=t.get("hgv","unknown"),strictHold=1,simulationHold=int(not simulate),
            physicalObservation="OSM mapped; site operation unknown",basis="two snapshots, explicit motor_vehicle, simple unlocked gate; truck permission pending" if simulate else "no supported exception")
    d.close()
    return rows

def report():
    d=ro(DB);rows=list(ledger().values())
    incident={n:[] for n in ledger()}
    for sid,w,u,v,mask in d.execute("select s.id,s.way,s.u,s.v,w.mask from seg s join way w on w.id=s.way"):
        for n in (u,v):
            if n in incident:incident[n].append([sid,w,u,v,mask])
    for row in rows:
        row["adjacentSegWayUVMask"]=json.dumps(incident[row["node"]])
        row["oldWitnessCrosses"]=None
        if row["case"]:
            edges=load(HISTORY/"witnesses/old"/(row["case"]+"-simulation.json.gz"))["scenarios"]["S1"][0]["edges"]
            row["oldWitnessCrosses"]=int(row["node"] in {e["to"] for e in edges[:-1]})
    write(HERE24/"gate-node-review.csv",rows)
    print(len(rows),"held",sum(not r["simulationHold"] for r in rows),"conditional simulation")

if __name__=="__main__":report()

