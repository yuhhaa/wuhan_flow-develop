import json
import os
import unittest
from types import SimpleNamespace
from pathlib import Path
import gps
from research import extract_pairs


def low(a,b,space=True,left=False,right=False):
    return SimpleNamespace(first_id=a,last_id=b,space_pass=space,left_censored=left,right_censored=right)


class ReviewTests(unittest.TestCase):
    def test_no_pair_across_bad_stop_or_unknown_movement(self):
        pos={i:i for i in range(10)}
        stops=[low(0,1),low(3,4,False),low(6,7)]
        pairs,bad=extract_pairs(0,stops,pos,["MOVING"]*10)
        self.assertFalse(pairs);self.assertEqual(bad["dispersed_stop"],2)
        pairs,_=extract_pairs(0,[low(0,1,right=True),low(6,7)],pos,["MOVING"]*10)
        self.assertFalse(pairs)
        pairs,_=extract_pairs(0,[low(0,1),low(6,7)],pos,["UNKNOWN"]*10)
        self.assertFalse(pairs)

    def test_frozen_private_evidence(self):
        path=Path(os.environ["WF_REVIEW_DIR"]).resolve()
        self.assertTrue(path.is_relative_to(gps.PRIVATE.resolve()))
        read=lambda n:json.loads((path/n).read_text(encoding="utf8"))
        tracks=read("tracks.json");roads=read("roads.json");review=read("review.json")
        self.assertEqual(review["source"],"registered_private_sample")
        self.assertEqual(review["alignment"],"unverified")
        self.assertEqual(review["verifiedHistoricalRoutes"],0)
        stats=review["roadIntervals"]
        self.assertEqual(stats["intervals"],sum(v for k,v in stats.items() if k!="intervals"))
        self.assertEqual(stats["matched"],sum(map(len,roads["matched"])))
        self.assertEqual(sum(review["odInference"].values()),len(tracks["candidates"]))
        for trace,parts in zip(tracks["tracks"],roads["matched"]):
            self.assertEqual(len(trace["times"]),len(trace["restored"]))
            for part in parts:
                self.assertEqual(part["to"],part["from"]+1)
                self.assertGreater(trace["times"][part["to"]],trace["times"][part["from"]])
        for c,r in zip(tracks["candidates"],roads["routes"]):
            self.assertGreater(c["end"],c["start"]+1)
            self.assertEqual(c["source"],"candidate_od_from_b4_low_events")
            self.assertEqual(r["source"],"routed_from_candidate_od")
            self.assertEqual(bool(r["path"]),r["status"]=="routed")
        for replay in review["replays"]:
            self.assertGreater(replay["framesDecoded"],1)
            self.assertTrue((path/replay["file"]).is_file())
if __name__=="__main__":unittest.main()
