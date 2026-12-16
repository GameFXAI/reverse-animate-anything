import json
import struct
import unittest
from clip_glb import embed


def rig(nodes):
    doc = dict(asset=dict(version='2.0'), nodes=nodes, buffers=[dict(byteLength=4)])
    meta = json.dumps(doc).encode()
    meta += b' '*(-len(meta) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 32+len(meta), len(meta), b'JSON') +
            meta + struct.pack('<I4s', 4, b'BIN\0') + b'keep')


class ClipTest(unittest.TestCase):
    def setUp(self):
        self.rig = rig([dict(name='hand')])
        self.track = dict(name='hand.quaternion', times=[0, .5], values=[0,0,0,1, 0,1,0,0])

    def test_roundtrip(self):
        encoded = embed(self.rig, dict(tracks=[self.track]))
        size = struct.unpack_from('<I', encoded, 12)[0]
        doc = json.loads(encoded[20:20+size])
        binary = encoded[28+size:]
        self.assertEqual(len(encoded), struct.unpack_from('<I', encoded, 8)[0])
        self.assertEqual(binary[:4], b'keep')
        self.assertEqual(struct.unpack_from('<8f', binary, 12), tuple(self.track['values']))
        self.assertEqual(doc['animations'][0]['channels'][0]['target'], dict(node=0, path='rotation'))

    def test_invalid_tracks(self):
        for bad in [dict(times=[1, 0]), dict(values=[0]*8), dict(name='foot.quaternion')]:
            with self.assertRaises(ValueError):
                embed(self.rig, dict(tracks=[{**self.track, **bad}]))
        with self.assertRaises(ValueError):
            embed(self.rig, dict(tracks=[self.track, self.track]))
