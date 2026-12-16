# The Last Colour · Dodge the bull

[Play the full Three.js scene on GameFX](https://gamefx.ai/bull) · [Blender workflow](../../BLENDER.md) · [RAA motion tracking](../../VIDEO_MOTION.md)

The live version uses the two Tripo rigs. This local example uses procedural characters and flowers so you can run it without downloading any character assets. Both versions use a 24 fps clock, a delayed jump, a directional dodge and a short input window. The animation study was inspired by [Koldo Huici’s short](https://x.com/koldo2k/status/2132439989971460118/video/1).

## Play locally

Use Node 22. From the repository root run

```sh
npm ci
npm ci --prefix examples/bull
npm run dev --prefix examples/bull
```

Open the local address printed by Vite. Choose **Play** or press Space. At **Dodge now**, press A or D, use the arrow keys, or tap the left or right side. The cue starts at frame 28. A move through frame 51 succeeds. The landing is on frame 60. Each round lasts 84 frames.

## Edit a take

From the repository root, with Blender 4.3 on your path, run

```sh
node examples/bull/bake.mjs assets/take01 left
blender -b --python-exit-code 1 -P tools/blender_take.py -- --player assets/take01/player.glb --bull assets/take01/bull.glb --camera assets/take01/shot.json --out assets/take01/review.blend
```

Use a new folder for each take. Change the last argument to `right` or `miss` for the other outcomes. Open the blend file and scrub from frame 28 through 60. Try changing the chest lean at frame 48 or the cape follow-through at frame 56. Save the edits and run

```sh
blender -b --python-exit-code 1 -P tools/blender_return.py -- assets/take01/review.blend assets/take01/return.glb
```

Select **Review GLB** in the local example and open the exported file. Check the first and last frame, the weight shift and the landing. The viewer expects a single 24 fps scene animation and one camera. It supplies the sky, lighting, meadow and flowers separately.

## How it works

- [shot.js](shot.js) defines the two articulated characters. It evaluates a frame directly so seeking gives the same pose as playback.
- [plant_chain.js](../../src/retarget/plant_chain.js) solves each leg against an anchor while the pelvis lowers. During the jump the anchors travel with the root. A world-space ankle orientation keeps the foot level. An optional hock preserves the bend in a creature’s lower leg.
- [bake.mjs](bake.mjs) samples the same pose function as the browser and checks target error before writing. It converts the camera from Three.js Y-up to Blender Z-up once.
- [main.js](main.js) handles input, playback and reviewing a returned GLB. The proxy uses articulated parts. Use your own skinned mesh and bone names for the Blender triangle checks.

The original full shot used different corrections at cuts, hand contact, a creature roar and a 96-frame camera push. The [Blender guide](../../BLENDER.md) covers the workflow for full-length, skinned performances.
