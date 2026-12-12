"""Offline integration test. Generates its own clip and minimal GLB in a temp dir."""
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest

import cv2 as cv
import numpy as np
from motion import compare, dump, read, track


class MotionTest(unittest.TestCase):
    def test_pipeline(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            movie = base / "demo.avi"
            writer = cv.VideoWriter(str(movie), cv.VideoWriter_fourcc(*"MJPG"), 25, (160,120))
            self.assertTrue(writer.isOpened())
            for i in range(16):
                frame = np.zeros((120,160,3), np.uint8)
                for x,y in [(40,40),(100,40+2*i)]:
                    cv.rectangle(frame,(x-6,y-6),(x+6,y+6),(255,255,255),-1)
                writer.write(frame)
            writer.release()
            keys = base / "keys.json"
            dump(keys, {"cuts":[10], "keys":{"0":{"a":[.25,1/3],"b":[.625,1/3]},
                        "12":{"a":[.25,1/3],"b":[.625,64/120]}, "14":{"b":None}}})
            rows = track(movie, base/"ref", keys)["frames"]
            self.assertAlmostEqual(rows[7]["points"]["b"][1],54/120,places=2)
            self.assertEqual(rows[10]["points"], {})
            self.assertNotIn("b",rows[14]["points"])
            ref = base/"ref"/"motion.json"
            bad = read(ref)
            bad["frames"][2]["points"].pop("b")
            bad["frames"][4]["estimated"] = ["a"]
            dump(base/"bad.json",bad)
            before = compare(ref,base/"bad.json",base/"first")
            self.assertEqual(before["missing"],2)
            review = base/"images"
            compare(ref,base/"bad.json",review,reference_video=movie,candidate_video=movie)
            self.assertEqual(len(list(review.glob("*.jpg"))),32)
            self.assertNotIn("__DATA__", (review/"review.html").read_text(encoding="utf8"))
            self.assertTrue(compare(ref,ref,base/"next",base/"first"/"score.json")["improved"])
            self.assertFalse(compare(ref,base/"bad.json",base/"last",base/"next"/"score.json")["improved"])
            bad["fps"] = 60
            dump(base/"bad.json",bad)
            with self.assertRaises(ValueError):
                compare(ref,base/"bad.json",base/"invalid")
            dump(base/"map.json",{"arm":{"child":"hand","from":"a","to":"b"}})
            data = json.dumps({"asset":{"version":"2.0"},"nodes":[{"name":"arm","children":[1]},
                               {"name":"hand","translation":[1,0,0]}]}).encode()
            data += b" "*(-len(data)%4)
            rig = base/"demo.glb"
            rig.write_bytes(struct.pack("<4s4I",b"glTF",2,20+len(data),len(data),0x4e4f534a)+data)
            clip = base/"demo.json"
            subprocess.run(["node",Path(__file__).with_name("motion_clip.mjs"),ref,rig,base/"map.json",clip],check=True)
            quats = np.array(read(clip)["tracks"][0]["values"]).reshape(-1,4)
            self.assertEqual(len(quats),16)
            self.assertLess(quats[7,2],-.08)
            np.testing.assert_allclose(quats[10],[0,0,0,1],atol=1e-6)
            np.testing.assert_allclose(np.linalg.norm(quats,axis=1),1,atol=1e-6)

    def test_estimates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            movie = root/"blank.avi"
            w = cv.VideoWriter(str(movie), cv.VideoWriter_fourcc(*"MJPG"), 24, (100,100))
            for _ in range(7):
                w.write(np.zeros((100,100,3), np.uint8))
            w.release()
            dump(root/"keys.json",{"maxGap":3,"cuts":[3],"keys":{"0":{"p":[.1,.1]},
                 "2":{"p":[.3,.3]},"4":{"p":[.5,.5]},"5":{"p":None},"6":{"p":[.7,.7]}}})
            rows = track(movie,root,root/"keys.json")["frames"]
            self.assertEqual(rows[1]["estimated"],["p"])
            self.assertAlmostEqual(rows[1]["points"]["p"][0],.2)
            self.assertFalse(rows[3]["points"])
            self.assertFalse(rows[5]["points"])


if __name__ == "__main__":
    unittest.main()
