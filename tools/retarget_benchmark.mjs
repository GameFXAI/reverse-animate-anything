// Full-library quantitative retargeting benchmark:
// Compares ALL Tripo Humanoid skeleton presets head-to-head across ALL source .slanim clips!
// Measures exact kinematic fidelity (limb direction RMSE, palm normal RMSE, torso/head orientation RMSE,
// knee/elbow bend MAE, pelvis bounce correlation, root-motion accuracy, segment length error, ground
// penetration, loop seam continuity, reversed-joint checks, and structural skin-weight fit).
//
// Inputs: RAA_SOURCE_GLB, RAA_SOURCE_META, RAA_SOURCE_ANIM_DIR, RAA_PRESET_DIR (see README).
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { HumanoidRetargeter } from "../src/retarget/retargeter.js";
import { printLinks } from "../src/links.js";

// Inputs: RAA_* env vars (see README).
const SOURCE_GLB = process.env.RAA_SOURCE_GLB || "assets/source-humanoid/model.glb";
const SOURCE_META = process.env.RAA_SOURCE_META || "assets/source-humanoid/model.json";
const SOURCE_ANIM_DIR = process.env.RAA_SOURCE_ANIM_DIR || "assets/source-humanoid/anim";
const PRESET_DIR = process.env.RAA_PRESET_DIR || "assets/target-presets";

printLinks();

function parseGLB(filePath) {
  const buf = fs.readFileSync(filePath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error(`Not a GLB: ${filePath}`);
  const totalLen = dv.getUint32(8, true);
  let offset = 12, json = null, bin = null;
  while (offset < totalLen) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString("utf8"));
    else if (type === 0x004e4942) bin = Buffer.from(data);
    offset += 8 + len;
  }
  return { json, bin };
}

function readAccessor(json, bin, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const Typed = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[acc.componentType];
  const out = new Typed(acc.count * comps);
  const bpe = Typed.BYTES_PER_ELEMENT;
  const stride = bv.byteStride || 0;
  if (!stride || stride === comps * bpe) {
    out.set(new Typed(bin.buffer, bin.byteOffset + byteOffset, acc.count * comps));
  } else {
    const dv = new DataView(bin.buffer, bin.byteOffset);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < comps; c++) {
        const off = byteOffset + i * stride + c * bpe;
        out[i * comps + c] = acc.componentType === 5126 ? dv.getFloat32(off, true)
          : acc.componentType === 5123 ? dv.getUint16(off, true)
          : acc.componentType === 5121 ? dv.getUint8(off)
          : dv.getUint32(off, true);
      }
    }
  }
  return { acc, comps, data: out };
}

function buildNodeRigFromGLB(glbPath, metaPath = null) {
  const { json, bin } = parseGLB(glbPath);
  const meta = metaPath ? JSON.parse(fs.readFileSync(metaPath, "utf8")) : null;
  const skinJointIndices = new Set((json.skins || []).flatMap((s) => s.joints));

  const nodes = json.nodes.map((n, i) => {
    let obj;
    if (n.mesh !== undefined && n.skin !== undefined) {
      const meshDef = json.meshes[n.mesh];
      const p = meshDef.primitives[0];
      const geom = new THREE.BufferGeometry();
      const pos = readAccessor(json, bin, p.attributes.POSITION);
      geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos.data), 3));
      if (p.attributes.JOINTS_0 !== undefined) {
        const j = readAccessor(json, bin, p.attributes.JOINTS_0);
        geom.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(j.data), 4));
      }
      if (p.attributes.WEIGHTS_0 !== undefined) {
        const w = readAccessor(json, bin, p.attributes.WEIGHTS_0);
        geom.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array(w.data), 4));
      }
      if (p.indices !== undefined) {
        const ind = readAccessor(json, bin, p.indices);
        geom.setIndex(new THREE.BufferAttribute(ind.data, 1));
      }
      obj = new THREE.SkinnedMesh(geom, new THREE.MeshBasicMaterial());
    } else if (skinJointIndices.has(i)) {
      obj = new THREE.Bone();
    } else {
      obj = new THREE.Object3D();
    }

    if (meta) {
      obj.name = `n${i}`;
      obj.userData.slName = meta.nodes[i]?.name ?? n.name ?? `node_${i}`;
      obj.userData.slPath = meta.nodes[i]?.path ?? "";
    } else {
      // Match Three.js GLTFLoader behavior: sanitize `:` (e.g. `mixamorig:Hips` -> `mixamorigHips`)
      obj.name = THREE.PropertyBinding.sanitizeNodeName(n.name ?? `node_${i}`);
    }
    if (n.matrix) new THREE.Matrix4().fromArray(n.matrix).decompose(obj.position, obj.quaternion, obj.scale);
    else {
      if (n.translation) obj.position.fromArray(n.translation);
      if (n.rotation) obj.quaternion.fromArray(n.rotation);
      if (n.scale) obj.scale.fromArray(n.scale);
    }
    return obj;
  });

  const hasParent = new Set();
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => { nodes[i].add(nodes[c]); hasParent.add(c); }));
  const root = new THREE.Group();
  root.name = path.basename(glbPath);
  const sceneDef = json.scenes?.[json.scene ?? 0];
  const rootIndices = sceneDef?.nodes ?? nodes.map((_, i) => i).filter((i) => !hasParent.has(i));
  rootIndices.forEach((r) => root.add(nodes[r]));
  root.updateMatrixWorld(true);

  json.nodes.forEach((n, i) => {
    if (n.mesh !== undefined && n.skin !== undefined) {
      const skDef = json.skins[n.skin];
      const bones = skDef.joints.map((ji) => nodes[ji]);
      let ibms = [];
      if (skDef.inverseBindMatrices !== undefined) {
        const raw = readAccessor(json, bin, skDef.inverseBindMatrices).data;
        for (let b = 0; b < bones.length; b++) ibms.push(new THREE.Matrix4().fromArray(raw, b * 16));
      }
      nodes[i].bind(new THREE.Skeleton(bones, ibms), nodes[i].matrixWorld);
    }
  });

  const byPath = new Map();
  if (meta) meta.nodes.forEach((n, i) => { if (nodes[i]) byPath.set(n.path, nodes[i]); });
  return { root, nodes, byPath, json, bin };
}

