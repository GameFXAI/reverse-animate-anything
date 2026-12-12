# Courtyard motion preview

Run these commands inside examples/courtyard using Node 22.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Press Q to play the 33.4-second effect, Escape to reset, or use Before and After to inspect the courtyard with drag and zoom. This example builds the scene, debris and a plain jointed mannequin locally. It contains no footage, character files or audio from the showcase.

## Bring a take

Create a public folder here. Its contents are ignored by git. Append query flags to the local URL.

| URL | Local input |
| --- | --- |
| / | Generated preview and sample arm raise |
| /?clip | public/clip.json from motion_clip.mjs targeting L_UpperArm and L_Forearm on the mannequin |
| /?rig | public/character.glb with an optional embedded animation |
| /?rig&clip | Both files. The JSON clip overrides the first embedded animation |
| /?rig&clip&camera | Both files plus public/direction.bin |

The rig should face positive Z, stand on Y=0, and measure about 1.9 units tall. The default preview uses standard glTF materials. The optional cel flag is specific to the original shader layout and assumes a single skinned body, a base texture, RGB vertex occlusion and a horizontal T-pose. Adapt the masks in src/character.js to your model before enabling it.

The camera file holds 2,004 rows at 60 Hz. Each row is 14 little-endian float32 values in this order.

1. World camera XYZ
2. Quaternion XYZW
3. Vertical field of view in degrees and near clipping distance
4. Two projection offsets as used by direct() in src/main.js
5. World XYZ of the moving effect

When omitted, the camera and effect use the procedural path. The preview plays clips once. Shorter clips hold their final pose, and longer ones stop at the end of the sequence. For independent motion scoring, render only the clip's actual frame range at its original FPS.

[Video workflow](../../VIDEO_MOTION.md)
