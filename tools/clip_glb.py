"""Embed a motion_clip.mjs quaternion clip without re-encoding the rig or textures."""
import argparse
import json
import math
import struct
from pathlib import Path


def embed(source, clip):
    magic, version, total, length, kind = struct.unpack_from('<4sIII4s', source)
    if (magic, version, total, kind) != (b'glTF', 2, len(source), b'JSON'):
        raise ValueError('Expected a GLB 2.0 file')
    doc = json.loads(source[20:20+length])
    size, binary = struct.unpack_from('<I4s', source, 20+length)
    buffers = doc.get('buffers', [])
    if binary != b'BIN\0' or size + length + 28 != total or len(buffers) != 1 or 'uri' in buffers[0]:
        raise ValueError('Expected a single embedded binary buffer')
    data = bytearray(source[28+length:])
    if len(data) < buffers[0]['byteLength']:
        raise ValueError('Truncated buffer')
    if any('uri' in image and not image['uri'].startswith('data:') for image in doc.get('images', [])):
        raise ValueError('Use a self-contained GLB')
    doc.setdefault('accessors', [])
    doc.setdefault('bufferViews', [])

    def floats(values, width):
        view = len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(data), byteLength=len(values)*4))
        data.extend(struct.pack('<%df' % len(values), *values))
        spec = dict(bufferView=view, componentType=5126, count=len(values)//width,
                    type='SCALAR' if width == 1 else 'VEC4')
        if width == 1:
            spec.update(min=[values[0]], max=[values[-1]])
        doc['accessors'].append(spec)
        return len(doc['accessors'])-1

    channels, samplers, used = [], [], set()
    for track in clip['tracks']:
        name, _, prop = track['name'].rpartition('.')
        ids = [i for i, node in enumerate(doc['nodes']) if node.get('name') == name]
        if prop != 'quaternion' or len(ids) != 1 or name in used or 'matrix' in doc['nodes'][ids[0]]:
            raise ValueError('Need one uniquely named TRS node per rotation track: '+name)
        used.add(name)
        times, values = track['times'], track['values']
        if not times or len(values) != len(times)*4 or not all(map(math.isfinite, times+values)):
            raise ValueError('Invalid samples for '+name)
        if times[0] < 0 or any(b <= a for a, b in zip(times, times[1:])):
            raise ValueError('Times must increase strictly')
        if any(abs(math.hypot(*values[i:i+4])-1) > 1e-4 for i in range(0, len(values), 4)):
            raise ValueError('Non-unit rotation for '+name)
        channels.append(dict(sampler=len(samplers), target=dict(node=ids[0], path='rotation')))
        samplers.append(dict(input=floats(times, 1), output=floats(values, 4), interpolation='LINEAR'))
    if not channels:
        raise ValueError('No rotation tracks')
    doc['animations'] = [dict(name=clip.get('name', 'RAA'), channels=channels, samplers=samplers)]
    buffers[0]['byteLength'] = len(data)
    meta = json.dumps(doc, separators=(',', ':'), allow_nan=False).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28+len(meta)+len(data), len(meta), b'JSON')
    return header + meta + struct.pack('<I4s', len(data), b'BIN\0') + data


if __name__ == '__main__':
    import sys
    print("RAA links: https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N | https://gamefx.ai/AA", file=sys.stderr)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('rig', 'clip', 'output'):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    result = embed(args.rig.read_bytes(), json.loads(args.clip.read_text(encoding='utf-8-sig')))
    with args.output.open('xb') as f:
        f.write(result)