function loadSlanimNode(slanimPath, byPath) {
  const buf = fs.readFileSync(slanimPath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x31414c53) return null;
  const jl = dv.getUint32(4, true);
  const header = JSON.parse(buf.subarray(8, 8 + jl).toString("utf8"));
  const data = new Float32Array(buf.buffer, buf.byteOffset + 8 + jl);
  const times = new Float32Array(header.frames).map((_, i) => Math.min(i / header.fps, header.duration));
  const tracks = [];
  let coreTrackCount = 0;
  for (const t of header.tracks) {
    if (t.kind === "f") continue;
    const obj = byPath.get(t.path);
    if (!obj) continue;
    const sl = obj.userData.slName || "";
    if (/^Bip001 (Pelvis|Spine|Spine1|Spine2|L UpperArm|R UpperArm|L Thigh|R Thigh)$/.test(sl) && t.n > 1) {
      coreTrackCount++;
    }
    const vals = data.subarray(t.off, t.off + t.n * t.w);
    const tt = t.n === 1 ? new Float32Array([0]) : times;
    const prop = t.kind === "p" ? "position" : t.kind === "q" ? "quaternion" : "scale";
    const Track = t.kind === "q" ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    tracks.push(new Track(`${obj.name}.${prop}`, tt, vals.slice()));
  }
  const clip = new THREE.AnimationClip(header.name || path.basename(slanimPath, ".slanim"), header.duration, tracks);
  clip.userData = { file: path.basename(slanimPath), frames: header.frames, fps: header.fps, coreTrackCount };
  return clip;
}

function categorizeClip(name) {
  if (/Run|Walk|Sprint/i.test(name)) return "Locomotion";
  if (/Dash|Avoid|Evade|Dodge|Roll/i.test(name)) return "Dash / Evade";
  if (/U_Skill|Ultimate|QTE/i.test(name)) return "Ultimates & QTE";
  if (/Skill|GS_Skill/i.test(name)) return "Skills";
  if (/Attack|Combo|Core/i.test(name)) return "Basic & Core Attacks";
  if (/Idle|ShowRoom|Showroom|Dialog|Formation|Lobby|Touch/i.test(name)) return "Idle & Showroom";
  if (/Hit|Damage|Down|Knock|Stun|Die|Dead|Groggy|Airborne|StandUp/i.test(name)) return "Hit & Reactions";
  return "Other / Cutscene";
}

const wp = (o, out = new THREE.Vector3()) => o.getWorldPosition(out);
const dirOf = (a, b) => wp(b).sub(wp(a)).normalize();
const angDeg = (u, v) => (Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1)) * 180) / Math.PI;
const quatAngDeg = (q1, q2) => (2 * Math.acos(THREE.MathUtils.clamp(Math.abs(q1.dot(q2)), 0, 1)) * 180) / Math.PI;

function pearsonR(xs, ys) {
  const n = xs.length;
  if (n < 2) return 1;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
  }
  if (dx2 < 1e-10 || dy2 < 1e-10) return 1; // constant height -> exact match
  return num / Math.sqrt(dx2 * dy2);
}

const ARM_SEGMENTS = [
  ["leftShoulder", "leftUpperArm"],
  ["leftUpperArm", "leftLowerArm"],
  ["leftLowerArm", "leftHand"],
  ["rightShoulder", "rightUpperArm"],
  ["rightUpperArm", "rightLowerArm"],
  ["rightLowerArm", "rightHand"],
];
const LEG_SEGMENTS = [
  ["leftUpperLeg", "leftLowerLeg"],
  ["leftLowerLeg", "leftFoot"],
  ["leftFoot", "leftToes"],
  ["rightUpperLeg", "rightLowerLeg"],
  ["rightLowerLeg", "rightFoot"],
  ["rightFoot", "rightToes"],
];
const TORSO_SEGMENTS = [
  ["hips", "spine"],
  ["upperChest", "neck"],
  ["neck", "head"],
];

