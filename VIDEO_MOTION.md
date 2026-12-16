# Match motion from a video

RAA can start with a local video instead of an existing animation. A vision-capable agent identifies joints, OpenCV follows their motion between frames, and a Three.js tool converts the visible directions into a first rotation pass. The agent reviews a render, corrects the worst errors, and repeats.

This is experimental. A flat image cannot determine depth, palm roll or camera motion uniquely. The tracker follows image patches. It does not recognize anatomy. It needs named points at the beginning of each shot and additional annotations when tracking fails. No server, API key or pretrained weights are required.

## Give this to your agent

> Read AGENTS.md and VIDEO_MOTION.md. Use my video and GLB. Start with one difficult shot. Make the annotations yourself, run tracking, export a clip, and render it on my rig. Compare against the actual reference at the same timestamps. Save each attempt separately. Correct the largest errors and show me the best version next to the reference, with timestamps for anything still wrong.

## Set up once

Use Node 22 and Python 3.10 or later. Run these commands from the repository root in an activated Python virtual environment. Substitute your Python launcher if needed.

```sh
npm ci
python -m pip install -r tools/requirements-motion.txt
npm test
```

The test suite creates a moving target and a small joint hierarchy locally. It checks cuts, tracking, hidden points, interpolation, clip output and rejection of a regression. Keep the user's files in the ignored assets directory. Use a constant frame rate source and record its actual FPS. Normalize a variable frame rate source before choosing frame indices.

## First shot

1. **Look at the footage.** Use a short window first. Frame numbers inside the window start at zero. For instance, this selects 120 frames starting at source frame 1920. Omit both flags to process the entire clip.

```sh
python tools/motion.py track assets/input.mp4 assets/scan --start 1920 --count 120 --every 1
```

Open the numbered JPEG sheets in order. With no keys this is an inspection pass. Automatic cuts use mean absolute grayscale change and may mistake a flash for a cut. Add missed cuts by hand. Increase --threshold to reduce false positives, or set it to 1 to use only your explicit cuts. The tracker decodes every frame even when fewer frames appear on sheets.

2. **Seed visible landmarks.** Write assets/keys.json. Replace the illustrative coordinates below with points you actually see. Divide x by image width and y by image height, measured from the top left. Use the character's anatomical left and right, including when facing away. Mark hidden joints null. Track stable background corners separately for camera diagnostics.

```json
{
  "cuts": [64],
  "maxGap": 3,
  "keys": {
    "0": {"shoulder": [0.43, 0.48], "elbow": [0.62, 0.33], "wrist": [0.71, 0.19]},
    "4": {"shoulder": [0.45, 0.47], "elbow": [0.65, 0.35], "wrist": [0.78, 0.22]},
    "12": {"wrist": null},
    "64": {"shoulder": [0.35, 0.57], "elbow": [0.46, 0.59], "wrist": [0.65, 0.61]}
  }
}
```

```sh
python tools/motion.py track assets/input.mp4 assets/ref --start 1920 --count 120 --anchors assets/keys.json --every 1
```

Inspect the overlays. Yellow points are supplied or tracked. Orange points are estimated. Forward and backward optical flow must agree. Lost points remain absent unless two explicit annotations on the same side of a cut bound a short gap. maxGap defaults to zero. A null annotation cancels bridging. Prefer new annotations to long interpolations. Verify that a tracker has not latched onto a sleeve, flash or background. Use a new folder for each run.

3. **Map the rig.** Inspect the GLB with raa_inspect_glb or a glTF viewer. Use unique, simple TRS node names. Each child must be an immediate child with a nonzero rest offset. For example, save assets/map.json as

```json
{
  "L_UpperArm": {"child":"L_Forearm", "from":"shoulder", "to":"elbow"},
  "L_Forearm": {"child":"L_Hand", "from":"elbow", "to":"wrist"}
}
```

```sh
node tools/motion_clip.mjs assets/ref/motion.json assets/rig.glb assets/map.json assets/take01.clip.json
```

The output is Three.js AnimationClip JSON. Load with THREE.AnimationClip.parse(data) and play with an AnimationMixer on the same rig. The exporter assumes an upright camera looking down negative Z. It aims bones in the XY plane, preserves lengths and accounts for parent rotations. It carries the previous local rotation forward to avoid unnecessary roll flips, holds missing observations within a shot and resets at cuts. A standard mixer can interpolate across a cut between samples, so use integer source frame times for exact cut playback. Use a fresh output filename on every run. Do not mix the same joint's rotations with another active clip.

