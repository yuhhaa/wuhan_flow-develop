"""Fresh-process readback, identity-free summary for the local test."""
import hashlib
import json
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sample=ROOT/"private/private-test-data/real-gps-sample"
sys.path.insert(0,"D:/school/车流/专利/11.7/dependencies")
import duckdb
import numpy as np
run=Path(json.loads((sample/"runtime_location.json").read_text(encoding="utf8"))["run"])
restored=ROOT/"private/competition"/json.loads((sample/"independent_restore.json").read_text(encoding="utf-8-sig"))["file"]
with duckdb.connect(config={"threads":1}) as db:
    a=db.execute("select * from read_parquet(?)",[str(run/"canonical-uncompressed.parquet")]).fetchdf()
    b=db.execute("select * from read_parquet(?)",[str(restored)]).fetchdf()
assert len(a)==len(b)
for key in ("obs_id","vehicle","fragment","t_us","speed_valid"):
    assert np.array_equal(a[key].to_numpy(),b[key].to_numpy())
error=np.linalg.norm(a[["x_m","y_m"]].to_numpy()-b[["x_m","y_m"]].to_numpy(),axis=1)
quality=json.loads((sample/"quality.json").read_text(encoding="utf8"))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(quality["source"])==quality["sourceSha256"]
assert sha(quality["original"])==quality["originalSha256"]
manifest=json.loads((sample/"local-manifest.json").read_text(encoding="utf8"))
assert manifest["sha256"]==sha(sample/"real_gps_import.json")
assert manifest["additionalFiles"][0]["sha256"]==sha(sample/"real_gps_gap_import.json")
report={"restoredPointCount":len(b),"sameIdentityOrderAndMicrosecondTime":True,"maxTimeErrorUs":int(np.max(np.abs(a.t_us-b.t_us))),"positionP95NumericProjectedM":float(np.quantile(error,.95)),"positionMaxNumericProjectedM":float(error.max()),"sourceFileHashesUnchanged":True,"bothImportFilesMatchLocalManifest":True,"crs":"unverified"}
(sample/"independent_verification.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
print(json.dumps(report))