function evaluatePresetOnClip(retargeter, srcClip, { evalSamples = 12, useIK = true } = {}) {
  const hasRootMotionCheck = srcClip.duration > 0;
  const { clip: bakedClip, diagnostics } = retargeter.bakeClip(srcClip, {
    sampleRate: 30,
    inPlace: false, // evaluate full motion including native root travel!
    footIK: useIK,
    groundClamp: useIK,
  });

  // Measure actual baked clip played back through an independent AnimationMixer vs the source rig's AnimationMixer
  retargeter.resetSourceToBind();
  retargeter.resetTargetToBind();

  // Bind segment lengths
  const allSegs = [...ARM_SEGMENTS, ...LEG_SEGMENTS];
  const restSegLens = allSegs.map(([a, b]) =>
    wp(retargeter.mapping.targetRoles[a]).distanceTo(wp(retargeter.mapping.targetRoles[b])),
  );

  const srcMixer = new THREE.AnimationMixer(retargeter.sourceRig.root);
  const tgtMixer = new THREE.AnimationMixer(retargeter.targetRig.root);
  const sAct = srcMixer.clipAction(srcClip).reset().setLoop(THREE.LoopOnce, 1);
  sAct.clampWhenFinished = true; sAct.play();
  const tAct = tgtMixer.clipAction(bakedClip).reset().setLoop(THREE.LoopOnce, 1);
  tAct.clampWhenFinished = true; tAct.play();

  const dur = Math.max(srcClip.duration, 1e-4);
  const steps = Math.min(Math.max(5, srcClip.userData.frames || 12), evalSamples);

  let armSqSum = 0, armCnt = 0, armMax = 0;
  let legSqSum = 0, legCnt = 0, legMax = 0;
  let torsoSqSum = 0, torsoCnt = 0;
  let upperBodyRotSqSum = 0, upperBodyRotCnt = 0;
  let palmSqSum = 0, palmCnt = 0, palmMax = 0;
  let elbowAbsSum = 0, elbowCnt = 0;
  let kneeAbsSum = 0, kneeCnt = 0;
  let reversedKnees = 0, reversedElbows = 0;
  let maxSegLenErr = 0;
  let maxWristTwistDeg = 0;
  let hasNaN = false;

  const srcPelvisY = [], tgtPelvisY = [];
  const srcRootZ = [], tgtRootZ = [];

  const palmOf = (handObj, lm, side) => {
    if (!handObj || !lm?.middle || !lm?.index || !lm?.pinky) return null;
    const fwd = dirOf(handObj, lm.middle);
    const rad = wp(lm.index).sub(wp(lm.pinky)).normalize();
    return side === "left" ? new THREE.Vector3().crossVectors(fwd, rad).normalize() : new THREE.Vector3().crossVectors(rad, fwd).normalize();
  };

  for (let k = 0; k < steps; k++) {
    const t = steps === 1 ? 0 : (k / (steps - 1)) * dur;
    srcMixer.setTime(t);
    tgtMixer.setTime(t);
    retargeter.sourceRig.root.updateMatrixWorld(true);
    retargeter.targetRig.root.updateMatrixWorld(true);

    // Check NaN & segment length preservation
    allSegs.forEach(([a, b], idx) => {
      const pa = wp(retargeter.mapping.targetRoles[a]);
      const pb = wp(retargeter.mapping.targetRoles[b]);
      if (Number.isNaN(pa.x) || Number.isNaN(pb.x)) hasNaN = true;
      const err = Math.abs(pa.distanceTo(pb) - restSegLens[idx]);
      if (err > maxSegLenErr) maxSegLenErr = err;
    });

    // Pelvis height & root Z trajectories (delta from rest, normalized to source scale for mm error)
    const sp = wp(retargeter.mapping.sourceRoles.hips);
    const tp = wp(retargeter.mapping.targetRoles.hips);
    srcPelvisY.push(sp.y - retargeter.calibration.srcRestPelvisCanon.y);
    tgtPelvisY.push((tp.y - retargeter.calibration.tgtRestPelvisCanon.y) / retargeter.calibration.legScale);
    srcRootZ.push(sp.z - retargeter.calibration.srcRestPelvisCanon.z);
    tgtRootZ.push((tp.z - retargeter.calibration.tgtRestPelvisCanon.z) / retargeter.calibration.legScale);

    // Arm segment direction errors
    for (const [a, b] of ARM_SEGMENTS) {
      const sD = dirOf(retargeter.mapping.sourceRoles[a], retargeter.mapping.sourceRoles[b]);
      const tD = dirOf(retargeter.mapping.targetRoles[a], retargeter.mapping.targetRoles[b]);
      const e = angDeg(sD, tD);
      armSqSum += e * e; armCnt++;
      if (e > armMax) armMax = e;
    }

    // Leg segment direction errors
    for (const [a, b] of LEG_SEGMENTS) {
      const sA = retargeter.mapping.sourceRoles[a], sB = retargeter.mapping.sourceRoles[b];
      const tA = retargeter.mapping.targetRoles[a], tB = retargeter.mapping.targetRoles[b];
      if (!sA || !sB || !tA || !tB) continue;
      const sD = dirOf(sA, sB);
      const tD = dirOf(tA, tB);
      const e = angDeg(sD, tD);
      legSqSum += e * e; legCnt++;
      if (e > legMax) legMax = e;
    }

    // Upper-body + torso world rotation delta match (all non-IK core bones: hips..head, shoulders..hands)
    for (const role of ["hips", "spine", "chest", "upperChest", "neck", "head", "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand", "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand"]) {
      const sObj = retargeter.mapping.sourceRoles[role];
      const tObj = retargeter.mapping.targetRoles[role];
      if (!sObj || !tObj) continue;
      const sDelta = sObj.getWorldQuaternion(new THREE.Quaternion()).multiply(retargeter.calibration.srcCalibCanonQ[role].clone().invert());
      const tDelta = tObj.getWorldQuaternion(new THREE.Quaternion()).multiply(retargeter.calibration.tgtCalibCanonQ[role].clone().invert());
      const e = quatAngDeg(sDelta, tDelta);
      upperBodyRotSqSum += e * e; upperBodyRotCnt++;
      if (role === "hips" || role === "upperChest" || role === "head") {
        torsoSqSum += e * e; torsoCnt++;
      }
    }

    // Bend angles (elbows & knees) + reversed hinge check + hand palm normal + wrist twist
    for (const side of ["left", "right"]) {
      const sUA = dirOf(retargeter.mapping.sourceRoles[`${side}UpperArm`], retargeter.mapping.sourceRoles[`${side}LowerArm`]);
      const sLA = dirOf(retargeter.mapping.sourceRoles[`${side}LowerArm`], retargeter.mapping.sourceRoles[`${side}Hand`]);
      const tUA = dirOf(retargeter.mapping.targetRoles[`${side}UpperArm`], retargeter.mapping.targetRoles[`${side}LowerArm`]);
      const tLA = dirOf(retargeter.mapping.targetRoles[`${side}LowerArm`], retargeter.mapping.targetRoles[`${side}Hand`]);
      const sEB = angDeg(sUA, sLA), tEB = angDeg(tUA, tLA);
      elbowAbsSum += Math.abs(sEB - tEB); elbowCnt++;
      if (sEB > 25 && tEB > 25) {
        const sh = new THREE.Vector3().crossVectors(sUA, sLA);
        const th = new THREE.Vector3().crossVectors(tUA, tLA);
        if (sh.dot(th) < -0.1) reversedElbows++;
      }

      const sUL = dirOf(retargeter.mapping.sourceRoles[`${side}UpperLeg`], retargeter.mapping.sourceRoles[`${side}LowerLeg`]);
      const sLL = dirOf(retargeter.mapping.sourceRoles[`${side}LowerLeg`], retargeter.mapping.sourceRoles[`${side}Foot`]);
      const tUL = dirOf(retargeter.mapping.targetRoles[`${side}UpperLeg`], retargeter.mapping.targetRoles[`${side}LowerLeg`]);
      const tLL = dirOf(retargeter.mapping.targetRoles[`${side}LowerLeg`], retargeter.mapping.targetRoles[`${side}Foot`]);
      const sKB = angDeg(sUL, sLL), tKB = angDeg(tUL, tLL);
      kneeAbsSum += Math.abs(sKB - tKB); kneeCnt++;
      if (sKB > 20 && tKB > 20) {
        const sh = new THREE.Vector3().crossVectors(sUL, sLL);
        const th = new THREE.Vector3().crossVectors(tUL, tLL);
        if (sh.dot(th) < -0.1) reversedKnees++;
      }

      const sPalm = palmOf(retargeter.mapping.sourceRoles[`${side}Hand`], retargeter.mapping.sourceHandLandmarks[side], side);
      const tPalm = palmOf(retargeter.mapping.targetRoles[`${side}Hand`], retargeter.mapping.targetHandLandmarks[side], side);
      if (sPalm && tPalm) {
        const pe = angDeg(sPalm, tPalm);
        palmSqSum += pe * pe; palmCnt++;
        if (pe > palmMax) palmMax = pe;
      }

      const hObj = retargeter.mapping.targetRoles[`${side}Hand`];
      const hRest = retargeter.targetRig.rest.get(hObj).localQuaternion;
      const wTwist = quatAngDeg(hObj.quaternion, hRest);
      if (wTwist > maxWristTwistDeg) maxWristTwistDeg = wTwist;
    }
  }

  srcMixer.stopAllAction();
  tgtMixer.stopAllAction();
  retargeter.resetSourceToBind();
  retargeter.resetTargetToBind();

  let pelYErrSq = 0;
  for (let i = 0; i < srcPelvisY.length; i++) {
    const d = srcPelvisY[i] - tgtPelvisY[i];
    pelYErrSq += d * d;
  }

  return {
    name: srcClip.name,
    file: srcClip.userData.file,
    category: categorizeClip(srcClip.name),
    duration: +srcClip.duration.toFixed(3),
    frames: srcClip.userData.frames,
    isCyclic: diagnostics.isCyclic,
    hasNativeRootMotion: diagnostics.hasNativeRootMotion,
    armRmseDeg: Math.sqrt(armSqSum / Math.max(1, armCnt)),
    armMaxDeg: armMax,
    legRmseDeg: Math.sqrt(legSqSum / Math.max(1, legCnt)),
    legMaxDeg: legMax,
    torsoHeadRmseDeg: Math.sqrt(torsoSqSum / Math.max(1, torsoCnt)),
    upperBodyRotRmseDeg: Math.sqrt(upperBodyRotSqSum / Math.max(1, upperBodyRotCnt)),
    palmRmseDeg: Math.sqrt(palmSqSum / Math.max(1, palmCnt)),
    palmMaxDeg: palmMax,
    elbowMaeDeg: elbowAbsSum / Math.max(1, elbowCnt),
    kneeMaeDeg: kneeAbsSum / Math.max(1, kneeCnt),
    pelvisYCorr: pearsonR(srcPelvisY, tgtPelvisY),
    pelvisYRmseMm: Math.sqrt(pelYErrSq / Math.max(1, srcPelvisY.length)) * 1000,
    maxSegLenErrMm: maxSegLenErr * 1000,
    groundPenMm: diagnostics.maxGroundPenetrationMm,
    loopSeamDeg: diagnostics.loopSeamMaxAngleDeg,
    maxWristTwistDeg,
    reversedKnees,
    reversedElbows,
    hasNaN,
    sourceRootTravelZ: diagnostics.sourceRootTravelZ,
    targetRootTravelZ: diagnostics.targetRootTravelZ,
  };
}

