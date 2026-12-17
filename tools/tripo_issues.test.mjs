// Regression tests for GitHub issues #1, #2, and #3 (Tripo GLB meshopt/quantization,
// motion_clip.mjs scale float noise, canonical-frame kinematic verification, finite checks,
// and run-cycle ground-float correction + diagnostics).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";

import { HumanoidRetargeter } from "../src/retarget/retargeter.js";
import { hasInvalidNodeTransform, bakeMotionClip } from "./motion_clip.mjs";
import { parseGLB, readAccessor, buildNodeRigFromGLB } from "./node_glb_loader.mjs";
import { compareKinematics, writeLosslessAnimatedGLB, verifyWrittenGLB } from "./retarget_verify.mjs";

// Minimal meshoptimizer v0 ATTRIBUTES encoder (8-bit zigzag delta, 16-vert groups, >=32B tail)
// for generating genuine EXT_meshopt_compression GLBs in tests.
function encodeMeshoptAttributesV0(rawBytes, count, stride) {
  const groups = Math.ceil(count / 16);
  const padded = groups * 16;
  const headerBytes = Math.ceil(groups / 4);
  const out = [0xa0];
  const zigzag = (d) => ((d << 1) ^ (d >> 7)) & 0xff;
  for (let k = 0; k < stride; k++) {
    for (let h = 0; h < headerBytes; h++) {
      let byte = 0;
      for (let g = 0; g < 4; g++) {
        if (h * 4 + g < groups) byte |= (3 << (g * 2));
      }
      out.push(byte);
    }
    let prev = 0;
    for (let i = 0; i < padded; i++) {
      const cur = i < count ? rawBytes[i * stride + k] : prev;
      const diff = ((cur - prev) << 24) >> 24;
      out.push(zigzag(diff));
      prev = cur;
    }
  }
  const tailSize = Math.max(stride, 32);
  for (let k = 0; k < tailSize; k++) out.push(0);
  return Buffer.from(out);
}

function packGLB(jsonObj, binBuf) {
  const pad4 = (n) => (4 - (n % 4)) % 4;
  let jsonBuf = Buffer.from(JSON.stringify(jsonObj), "utf8");
  const jPad = pad4(jsonBuf.length);
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);

  let bin = binBuf ? Buffer.from(binBuf) : Buffer.alloc(0);
  const bPad = pad4(bin.length);
  if (bPad) bin = Buffer.concat([bin, Buffer.alloc(bPad)]);

  const totalLen = 12 + 8 + jsonBuf.length + (bin.length ? 8 + bin.length : 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jHead = Buffer.alloc(8);
  jHead.writeUInt32LE(jsonBuf.length, 0);
  jHead.writeUInt32LE(0x4e4f534a, 4);

  if (!bin.length) return Buffer.concat([header, jHead, jsonBuf]);
  const bHead = Buffer.alloc(8);
  bHead.writeUInt32LE(bin.length, 0);
  bHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jHead, jsonBuf, bHead, bin]);
}

/**
 * Build a complete synthetic humanoid rig (either Biped source facing +Z or Unity target facing +Z or +X)
 * with skinned foot/body vertices so inspectRig/analyzeCharacterFrame/HumanoidRetargeter run identically
 * to real assets.
 */
