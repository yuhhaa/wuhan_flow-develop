"""Audit the exact OSM node tags behind the Phase 2.1 isolation list."""
import hashlib
import json
from study import HERE,network
import osmium

class Inventory(osmium.SimpleHandler):
    def __init__(self,held):
        super().__init__()
        self.held=held
        self.nodes={}

    def node(self,n):
        if n.id in self.held or n.tags.get("highway") in {"turning_circle","turning_loop"}:
            self.nodes[n.id]=dict(tags=dict(n.tags),lon=n.location.lon,lat=n.location.lat)

if __name__=="__main__":
    with network.SOURCE.open("rb") as f:
        assert hashlib.file_digest(f,"sha256").hexdigest()=="af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8"
    held=set(json.loads((HERE/"node-holds.json").read_text("ascii")))
    inv=Inventory(held)
    inv.apply_file(str(network.SOURCE))
    assert held<=inv.nodes.keys()
    (HERE/"source-nodes.json").write_text(json.dumps(inv.nodes,sort_keys=True,ensure_ascii=False),"utf8")
    from collections import Counter
    print(Counter((n["tags"].get("barrier"),n["tags"].get("traffic_sign"),n["tags"].get("access"),n["tags"].get("motor_vehicle")) for n in inv.nodes.values()).most_common(30))

