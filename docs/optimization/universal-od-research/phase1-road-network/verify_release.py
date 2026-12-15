"""Independent spatial-index completeness check and frozen input/output integrity."""
import csv
import gzip
import hashlib
import json
import numpy as np
from network import HERE, ROOT, XY, connect
import shapely

def digest(b):return hashlib.sha256(b).hexdigest()
def main():
    frozen=HERE/"baseline-v1"
    assert digest((frozen/"manifest.json").read_bytes())==(frozen/"manifest.sha256").read_text().split()[0]
    manifest=json.loads((frozen/"manifest.json").read_text())
    for name,h in manifest["files"].items():assert digest((frozen/name).read_bytes())==h,name
    for name in ("citywide-network.json","citywide-roads.geojson","regions.geojson"):
        assert gzip.decompress((frozen/(name+".gz")).read_bytes())==(ROOT/"web/public/geo"/name).read_bytes()
    old=json.load(gzip.open(frozen/"experiment.json.gz"))["records"]
    assert len(old)==192
    rows_by_track=[]
    for track in ("archive","explicit-v3"):
        rows=json.load(gzip.open(frozen/(track+".json.gz")))
        assert len(rows)==192
        for row,expected in zip(rows,old):
            assert row["request"]==(expected["input"] if track=="archive" else dict(expected["input"],searchVersion="event-label-v3"))
            for i,outcome in enumerate(row["outcomes"]):
                plan=outcome["plan"]
                if plan:
                    assert len(plan["timestamps"])==1+len(plan["edgeIds"])
                    assert digest(json.dumps(plan["edgeIds"],separators=(",",":")).encode())==plan["edgeHash"]
                if track=="archive":
                    original=expected["baseline"][i]
                    assert bool(plan)==bool(original)
                    if plan:assert all(original[k]==plan[k] for k in ("edgeHash","kg","km","seconds","depart","arrive","usage"))
        rows_by_track.append(rows)
    with connect() as db:
        assert db.execute("pragma quick_check").fetchone()[0]=="ok"
        data=np.asarray([tuple(r) for r in db.execute("select id,mask,ax,ay,bx,by from seg order by id")])
        lines=shapely.linestrings(data[:,2:].reshape((-1,2,2)))
        tree=shapely.STRtree(lines)
        locations=json.load(gzip.open(HERE/"od-candidates.json.gz"))
        max_error=0.
        for key,cs in locations.items():
            point=shapely.Point(XY.transform(*(float(x) for x in key.split(","))))
            ids=tree.query(point,predicate="dwithin",distance=75.)
            exact={sign*int(data[i,0]):point.distance(lines[i]) for i in ids for sign,bit in ((1,1),(-1,2)) if int(data[i,1])&bit}
            actual={c["direction"]*c["sid"]:c["meters"] for c in cs}
            assert actual.keys()==exact.keys(),key
            max_error=max([max_error]+[abs(exact[s]-d) for s,d in actual.items()])
        assert max_error<1e-6
    expected=list(csv.DictReader((HERE.parent/"od-inputs.csv").open(encoding="utf8")))
    old_ways={w["id"]:w["tags"] for w in json.load(gzip.open(frozen/"citywide-network.json.gz"))["ways"]}
    matched=missing=changed_dir=changed_level=0
    for row in expected:
        for side in ("origin","destination"):
            if row[side+"Source"]!="production":continue
            way,seq,orientation=row[side+"Ref"].split(":")
            group=[c for c in locations[row[side+"Lon"]+","+row[side+"Lat"]]
                   if c["way"]==int(way[4:]) and c["meters"]<=2]
            if not group:
                missing+=1
                continue
            matched+=1
            changed_dir+=not any(c["direction"]==(1 if orientation=="f" else -1) for c in group)
            changed_level+=any(any((old_ways[way].get(k) or "")!=(c[k] or "") for k in ("bridge","tunnel","layer","level")) for c in group)
    actual=list(csv.DictReader((HERE/"od-access-results.csv").open(encoding="utf-8-sig")))
    assert len(actual)==1188 and [r["id"] for r in expected]==[r["id"] for r in actual]
    assert digest((HERE.parent/"od-inputs.csv").read_bytes())=="254e5fbd795d68e599fbe7d34b47c2ebe74e4cdc2fcdda178632f61454f02bc2"
    summary=dict(trackRequests=[192,192],scenarioRecords=1152,odCount=len(actual),uniqueSearchPoints=len(locations),
        missingOrExtraIndexCandidates=0,maxProjectionDiscrepancyMeters=max_error,sqliteQuickCheck="ok",
        legacyWayEndpointsMatched=matched,legacyWayEndpointsUnmatched=missing,
        matchedLegacyDirectionDifferences=changed_dir,matchedLegacyStructureDifferences=changed_level)
    (HERE/"independent-check.json").write_text(json.dumps(summary,indent=2),"utf8")
    print(json.dumps(summary))
if __name__=="__main__":main()