function buildSyntheticHumanoidRig({
  preset = "biped",
  scale = 1.0,
  facingPlusX = false,
  corruptNaNVertex = false,
} = {}) {
  const isBiped = preset === "biped";
  const N = (bip, uni) => (isBiped ? bip : uni);

  const root = new THREE.Group();
  root.name = isBiped ? "SyntheticSource" : "SyntheticTarget";

  // Optional +90° Y rotation wrapper (Tripo rigs often face +X instead of +Z)
  const rigContainer = new THREE.Group();
  rigContainer.name = "Armature";
  if (facingPlusX) rigContainer.rotation.y = Math.PI / 2;
  root.add(rigContainer);

  const bones = [];
  const byName = new Map();
  const makeBone = (name, parent, localPos) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(localPos[0] * scale, localPos[1] * scale, localPos[2] * scale);
    parent.add(b);
    bones.push(b);
    byName.set(name, b);
    return b;
  };

  // Canonical rest proportions (at scale = 1.0: height ~1.76m, legLength = 0.44 + 0.44 = 0.88m)
  const hips = makeBone(N("Bip001 Pelvis", "Hips"), rigContainer, [0, 0.96, 0]);
  const spine = makeBone(N("Bip001 Spine", "Spine"), hips, [0, 0.10, 0]);
  const chest = makeBone(N("Bip001 Spine1", "Chest"), spine, [0, 0.14, 0]);
  const upperChest = makeBone(N("Bip001 Spine2", "UpperChest"), chest, [0, 0.14, 0]);
  const neck = makeBone(N("Bip001 Neck", "Neck"), upperChest, [0, 0.14, 0]);
  makeBone(N("Bip001 Head", "Head"), neck, [0, 0.12, 0]);

  for (const side of ["L", "R"]) {
    const s = side === "L" ? 1 : -1;
    const prefix = side === "L" ? "Left" : "Right";
    const clav = makeBone(N(`Bip001 ${side} Clavicle`, `${prefix}_Shoulder`), upperChest, [s * 0.06, 0.10, 0]);
    const ua = makeBone(N(`Bip001 ${side} UpperArm`, `${prefix}_UpperArm`), clav, [s * 0.12, 0, 0]);
    const la = makeBone(N(`Bip001 ${side} Forearm`, `${prefix}_LowerArm`), ua, [s * 0.28, 0, 0]);
    const ha = makeBone(N(`Bip001 ${side} Hand`, `${prefix}_Hand`), la, [s * 0.26, 0, 0]);
    makeBone(N(`Bip001 ${side} Finger1`, `${prefix}_IndexProximal`), ha, [s * 0.07, 0.015, 0.02]);
    makeBone(N(`Bip001 ${side} Finger2`, `${prefix}_MiddleProximal`), ha, [s * 0.08, 0, 0]);
    makeBone(N(`Bip001 ${side} Finger4`, `${prefix}_PinkyProximal`), ha, [s * 0.065, -0.015, -0.02]);

    const ul = makeBone(N(`Bip001 ${side} Thigh`, `${prefix}_UpperLeg`), hips, [s * 0.10, -0.02, 0]);
    const ll = makeBone(N(`Bip001 ${side} Calf`, `${prefix}_LowerLeg`), ul, [0, -0.44, 0]);
    const ft = makeBone(N(`Bip001 ${side} Foot`, `${prefix}_Foot`), ll, [0, -0.44, 0]);
    makeBone(N(`Bip001 ${side} Toe0`, `${prefix}_Toes`), ft, [0, -0.04, 0.12]);
  }

  root.updateMatrixWorld(true);

  // Build a minimal SkinnedMesh with vertices at soles (y=0), head top (y=1.76*scale), and limbs
  const boneIndexOf = new Map(bones.map((b, i) => [b.name, i]));
  const lFootIdx = boneIndexOf.get(N("Bip001 L Foot", "Left_Foot"));
  const rFootIdx = boneIndexOf.get(N("Bip001 R Foot", "Right_Foot"));
  const lToeIdx = boneIndexOf.get(N("Bip001 L Toe0", "Left_Toes"));
  const rToeIdx = boneIndexOf.get(N("Bip001 R Toe0", "Right_Toes"));
  const headIdx = boneIndexOf.get(N("Bip001 Head", "Head"));
  const hipsIdx = boneIndexOf.get(N("Bip001 Pelvis", "Hips"));

  // Local mesh points in rigContainer space (so facingPlusX rotates mesh identically to skeleton)
  const verts = [
    [0.10 * scale, 0.0, 0.0, lFootIdx],
    [-0.10 * scale, 0.0, 0.0, rFootIdx],
    [0.10 * scale, 0.0, 0.12 * scale, lToeIdx],
    [-0.10 * scale, 0.0, 0.12 * scale, rToeIdx],
    [0.0, 0.96 * scale, 0.0, hipsIdx],
    [0.0, 1.76 * scale, 0.0, headIdx],
  ];
  const positions = new Float32Array(verts.length * 3);
  const skinIndices = new Uint16Array(verts.length * 4);
  const skinWeights = new Float32Array(verts.length * 4);
  verts.forEach(([x, y, z, bi], i) => {
    positions[i * 3] = x;
    positions[i * 3 + 1] = corruptNaNVertex && i === 0 ? Number.NaN : y;
    positions[i * 3 + 2] = z;
    skinIndices[i * 4] = bi;
    skinWeights[i * 4] = 1.0;
  });

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndices, 4));
  geom.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeights, 4));
  geom.setIndex([0, 1, 4, 2, 3, 5]);

  const mesh = new THREE.SkinnedMesh(geom, new THREE.MeshBasicMaterial());
  mesh.name = "BodyMesh";
  rigContainer.add(mesh);
  root.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton, mesh.matrixWorld);
  root.updateMatrixWorld(true);

  return { root, bones, byName, mesh };
}

