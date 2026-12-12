"""Local video tracking and repeatable render review. All coordinates are normalized."""
import argparse
import json
import sys
from pathlib import Path

import cv2 as cv
import numpy as np
from motion_review import compare


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def dump(path, data):
    Path(path).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def advance(before, now, points):
    if not points:
        return {}, []
    names = list(points)
    scale = np.array(now.shape[::-1], np.float32)
    p = np.array(list(points.values()), np.float32) * scale
    opts = dict(winSize=(21, 21), maxLevel=3)
    q, ok, err = cv.calcOpticalFlowPyrLK(before, now, p, None, **opts)
    back, valid, _ = cv.calcOpticalFlowPyrLK(now, before, q, None, **opts)
    keep = (ok[:, 0] & valid[:, 0]).astype(bool)
    keep &= np.linalg.norm(back - p, axis=1) < 1.5
    keep &= (err[:, 0] < 30) & (q >= 0).all(1) & (q < scale).all(1)
    return ({k: (q[i] / scale).tolist() for i, k in enumerate(names) if keep[i]},
            [k for i, k in enumerate(names) if not keep[i]])


def track(video, folder, anchors=None, start=0, count=None, threshold=0.36, every=None):
    if not Path(video).is_file():
        raise ValueError("Expected a local video file")
    spec = read(anchors) if anchors else {}
    keys = {int(i): row for i, row in spec.get("keys", {}).items()}
    cuts = set(spec.get("cuts", []))
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    if (folder/"motion.json").exists():
        raise FileExistsError("Use a fresh tracking folder to preserve previous takes")
    stream = cv.VideoCapture(str(video))
    fps = stream.get(cv.CAP_PROP_FPS)
    if not stream.isOpened() or not (0 < fps <= 1000) or start < 0:
        raise ValueError("Cannot decode clip or determine FPS")
    if start:
        stream.set(cv.CAP_PROP_POS_FRAMES, start)
    if every is not None and every < 1:
        raise ValueError("--every must be positive")
    rows, prev, points, tiles = [], None, {}, []
    def sheet(number):
        while len(tiles) < 12:
            tiles.append(np.zeros_like(tiles[0]))
        grid = np.vstack([np.hstack(tiles[i:i+3]) for i in range(0, 12, 3)])
        cv.imwrite(str(folder / f"sheet-{number:06}.jpg"), grid)
        tiles.clear()
    while count is None or len(rows) < count:
        ok, image = stream.read()
        if not ok:
            break
        h, w = image.shape[:2]
        n = len(rows)
        gray = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
        if w > 960:
            gray = cv.resize(gray, (960, max(1, round(960*h/w))))
        delta = 0 if prev is None else float(cv.absdiff(prev, gray).mean()/255)
        cut = n == 0 or n in cuts or delta > threshold
        if cut:
            points, lost = {}, []
        else:
            points, lost = advance(prev, gray, points)
        for k, xy in keys.get(n, {}).items():
            if xy is None:
                points.pop(k, None)
            elif len(xy) == 2 and all(0 <= v < 1 for v in xy):
                points[k] = xy
            else:
                raise ValueError(f"Bad normalized point at frame {n}: {k}")
        rows.append(dict(frame=n, cut=cut, points=points.copy(), lost=[k for k in lost if k not in points],
                         change=round(delta, 5)))
        prev = gray
    stream.release()
    if not rows or (count is not None and count != len(rows)):
        raise ValueError(f"Unexpected clip length: decoded {len(rows)} frames")
    if any(n < 0 or n >= len(rows) for n in set(keys) | cuts):
        raise ValueError("Anchor or cut outside decoded range")
    # Only bridge small holes between explicit annotations. Never bridge
    # a cut or a point the annotator explicitly marked hidden.
    limit = spec.get("maxGap", 0)
    if not isinstance(limit, int) or not 0 <= limit <= 60:
        raise ValueError("maxGap must be an integer from zero to 60")
    last = {}
    for i, row in enumerate(rows):
        if row["cut"]:
            last.clear()
        for name, xy in keys.get(i, {}).items():
            if xy is None:
                last.pop(name, None)
                continue
            if name in last and i-last[name] <= limit+1:
                begin = last[name]
                for n in range(begin+1, i):
                    if name in rows[n]["points"]:
                        begin = n
                        continue
                    u = (n-begin)/(i-begin)
                    start_xy = rows[begin]["points"][name]
                    rows[n]["points"][name] = [(1-u)*a + u*b for a, b in zip(start_xy, xy)]
                    rows[n].setdefault("estimated", []).append(name)
            last[name] = i
    # Use a second decode for overlays to keep memory independent of video size.
    stream = cv.VideoCapture(str(video))
    if start:
        stream.set(cv.CAP_PROP_POS_FRAMES, start)
    for n, row in enumerate(rows):
        if not stream.grab():
            raise ValueError("Failed to reread video")
        cut, lost, points = row["cut"], row["lost"], row["points"]
        if cut or n in keys or lost or n % (every or max(1, round(fps/4))) == 0:
            ok, image = stream.retrieve()
            if not ok:
                raise ValueError("Frame decode failed")
            tile = cv.resize(image, (360, max(1, round(360*h/w))))
            for k, (x, y) in points.items():
                pt = (round(x*360), round(y*len(tile)))
                color = (0, 100, 255) if k in row.get("estimated", []) else (60, 255, 255)
                cv.circle(tile, pt, 4, color, -1)
                cv.putText(tile, k, pt, 0, .39, color, 1, cv.LINE_AA)
            cv.putText(tile, f"{n} {'CUT' if cut else ''}", (6, 20), 0, .55, (0, 210, 255), 2)
            tiles.append(tile)
            if len(tiles) == 12:
                sheet(n)
    stream.release()
    if tiles:
        sheet(len(rows))
    result = dict(fps=fps, width=w, height=h, start=start, frames=rows)
    dump(folder / "motion.json", result)
    print(f"{len(rows)} frames, {sum(r['cut'] for r in rows)} shots, "
          f"{sum(bool(r['lost']) for r in rows)} frames with lost points")
    return result


if __name__ == "__main__":
    print("RAA links: https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N | https://gamefx.ai/AA", file=sys.stderr)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    p = commands.add_parser("track")
    p.add_argument("video")
    p.add_argument("folder")
    p.add_argument("--anchors")
    p.add_argument("--start", type=int, default=0)
    p.add_argument("--count", type=int)
    p.add_argument("--every", type=int, help="Sheet interval in frames. Use 1 for every frame.")
    p.add_argument("--threshold", type=float, default=.36)
    p = commands.add_parser("compare")
    for arg in ("reference", "candidate", "folder"):
        p.add_argument(arg)
    p.add_argument("--baseline")
    p.add_argument("--mapping", help="Bone map for projected direction checks")
    p.add_argument("--reference-video")
    p.add_argument("--candidate-video")
    p.add_argument("--gate", action="store_true", help="Exit 2 unless improved against baseline")
    args = vars(parser.parse_args())
    gate = args.pop("gate", False)
    if gate and not args.get("baseline"):
        parser.error("--gate requires --baseline")
    result = (track if args.pop("action") == "track" else compare)(**args)
    if gate and not result["improved"]:
        sys.exit(2)
