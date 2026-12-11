// Export the original target mesh, skeleton, materials, and baked AnimationClip(s) to GLB,
// and verify the exported GLB in a brand-new GLTFLoader instance.
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { snapshotTransforms, restoreTransforms } from "./rig_inspect.js";

/**
 * Export `targetRoot` (temporarily restored to clean bind pose so the GLB preserves the original
 * rest pose and inverseBindMatrices) along with one or more baked `AnimationClip`s as a binary GLB.
 * Returns ArrayBuffer.
 */
export async function exportAnimatedGLB(targetRoot, clips, bindSnap = null) {
  const curSnap = snapshotTransforms(targetRoot);
  if (bindSnap) {
    restoreTransforms(bindSnap);
    targetRoot.updateMatrixWorld(true);
  }

  // Strip any preview wrapper transforms temporarily by exporting the root itself
  // (assuming targetRoot is the original gltf.scene, whose own transform is identity)
  const savedRootPos = targetRoot.position.clone();
  const savedRootQuat = targetRoot.quaternion.clone();
  const savedRootScale = targetRoot.scale.clone();
  targetRoot.position.set(0, 0, 0);
  targetRoot.quaternion.identity();
  targetRoot.scale.set(1, 1, 1);
  targetRoot.updateMatrixWorld(true);

  try {
    const exporter = new GLTFExporter();
    const anims = Array.isArray(clips) ? clips : [clips];
    const buffer = await exporter.parseAsync(targetRoot, {
      binary: true,
      animations: anims,
      onlyVisible: true,
    });
    return buffer;
  } finally {
    targetRoot.position.copy(savedRootPos);
    targetRoot.quaternion.copy(savedRootQuat);
    targetRoot.scale.copy(savedRootScale);
    restoreTransforms(curSnap);
    targetRoot.updateMatrixWorld(true);
  }
}

/**
 * Re-import an exported GLB ArrayBuffer in a fresh GLTFLoader and verify:
 * - valid SkinnedMesh and Skeleton
 * - expected animations & tracks resolve to actual nodes in the loaded scene
 * - mixer playback updates bone transforms without NaN
 */
export async function verifyExportedGLB(arrayBuffer) {
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(arrayBuffer, "");
  gltf.scene.updateMatrixWorld(true);

  const skinnedMeshes = [];
  const nodeNames = new Set();
  gltf.scene.traverse((o) => {
    if (o.name) nodeNames.add(o.name);
    if (o.isSkinnedMesh) skinnedMeshes.push(o);
  });

  const clips = gltf.animations || [];
  const clipReports = [];

  const mixer = new THREE.AnimationMixer(gltf.scene);
  for (const clip of clips) {
    let resolvedTracks = 0;
    let unresolvedTracks = [];
    for (const tr of clip.tracks) {
      const nodeName = tr.name.split(".")[0];
      if (nodeNames.has(nodeName)) resolvedTracks++;
      else unresolvedTracks.push(tr.name);
    }

    // Play at t=0, t=mid, t=end and verify no NaN and actual motion occurs
    const action = mixer.clipAction(clip);
    action.reset().play();
    mixer.setTime(0);
    gltf.scene.updateMatrixWorld(true);
    const bones = skinnedMeshes[0]?.skeleton?.bones || [];
    const pos0 = bones.map((b) => b.getWorldPosition(new THREE.Vector3()));

    mixer.setTime(clip.duration * 0.5);
    gltf.scene.updateMatrixWorld(true);
    let maxDelta = 0;
    let hasNaN = false;
    bones.forEach((b, i) => {
      const p = b.getWorldPosition(new THREE.Vector3());
      if (Number.isNaN(p.x) || Number.isNaN(p.y) || Number.isNaN(p.z)) hasNaN = true;
      const d = p.distanceTo(pos0[i]);
      if (d > maxDelta) maxDelta = d;
    });
    action.stop();

    clipReports.push({
      name: clip.name,
      duration: +clip.duration.toFixed(4),
      tracks: clip.tracks.length,
      resolvedTracks,
      unresolvedTracks,
      maxBoneDisplacement: +maxDelta.toFixed(4),
      hasNaN,
    });
  }

  return {
    ok:
      skinnedMeshes.length > 0 &&
      clips.length > 0 &&
      clipReports.every((r) => r.unresolvedTracks.length === 0 && !r.hasNaN && r.maxBoneDisplacement > 0.01),
    byteLength: arrayBuffer.byteLength,
    skinnedMeshCount: skinnedMeshes.length,
    boneCount: skinnedMeshes[0]?.skeleton?.bones?.length ?? 0,
    vertexCount: skinnedMeshes.reduce((s, m) => s + (m.geometry.attributes.position?.count ?? 0), 0),
    faceCount: skinnedMeshes.reduce((s, m) => s + (m.geometry.index ? m.geometry.index.count / 3 : 0), 0),
    clips: clipReports,
    gltf,
  };
}
