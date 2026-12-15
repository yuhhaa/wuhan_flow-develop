from contracts import *
from access import options
from service import Worker
from citygraph import Trip
from study import normalize

def main():
    w=Worker();records=[];evidence=[];a_rows=baseline()
    cases=read(CASES/"disconnected.csv")
    priorities=[667,668,1063,1064,1155,1156,65,66,1175,1176]
    cases.sort(key=lambda r:priorities.index(int(r["id"][2:])) if int(r["id"][2:]) in priorities else 99)
    folder=E/"C-witnesses";folder.mkdir(exist_ok=True)
    for j,row in enumerate(cases):
        case=row["id"];q=normalize(request(case));opts=[options(w.db,q[k]["point"],q["mode"],q["vehicle"],q["massT"])["options"] for k in ("origin","destination")]
        picks=[next(c for c in choices if (c["sid"],c["direction"])==(q[k]["sid"],q[k]["direction"])) for k,choices in zip(("origin","destination"),opts)]
        graph=w.diagnostics(q);fixed=w.run(q,diagnose=False);sc=fixed["scenarios"].get("S1",{})
        info=graph.record(*picks);available=bool(sc.get("routes"))
        assert info["layers"]["access"]==(fixed["status"]=="evaluated")
        alt={"alternative":None,"attempts":0,"reachPairs":0}
        if not available:
            alt,reply=graph.candidates(w,q,picks,limit=24)
            if reply:dump(folder/(case+".json.gz"),reply)
        changed=alt["alternative"]
        # The model's no-immediate-reversal default has no legal sign evidence.
        # Only classify a real restriction when necessary local source evidence is decisive.
        stage=info["stage"];classification="图中物理连接缺失" if stage=="physical" else "证据不足" if stage=="access" else "模型转向限制" if stage=="turns" else "已登记单向限制" if stage=="direction" else "构图修复后可达"
        if info["knownDenialsAloneDisconnect"]:classification="已登记准入禁止"
        ev=dict(id=case,reverse=row["reverseId"],A=dict(status=a_rows[case]["status"],picks=picks),B=dict(status=sc.get("status",fixed["status"]),
                picks=picks,connectivity=info),C=alt,candidates=opts,classification=classification)
        evidence.append(ev)
        result=dict(id=case,pair=row["pair"],reverseId=row["reverseId"],reverseA=row["reverseStatus"],A=a_rows[case]["status"],
            originSid=picks[0]["sid"],originSign=picks[0]["direction"],originFraction=picks[0]["fraction"],
            destinationSid=picks[1]["sid"],destinationSign=picks[1]["direction"],destinationFraction=picks[1]["fraction"],
            B=ev["B"]["status"],classification=classification,**info["layers"],forwardStates=info["forwardStates"],reverseStates=info["reverseStates"],
            C="verified_feasible" if changed else "fixed_feasible" if available else "untested_remainder" if not alt.get("exhausted") else "no_verified_reselection",
            reachPairs=alt["reachPairs"],tested=alt["attempts"],Cmeters=changed["meters"] if changed else None,
            Cidentity=json.dumps([(c["sid"],c["direction"],c["fraction"]) for c in changed["snaps"]]) if changed else None)
        records.append(result)
        if j%30==0:print(j+1,case,result["B"],result["C"],flush=True)
    write(E/"ABC-disconnected.csv",records);dump(E/"connectivity-detail.json.gz",evidence)
if __name__=="__main__":main()

