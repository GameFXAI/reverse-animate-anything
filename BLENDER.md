# From tracked motion to Blender and back

Use Blender to inspect the two rigs from a second angle, adjust keys and test the evaluated meshes. The [bull example](examples/bull/README.md) provides a reproducible 84-frame exercise. The commands below run from the project root and use fresh output paths. Blender 4.3 was used for verification.

## 1. Prepare the animation

For an animated GLB, skip directly to staging. For a tracked video, run the [RAA workflow](VIDEO_MOTION.md) through the clip export. Then embed that take in a copy of the exact rig used for mapping.

```sh
python tools/clip_glb.py assets/rig.glb assets/take01.clip.json assets/player.glb
```

This small converter accepts the quaternion tracks written by `motion_clip.mjs`. The output contains one animation. It keeps existing binary data, skin weights and embedded images. It needs a self-contained GLB with a single binary buffer and unique target names. Each target must use translation, rotation and scale rather than a matrix. Keep the original rig for other takes.

## 2. Open an editable stage

```sh
blender -b --python-exit-code 1 -P tools/blender_take.py -- --player assets/player.glb --fps 24 --out assets/take01.blend
```

Add `--bull assets/creature.glb` to import another actor and `--camera assets/shot.json` for the shot camera. Each GLB should contain one performance in the same world coordinates. Use the actual source frame rate. The importer sets it before loading the rigs. A camera track can include a wire sphere for hand contact.

The following two rows illustrate the camera file. Supply one row per source frame, including frame zero. Values are in Blender coordinates. Rotation is a WXYZ quaternion. The optional angle field is an alternative for X-only rotations in radians. Lens is in millimetres on a 36 mm horizontal sensor.

```json
{
  "fps": 24, "resolution": [1920, 1080], "lens": 31.5,
  "cuts": [0], "markers": {"1": "Contact"},
  "animation": [
    {"camera": [0,-5,1.4], "angle": 1.57, "orb": [0,0,1.2], "radius": 0.1},
    {"camera": [0,-4.9,1.4], "angle": 1.57, "orb": [0,0,1.2], "radius": 0.12}
  ]
}
```

Each cut is the first frame of a new shot. The preceding key holds across that boundary. Use dense keys at both sides. For a sparse action, add a final pose at the end of the departing shot first.

## 3. Correct the pose

In camera view, compare frame numbers, scale and silhouette. Switch to a side view to inspect depth. At a clap, inspect thumb side, wrist roll, palm spacing and the elbows. Inspect the frames before contact and after separation. A baked take may already have keys on every frame. Edit the neighboring samples too, or remove only the interior keys of a short correction interval and rebuild the curve with endpoints pinned. Preserve the adjacent cuts.

For planted feet, choose a fixed world point during stance. Animate the pelvis, then solve the leg toward that point. The [plantChain helper](src/retarget/plant_chain.js) accepts a hip, knee, optional intervening hock and foot, plus a world target and a pole direction in the hip parent's coordinates. Leave hip and knee scales at one. Watch its returned error and clamped flag. Change the pelvis or anchor if the target is unreachable. Release the lock at takeoff.

## 4. Check skinned hand contact

```sh
blender -b --python-exit-code 1 -P tools/blender_contacts.py -- assets/take01.blend --start 145 --end 182 --bones handR handL head --out assets/contact01.json
```

The example frame range is the full production clap window. Choose an inclusive range in your own take. The checker uses the largest skinned mesh on `Player | Rig` by default. Override with `--rig` and `--mesh` if needed. The three bone names are the roots of the right hand, left hand and head. Their child weights contribute to membership. The default threshold is 0.45 per vertex. A triangle qualifies when all its vertices belong to the region.

The script checks triangle intersections on the evaluated mesh and exits with an error on overlaps. Use `--report-only` for exploratory work. Use topology-preserving deformation and one mesh containing the three regions. The test can miss a gap between palms, a twisted wrist, soft-weight boundaries and fully enclosed geometry. Review the shot visually as well.

## 5. Return the corrected shot

```sh
blender -b --python-exit-code 1 -P tools/blender_return.py -- assets/take01.blend assets/review01.glb
```

This samples the scene at one frame per step, including the camera if present. For the 24 fps bull example use **Review GLB**. For other scenes, render the original frame range and run the [comparison and regression checks](VIDEO_MOTION.md#review-a-take-offline). Keep the previous take until the new one passes visual and numerical review.
