from contracts import *
from service import Worker,digest
from study import normalize,VERSION

def main():
    w=Worker();out=[];store={}
    for row in read(CASES/"unproved.csv"):
        case=row["id"];q=request(case);r=w.run(q,budget=950000,use_offline=False)
        s=r["scenarios"]["S1"];route=s["routes"][0];qual=s["quality"]
        edges=[e["sid"]*e["direction"] for e in route["edges"]]
        store[digest(normalize(q))]=dict(version=VERSION,native=r["nativeSha256"],graph=r["graphSha256"],
            requestHash=r["requestSha256"],edges=edges,meters=route["meters"],witness=route["witnessSha256"],lower=qual["lower"],upper=qual["upper"],proved=qual["provedInScope"],
            resource=qual["resourceSearch"],event=qual["eventProof"],termination=qual["termination"])
        out.append(dict(id=case,oldM=row["meters"],meters=route["meters"],saving=float(row["meters"])-route["meters"],
                        lower=qual["lower"],upper=qual["upper"],proved=qual["provedInScope"],gap=qual["gap"],
                        ms=qual["elapsedMs"],termination=qual["termination"],resource=json.dumps(qual["resourceSearch"],ensure_ascii=False)))
        print(case,round(route["meters"],2),qual["provedInScope"],flush=True)
    write(E/"offline-26.csv",out);dump(E/"offline-certificates.json",store)
    import hashlib
    (E/"offline.sha256").write_text(hashlib.sha256((E/"offline-certificates.json").read_bytes()).hexdigest(),"ascii")
if __name__=="__main__":main()