/**
 * Build a realistic cyclic source clip (Run, Walk, or Airborne) on the synthetic Biped source rig.
 * - `pelvisExtraLift`: simulates a source run clip whose stance floor sits slightly above bind pose
 *   (or whose deep-stance pelvis scaling lifts the target hips above ground).
 */
function buildSyntheticLocomotionClip(srcRig, {
  name = "Run",
  duration = 1.0,
  fps = 24,
  pelvisExtraLift = 0.055,
  pelvisBounce = 0.05,
  strideAmpRad = 0.55,
  kneeSwingRad = 1.15,
  kneeStanceRad = 0.35,
  armSwingRad = 0.65,
} = {}) {
  const frames = Math.round(duration * fps) + 1;
  const times = new Float32Array(frames);
  const hipsPos = new Float32Array(frames * 3);
  const lThighQ = new Float32Array(frames * 4);
  const lCalfQ = new Float32Array(frames * 4);
  const rThighQ = new Float32Array(frames * 4);
  const rCalfQ = new Float32Array(frames * 4);
  const lArmQ = new Float32Array(frames * 4);
  const rArmQ = new Float32Array(frames * 4);

  const restHips = srcRig.byName.get("Bip001 Pelvis").position.clone();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();

  for (let i = 0; i < frames; i++) {
    const u = i / (frames - 1);
    times[i] = u * duration;
    const phase = u * Math.PI * 2;

    // Two bounce cycles per stride: lowest at phase=0 (left mid-stance) and phase=pi (right mid-stance),
    // highest at phase=pi/2 and 3*pi/2 (flight phases).
    const bounce = -Math.cos(2 * phase) * pelvisBounce;
    hipsPos[i * 3] = restHips.x;
    hipsPos[i * 3 + 1] = restHips.y + pelvisExtraLift + bounce;
    hipsPos[i * 3 + 2] = restHips.z;

    // Left stance around phase=0 (thigh swings backward -Z -> +Z pitch; positive X rot tilts -Y leg toward -Z)
    const lSwing = Math.sin(phase); // 0 at mid-stance, +1 pushing back, -1 reaching forward
    const rSwing = Math.sin(phase + Math.PI);

    // Knee bends more during swing (cos < 0) and less during stance (cos > 0)
    const lStanceFactor = 0.5 * (1 + Math.cos(phase)); // 1 at phase=0 (stance), 0 at phase=pi (swing)
    const rStanceFactor = 0.5 * (1 + Math.cos(phase + Math.PI));

    const lKneeBend = kneeSwingRad * (1 - lStanceFactor) + kneeStanceRad * lStanceFactor;
    const rKneeBend = kneeSwingRad * (1 - rStanceFactor) + kneeStanceRad * rStanceFactor;

    // Negative X rotation swings thigh forward (+Z); positive X rotation bends calf backward (-Z)
    q.setFromAxisAngle(xAxis, lSwing * strideAmpRad - lKneeBend * 0.35);
    lThighQ.set([q.x, q.y, q.z, q.w], i * 4);
    q.setFromAxisAngle(xAxis, lKneeBend);
    lCalfQ.set([q.x, q.y, q.z, q.w], i * 4);

    q.setFromAxisAngle(xAxis, rSwing * strideAmpRad - rKneeBend * 0.35);
    rThighQ.set([q.x, q.y, q.z, q.w], i * 4);
    q.setFromAxisAngle(xAxis, rKneeBend);
    rCalfQ.set([q.x, q.y, q.z, q.w], i * 4);

    // Opposite arm swing (around Y axis in T-pose swings arm forward/back)
    q.setFromAxisAngle(yAxis, -lSwing * armSwingRad);
    lArmQ.set([q.x, q.y, q.z, q.w], i * 4);
    q.setFromAxisAngle(yAxis, rSwing * armSwingRad);
    rArmQ.set([q.x, q.y, q.z, q.w], i * 4);
  }

  const tracks = [
    new THREE.VectorKeyframeTrack("Bip001 Pelvis.position", times, hipsPos),
    new THREE.QuaternionKeyframeTrack("Bip001 L Thigh.quaternion", times, lThighQ),
    new THREE.QuaternionKeyframeTrack("Bip001 L Calf.quaternion", times, lCalfQ),
    new THREE.QuaternionKeyframeTrack("Bip001 R Thigh.quaternion", times, rThighQ),
    new THREE.QuaternionKeyframeTrack("Bip001 R Calf.quaternion", times, rCalfQ),
    new THREE.QuaternionKeyframeTrack("Bip001 L UpperArm.quaternion", times, lArmQ),
    new THREE.QuaternionKeyframeTrack("Bip001 R UpperArm.quaternion", times, rArmQ),
  ];
  return new THREE.AnimationClip(name, duration, tracks);
}