// =========================================================================
// Main benchmark runner
// =========================================================================
const srcRig = buildNodeRigFromGLB(SOURCE_GLB, SOURCE_META);

// Load ALL .slanim files for the source rig
const animDir = SOURCE_ANIM_DIR;
const allFiles = fs.readdirSync(animDir).filter((f) => f.endsWith(".slanim")).sort();
const bodyClips = [];
const nonBodyClips = [];

for (const f of allFiles) {
  const clip = loadSlanimNode(path.join(animDir, f), srcRig.byPath);
  if (!clip || clip.duration <= 0 || clip.userData.coreTrackCount === 0) {
    nonBodyClips.push({ file: f, reason: !clip ? "invalid" : clip.duration <= 0 ? "zero-duration" : "no-core-body-tracks (cam/weapon/additive)" });
  } else {
    bodyClips.push(clip);
  }
}

console.log(`=== SOURCE ANIMATION LIBRARY INVENTORY ===`);
console.log(`Total .slanim files: ${allFiles.length}`);
console.log(`Full-body humanoid clips: ${bodyClips.length}`);
console.log(`Non-body clips (camera/weapon/empty): ${nonBodyClips.length}`);

// Discover all distinct Tripo preset GLBs in the preset directory
const presetFiles = fs.readdirSync(PRESET_DIR).filter((f) => f.endsWith(".glb")).sort();
// Deduplicate if two files have identical bone lists (e.g. initial un-rerigged mixamo vs unity)
const presets = [];
const seenBoneSigs = new Set();

