# Motion correction for sampled clips

These optional utilities operate on an existing rig and authored or tracked motion. They do not infer occluded joints from arbitrary video. Preserve raw motion and compare any changes with the source. Only run one clip at a time across cuts.

1. Calibrate the rig and measure its actual bone lengths in the same canonical coordinate frame used for the targets. Create one makeHinge from pose_constraints.js per arm or leg in its rest pose. Pass the elbow or knee pole and explicit flexion bounds. Solve parent-first after posing the spine. Resolve foot and hand orientation separately. Use a single prop or energy center for coupled wrists and use world contacts for planted ankles.
2. Bake uniform local quaternion samples. Include constant non-identity tracks when they differ from the exported rest pose. A first-frame value alone does not establish that a track is dispensable.
3. Call refineRotations from refine_motion.js on cloned tracks with an explicit rate. It mutates the values in place. Pass contactMask(trackName, sampleIndex) to protect anchored samples. Angular velocity uses degrees per second and acceleration uses degrees per second squared. Inspect the returned pass log. Fixed samples and the iteration cap can prevent convergence. Measure speed again on reimport.
4. Call resolveFloor(rootPositionTracks, measure, settings) on the root translation tracks in clip order. The async measure callback must export and reimport the current motion, then return one array of minimum world-space shoe heights per frame in meters. Each frame has one minimum per shoe. Set unitsPerMeter to the conversion from world meters to local translation units. Each correction is eased locally without crossing clip boundaries. The solver addresses vertical penetration only. Check horizontal contact separately.
5. Check every frame of the reimported file for finite transforms, track resolution, local rotation jumps, signed bend direction, floor clearance, sliding and task-specific relationships. Review primary and side cameras without effects. For reference matching, evaluate joints or contours on separately marked frames and state how occlusions were handled.

Run node --test tools/motion_constraints.test.mjs to verify hinge, temporal and floor behavior. The utilities are opt-in. The default exporter retains its original behavior.

## Export source views in a browser

Call this helper from a user click with the source in its bind pose. Pass the stage group, a unique source ID, the visible source meshes and the target object to hide. Set yaw in radians relative to the front of the model.

```js
import { exportReferenceViews } from './src/retarget/reference_views.js'

await exportReferenceViews({
  host: { renderer, scene },
  stage,
  source: { id: 'my-rig', meshes: sourceMeshes },
  target: targetModel,
  yaw: 0
})
```

The browser downloads a ZIP with front, back, left, right, top and three-quarter PNGs. The helper restores renderer size, pixel ratio, object visibility and the scene background after capture.
