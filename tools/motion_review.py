"""Frame-aligned diagnostics for the offline motion review loop."""
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path

import cv2 as cv
import numpy as np


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def validate(take):
    for key in ("width", "height", "fps"):
        value = take[key]
        if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
            raise ValueError(f"Invalid {key}")
    if not take["frames"] or type(take.get("start", 0)) is not int or take.get("start", 0) < 0:
        raise ValueError("Invalid frame range")
    for i, row in enumerate(take["frames"]):
        if row["frame"] != i or type(row.get("cut", False)) is not bool:
            raise ValueError(f"Invalid frame or cut at {i}")
        for name, xy in row["points"].items():
            if not (isinstance(xy, list) and len(xy) == 2 and
                    all(type(v) in (float, int) and 0 <= v < 1 for v in xy)):
                raise ValueError(f"Bad normalized point {name} at {i}")


def observed(row):
    return {k: v for k, v in row["points"].items() if k not in row.get("estimated", ())}


def summary(errors):
    return dict(observations=len(errors), mean=float(np.mean(errors)) if errors else None,
                p95=float(np.percentile(errors, 95)) if errors else None,
                peak=max(errors, default=None))


def direction(points, pair, scale):
    a, b = pair
    if a not in points or b not in points:
        return None
    dx, dy = (np.array(points[b])-points[a])*scale
    return math.atan2(dy, dx) if math.hypot(dx, dy) >= 1 else None


def regressions(report, old):
    if old.get("schema") != report["schema"] or any(
            old.get(k) != report[k] for k in ("reference", "segments")):
        raise ValueError("Reference, map or score format changed. Score the previous take again.")
    reasons = []
    def check(label, current, previous, fields):
        for key in fields:
            if current[key] is not None and current[key] > previous[key] + 1e-10:
                reasons.append(dict(scope=label, metric=key, before=previous[key], after=current[key]))
    if report["mean"] >= old["mean"] - 1e-10:
        reasons.append(dict(scope="overall", metric="mean must decrease",
                            before=old["mean"], after=report["mean"]))
    check("overall", report, old, ["p95", "missing", "peak"])
    for group in ("shots", "joints", "directions", "travel"):
        for key, current in report[group].items():
            fields = ["mean", "p95", "peak"]
            if "missing" in current:
                fields.append("missing")
            check(f"{group}/{key}", current, old[group][key], fields)
    for frame in sorted(set(report["cutMismatch"])-set(old["cutMismatch"])):
        reasons.append(dict(scope="cut", frame=frame, metric="new cut mismatch"))
    return reasons


