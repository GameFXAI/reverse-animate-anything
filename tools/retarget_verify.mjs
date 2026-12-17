#!/usr/bin/env node
// CLI verification & lossless GLB animation exporter for humanoid retargeting.
// Usage:
//   node tools/retarget_verify.mjs --clip Run --mode inplace --fps 30 --out tools/exports/retarget/Target-Run.glb
//   node tools/retarget_verify.mjs --clip Run --mode moving --fps 30 --out tools/exports/retarget/Target-Run-Moving.glb
//   node tools/retarget_verify.mjs --clip Walk --mode moving --fps 30 --out tools/exports/retarget/Target-Walk.glb
//
// Inputs: RAA_SOURCE_GLB, RAA_SOURCE_META, RAA_SOURCE_ANIM_DIR, RAA_TARGET_GLB (see README).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { HumanoidRetargeter } from "../src/retarget/retargeter.js";
import { printLinks } from "../src/links.js";
import { parseGLB, readAccessor, buildNodeRigFromGLB } from "./node_glb_loader.mjs";

export { parseGLB, readAccessor, buildNodeRigFromGLB };

// Inputs: RAA_* env vars (see README).
const SOURCE_GLB = process.env.RAA_SOURCE_GLB || "assets/source-humanoid/model.glb";
const SOURCE_META = process.env.RAA_SOURCE_META || "assets/source-humanoid/model.json";
const SOURCE_ANIM_DIR = process.env.RAA_SOURCE_ANIM_DIR || "assets/source-humanoid/anim";
const TARGET_GLB = process.env.RAA_TARGET_GLB || "assets/target/target-humanoid.glb";

function loadSlanimNode(slanimPath, byPath) {
  const buf = fs.readFileSync(slanimPath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x31414c53) throw new Error(`${slanimPath}: not SLA1`);
  const jl = dv.getUint32(4, true);
  const header = JSON.parse(buf.subarray(8, 8 + jl).toString("utf8"));
  const data = new Float32Array(buf.buffer, buf.byteOffset + 8 + jl);
  const times = new Float32Array(header.frames).map((_, i) => Math.min(i / header.fps, header.duration));
  const tracks = [];
  for (const t of header.tracks) {
    if (t.kind === "f") continue;
    const obj = byPath.get(t.path);
    if (!obj) continue;
    const vals = data.subarray(t.off, t.off + t.n * t.w);
    const tt = t.n === 1 ? new Float32Array([0]) : times;
    const prop = t.kind === "p" ? "position" : t.kind === "q" ? "quaternion" : "scale";
    const Track = t.kind === "q" ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    tracks.push(new Track(`${obj.name}.${prop}`, tt, vals.slice()));
  }
  return new THREE.AnimationClip(header.name, header.duration, tracks);
}

/**
 * Append one or more baked THREE.AnimationClips losslessly onto an existing GLB file,
 * preserving the original mesh, weights, inverseBindMatrices, PBR materials, and embedded textures byte-for-byte.
 */
