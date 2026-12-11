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
import * as THREE from "three";
import { HumanoidRetargeter } from "../src/retarget/retargeter.js";
import { printLinks } from "../src/links.js";

// Inputs: RAA_* env vars (see README).
const SOURCE_GLB = process.env.RAA_SOURCE_GLB || "assets/source-humanoid/model.glb";
const SOURCE_META = process.env.RAA_SOURCE_META || "assets/source-humanoid/model.json";
const SOURCE_ANIM_DIR = process.env.RAA_SOURCE_ANIM_DIR || "assets/source-humanoid/anim";
const TARGET_GLB = process.env.RAA_TARGET_GLB || "assets/target/target-humanoid.glb";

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

/**
 * Reconstruct a Three.js scene with SkinnedMeshes, Skeletons, and BufferGeometries from a GLB in Node
 * (no DOM/ImageBitmap required). Matches GLTFLoader + loadCharacter conventions.
 */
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
      obj.name = THREE.PropertyBinding.sanitizeNodeName(n.name ?? `node_${i}`);
    }
    obj.userData.gltfNodeIndex = i;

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

  // Bind skins
  json.nodes.forEach((n, i) => {
    if (n.mesh !== undefined && n.skin !== undefined) {
      const skDef = json.skins[n.skin];
      const bones = skDef.joints.map((ji) => nodes[ji]);
      let ibms = [];
      if (skDef.inverseBindMatrices !== undefined) {
        const raw = readAccessor(json, bin, skDef.inverseBindMatrices).data;
        for (let b = 0; b < bones.length; b++) ibms.push(new THREE.Matrix4().fromArray(raw, b * 16));
      }
      const skeleton = new THREE.Skeleton(bones, ibms);
      nodes[i].bind(skeleton, nodes[i].matrixWorld);
    }
  });

  const byPath = new Map();
  if (meta) {
    meta.nodes.forEach((n, i) => { if (nodes[i]) byPath.set(n.path, nodes[i]); });
  }
  return { root, nodes, byPath, json, bin };
}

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
function writeLosslessAnimatedGLB(srcGlbPath, outGlbPath, clips, nodeNameToIndex) {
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
function verifyWrittenGLB(glbPath) {
  const { json, bin } = parseGLB(glbPath);
  const rig = buildNodeRigFromGLB(glbPath);
  const anims = json.animations || [];
  const results = [];
  for (const a of anims) {
    let validChannels = 0;
    let hasNaN = false;
    for (const ch of a.channels) {
      if (ch.target.node >= 0 && ch.target.node < json.nodes.length) validChannels++;
      const s = a.samplers[ch.sampler];
      const out = readAccessor(json, bin, s.output).data;
      for (let i = 0; i < out.length; i++) if (Number.isNaN(out[i])) hasNaN = true;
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
    ok: results.length > 0 && results.every((r) => r.validChannels === r.channels && !r.hasNaN) && (json.skins?.[0]?.joints?.length ?? 0) === 63,
  };
}

// Detailed kinematic comparison across key frames (Source vs Retargeted Target)
function compareKinematics(retargeter, srcClip, bakedClip, label) {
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

  const wp = (o) => o.getWorldPosition(new THREE.Vector3());
  const dir = (a, b) => wp(b).sub(wp(a)).normalize();
  const angleDeg = (u, v) => (Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1)) * 180) / Math.PI;
  const fmt = (v) => `(${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)})`;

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

    // Check segment length preservation
    segPairs.forEach(([a, b], idx) => {
      const len = wp(retargeter.mapping.targetRoles[a]).distanceTo(wp(retargeter.mapping.targetRoles[b]));
      maxSegErr = Math.max(maxSegErr, Math.abs(len - restSegLen[idx]));
    });

    const parts = [];
    for (const side of ["left", "right"]) {
      const sU = dir(retargeter.mapping.sourceRoles[`${side}UpperLeg`], retargeter.mapping.sourceRoles[`${side}LowerLeg`]);
      const sL = dir(retargeter.mapping.sourceRoles[`${side}LowerLeg`], retargeter.mapping.sourceRoles[`${side}Foot`]);
      const tU = dir(retargeter.mapping.targetRoles[`${side}UpperLeg`], retargeter.mapping.targetRoles[`${side}LowerLeg`]);
      const tL = dir(retargeter.mapping.targetRoles[`${side}LowerLeg`], retargeter.mapping.targetRoles[`${side}Foot`]);
      const sBend = angleDeg(sU, sL), tBend = angleDeg(tU, tL);
      const sHinge = new THREE.Vector3().crossVectors(sU, sL);
      const tHinge = new THREE.Vector3().crossVectors(tU, tL);
      if (sBend > 15 && tBend > 15 && sHinge.dot(tHinge) < 0) reversedKnees++;
      maxKneeDirErr = Math.max(maxKneeDirErr, angleDeg(sU, tU), angleDeg(sL, tL));

      const sUA = dir(retargeter.mapping.sourceRoles[`${side}UpperArm`], retargeter.mapping.sourceRoles[`${side}LowerArm`]);
      const sLA = dir(retargeter.mapping.sourceRoles[`${side}LowerArm`], retargeter.mapping.sourceRoles[`${side}Hand`]);
      const tUA = dir(retargeter.mapping.targetRoles[`${side}UpperArm`], retargeter.mapping.targetRoles[`${side}LowerArm`]);
      const tLA = dir(retargeter.mapping.targetRoles[`${side}LowerArm`], retargeter.mapping.targetRoles[`${side}Hand`]);
      const sEB = angleDeg(sUA, sLA), tEB = angleDeg(tUA, tLA);
      const sEH = new THREE.Vector3().crossVectors(sUA, sLA);
      const tEH = new THREE.Vector3().crossVectors(tUA, tLA);
      if (sEB > 20 && tEB > 20 && sEH.dot(tEH) < 0) reversedElbows++;
      maxElbowDirErr = Math.max(maxElbowDirErr, angleDeg(sUA, tUA), angleDeg(sLA, tLA));

      // Hand palm normal comparison
      const lmS = retargeter.mapping.sourceHandLandmarks[side];
      const lmT = retargeter.mapping.targetHandLandmarks[side];
      const palmOf = (ha, lm) => {
        const fwd = dir(ha, lm.middle);
        const rad = wp(lm.index).sub(wp(lm.pinky)).normalize();
        return side === "left" ? new THREE.Vector3().crossVectors(fwd, rad).normalize() : new THREE.Vector3().crossVectors(rad, fwd).normalize();
      };
      const sPalm = palmOf(retargeter.mapping.sourceRoles[`${side}Hand`], lmS);
      const tPalm = palmOf(retargeter.mapping.targetRoles[`${side}Hand`], lmT);
      const palmErr = angleDeg(sPalm, tPalm);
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