// ============================================================================
// Issue #2: motion_clip.mjs scale float-noise tolerance
// ============================================================================
test("Issue #2: motion_clip accepts 1±1e-6 Tripo scale noise and rejects true non-uniform/negative/matrix", () => {
  assert.equal(hasInvalidNodeTransform({ name: "Right_UpperLeg", scale: [1.00000119, 1, 1.00000477] }), false);
  assert.equal(hasInvalidNodeTransform({ name: "CmScale", scale: [0.01, 0.01000001, 0.00999999] }), false);
  assert.equal(hasInvalidNodeTransform({ name: "NoScale" }), false);

  assert.equal(hasInvalidNodeTransform({ name: "NonUniform", scale: [1, 1.05, 1] }), true);
  assert.equal(hasInvalidNodeTransform({ name: "Negative", scale: [-1, -1, -1] }), true);
  assert.equal(hasInvalidNodeTransform({ name: "Zero", scale: [0, 0, 0] }), true);
  assert.equal(hasInvalidNodeTransform({ name: "NaNScale", scale: [Number.NaN, 1, 1] }), true);
  assert.equal(hasInvalidNodeTransform({ name: "MatrixNode", matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }), true);

  // Full end-to-end bakeMotionClip with a Tripo-like noisy-scale GLB
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raa-issue2-"));
  try {
    const glbPath = path.join(dir, "tripo_noisy.glb");
    const badGlbPath = path.join(dir, "bad_scale.glb");
    const motionPath = path.join(dir, "motion.json");
    const mapPath = path.join(dir, "map.json");
    const outPath = path.join(dir, "clip.json");

    const baseJson = {
      asset: { version: "2.0" },
      nodes: [
        { name: "Hips", children: [1], scale: [1.00000119, 1, 1.00000477] },
        { name: "Right_UpperLeg", children: [2], translation: [-0.1, 0, 0], scale: [1.00000119, 1, 1.00000477] },
        { name: "Right_LowerLeg", translation: [0, -0.45, 0], scale: [0.9999995, 1.0000004, 1] },
      ],
    };
    fs.writeFileSync(glbPath, packGLB(baseJson, null));

    const badJson = structuredClone(baseJson);
    badJson.nodes[1].scale = [1, 1.15, 1];
    fs.writeFileSync(badGlbPath, packGLB(badJson, null));

    fs.writeFileSync(motionPath, JSON.stringify({
      width: 640,
      height: 480,
      fps: 30,
      frames: [
        { frame: 0, points: { hip: [0.5, 0.5], knee: [0.5, 0.7] } },
        { frame: 1, points: { hip: [0.5, 0.5], knee: [0.55, 0.7] } },
      ],
    }));
    fs.writeFileSync(mapPath, JSON.stringify({
      Right_UpperLeg: { child: "Right_LowerLeg", from: "hip", to: "knee" },
    }));

    const clip = bakeMotionClip(motionPath, glbPath, mapPath, outPath);
    assert.equal(clip.tracks.length, 1);
    assert.ok(fs.existsSync(outPath));

    assert.throws(
      () => bakeMotionClip(motionPath, badGlbPath, mapPath, path.join(dir, "bad_clip.json")),
      /nonuniform scale/i,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// Issue #1: EXT_meshopt_compression + KHR_mesh_quantization + extensionsRequired + finite checks
// ============================================================================
test("Issue #1: Node GLB loader decodes EXT_meshopt_compression + KHR_mesh_quantization and rejects unsupported extensions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raa-issue1-"));
  try {
    // 4 vertices: positions (Float32 VEC3, stride 12), normals (BYTE normalized VEC3, stride 4),
    // joints (UNSIGNED_BYTE VEC4, stride 4), weights (UNSIGNED_BYTE normalized VEC4, stride 4),
    // plus 2 inverseBindMatrices (Float32 MAT4, uncompressed).
    const posOrig = new Float32Array([
      0.0, 0.0, 0.0,
      0.1, 0.5, 0.0,
      -0.1, 0.5, 0.0,
      0.0, 1.0, 0.0,
    ]);
    // 4 vertices of signed INT8 normalized normals padded to 4-byte stride (x,y,z,pad)
    const nrmOrig = new Int8Array([
      0, 127, 0, 0,
      127, 0, 0, 0,
      -127, 0, 0, 0,
      0, 0, -128, 0, // -128 must clamp to -1.0 per glTF 2.0 spec!
    ]);
    const jntOrig = new Uint8Array([
      0, 1, 0, 0,
      0, 1, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
    ]);
    const wgtOrig = new Uint8Array([
      255, 0, 0, 0,
      128, 127, 0, 0,
      204, 51, 0, 0,
      0, 255, 0, 0,
    ]);
    const ibmOrig = new Float32Array(32);
    new THREE.Matrix4().identity().toArray(ibmOrig, 0);
    new THREE.Matrix4().identity().toArray(ibmOrig, 16);

    const encPos = encodeMeshoptAttributesV0(new Uint8Array(posOrig.buffer), 4, 12);
    const encNrm = encodeMeshoptAttributesV0(new Uint8Array(nrmOrig.buffer), 4, 4);
    const encJnt = encodeMeshoptAttributesV0(jntOrig, 4, 4);
    const encWgt = encodeMeshoptAttributesV0(wgtOrig, 4, 4);
    const ibmBuf = Buffer.from(ibmOrig.buffer);

    const pad4 = (b) => {
      const r = (4 - (b.length % 4)) % 4;
      return r ? Buffer.concat([b, Buffer.alloc(r)]) : b;
    };
    const cPos = pad4(encPos);
    const cNrm = pad4(encNrm);
    const cJnt = pad4(encJnt);
    const cWgt = pad4(encWgt);
    const offPos = 0;
    const offNrm = offPos + cPos.length;
    const offJnt = offNrm + cNrm.length;
    const offWgt = offJnt + cJnt.length;
    const offIbm = offWgt + cWgt.length;
    const bin = Buffer.concat([cPos, cNrm, cJnt, cWgt, ibmBuf]);

    const gltfJson = {
      asset: { version: "2.0" },
      extensionsUsed: ["KHR_mesh_quantization", "EXT_meshopt_compression"],
      extensionsRequired: ["KHR_mesh_quantization", "EXT_meshopt_compression"],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        {
          buffer: 0,
          byteLength: posOrig.byteLength,
          byteStride: 12,
          extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offPos, byteLength: encPos.length, byteStride: 12, count: 4, mode: "ATTRIBUTES" } },
        },
        {
          buffer: 0,
          byteLength: nrmOrig.byteLength,
          byteStride: 4,
          extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offNrm, byteLength: encNrm.length, byteStride: 4, count: 4, mode: "ATTRIBUTES" } },
        },
        {
          buffer: 0,
          byteLength: jntOrig.byteLength,
          byteStride: 4,
          extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offJnt, byteLength: encJnt.length, byteStride: 4, count: 4, mode: "ATTRIBUTES" } },
        },
        {
          buffer: 0,
          byteLength: wgtOrig.byteLength,
          byteStride: 4,
          extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offWgt, byteLength: encWgt.length, byteStride: 4, count: 4, mode: "ATTRIBUTES" } },
        },
        {
          buffer: 0,
          byteOffset: offIbm,
          byteLength: ibmBuf.length,
        },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
        { bufferView: 1, componentType: 5120, normalized: true, count: 4, type: "VEC3" },
        { bufferView: 2, componentType: 5121, count: 4, type: "VEC4" },
        { bufferView: 3, componentType: 5121, normalized: true, count: 4, type: "VEC4" },
        { bufferView: 4, componentType: 5126, count: 2, type: "MAT4" },
      ],
      meshes: [{
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3 } }],
      }],
      skins: [{ joints: [1, 2], inverseBindMatrices: 4 }],
      nodes: [
        { name: "MeshNode", mesh: 0, skin: 0 },
        { name: "Hips", children: [2], translation: [0, 0.5, 0] },
        { name: "Spine", translation: [0, 0.2, 0] },
      ],
      scenes: [{ nodes: [0, 1] }],
      scene: 0,
    };

    const meshoptGlb = path.join(dir, "tripo_meshopt.glb");
    fs.writeFileSync(meshoptGlb, packGLB(gltfJson, bin));

    const rig = buildNodeRigFromGLB(meshoptGlb);
    const geom = rig.nodes[0].geometry;
    const posAttr = geom.attributes.position;
    const nrmAttr = geom.attributes.normal;
    const wgtAttr = geom.attributes.skinWeight;

    // Verify exact decoded positions (no NaN, bit-exact match)
    for (let i = 0; i < posOrig.length; i++) {
      assert.ok(Math.abs(posAttr.array[i] - posOrig[i]) < 1e-6, `pos[${i}] mismatch`);
    }
    // Verify BYTE normalized normals (including -128 clamped to -1.0!)
    assert.ok(Math.abs(nrmAttr.getY(0) - 1.0) < 1e-5);
    assert.ok(Math.abs(nrmAttr.getX(1) - 1.0) < 1e-5);
    assert.ok(Math.abs(nrmAttr.getX(2) - (-1.0)) < 1e-5);
    assert.ok(Math.abs(nrmAttr.getZ(3) - (-1.0)) < 1e-5);
    // Verify UNSIGNED_BYTE normalized skin weights sum to 1.0 (not 255!)
    for (let v = 0; v < 4; v++) {
      const sum = wgtAttr.getX(v) + wgtAttr.getY(v) + wgtAttr.getZ(v) + wgtAttr.getW(v);
      assert.ok(Math.abs(sum - 1.0) < 1e-4, `vertex ${v} weight sum=${sum}`);
    }
    assert.ok(Math.abs(wgtAttr.getX(2) - 0.8) < 1e-3);
    assert.ok(Math.abs(wgtAttr.getY(2) - 0.2) < 1e-3);

    // Verify lossless animation export + verifyWrittenGLB works on a meshopt GLB with != 63 joints
    const outGlb = path.join(dir, "tripo_meshopt_anim.glb");
    const dummyClip = new THREE.AnimationClip("Test", 0.5, [
      new THREE.QuaternionKeyframeTrack("Hips.quaternion", [0, 0.5], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]);
    writeLosslessAnimatedGLB(meshoptGlb, outGlb, [dummyClip], new Map([["Hips", 1]]));
    const ver = verifyWrittenGLB(outGlb);
    assert.equal(ver.ok, true);
    assert.equal(ver.joints, 2);

    // Verify unsupported extensionsRequired fails loudly
    const badExtJson = structuredClone(gltfJson);
    badExtJson.extensionsRequired = ["KHR_draco_mesh_compression"];
    const badExtGlb = path.join(dir, "draco_unsupported.glb");
    fs.writeFileSync(badExtGlb, packGLB(badExtJson, bin));
    assert.throws(() => parseGLB(badExtGlb), /Unsupported glTF extensionsRequired.*KHR_draco_mesh_compression/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Issue #1: HumanoidRetargeter fails loudly on NaN geometry and compareKinematics uses canonical frame (+Z vs +X)", () => {
  const src = buildSyntheticHumanoidRig({ preset: "biped", scale: 1.0, facingPlusX: false });
  const badTgt = buildSyntheticHumanoidRig({ preset: "unity", scale: 0.56, facingPlusX: true, corruptNaNVertex: true });

  assert.throws(
    () => new HumanoidRetargeter(src.root, badTgt.root),
    /Non-finite/i,
  );

  // Now verify +Z source -> +X target (Tripo convention) compares accurately in canonical frame (< 5° instead of ~90°!)
  const goodTgt = buildSyntheticHumanoidRig({ preset: "unity", scale: 0.56, facingPlusX: true });
  const rt = new HumanoidRetargeter(src.root, goodTgt.root);
  const clip = buildSyntheticLocomotionClip(src, { name: "ArmLegCheck", pelvisExtraLift: 0 });
  const { clip: baked } = rt.bakeClip(clip, { sampleRate: 30, inPlace: true, footIK: false, groundClamp: false });
  const cmp = compareKinematics(rt, clip, baked, "CanonicalFrameCheck");

  assert.ok(cmp.maxElbowDirErr < 2.0, `Expected canonical arm dir err < 2°, got ${cmp.maxElbowDirErr}°`);
  assert.ok(cmp.maxKneeDirErr < 2.0, `Expected canonical leg dir err < 2°, got ${cmp.maxKneeDirErr}°`);
  assert.equal(cmp.reversedKnees, 0);
  assert.equal(cmp.reversedElbows, 0);
});