export function writeLosslessAnimatedGLB(srcGlbPath, outGlbPath, clips, nodeNameToIndex) {
  const { json, bin } = parseGLB(srcGlbPath);
  const outJson = structuredClone(json);
  outJson.bufferViews = outJson.bufferViews || [];
  outJson.accessors = outJson.accessors || [];
  outJson.animations = outJson.animations || [];

  // Pad existing bin to 4-byte boundary
  const pad4 = (n) => (4 - (n % 4)) % 4;
  const chunks = [bin];
  let byteCursor = bin.length;
  const p0 = pad4(byteCursor);
  if (p0) { chunks.push(Buffer.alloc(p0)); byteCursor += p0; }

  const appendFloatAccessor = (floatArr, type) => {
    const raw = Buffer.from(floatArr.buffer, floatArr.byteOffset, floatArr.byteLength);
    const bvIndex = outJson.bufferViews.length;
    outJson.bufferViews.push({
      buffer: 0,
      byteOffset: byteCursor,
      byteLength: raw.length,
    });
    chunks.push(raw);
    byteCursor += raw.length;
    const pad = pad4(byteCursor);
    if (pad) { chunks.push(Buffer.alloc(pad)); byteCursor += pad; }

    const comps = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
    const count = floatArr.length / comps;
    const min = new Array(comps).fill(Infinity);
    const max = new Array(comps).fill(-Infinity);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < comps; c++) {
        const v = floatArr[i * comps + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
    const accIndex = outJson.accessors.length;
    outJson.accessors.push({
      bufferView: bvIndex,
      componentType: 5126, // FLOAT
      count,
      type,
      min,
      max,
    });
    return accIndex;
  };

  for (const clip of clips) {
    const samplers = [];
    const channels = [];
    // Share time accessor across tracks with identical time arrays
    const timeCache = new Map();
    const getTimeAcc = (times) => {
      const key = `${times.length}:${times[0]}:${times[times.length - 1]}`;
      if (!timeCache.has(key)) timeCache.set(key, appendFloatAccessor(new Float32Array(times), "SCALAR"));
      return timeCache.get(key);
    };

    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf(".");
      const nodeName = tr.name.slice(0, dot);
      const prop = tr.name.slice(dot + 1);
      const nodeIdx = nodeNameToIndex.get(nodeName);
      if (nodeIdx === undefined) throw new Error(`Export track references unknown GLB node "${nodeName}"`);
      const gltfPath = prop === "position" ? "translation" : prop === "quaternion" ? "rotation" : "scale";
      const accType = prop === "quaternion" ? "VEC4" : "VEC3";

      const inputAcc = getTimeAcc(tr.times);
      const outputAcc = appendFloatAccessor(new Float32Array(tr.values), accType);
      const samplerIdx = samplers.length;
      samplers.push({ input: inputAcc, interpolation: "LINEAR", output: outputAcc });
      channels.push({ sampler: samplerIdx, target: { node: nodeIdx, path: gltfPath } });
    }

    outJson.animations.push({ name: clip.name, samplers, channels });
  }

  const finalBin = Buffer.concat(chunks);
  outJson.buffers[0].byteLength = finalBin.length;

  let jsonBuf = Buffer.from(JSON.stringify(outJson), "utf8");
  const jPad = pad4(jsonBuf.length);
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + finalBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jHead = Buffer.alloc(8);
  jHead.writeUInt32LE(jsonBuf.length, 0);
  jHead.writeUInt32LE(0x4e4f534a, 4); // JSON

  const bHead = Buffer.alloc(8);
  bHead.writeUInt32LE(finalBin.length, 0);
  bHead.writeUInt32LE(0x004e4942, 4); // BIN

  fs.mkdirSync(path.dirname(outGlbPath), { recursive: true });
  fs.writeFileSync(outGlbPath, Buffer.concat([header, jHead, jsonBuf, bHead, finalBin]));
  return totalLength;
}

// Verify a written GLB from disk independently
export function verifyWrittenGLB(glbPath) {
  const { json, bin, decodedViews } = parseGLB(glbPath);
  const rig = buildNodeRigFromGLB(glbPath);
  void rig;
  const anims = json.animations || [];
  const results = [];
  for (const a of anims) {
    let validChannels = 0;
    let hasNaN = false;
    for (const ch of a.channels) {
      if (ch.target.node >= 0 && ch.target.node < json.nodes.length) validChannels++;
      const s = a.samplers[ch.sampler];
      const out = readAccessor(json, bin, s.output, decodedViews).data;
      for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) hasNaN = true;
    }
    results.push({ name: a.name, channels: a.channels.length, validChannels, hasNaN });
  }
  return {
    fileSize: fs.statSync(glbPath).size,
    nodes: json.nodes.length,
    skins: json.skins?.length ?? 0,
    joints: json.skins?.[0]?.joints?.length ?? 0,
    images: json.images?.length ?? 0,
    materials: json.materials?.length ?? 0,
    animations: results,
    ok: results.length > 0 && results.every((r) => r.validChannels === r.channels && !r.hasNaN) && (json.skins?.[0]?.joints?.length ?? 0) > 0,
  };
}