def compare(reference, candidate, folder, baseline=None, mapping=None,
            reference_video=None, candidate_video=None):
    ref, trial = read(reference), read(candidate)
    validate(ref)
    validate(trial)
    if len(ref["frames"]) != len(trial["frames"]) or abs(ref["fps"]-trial["fps"]) > .001:
        raise ValueError("Align frame counts and rates before comparing")
    if bool(reference_video) != bool(candidate_video):
        raise ValueError("Supply both review videos")
    segments = {name: [m["from"], m["to"]] for name, m in read(mapping).items()} if mapping else {}
    scale = np.array([ref["width"], ref["height"]], dtype=float)
    diag = np.linalg.norm(scale)
    scores, worst, cuts, mismatched = [], [], [], []
    peaks = {}
    def record(group, key, values, value, frame):
        if not values or value > peaks[group, key][0]:
            peaks[group, key] = (value, frame)
        values.append(value)
    def breakdown(group, buckets):
        return {k:dict(**summary(v), peakFrame=peaks[group,k][1]) for k,v in buckets.items()}

    shots, joints, travel, angles = (defaultdict(list) for _ in range(4))
    missing, shot_missing = defaultdict(int), defaultdict(int)
    measured, poses, gaps = [], [], []
    prev_a = prev_b = {}
    incomplete = False
    for i, (ra, rb) in enumerate(zip(ref["frames"], trial["frames"])):
        a, b = observed(ra), observed(rb)
        incomplete |= any(not r["points"] or bool(r.get("estimated") or r.get("lost"))
                          for r in (ra, rb))
        if not i or ra.get("cut"):
            cuts.append(i)
            prev_a = prev_b = {}
        if i and bool(ra.get("cut")) != bool(rb.get("cut")):
            mismatched.append(i)
        shot = str(cuts[-1])
        errors = {}
        for k, xy in a.items():
            missing[k] += int(k not in b)
            shot_missing[shot] += int(k not in b)
            error = float(np.linalg.norm((np.array(b[k])-xy)*scale)/diag) if k in b else 1.
            if k in b:
                measured.append(error)
            else:
                gaps.append(dict(frame=i, joint=k, reason="estimated" if k in rb["points"] else "missing"))
            joints[k].append(error)
            errors[k] = error
            if k in prev_a:
                # The difference of two displacement vectors is at most two diagonals.
                delta = np.array(xy)-prev_a[k]
                value = float(np.linalg.norm((np.array(b[k])-prev_b[k]-delta)*scale)/diag) if (
                    k in b and k in prev_b) else 2.
                record("travel", k, travel[k], value, i)
        for name, pair in segments.items():
            x, y = direction(a, pair, scale), direction(b, pair, scale)
            if x is not None:
                error = abs(math.degrees(math.remainder(y-x, math.tau))) if y is not None else 180.
                record("directions", name, angles[name], error, i)
        shots[shot].extend(errors.values())
        if errors:
            visible = {k:v for k,v in errors.items() if k in b}
            if visible:
                poses.append(dict(frame=i, joint=max(visible, key=visible.get), error=max(visible.values())))
            worst.append(dict(frame=i, joint=max(errors, key=errors.get), error=max(errors.values()),
                              sourceSeconds=(ref.get("start", 0)+i)/ref["fps"]))
            scores.extend(errors.values())
        prev_a, prev_b = a, b
    if not scores:
        raise ValueError("No reference points. Annotate keys first.")
    if mapping and (not segments or set(segments) != set(angles)):
        raise ValueError(f"Map needs observable landmark pairs. Unscored: {sorted(set(segments)-set(angles))}")
    ends = dict(zip(cuts, [n-1 for n in cuts[1:]]+[len(ref["frames"])-1]))
    ranked = sorted(worst, key=lambda x: -x["error"])
    windows = []
    for row in ranked:
        if not row["error"] or len(windows) >= 5:
            break
        i = row["frame"]
        start = cuts[int(np.searchsorted(cuts, i, side="right"))-1]
        left, right = max(start, i-3), min(ends[start], i+3)
        if all(left > hi or right < lo for lo, hi, _ in windows):
            windows.append([left, right, row["joint"]])
    misses = sum(missing.values())
    report = dict(schema=2, reference=digest(reference), candidate=digest(candidate),
                  measured=summary(measured), trackingGaps=gaps[:20],
                  worstMeasured=sorted(poses, key=lambda x: -x["error"])[:20],
                  segments=segments, **summary(scores), missing=misses, cutMismatch=mismatched,
                  coverage=len(worst)/len(ref["frames"]), worst=ranked[:20],
                  shots={k: dict(**summary(v), end=ends[int(k)], missing=shot_missing[k]) for k,v in shots.items()},
                  joints={k: dict(**summary(v), missing=missing[k]) for k,v in joints.items()},
                  travel=breakdown("travel", travel),
                  directions=breakdown("directions", angles),
                  next=dict(inspect=windows, trackingIncomplete=bool(incomplete or misses)))
    if baseline:
        report["regressions"] = regressions(report, read(baseline))
        report["improved"] = not report["regressions"]
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    if any(folder.iterdir()):
        raise FileExistsError("Use a fresh review folder to preserve previous takes")
    if reference_video:
        export_frames(folder, ref, trial, reference_video, candidate_video)
    payload = json.dumps(dict(ref=ref, trial=trial, score=report, images=bool(reference_video)),
                         allow_nan=False).replace("<", r"\u003c")
    html = Path(__file__).with_name("motion_review.html").read_text(encoding="utf8")
    (folder/"review.html").write_text(html.replace("__DATA__", payload), encoding="utf8")
    (folder/"score.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf8")
    print(json.dumps({k:v for k,v in report.items() if k not in
                      ("worst", "worstMeasured", "trackingGaps", "travel", "joints", "directions", "shots", "segments")}))
    return report


def export_frames(folder, ref, trial, reference_video, candidate_video):
    for side, take, file in (("ref", ref, reference_video), ("trial", trial, candidate_video)):
        if not Path(file).is_file():
            raise ValueError("Expected local video")
        stream = cv.VideoCapture(str(file))
        try:
            if not stream.isOpened() or not abs(stream.get(cv.CAP_PROP_FPS)-take["fps"]) <= .001:
                raise ValueError(f"Check FPS of {side} video")
            start = take.get("start", 0)
            if start and not stream.set(cv.CAP_PROP_POS_FRAMES, start):
                raise ValueError(f"Cannot seek {side} video")
            for i in range(len(take["frames"])):
                ok, frame = stream.read()
                if not ok:
                    raise ValueError(f"Missing {side} video frame {start+i}")
                h, w = frame.shape[:2]
                if w > 720:
                    frame = cv.resize(frame, (720, max(1, round(h*720/w))), interpolation=cv.INTER_AREA)
                if not cv.imwrite(str(folder/f"{side}-{i}.jpg"), frame):
                    raise OSError("Could not save review images")
        finally:
            stream.release()