// ============================================================================
// Issue #3: Run-cycle ground float fix + diagnostics (1.8m source -> 1.0m Tripo target)
// ============================================================================
test("Issue #3: Retargeted run cycle stays grounded on stance frames, preserves flight phase, and reports float diagnostics", () => {
  const src = buildSyntheticHumanoidRig({ preset: "biped", scale: 1.0, facingPlusX: false });
  const tgt = buildSyntheticHumanoidRig({ preset: "unity", scale: 0.55, facingPlusX: true });
  const rt = new HumanoidRetargeter(src.root, tgt.root);

  assert.ok(Math.abs(rt.calibration.legScale - 0.55) < 0.01);

  // Scenario 3A: Deep-stance run cycle whose source stance floor sits slightly above bind pose
  // (simulating forefoot run / Mesh2Motion run baseline -> ~+40 mm median float in pure FK).
  const runClip = buildSyntheticLocomotionClip(src, {
    name: "Run",
    duration: 1.17,
    fps: 24,
    pelvisExtraLift: 0.13,
    pelvisBounce: 0.055,
    strideAmpRad: 0.55,
    kneeSwingRad: 1.25,
    kneeStanceRad: 0.25,
  });

  // First confirm pure FK (without groundClamp/footIK) floats noticeably (~+35-55 mm, matching Issue #3!)
  const { diagnostics: fkDiag } = rt.bakeClip(runClip, {
    sampleRate: 30,
    inPlace: true,
    footIK: false,
    groundClamp: false,
  });
  assert.ok(fkDiag.medianStanceFloatMm > 30, `Expected pure FK run to float > 30 mm, got ${fkDiag.medianStanceFloatMm} mm`);

  // With footIK + groundClamp (both inPlace and moving modes), stance feet must be seated near 0 mm
  for (const inPlace of [true, false]) {
    const { clip, diagnostics } = rt.bakeClip(runClip, {
      sampleRate: 30,
      inPlace,
      footIK: true,
      groundClamp: true,
    });

    assert.ok(diagnostics.leftContacts.length > 0, `inPlace=${inPlace}: expected left stance contacts`);
    assert.ok(diagnostics.rightContacts.length > 0, `inPlace=${inPlace}: expected right stance contacts`);
    assert.ok(diagnostics.pelvisFloorShiftMm > 25, `inPlace=${inPlace}: expected positive pelvis floor shift, got ${diagnostics.pelvisFloorShiftMm} mm`);
    assert.ok(diagnostics.medianStanceFloatMm < 3.0, `inPlace=${inPlace}: expected medianStanceFloatMm < 3 mm, got ${diagnostics.medianStanceFloatMm} mm`);
    assert.ok(diagnostics.maxStanceFloatMm < 5.0, `inPlace=${inPlace}: expected maxStanceFloatMm < 5 mm, got ${diagnostics.maxStanceFloatMm} mm`);
    assert.ok(diagnostics.maxGroundPenetrationMm < 2.0, `inPlace=${inPlace}: expected maxGroundPenetrationMm < 2 mm, got ${diagnostics.maxGroundPenetrationMm} mm`);
    // Flight phase between stances must remain genuinely airborne (not flattened to 0!)
    assert.ok(diagnostics.maxGroundFloatMm > 15.0, `inPlace=${inPlace}: expected flight phase > 15 mm, got ${diagnostics.maxGroundFloatMm} mm`);
    assert.equal(diagnostics.loopSeamMaxAngleDeg, 0);

    // Every track value must be finite
    for (const tr of clip.tracks) {
      for (let i = 0; i < tr.values.length; i++) {
        assert.ok(Number.isFinite(tr.values[i]), `Non-finite value in ${tr.name}[${i}]`);
      }
    }
  }

  // Scenario 3B: Source stance foot is right at ground (0 mm), but source bind pose has slightly bent knees
  // (common in UE/Mixamo/Mesh2Motion mannequins) while Tripo target bind pose has straight knees.
  // When the run extends the stance leg past bind knee bend, deltaPelvis.y > 0 lifts the target hips above ground!
  const srcPreBent = buildSyntheticHumanoidRig({ preset: "biped", scale: 1.0, facingPlusX: false });
  const xAxis = new THREE.Vector3(1, 0, 0);
  // Pre-bend source bind knees 38° and lower bind pelvis so rest feet still sit on y = 0
  for (const side of ["L", "R"]) {
    srcPreBent.byName.get(`Bip001 ${side} Thigh`).quaternion.setFromAxisAngle(xAxis, -0.33);
    srcPreBent.byName.get(`Bip001 ${side} Calf`).quaternion.setFromAxisAngle(xAxis, 0.66);
    srcPreBent.byName.get(`Bip001 ${side} Foot`).quaternion.setFromAxisAngle(xAxis, -0.33);
  }
  srcPreBent.byName.get("Bip001 Pelvis").position.y -= 0.055;
  srcPreBent.root.updateMatrixWorld(true);

  const tgtStraight = buildSyntheticHumanoidRig({ preset: "unity", scale: 0.55, facingPlusX: true });
  const rtMismatch = new HumanoidRetargeter(srcPreBent.root, tgtStraight.root);
  // Build a run clip on srcPreBent where stance legs extend nearly straight (kneeStanceRad = 0.08)
  // so source stance feet touch y ≈ 0 while source pelvis rises +5.5 cm above its bent-knee bind pose!
  const groundedSrcRun = buildSyntheticLocomotionClip(srcPreBent, {
    name: "RunGroundedSrc",
    duration: 1.0,
    fps: 24,
    pelvisExtraLift: 0.075,
    pelvisBounce: 0.025,
    strideAmpRad: 0.45,
    kneeSwingRad: 1.15,
    kneeStanceRad: 0.08,
  });
  const { diagnostics: fkMis } = rtMismatch.bakeClip(groundedSrcRun, { sampleRate: 30, inPlace: true, footIK: false, groundClamp: false });
  const { diagnostics: fixedMis } = rtMismatch.bakeClip(groundedSrcRun, { sampleRate: 30, inPlace: true, footIK: true, groundClamp: true });
  assert.ok(fkMis.medianStanceFloatMm > 20, `Expected mismatched-proportion FK float > 20 mm, got ${fkMis.medianStanceFloatMm} mm`);
  assert.ok(fixedMis.medianStanceFloatMm < 3.0, `Expected fixed medianStanceFloatMm < 3 mm, got ${fixedMis.medianStanceFloatMm} mm`);
  assert.ok(fixedMis.maxStanceFloatMm < 5.0, `Expected fixed maxStanceFloatMm < 5 mm, got ${fixedMis.maxStanceFloatMm} mm`);
  assert.ok(fixedMis.maxGroundFloatMm > 10.0, `Expected flight phase preserved (>10 mm), got ${fixedMis.maxGroundFloatMm} mm`);

  // Verify a grounded Walk clip (no float bias) keeps pelvisFloorShiftMm == 0 and stays grounded
  const walkClip = buildSyntheticLocomotionClip(src, {
    name: "Walk",
    duration: 1.0,
    fps: 24,
    pelvisExtraLift: -0.02,
    pelvisBounce: 0.015,
    strideAmpRad: 0.35,
    kneeSwingRad: 0.6,
    kneeStanceRad: 0.1,
  });
  const { diagnostics: walkDiag } = rt.bakeClip(walkClip, {
    sampleRate: 30,
    inPlace: true,
    footIK: true,
    groundClamp: true,
  });
  assert.equal(walkDiag.pelvisFloorShiftMm, 0);
  assert.ok(walkDiag.maxStanceFloatMm < 3.0);
  assert.ok(walkDiag.maxGroundPenetrationMm < 2.0);

  // Verify a permanently airborne hover clip is NOT pulled down to the ground
  const hoverClip = buildSyntheticLocomotionClip(src, {
    name: "AirborneHover",
    duration: 0.8,
    fps: 24,
    pelvisExtraLift: 0.45,
    pelvisBounce: 0.02,
    strideAmpRad: 0.1,
    kneeSwingRad: 0.3,
    kneeStanceRad: 0.3,
  });
  const { diagnostics: hoverDiag } = rt.bakeClip(hoverClip, {
    sampleRate: 30,
    inPlace: true,
    footIK: true,
    groundClamp: true,
  });
  assert.equal(hoverDiag.leftContacts.length, 0);
  assert.equal(hoverDiag.rightContacts.length, 0);
  assert.equal(hoverDiag.pelvisFloorShiftMm, 0);
  assert.ok(hoverDiag.medianLowestFootMm > 150, `Expected airborne clip to stay airborne (>150 mm), got ${hoverDiag.medianLowestFootMm} mm`);
});