// Detailed kinematic comparison across key frames (Source vs Retargeted Target in canonical character frame)
export function compareKinematics(retargeter, srcClip, bakedClip, label) {
  console.log(`\n=== KINEMATIC COMPARISON: ${label} ===`);
  retargeter.resetSourceToBind();
  retargeter.resetTargetToBind();
  const srcMixer = new THREE.AnimationMixer(retargeter.sourceRig.root);
  const tgtMixer = new THREE.AnimationMixer(retargeter.targetRig.root);
  const srcAct = srcMixer.clipAction(srcClip).reset().setLoop(THREE.LoopOnce, 1);
  srcAct.clampWhenFinished = true;
  srcAct.play();
  const tgtAct = tgtMixer.clipAction(bakedClip).reset().setLoop(THREE.LoopOnce, 1);
  tgtAct.clampWhenFinished = true;
  tgtAct.play();

  const sCanon = retargeter.sourceFrame.toCanonicalQuat;
  const tCanon = retargeter.targetFrame.toCanonicalQuat;
  const srcInvRoot = new THREE.Matrix4().copy(retargeter.sourceRig.root.matrixWorld).invert();
  const tgtInvRoot = new THREE.Matrix4().copy(retargeter.targetRig.root.matrixWorld).invert();

  const wp = (o) => o.getWorldPosition(new THREE.Vector3());
  const wpSrcCanon = (o) => wp(o).applyMatrix4(srcInvRoot).applyQuaternion(sCanon);
  const wpTgtCanon = (o) => wp(o).applyMatrix4(tgtInvRoot).applyQuaternion(tCanon);
  const dirSrc = (a, b) => wpSrcCanon(b).sub(wpSrcCanon(a)).normalize();
  const dirTgt = (a, b) => wpTgtCanon(b).sub(wpTgtCanon(a)).normalize();
  const angleDeg = (u, v) => (Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1)) * 180) / Math.PI;

  const checkTimes = [0, srcClip.duration * 0.25, srcClip.duration * 0.5, srcClip.duration * 0.75, srcClip.duration];
  let maxKneeDirErr = 0, maxElbowDirErr = 0, maxPalmErr = 0, maxSegErr = 0;
  let reversedKnees = 0, reversedElbows = 0;

  // Record bind target segment lengths (already at bind pose before first setTime)
  const segPairs = [
    ["leftUpperArm", "leftLowerArm"], ["leftLowerArm", "leftHand"],
    ["rightUpperArm", "rightLowerArm"], ["rightLowerArm", "rightHand"],
    ["leftUpperLeg", "leftLowerLeg"], ["leftLowerLeg", "leftFoot"],
    ["rightUpperLeg", "rightLowerLeg"], ["rightLowerLeg", "rightFoot"],
  ];
  const restSegLen = segPairs.map(([a, b]) => wp(retargeter.mapping.targetRoles[a]).distanceTo(wp(retargeter.mapping.targetRoles[b])));

  for (const t of checkTimes) {
    srcMixer.setTime(t);
    tgtMixer.setTime(t);
    retargeter.sourceRig.root.updateMatrixWorld(true);
    retargeter.targetRig.root.updateMatrixWorld(true);
    srcInvRoot.copy(retargeter.sourceRig.root.matrixWorld).invert();
    tgtInvRoot.copy(retargeter.targetRig.root.matrixWorld).invert();

    // Check segment length preservation
    segPairs.forEach(([a, b], idx) => {
      const len = wp(retargeter.mapping.targetRoles[a]).distanceTo(wp(retargeter.mapping.targetRoles[b]));
      maxSegErr = Math.max(maxSegErr, Math.abs(len - restSegLen[idx]));
    });

    const parts = [];
    for (const side of ["left", "right"]) {
      const sU = dirSrc(retargeter.mapping.sourceRoles[`${side}UpperLeg`], retargeter.mapping.sourceRoles[`${side}LowerLeg`]);
      const sL = dirSrc(retargeter.mapping.sourceRoles[`${side}LowerLeg`], retargeter.mapping.sourceRoles[`${side}Foot`]);
      const tU = dirTgt(retargeter.mapping.targetRoles[`${side}UpperLeg`], retargeter.mapping.targetRoles[`${side}LowerLeg`]);
      const tL = dirTgt(retargeter.mapping.targetRoles[`${side}LowerLeg`], retargeter.mapping.targetRoles[`${side}Foot`]);
      const sBend = angleDeg(sU, sL), tBend = angleDeg(tU, tL);
      const sHinge = new THREE.Vector3().crossVectors(sU, sL);
      const tHinge = new THREE.Vector3().crossVectors(tU, tL);
      if (sBend > 15 && tBend > 15 && sHinge.dot(tHinge) < 0) reversedKnees++;
      maxKneeDirErr = Math.max(maxKneeDirErr, angleDeg(sU, tU), angleDeg(sL, tL));

      const sUA = dirSrc(retargeter.mapping.sourceRoles[`${side}UpperArm`], retargeter.mapping.sourceRoles[`${side}LowerArm`]);
      const sLA = dirSrc(retargeter.mapping.sourceRoles[`${side}LowerArm`], retargeter.mapping.sourceRoles[`${side}Hand`]);
      const tUA = dirTgt(retargeter.mapping.targetRoles[`${side}UpperArm`], retargeter.mapping.targetRoles[`${side}LowerArm`]);
      const tLA = dirTgt(retargeter.mapping.targetRoles[`${side}LowerArm`], retargeter.mapping.targetRoles[`${side}Hand`]);
      const sEB = angleDeg(sUA, sLA), tEB = angleDeg(tUA, tLA);
      const sEH = new THREE.Vector3().crossVectors(sUA, sLA);
      const tEH = new THREE.Vector3().crossVectors(tUA, tLA);
      if (sEB > 20 && tEB > 20 && sEH.dot(tEH) < 0) reversedElbows++;
      maxElbowDirErr = Math.max(maxElbowDirErr, angleDeg(sUA, tUA), angleDeg(sLA, tLA));

      // Hand palm normal comparison in canonical frame (when finger landmarks are present)
      const lmS = retargeter.mapping.sourceHandLandmarks[side];
      const lmT = retargeter.mapping.targetHandLandmarks[side];
      const palmOf = (ha, lm, dirFn, wpFn) => {
        if (!ha || !lm?.middle || !lm?.index || !lm?.pinky) return null;
        const fwd = dirFn(ha, lm.middle);
        const rad = wpFn(lm.index).sub(wpFn(lm.pinky)).normalize();
        return side === "left" ? new THREE.Vector3().crossVectors(fwd, rad).normalize() : new THREE.Vector3().crossVectors(rad, fwd).normalize();
      };
      const sPalm = palmOf(retargeter.mapping.sourceRoles[`${side}Hand`], lmS, dirSrc, wpSrcCanon);
      const tPalm = palmOf(retargeter.mapping.targetRoles[`${side}Hand`], lmT, dirTgt, wpTgtCanon);
      const palmErr = sPalm && tPalm ? angleDeg(sPalm, tPalm) : 0;
      maxPalmErr = Math.max(maxPalmErr, palmErr);

      // Local wrist rotation magnitude (check no 180° flip)
      const handObj = retargeter.mapping.targetRoles[`${side}Hand`];
      const handRestQ = retargeter.targetRig.rest.get(handObj).localQuaternion;
      const wristDeltaDeg = (2 * Math.acos(THREE.MathUtils.clamp(Math.abs(handObj.quaternion.dot(handRestQ)), 0, 1)) * 180) / Math.PI;

      parts.push(`${side[0].toUpperCase()}[knee:${sBend.toFixed(0)}°/${tBend.toFixed(0)}° elb:${sEB.toFixed(0)}°/${tEB.toFixed(0)}° palmErr:${palmErr.toFixed(1)}° wristΔ:${wristDeltaDeg.toFixed(0)}°]`);
    }
    console.log(`  t=${t.toFixed(3)}s: ${parts.join("  ")}`);
  }

  srcMixer.stopAllAction();
  tgtMixer.stopAllAction();
  retargeter.resetSourceToBind();
  retargeter.resetTargetToBind();

  console.log(`  Summary: maxSegLenErr=${(maxSegErr * 1000).toFixed(4)}mm  maxArmDirErr=${maxElbowDirErr.toFixed(1)}°  maxLegDirErr=${maxKneeDirErr.toFixed(1)}°  maxPalmErr=${maxPalmErr.toFixed(1)}°  reversedKnees=${reversedKnees}  reversedElbows=${reversedElbows}`);
  return { maxSegErr, maxElbowDirErr, maxKneeDirErr, maxPalmErr, reversedKnees, reversedElbows };
}

