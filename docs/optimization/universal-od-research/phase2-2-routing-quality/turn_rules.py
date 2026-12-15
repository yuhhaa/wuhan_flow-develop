"""Decode complete same-way U-turn relations. Incomplete/qualified members remain isolated."""
import json
from functools import lru_cache

@lru_cache(8)
def inventory(db):
    decoded={};unknown=set();known=set()
    for row in db.execute("select * from restriction where supported=0"):
        members=json.loads(row["members"]);tags=json.loads(row["tags"])
        f=row["from_way"];v=row["via_node"];t=row["to_way"];rule=row["rule"]
        full=(f is not None and v is not None and f==t and rule in {"only_u_turn","no_u_turn"} and
              tags=={"restriction":rule,"type":"restriction"} and sorted(members)==sorted([["w",f,"from"],["n",v,"via"],["w",t,"to"]]))
        if full:
            decoded[f,v]=rule;known.add(f)
        else:unknown.update(w for kind,w,_ in members if kind=="w")
    return decoded,known-unknown,unknown

def turn_mask(net,a,b):
    from access import turning_nodes
    import numpy as np
    reversal=(net.u[a]==net.v[b])
    legal=~reversal|((a//2==b//2)&np.isin(net.v[a],list(turning_nodes())))
    for (way,node),rule in inventory(net.db)[0].items():
        at=(net.v[a]==node)&(net.s["way"][a//2]==way)
        uturn=(a[at]//2==b[at]//2)&reversal[at]
        if rule=="only_u_turn":legal[at]=uturn
        else:legal[at]&=~uturn
    for rule,f,via,t in net.db.execute("select rule,from_way,via_node,to_way from restriction where supported=1"):
        at=(net.v[a]==via)&(net.s["way"][a//2]==f)
        legal[at]&=((net.s["way"][b[at]//2]==t)==rule.startswith("only_"))
    return legal