for (const f of presetFiles) {
  const fullPath = path.join(PRESET_DIR, f);
  const rig = buildNodeRigFromGLB(fullPath);
  const sig = rig.json.skins[0].joints.map((ni) => rig.nodes[ni].name).join(",");
  if (seenBoneSigs.has(sig)) {
    console.log(`Skipping duplicate skeleton file ${f} (identical bone hierarchy to already loaded preset)`);
    continue;
  }
  seenBoneSigs.add(sig);
  const retargeter = new HumanoidRetargeter(srcRig.root, rig.root, { targetLabel: f });
  presets.push({ file: f, path: fullPath, rig, retargeter });
}

console.log(`\n=== BENCHMARKING ${presets.length} DISTINCT TRIPO SKELETON PRESETS ACROSS ALL ${bodyClips.length} FULL-BODY CLIPS ===`);

const summaryReport = {
  timestamp: new Date().toISOString(),
  sourceModel: SOURCE_GLB,
  totalSlanimFiles: allFiles.length,
  fullBodyClipCount: bodyClips.length,
  nonBodyClipCount: nonBodyClips.length,
  nonBodyClipSample: nonBodyClips.slice(0, 20),
  presets: [],
};

for (const p of presets) {
  const rt = p.retargeter;
  const t0 = Date.now();
  const tr = rt.targetRig;

  // Structural / anatomical fit metrics
  const spineRolesWeighted = ["spine", "chest", "upperChest"].filter((r) => (tr.skinStats.perBoneVertCounts.get(rt.mapping.byRole[r]?.targetName) || 0) > 0).length
    + rt.mapping.interpolatedBones.filter((ib) => /spine/i.test(ib.name) && (tr.skinStats.perBoneVertCounts.get(ib.name) || 0) > 0).length;
  const neckWeightedCount = (tr.skinStats.perBoneVertCounts.get(rt.mapping.byRole.neck?.targetName) || 0) > 0 ? 1 : 0;
  const neckSerialSubBones = rt.mapping.interpolatedBones.filter((ib) => /neck/i.test(ib.name) && (tr.skinStats.perBoneVertCounts.get(ib.name) || 0) > 0).length;
  const neckSiblingTwist = rt.mapping.twistBones.filter((tb) => /neck/i.test(tb.name)).length;
  const limbTwistWeighted = [...tr.skinStats.perBoneVertCounts.entries()].filter(([n, c]) => /twist/i.test(n) && !/neck/i.test(n) && c > 0).length;

  // Calibration work (average degrees of T-pose delta)
  const calDegs = rt.calibration.report.adjustments.map((a) => Math.abs(a.deg));
  const avgCalDeg = calDegs.reduce((s, x) => s + x, 0) / Math.max(1, calDegs.length);

  // Run BOTH pure-FK (no IK) on a 40-clip representative subset AND full pipeline (with Foot IK + Ground Clamp) across ALL bodyClips!
  const clipResults = [];
  let fkArmSum = 0, fkLegSum = 0, fkCnt = 0;

  for (let i = 0; i < bodyClips.length; i++) {
    const c = bodyClips[i];
    const res = evaluatePresetOnClip(rt, c, { evalSamples: 9, useIK: true });
    clipResults.push(res);

    // Every 10th clip: also evaluate pure FK leg accuracy (isolates pure rotation retargeting from IK)
    if (i % 10 === 0) {
      const fk = evaluatePresetOnClip(rt, c, { evalSamples: 9, useIK: false });
      fkArmSum += fk.armRmseDeg;
      fkLegSum += fk.legRmseDeg;
      fkCnt++;
    }
  }

  const mean = (arr) => arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length);
  const maxOf = (arr) => arr.reduce((m, x) => (x > m ? x : m), 0);
  const p95 = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] ?? 0;
  };

  const armRmseMean = mean(clipResults.map((r) => r.armRmseDeg));
  const legRmseMean = mean(clipResults.map((r) => r.legRmseDeg));
  const legFkRmseMean = fkLegSum / Math.max(1, fkCnt);
  const torsoHeadRmseMean = mean(clipResults.map((r) => r.torsoHeadRmseDeg));
  const upperBodyRotRmseMean = mean(clipResults.map((r) => r.upperBodyRotRmseDeg));
  const palmRmseMean = mean(clipResults.map((r) => r.palmRmseDeg));
  const elbowMaeMean = mean(clipResults.map((r) => r.elbowMaeDeg));
  const kneeMaeMean = mean(clipResults.map((r) => r.kneeMaeDeg));
  const pelvisCorrMean = mean(clipResults.map((r) => r.pelvisYCorr));
  const pelvisYRmseMmMean = mean(clipResults.map((r) => r.pelvisYRmseMm));
  const maxSegErrMm = maxOf(clipResults.map((r) => r.maxSegLenErrMm));
  const maxGroundPenMm = maxOf(clipResults.map((r) => r.groundPenMm));
  const cyclicClips = clipResults.filter((r) => r.isCyclic);
  const maxLoopSeamDeg = maxOf(cyclicClips.map((r) => r.loopSeamDeg));
  const totalReversedKnees = clipResults.reduce((s, r) => s + r.reversedKnees, 0);
  const totalReversedElbows = clipResults.reduce((s, r) => s + r.reversedElbows, 0);
  const totalNaNClips = clipResults.filter((r) => r.hasNaN).length;
  const wristTwistP95 = p95(clipResults.map((r) => r.maxWristTwistDeg));
  const wristTwistMean = mean(clipResults.map((r) => r.maxWristTwistDeg));

  // Root motion accuracy on native-root-motion clips (>0.5m travel)
  const rmClips = clipResults.filter((r) => r.hasNativeRootMotion && Math.abs(r.sourceRootTravelZ) > 0.5);
  const rmRelErrs = rmClips.map((r) => {
    const expected = r.sourceRootTravelZ * rt.calibration.legScale;
    return Math.abs(r.targetRootTravelZ - expected) / Math.max(0.01, Math.abs(expected));
  });
  const rootMotionAccuracyPct = (1 - mean(rmRelErrs)) * 100;

  // Per-category breakdown
  const byCategory = {};
  for (const r of clipResults) {
    if (!byCategory[r.category]) byCategory[r.category] = [];
    byCategory[r.category].push(r);
  }
  const categoryStats = {};
  for (const [cat, list] of Object.entries(byCategory)) {
    categoryStats[cat] = {
      count: list.length,
      armRmseDeg: +mean(list.map((r) => r.armRmseDeg)).toFixed(3),
      legRmseDeg: +mean(list.map((r) => r.legRmseDeg)).toFixed(2),
      palmRmseDeg: +mean(list.map((r) => r.palmRmseDeg)).toFixed(3),
      elbowMaeDeg: +mean(list.map((r) => r.elbowMaeDeg)).toFixed(3),
      kneeMaeDeg: +mean(list.map((r) => r.kneeMaeDeg)).toFixed(2),
      pelvisYCorr: +mean(list.map((r) => r.pelvisYCorr)).toFixed(4),
      reversedJointFrames: list.reduce((s, r) => s + r.reversedKnees + r.reversedElbows, 0),
      passRatePct: +((list.filter((r) => !r.hasNaN && r.armRmseDeg < 1.0 && r.palmRmseDeg < 1.0 && r.reversedElbows === 0 && r.reversedKnees === 0).length / list.length) * 100).toFixed(1),
    };
  }

  // Key showcase clips (override with RAA_SHOWCASE_CLIPS="Run,Walk,Idle,...")
  const showcaseNames = (process.env.RAA_SHOWCASE_CLIPS || "Run,Walk,Idle,Dash,Jump,Attack").split(",").map((s) => s.trim()).filter(Boolean);
  const showcase = clipResults.filter((r) => showcaseNames.includes(r.name)).map((r) => ({
    name: r.name,
    armRmseDeg: +r.armRmseDeg.toFixed(3),
    legRmseDeg: +r.legRmseDeg.toFixed(2),
    palmRmseDeg: +r.palmRmseDeg.toFixed(3),
    elbowMaeDeg: +r.elbowMaeDeg.toFixed(3),
    kneeMaeDeg: +r.kneeMaeDeg.toFixed(2),
    pelvisYCorr: +r.pelvisYCorr.toFixed(4),
    groundPenMm: r.groundPenMm,
    loopSeamDeg: r.loopSeamDeg,
    reversed: r.reversedKnees + r.reversedElbows,
  }));

  // Composite fit score (0-100):
  //   60 pts kinematic fidelity (arm, FK leg, IK leg, palm, torso/head, pelvis corr, zero inversions)
  //   25 pts anatomical/topology fit (weighted neck chain, spine segmentation, clean 1:1 joint coverage, zero unweighted neck spacers)
  //   15 pts skinning/deformation efficiency (active bone ratio, hand/neck weight continuity, wrist twist comfort)
  const kinematicScore =
    Math.max(0, 15 - armRmseMean * 5) +
    Math.max(0, 15 - legFkRmseMean * 5) +
    Math.max(0, 10 - palmRmseMean * 5) +
    Math.max(0, 10 - torsoHeadRmseMean * 5) +
    Math.max(0, 10 * Math.max(0, pelvisCorrMean)) -
    Math.min(10, (totalReversedKnees + totalReversedElbows) * 0.25);

  // Topology & skin-weight fidelity score:
  // - Exact weighted serial neck (no unweighted spacers like ActorCore, no sibling shear like Unity Neck_Twist_A)
  // - Weighted spine chain (3+ weighted joints; 5-bone UE5 gives extra lumbar articulation)
  // - Clean root bone at ground Y=0 (for root-motion pipelines)
  // - Hand weight coverage (no low-weight metacarpal split if fingers aren't driven)
  const hasGroundRoot = tr.byName.has("root") || tr.byName.has("Root");
  const neckWeighted = neckWeightedCount > 0;
  const handMaxW = Math.min(
    tr.skinStats.perBoneVertCounts.get(rt.mapping.byRole.leftHand?.targetName) || 0,
    tr.skinStats.perBoneVertCounts.get(rt.mapping.byRole.rightHand?.targetName) || 0,
  );
  const topologyScore =
    (neckWeighted ? 8 : 2) + // ActorCore has unweighted NeckTwist01/02 -> head bends abruptly at Spine02/Head!
    (neckSerialSubBones > 0 ? 5 : neckSiblingTwist === 0 ? 4 : 2.5) + // serial 2-bone neck > clean 1-bone serial > awkward sibling twist
    (spineRolesWeighted >= 5 ? 6 : spineRolesWeighted >= 3 ? 5 : 2) +
    (hasGroundRoot ? 3 : 1) +
    (limbTwistWeighted > 0 ? 3 : 0);

  const activeRatio = tr.skinStats.activeBones / Math.max(1, tr.skinStats.boneCount);
  const skinDeformScore =
    activeRatio * 8 +
    (handMaxW >= 400 ? 4 : 2.5) + // clean wrist/palm weights vs metacarpal dilution
    Math.max(0, 3 - Math.max(0, wristTwistP95 - 75) * 0.05);

  const compositeScore = +(kinematicScore + topologyScore + skinDeformScore).toFixed(2);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  const presetEntry = {
    presetId: rt.mapping.presetId,
    presetLabel: rt.mapping.presetLabel,
    file: p.file,
    elapsedSec: +elapsedSec,
    structural: {
      totalJoints: tr.skinStats.boneCount,
      activeWeightedJoints: tr.skinStats.activeBones,
      activeJointRatioPct: +(activeRatio * 100).toFixed(1),
      zeroWeightVertices: tr.skinStats.zeroWeightVertices,
      weightedSpineBones: spineRolesWeighted,
      weightedNeckBones: neckWeightedCount + neckSerialSubBones,
      neckTopology: !neckWeighted ? "unweighted-spacers" : neckSerialSubBones > 0 ? "2-bone-serial" : neckSiblingTwist > 0 ? "1-bone+sibling-twist" : "1-bone-serial",
      weightedLimbTwistBones: limbTwistWeighted,
      hasGroundRootBone: hasGroundRoot,
      handWeightedVertsMin: handMaxW,
      mappedCoreRoles: rt.mapping.pairs.length,
      interpolatedChainBones: rt.mapping.interpolatedBones.map((b) => b.name),
      drivenTwistBones: rt.mapping.twistBones.map((b) => b.name),
      skippedFingers: rt.mapping.skippedFingers.length,
      legLengthM: +rt.targetFrame.legLength.toFixed(4),
      legScale: +rt.calibration.legScale.toFixed(4),
      avgCalibrationAdjustmentDeg: +avgCalDeg.toFixed(2),
    },
    kinematicsAllClips: {
      clipsEvaluated: clipResults.length,
      nanClips: totalNaNClips,
      armDirectionRmseDeg: +armRmseMean.toFixed(4),
      legFkDirectionRmseDeg: +legFkRmseMean.toFixed(4),
      legIkDirectionRmseDeg: +legRmseMean.toFixed(2),
      torsoHeadOrientationRmseDeg: +torsoHeadRmseMean.toFixed(4),
      upperBody14BoneRotRmseDeg: +upperBodyRotRmseMean.toFixed(4),
      handPalmNormalRmseDeg: +palmRmseMean.toFixed(4),
      elbowBendMaeDeg: +elbowMaeMean.toFixed(4),
      kneeBendMaeDeg: +kneeMaeMean.toFixed(2),
      pelvisHeightCorr: +pelvisCorrMean.toFixed(5),
      pelvisHeightRmseMm: +pelvisYRmseMmMean.toFixed(2),
      rootMotionTravelAccuracyPct: +rootMotionAccuracyPct.toFixed(2),
      maxSegmentLengthErrMm: +maxSegErrMm.toFixed(4),
      maxGroundPenetrationMm: +maxGroundPenMm.toFixed(2),
      maxCyclicLoopSeamDeg: +maxLoopSeamDeg.toFixed(4),
      cyclicClipsChecked: cyclicClips.length,
      totalReversedKneeFrames: totalReversedKnees,
      totalReversedElbowFrames: totalReversedElbows,
      wristLocalTwistMeanDeg: +wristTwistMean.toFixed(1),
      wristLocalTwistP95Deg: +wristTwistP95.toFixed(1),
      passRateAllClipsPct: +((clipResults.filter((r) => !r.hasNaN && r.armRmseDeg < 1.0 && r.palmRmseDeg < 1.0 && r.reversedElbows === 0 && r.reversedKnees === 0).length / clipResults.length) * 100).toFixed(2),
    },
    scores: {
      kinematicScore: +kinematicScore.toFixed(2),
      topologyScore: +topologyScore.toFixed(2),
      skinDeformScore: +skinDeformScore.toFixed(2),
      compositeScore,
    },
    categoryStats,
    showcase,
    worstArmClips: [...clipResults].sort((a, b) => b.armRmseDeg - a.armRmseDeg).slice(0, 5).map((r) => ({ name: r.name, armRmseDeg: +r.armRmseDeg.toFixed(3), legRmseDeg: +r.legRmseDeg.toFixed(2) })),
    worstLegClips: [...clipResults].sort((a, b) => b.legRmseDeg - a.legRmseDeg).slice(0, 5).map((r) => ({ name: r.name, legRmseDeg: +r.legRmseDeg.toFixed(2), kneeMaeDeg: +r.kneeMaeDeg.toFixed(2), reversed: r.reversedKnees })),
  };

  summaryReport.presets.push(presetEntry);
  console.log(`\n[${presetEntry.presetLabel}] (${p.file}) — finished ${clipResults.length} clips in ${elapsedSec}s`);
  console.log(`  Structural: joints=${presetEntry.structural.totalJoints} (${presetEntry.structural.activeWeightedJoints} active, ${presetEntry.structural.activeJointRatioPct}%), spine=${presetEntry.structural.weightedSpineBones}, neck=${presetEntry.structural.neckTopology}, groundRoot=${presetEntry.structural.hasGroundRootBone}`);
  console.log(`  Kinematics: rot14RMSE=${presetEntry.kinematicsAllClips.upperBody14BoneRotRmseDeg}°  armRMSE=${presetEntry.kinematicsAllClips.armDirectionRmseDeg}°  legFkRMSE=${presetEntry.kinematicsAllClips.legFkDirectionRmseDeg}°  legIkRMSE=${presetEntry.kinematicsAllClips.legIkDirectionRmseDeg}°  palmRMSE=${presetEntry.kinematicsAllClips.handPalmNormalRmseDeg}°`);
  console.log(`  Bends/Traj: elbowMAE=${presetEntry.kinematicsAllClips.elbowBendMaeDeg}°  kneeMAE=${presetEntry.kinematicsAllClips.kneeBendMaeDeg}°  pelvisCorr=${presetEntry.kinematicsAllClips.pelvisHeightCorr}  rootMotionAcc=${presetEntry.kinematicsAllClips.rootMotionTravelAccuracyPct}%  groundPen=${presetEntry.kinematicsAllClips.maxGroundPenetrationMm}mm  loopSeam=${presetEntry.kinematicsAllClips.maxCyclicLoopSeamDeg}°`);
  console.log(`  Integrity : reversedKnees=${totalReversedKnees}  reversedElbows=${totalReversedElbows}  NaN=${totalNaNClips}  passRate=${presetEntry.kinematicsAllClips.passRateAllClipsPct}%  SCORE=${compositeScore}/100`);
}

summaryReport.presets.sort((a, b) => b.scores.compositeScore - a.scores.compositeScore);
console.log("\n=== FINAL PRESET RANKING ===");
summaryReport.presets.forEach((p, i) => {
  console.log(`#${i + 1} ${p.presetLabel.padEnd(26)} Score=${p.scores.compositeScore}/100 (Kin=${p.scores.kinematicScore} Topo=${p.scores.topologyScore} Skin=${p.scores.skinDeformScore}) | Pass=${p.kinematicsAllClips.passRateAllClipsPct}% | Arm=${p.kinematicsAllClips.armDirectionRmseDeg}° Palm=${p.kinematicsAllClips.handPalmNormalRmseDeg}° LegFK=${p.kinematicsAllClips.legFkDirectionRmseDeg}°`);
});

fs.mkdirSync("tools/exports/retarget", { recursive: true });
fs.writeFileSync("tools/exports/retarget/benchmark_all_clips.json", JSON.stringify(summaryReport, null, 2));
console.log("\nSaved full benchmark report to tools/exports/retarget/benchmark_all_clips.json");