**Optional Blender pass.** [Embed the rotation clip and edit the take](BLENDER.md) before rendering. Keep keyed holds at camera cuts, check foot targets in world space, inspect both palms in a second view and export a separate result for comparison. [Dodge the bull](examples/bull/README.md) includes a complete local round trip.

4. **Render and measure.** Use your own renderer for an accurate camera match or [the courtyard preview](examples/courtyard/README.md) to check playback. Render exactly the same number of frames at the same FPS. If you have projected rig landmarks, write them directly in the motion.json format. Otherwise annotate the candidate independently using the same joint names. Never copy reference points into the candidate.

```sh
python tools/motion.py track assets/render01.mp4 assets/render01 --anchors assets/render01-keys.json --every 1
python tools/motion.py compare assets/ref/motion.json assets/render01/motion.json assets/review01 --mapping assets/map.json --reference-video assets/input.mp4 --candidate-video assets/render01.mp4
python tools/motion.py compare assets/ref/motion.json assets/render02/motion.json assets/review02 --mapping assets/map.json --baseline assets/review01/score.json --gate
```

Each motion.json has fps, width, height, start and frames. Each frame has a zero-based frame number, cut flag, points object, lost names and optional estimated names. The score is Euclidean distance as a fraction of the reference diagonal. Missing or estimated candidate points cost one diagonal. Estimated reference points are excluded. Coverage counts frames with at least one observed reference point. Inspect counts per joint too. A low score on a few visible points says little about an entire shot.

## Review a take offline

Open `review.html` in the output folder. Keep the adjacent JPEG files with it. Supply the original files used for tracking with both video options. Each video uses its own zero-based `start` offset. With neither option, the page displays the tracked points alone. Use a fresh folder per comparison. Treat the review folder like the original footage.

- Use the slider or arrow keys to step through frames. Click a measured error to isolate the joint. Pink lines point toward the reference. Orange points are estimates.
- Start with `trackingGaps` if coverage is poor. `measured` describes matched observations alone. Dropping hard frames can artificially lower that number. The main score retains missing-point penalties.
- `shots` uses reference cut frames as keys. `joints` reports each trajectory separately. `travel` compares consecutive displacement vectors in fractions of the image diagonal per frame, skipping reference cuts. Unavailable candidate displacements cost two diagonals. A difference in cut detection appears in `cutMismatch`.
- Pass the same optional `--mapping` as the clip exporter for `directions` in degrees. It compares oriented image-plane vectors, wrapping correctly across 180 degrees. A missing or subpixel candidate segment costs 180 degrees. Reference segments shorter than one pixel are skipped. A segment with no measurable samples needs new annotations or a smaller map. Use `peakFrame` to investigate the worst values. Verify that both views have matching framing and aspect ratio.
- `--gate` requires `--baseline`. A successful comparison exits 0 for an improvement and 2 for a rejected take, writing the report in both cases. Treat other failures, or a missing score file, as execution errors. A new score format, changed reference or different segment definitions require rescoring the previous render.

## Agent retry loop

- Keep a manifest per attempt with the reference hash, shot bounds, rig, camera, changed parameters, metrics, and paths to the render and overlays. Never overwrite the best take.
- Read score.json and inspect next.inspect windows plus both sides of each cut. When trackingIncomplete is true, check the missing and estimated points before trusting a numerical improvement. If you correct the reference, rescore all competing takes against it.
- Fix framing first. If background corners move together, correct the camera. Then check shoulder and hip directions, elbow bend, wrist path, thumb side and finger spread. Inspect the silhouettes in motion. For a forearm crossing a face, test the nearest point of the entire shoulder-elbow and elbow-wrist segments against a head volume in 3D. A matching wrist position alone can hide a collision.
- Change one cause per pass. Re-render the edited shot with handles on either side. Require lower overall mean with no increase in p95, peak or missing points. The strict gate also checks mean, p95 and peak per shot, joint, displacement and mapped direction, missing counts per shot and joint, and new cut mismatches. Read `regressions` for the failed checks. Treat a passing score as a candidate for visual review. Also reject new clipping, impossible twists, foot sliding or regressions on previously good shots. Roll back failed attempts.
- Repeat on the next worst window. After three attempts without progress, report the ambiguity and best result. Ask for another angle only if it would resolve the blocker. Verify the complete cut at normal speed and deliver a side-by-side, clip, score and unresolved timestamps.

A single RGB view cannot reliably separate an orbiting camera from a turning torso. For heavily occluded or stylized footage, use the exported motion as a guide for manual 3D posing. The agent runs this loop. No autonomous service runs in the background.
