import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import gps

class InputContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import pandas as pd
        cls.pd=pd

    def test_mapping_gzip_units_and_speed_mask(self):
        with tempfile.TemporaryDirectory(dir=gps.PRIVATE) as d:
            folder=Path(d)
            path=folder/"source.csv.gz"
            frame=self.pd.DataFrame({"anonymous":["demo-a","demo-b"],"t_us":[1000,2000],"lon":[114,114.1],"lat":[30,30.1],"segment":[1,1],"usable":["false","true"],"speed":[None,10]})
            frame.to_csv(path,index=False)
            mapping=folder/"mapping.json"
            mapping.write_text('{"anonymous":"vehicle"}')
            out=gps.read_import(argparse.Namespace(input=path,mapping=mapping,time_unit="ms",speed_unit="m/s"),self.pd,None)
            self.assertEqual(out.t_us.tolist(),[1000000,2000000])
            self.assertEqual(out.usable.tolist(),[False,True])
            self.assertEqual(out.speed.iloc[1],36)
            self.assertTrue(self.pd.isna(out.speed.iloc[0]))
            self.assertEqual(out.vehicle.tolist(),[0,1])

    def call(self,*args):
        return subprocess.run([sys.executable,"-B",str(Path(gps.__file__).resolve()),*map(str,args)],env={**os.environ,"PYTHONIOENCODING":"utf-8"},capture_output=True,encoding="utf8")

    def test_publish_guard(self):
        self.assertNotEqual(self.call("--registered","--publish-synthetic").returncode,0)
        self.assertNotEqual(self.call("--choose","--publish-synthetic").returncode,0)

    def test_index_contract_and_query(self):
        runs=[p.parent for p in gps.PRIVATE.glob("gps-*/summary.json") if json.loads(p.read_text(encoding="utf8"))["source"]=="synthetic_20261119"]
        self.assertTrue(runs,"Run the synthetic experiment first")
        run=runs[0]
        ref=json.loads((run/"summary.json").read_text(encoding="utf8"))["windows"]["0"]["low"]
        start=1795046400000000
        query=self.call("--run",run,"--start",start,"--end",start+3600000000)
        self.assertEqual(query.returncode,0,query.stderr)
        self.assertEqual(json.loads(query.stdout)["count"],ref)
        self.assertEqual(json.loads(query.stdout)["body_points_decoded"],0)
        restored=self.call("--run",run,"--restore","B4")
        self.assertEqual(restored.returncode,0,restored.stderr)
        output=json.loads(restored.stdout)
        self.assertEqual(output["observations"],12287)
        self.assertTrue((gps.PRIVATE/output["file"]).is_file())
        with tempfile.TemporaryDirectory(dir=gps.PRIVATE) as folder:
            cfg=Path(folder)/"changed.json"
            cfg.write_text('{"version":"changed"}')
            self.assertNotEqual(self.call("--run",run,"--contract",cfg).returncode,0)
        self.assertNotEqual(self.call("--run",run,"--start",start,"--end",start).returncode,0)

if __name__=="__main__":
    unittest.main()