function runCLI() {
  printLinks();
  // Parse CLI args
  const args = process.argv.slice(2);
  const getArg = (flag, def) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };

  const clipArg = getArg("--clip", "Run");
  const modeArg = getArg("--mode", "all"); // inplace | moving | all
  const fps = Number(getArg("--fps", "30"));
  const outArg = getArg("--out", "");

  const srcRig = buildNodeRigFromGLB(SOURCE_GLB, SOURCE_META);
  const tgtRig = buildNodeRigFromGLB(TARGET_GLB);

  const retargeter = new HumanoidRetargeter(srcRig.root, tgtRig.root);

  console.log("=== RIG INSPECTION & CALIBRATION SUMMARY ===");
  console.log(`Source: height=${retargeter.sourceRig.height.toFixed(4)}m legLength=${retargeter.sourceFrame.legLength.toFixed(4)}m L/R=${retargeter.sourceFrame.leftRightConfirmed} toesFwd=${retargeter.sourceFrame.forwardConfirmedByToes}`);
  console.log(`Target: height=${retargeter.targetRig.height.toFixed(4)}m legLength=${retargeter.targetFrame.legLength.toFixed(4)}m L/R=${retargeter.targetFrame.leftRightConfirmed} toesFwd=${retargeter.targetFrame.forwardConfirmedByToes}`);
  console.log(`Scale ratios: legScale=${retargeter.calibration.legScale.toFixed(4)} heightScale=${retargeter.calibration.heightScale.toFixed(4)}`);
  console.log(`Target skin: verts=${retargeter.targetRig.skinStats.totalVertices} faces=${retargeter.targetRig.skinStats.totalFaces} bones=${retargeter.targetRig.skinStats.boneCount} active=${retargeter.targetRig.skinStats.activeBones} zeroWeightVerts=${retargeter.targetRig.skinStats.zeroWeightVertices} zeroWeightBones=[${retargeter.targetRig.skinStats.zeroWeightBones.join(", ")}]`);
  console.log(`Warnings:\n  - ${retargeter.mapping.warnings.join("\n  - ")}`);
  console.log("Calibration adjustments:");
  for (const a of retargeter.calibration.report.adjustments) {
    console.log(`  ${a.role.padEnd(16)} [${a.kind}] ${a.label}: ${a.deg}°`);
  }

  // Map bone names -> original GLB node indices for lossless export
  const nodeNameToIndex = new Map();
  tgtRig.nodes.forEach((n, idx) => {
    if (n.isBone || tgtRig.json.skins?.[0]?.joints?.includes(idx)) {
      nodeNameToIndex.set(n.name, idx);
    }
  });

  const clipsToRun = clipArg === "all" ? ["Run", "Walk"] : [clipArg];
  for (const cname of clipsToRun) {
    const slanimPath = `${SOURCE_ANIM_DIR}/${cname}.slanim`;
    const srcClip = loadSlanimNode(slanimPath, srcRig.byPath);
    const modes = modeArg === "all" ? [true, false] : [modeArg === "inplace"];

    for (const inPlace of modes) {
      const { clip, diagnostics } = retargeter.bakeClip(srcClip, {
        sampleRate: fps,
        inPlace,
        footIK: true,
        groundClamp: true,
      });
      console.log(`\n=== BAKED: ${clip.name} ===`);
      console.log(diagnostics);
      compareKinematics(retargeter, srcClip, clip, clip.name);

      if (outArg && modes.length === 1 && clipsToRun.length === 1) {
        const bytes = writeLosslessAnimatedGLB(TARGET_GLB, outArg, [clip], nodeNameToIndex);
        const ver = verifyWrittenGLB(outArg);
        console.log(`\nExported ${outArg} (${(bytes / 1024 / 1024).toFixed(2)} MB) -> fresh verify:`, ver);
      }
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCLI();
}
