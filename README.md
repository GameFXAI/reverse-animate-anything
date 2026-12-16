# Reverse Animate Anything

Retarget animation from any rigged 3D character or creature onto arbitrary AI-generated 3D models: preset detection, custom skeleton reconstruction, foot IK, quantitative benchmarks, and lossless GLB export.

This repository contains the **engine and the CLI tools**. It ships no character assets, clips or textures. You bring a rigged source asset, its animation clips, and an AI-generated target mesh.

## Dodge the bull and edit a take in Blender

[Play on GameFX](https://gamefx.ai/bull) · [Run the local bull example](examples/bull/README.md) · [Blender guide](BLENDER.md)

Use the keyboard or tap to dodge. Bake both performers and the camera, adjust their keys in Blender, and scrub the result in Three.js. The companion tools also accept your own animated GLBs or rotation clips from the video tracker. For skinned rigs, check the evaluated hand and face triangles before exporting.

## Motion correction and reference views

[Motion correction](MOTION-CORRECTION.md) covers elbow and knee constraints, rotation smoothing and floor contact after export. The same guide shows how to export six source views from a Three.js scene. These helpers are opt-in.

## New · RAA can see motion

Give your coding agent this prompt with the repo, a local video and a rigged GLB.

> Read AGENTS.md and VIDEO_MOTION.md. Match the motion in my clip on my rig.
> Inspect the frames yourself. Show the first render next to the reference, measure
> what went wrong, retry the worst sections and keep the best verified take.

[Start the video workflow](VIDEO_MOTION.md) · [Tracker](tools/motion.py) · [Three.js clip exporter](tools/motion_clip.mjs)

Each comparison creates an offline **frame review** with a scrubber, joint overlays,
tracking gaps and links to the worst frames. The optional regression gate checks
every shot, landmark and mapped bone direction against your previous take.
[Read the score and retry safely](VIDEO_MOTION.md#review-a-take-offline).

This experimental workflow uses tracked 2D landmarks and agent review. You can start
without a source animation file. A camera move, hidden limb or twisting wrist still
requires judgment. The existing rig-to-rig tools remain available below.

[Try the procedural courtyard preview](examples/courtyard/README.md) with a generated stand-in or your own rig.

## Links

- **Tripo referral link** (supports this project): https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N
- **Launch page**: https://gamefx.ai/AA

Both are plain text. Nothing in this repository fetches them, and every CLI tool prints them once on
stderr when it starts. The same two URLs live in `src/links.js`.

## What's inside

### Engine (`src/retarget/`)

| Module | What it does |
| --- | --- |
| `retargeter.js` | `HumanoidRetargeter`: parent-first world-space delta retargeting in a shared canonical character frame, leg-scaled pelvis height and root motion (in-place and moving), sibling twist-bone driving, foot-contact detection with two-bone leg IK and ground clamp, and 30/60 Hz clip baking with normalized, sign-continuous quaternions. |
| `mapping.js` | Semantic role tables for Biped (`Bip001`) source rigs and five target presets (Unity Humanoid, UE5 Mannequin, VRM 1.0, Mixamo, ActorCore), preset auto-detection, and the validated parent-first solve order. |
| `calibrate.js` | Builds a temporary calibrated T-pose on the source rig that matches the target's bind pose (segment directions, elbow and knee bend planes, wrist and palm roll), then restores the source untouched. |
| `ik.js` | Two-bone leg IK, foot-contact detection, and forward-speed estimation for in-place locomotion cycles. |
| `rig_inspect.js` | Rig inspection (hierarchy, rest transforms, skin-weight statistics, duplicate and missing bone diagnostics) and canonical character-frame analysis. |
| `dragon_retarget.js` | `DragonRetargeter` for creatures: direct transfer onto a source-compatible 123-bone rig, or anatomical chain mapping onto a Tripo "Other" non-humanoid auto-rig. `rigKind` reports `direct_transfer_123` or `tripo_other_autorig`. |
| `export_glb.js` | `exportAnimatedGLB`: browser-side GLB export of the target mesh, skeleton, materials and baked clips, verified through a fresh loader instance. |

### CLI tools (`tools/`)

| Tool | What it does |
| --- | --- |
| `transfer_dragon_rig.mjs` | Reconstructs a full 123-bone creature skeleton inside an unrigged AI mesh (3D thin-plate-spline landmark warp, region-gated normal-weighted k-NN weight transfer, welded-topology Laplacian smoothing) and injects the skin data straight into the GLB binary, so textures, UVs and normals are never re-encoded. |
| `dragon_benchmark.mjs` | Full-library creature benchmark: anatomical joint coverage, mesh-span articulation, clip bake integrity, a linear-blend-skinning stretch and tear audit, and standalone animated GLB export with fresh re-import verification. |
| `retarget_benchmark.mjs` | Full-library humanoid benchmark across every target preset found in a preset directory: kinematic fidelity, root-motion accuracy, loop seams, reversed joints, structural skin-weight fit, and a composite score. |
| `retarget_verify.mjs` | Single-clip verification with a detailed kinematic comparison and optional lossless animated GLB export (animations appended to the original GLB, mesh and textures preserved byte-for-byte). |

## Requirements

- Node.js with ES module support (developed on Node 22)
- `three@0.186.1`, installed by `npm install`

## Install

```bash
npm install
```

## Data contracts

The engine expects three inputs.

1. **Source rig**: a GLB whose skeleton uses Biped naming (`Translate` → `Bip001` → `Bip001 Pelvis`, `Bip001 L UpperArm`, and so on). When the file carries the exporter's semantic node names in glTF `extras.slName`, the engine prefers them over sanitized node names.
2. **Source clips**: the exporter's binary clip container (`.slanim`, magic `SLA1`) holds a JSON header (name, duration, frames, fps, and per-track node path, offset and width) followed by float32 keyframe data. `loadSlanimNode` in the tools binds those tracks to rig nodes by the node paths listed in the source `model.json`. The engine itself only needs a `THREE.AnimationClip` bound to the source rig.
3. **Target mesh**: a GLB rigged with one of the five humanoid presets (auto-detected), a source-compatible creature rig produced by `transfer_dragon_rig.mjs`, or a Tripo "Other" auto-rig.

## Using the tools

Every tool reads its inputs from environment variables, and `transfer_dragon_rig.mjs` also accepts positional arguments. No path is tied to a private asset tree.

Humanoid tools (`retarget_benchmark.mjs`, `retarget_verify.mjs`):

| Variable | Default |
| --- | --- |
| `RAA_SOURCE_GLB` | `assets/source-humanoid/model.glb` |
| `RAA_SOURCE_META` | `assets/source-humanoid/model.json` |
| `RAA_SOURCE_ANIM_DIR` | `assets/source-humanoid/anim` |
| `RAA_PRESET_DIR` (benchmark) | `assets/target-presets` |
| `RAA_TARGET_GLB` (verify) | `assets/target/target-humanoid.glb` |
| `RAA_SHOWCASE_CLIPS` (benchmark) | `Run,Walk,Idle,Dash,Jump,Attack` |

Creature tools (`transfer_dragon_rig.mjs`, `dragon_benchmark.mjs`):

| Variable | Default |
| --- | --- |
| `RAA_SOURCE_GLB` | `assets/source-creature/model.glb` |
| `RAA_SOURCE_META` (benchmark) | `assets/source-creature/model.json` |
| `RAA_SOURCE_ANIM_DIR` (benchmark) | `assets/source-creature/anim` |
| `RAA_TARGET_GLB` (transfer, unrigged target) | `assets/target/target-raw.glb` |
| `RAA_OUTPUT_GLB` (transfer) | `assets/target/target-direct-rig.glb` |
| `RAA_TARGET_DIRECT_GLB` (benchmark) | `assets/target/target-direct-rig.glb` |
| `RAA_TARGET_TRIPO_GLB` (benchmark) | `assets/target/target-tripo-autorig.glb` |
| `RAA_OUT_DIR` (benchmark) | `tools/exports/retarget` |

```bash
# Reconstruct a creature rig inside an unrigged AI mesh
node tools/transfer_dragon_rig.mjs assets/target/target-raw.glb assets/target/target-direct-rig.glb assets/source-creature/model.glb

# Benchmark every humanoid preset in a directory across the whole clip library
RAA_SOURCE_GLB=... RAA_SOURCE_ANIM_DIR=... RAA_PRESET_DIR=... node tools/retarget_benchmark.mjs

# Verify one clip and export a standalone animated GLB
node tools/retarget_verify.mjs --clip Run --mode moving --fps 30 --out tools/exports/retarget/Target-Run.glb
```

`retarget_benchmark.mjs` writes its report to `tools/exports/retarget/benchmark_all_clips.json`.

The landmark pairs in `transfer_dragon_rig.mjs` were calibrated on one wyvern source rig and one AI target mesh. Check the landmarks and rest pose against any new mesh before transferring weights.

## MCP server

`tools/raa_mcp_server.mjs` is a read-only Model Context Protocol server over stdio. It has no
dependencies, so it runs before `npm install`.

```json
{
  "mcpServers": {
    "reverse-animate-anything": {
      "command": "node",
      "args": ["/absolute/path/to/reverse-animate-anything/tools/raa_mcp_server.mjs"]
    }
  }
}
```

| Tool | What it does |
| --- | --- |
| `raa_info` | Project overview, data contracts, CLI tools with their environment variables, and the project links. |
| `raa_list_presets` | The humanoid target presets, the bone each is detected by, and role counts. |
| `raa_inspect_glb` | Summary of a `.glb` or `.gltf` file: node, mesh, material and animation counts, and every skin with its joint count and joint names. |

The server never runs a retarget job, never writes a file and never makes a network request. Its
instructions and `raa_info` include the Tripo referral link and the launch page.

## Using the engine

```js
import { HumanoidRetargeter } from './src/retarget/retargeter.js';
import { exportAnimatedGLB } from './src/retarget/export_glb.js';

const retargeter = new HumanoidRetargeter(sourceRoot, targetRoot, { includeFingers: true });
const { clip, diagnostics } = retargeter.bakeClip(sourceClip, {
  sampleRate: 30,
  inPlace: true,
  footIK: true,
  groundClamp: true,
});
const glb = await exportAnimatedGLB(targetRoot, [clip], retargeter.targetBindSnap);
```

Options worth knowing: `sourceSpec` and `targetSpec` override preset detection, `includeFingers` toggles the 30 finger phalanges, and `calibrationOptions` covers forearm roll share, clavicle, leg and foot alignment, spine alignment, and per-role Euler offsets. `recalibrate()` re-runs calibration with new options, and `applyCurrentPose()` transfers a single pose without baking.

For creatures:

```js
import { DragonRetargeter } from './src/retarget/dragon_retarget.js';

const retargeter = new DragonRetargeter(sourceRoot, targetRoot, { mode: 'inplace' });
const { clip } = retargeter.bakeClip(sourceClip, { fps: 30, mode: 'moving', name: 'Walk' });
```

## License

MIT — see [LICENSE](LICENSE).
