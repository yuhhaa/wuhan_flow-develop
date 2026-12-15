"""Recover constrained source nodes, including those on roads without truck tags."""
import hashlib
import json
from study import HERE, network
import osmium

class Nodes(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.held = set()

    def node(self, node):
        keys = {t.k.split(":")[0] for t in node.tags}
        if keys.intersection((*network.LIMIT, *network.ACCESS, "goods", "barrier", "traffic_sign", "permit", "locked", "construction")):
            self.held.add(node.id)

if __name__ == "__main__":
    with network.SOURCE.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    with network.connect() as db:
        expected = json.loads(db.execute("select value from meta where key='pbf_sha256'").fetchone()[0])
    if expected != digest:
        raise ValueError("PBF does not match the graph")
    handler = Nodes()
    handler.apply_file(str(network.SOURCE))
    (HERE / "node-holds.json").write_text(json.dumps(sorted(handler.held)), "ascii")
    print(len(handler.held), "constrained source nodes")

