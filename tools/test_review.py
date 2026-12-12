"""Synthetic counterexamples for the motion review and clip exporter."""
import copy
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from motion import compare, dump, read


class ReviewTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.take = dict(width=200, height=100, fps=30, frames=[
            dict(frame=i, cut=i in (0, 12), points=dict(shoulder=[.4,.4], elbow=[.6,.4]))
            for i in range(24)])
        self.ref = self.root/"ref.json"
        self.trial = self.root/"trial.json"
        self.mapping = self.root/"map.json"
        dump(self.ref, self.take)
        dump(self.mapping, {"arm":{"child":"hand", "from":"shoulder", "to":"elbow"}})

    def test_bad_shot_hidden_by_average(self):
        baseline = copy.deepcopy(self.take)
        for row in baseline["frames"][:12]:
            row["points"]["elbow"][1] += .2
        dump(self.trial, baseline)
        old = compare(self.ref,self.trial,self.root/"old", mapping=self.mapping)
        self.take["frames"][18]["points"]["elbow"][1] += .1
        dump(self.trial,self.take)
        args = [self.ref,self.trial,self.root/"new", self.root/"old/score.json",self.mapping]
        new = compare(*args)
        self.assertLess(new["mean"],old["mean"])
        self.assertLess(new["p95"],old["p95"])
        self.assertFalse(new["improved"])
        scopes = {r["scope"] for r in new["regressions"]}
        self.assertTrue({"shots/12","travel/elbow"} <= scopes)
        self.assertAlmostEqual(new["directions"]["arm"]["peak"],14.03624,places=4)
        with self.assertRaises(FileExistsError):
            compare(*args)
        self.assertIn("motion review",(self.root/"new/review.html").read_text().lower())
        run = subprocess.run([sys.executable,Path(__file__).with_name("motion.py"),"compare",
            self.ref,self.trial,self.root/"gate","--baseline",args[3],"--mapping",self.mapping,"--gate"],
            capture_output=True)
        self.assertEqual(run.returncode,2)
        self.assertTrue((self.root/"gate/score.json").is_file())

    def test_cuts_and_gaps(self):
        for row in self.take["frames"][12:]:
            row["points"]["elbow"][0] += .1
        self.take["frames"][8]["estimated"] = ["elbow"]
        self.take["frames"][9]["cut"] = True
        dump(self.trial,self.take)
        report = compare(self.ref,self.trial,self.root/"review")
        self.assertEqual(report["trackingGaps"],[dict(frame=8,joint="elbow",reason="estimated")])
        self.assertEqual(report["measured"]["observations"],47)
        self.assertEqual(report["travel"]["shoulder"]["observations"],22)
        self.assertEqual(report["travel"]["elbow"]["mean"],4/22)
        self.assertEqual(report["cutMismatch"],[9])
        self.assertEqual(report["worstMeasured"][0]["frame"],12)
        for lo,hi,_ in report["next"]["inspect"]:
            self.assertFalse(lo < 12 <= hi)

    def test_invalid_reference(self):
        self.take["frames"][0]["points"]["elbow"] = [1.01,0]
        dump(self.trial,self.take)
        with self.assertRaisesRegex(ValueError,"elbow"):
            compare(self.trial,self.ref,self.root/"bad")

    def test_no_flip_at_antipode(self):
        for i,row in enumerate(self.take["frames"]):
            row["points"]["elbow"] = [.2,.4 if i%2 else .39998]
        dump(self.trial,self.take)
        data = json.dumps({"asset":{"version":"2.0"},"nodes":[{"name":"arm","children":[1]},
                           {"name":"hand","translation":[1,0,0]}]}).encode()
        data += b" "*(-len(data)%4)
        rig = self.root/"rig.glb"
        rig.write_bytes(struct.pack("<4s4I",b"glTF",2,20+len(data),len(data),0x4e4f534a)+data)
        clip = self.root/"clip.json"
        subprocess.run(["node",Path(__file__).with_name("motion_clip.mjs"),self.trial,rig,self.mapping,clip],check=True)
        q = np.array(read(clip)["tracks"][0]["values"]).reshape(-1,4)
        # A rest-based solve flips between the fallback Y axis and Z here.
        self.assertTrue(np.all(np.sum(q[1:]*q[:-1],axis=1) > .999))


if __name__ == "__main__":
    unittest.main()
