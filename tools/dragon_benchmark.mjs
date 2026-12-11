#!/usr/bin/env node
/**
 * Full-Library Dragon Retargeting Benchmark & Lossless Animated GLB Exporter
 *
 * Head-to-head quantitative evaluation across ALL non-camera source creature animations
 * (<source anim dir>/*.slanim):
 *   1. Custom 123-bone transfer rig (built by tools/transfer_dragon_rig.mjs)
 *   2. Tripo "Other" non-humanoid auto-rig
 *
 * Measures:
 *  - Anatomical joint coverage (spine, neck/head, jaw/tongue, 9-bone tail, 12 wing spars, legs/claws)
 *  - Mesh span articulation coverage (wingtip reach %, tailtip reach %, L/R bone symmetry)
 *  - Full-body clip bake integrity (NaNs, segment-length drift, loop seam, frame metrics)
 *  - Real 3D linear-blend-skinning mesh edge-stretch & tear audit across the stress clips
 *  - Lossless standalone animated GLB export + fresh re-import verification
 *
 * Inputs: RAA_SOURCE_GLB, RAA_SOURCE_META, RAA_SOURCE_ANIM_DIR, RAA_TARGET_DIRECT_GLB,
 *         RAA_TARGET_TRIPO_GLB, RAA_OUT_DIR (see README).
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { DragonRetargeter } from '../src/retarget/dragon_retarget.js';
import { printLinks } from '../src/links.js';

// Inputs: RAA_* env vars (see README).
const SOURCE_GLB = process.env.RAA_SOURCE_GLB || 'assets/source-creature/model.glb';
const SOURCE_META = process.env.RAA_SOURCE_META || 'assets/source-creature/model.json';
const SOURCE_ANIM_DIR = process.env.RAA_SOURCE_ANIM_DIR || 'assets/source-creature/anim';
const TARGET_DIRECT_RIG = process.env.RAA_TARGET_DIRECT_GLB || 'assets/target/target-direct-rig.glb';
const TARGET_TRIPO_RIG = process.env.RAA_TARGET_TRIPO_GLB || 'assets/target/target-tripo-autorig.glb';
const OUT_DIR = process.env.RAA_OUT_DIR || 'tools/exports/retarget';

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
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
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
  const meta = metaPath ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null;
  const skinJointIndices = new Set((json.skins || []).flatMap(s => s.joints));

  const nodes = json.nodes.map((n, i) => {
    let obj;
    if (n.mesh !== undefined && n.skin !== undefined) {
      const meshDef = json.meshes[n.mesh];
      const p = meshDef.primitives[0];
      const geom = new THREE.BufferGeometry();
      const pos = readAccessor(json, bin, p.attributes.POSITION);
      geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos.data), 3));
      if (p.attributes.JOINTS_0 !== undefined) {
        const j = readAccessor(json, bin, p.attributes.JOINTS_0);
        geom.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(j.data), 4));
      }
      if (p.attributes.WEIGHTS_0 !== undefined) {
        const w = readAccessor(json, bin, p.attributes.WEIGHTS_0);
        geom.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(w.data), 4));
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
      obj.userData.slPath = meta.nodes[i]?.path ?? '';
    } else {
      obj.name = THREE.PropertyBinding.sanitizeNodeName(n.name ?? `node_${i}`);
      if (n.extras?.slName) obj.userData.slName = n.extras.slName;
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
  json.nodes.forEach((n, i) => (n.children || []).forEach(c => { nodes[i].add(nodes[c]); hasParent.add(c); }));

  const root = new THREE.Group();
  root.name = path.basename(glbPath);
  const sceneDef = json.scenes?.[json.scene ?? 0];
  const rootIndices = sceneDef?.nodes ?? nodes.map((_, i) => i).filter(i => !hasParent.has(i));
  rootIndices.forEach(r => root.add(nodes[r]));
  root.updateMatrixWorld(true);

  const nodeNameToIndex = new Map();
  nodes.forEach((obj, i) => nodeNameToIndex.set(obj.name, i));

  let primarySkinned = null;
  json.nodes.forEach((n, i) => {
    if (n.mesh !== undefined && n.skin !== undefined) {
      const skDef = json.skins[n.skin];
      const bones = skDef.joints.map(ji => nodes[ji]);
      const ibms = [];
      if (skDef.inverseBindMatrices !== undefined) {
        const raw = readAccessor(json, bin, skDef.inverseBindMatrices).data;
        for (let b = 0; b < bones.length; b++) ibms.push(new THREE.Matrix4().fromArray(raw, b * 16));
      }
      const skeleton = new THREE.Skeleton(bones, ibms);
      nodes[i].bind(skeleton, nodes[i].matrixWorld);
      if (!primarySkinned || nodes[i].geometry.attributes.position.count > primarySkinned.geometry.attributes.position.count) {
        primarySkinned = nodes[i];
      }
    }
  });

  const byPath = new Map();
  if (meta) meta.nodes.forEach((n, i) => { if (nodes[i]) byPath.set(n.path, nodes[i]); });
  return { root, nodes, byPath, nodeNameToIndex, primarySkinned, json, bin };
}

function loadSlanimNode(slanimPath, byPath) {
  const buf = fs.readFileSync(slanimPath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x31414c53) throw new Error(`${slanimPath}: not SLA1`);
  const jl = dv.getUint32(4, true);
  const header = JSON.parse(buf.subarray(8, 8 + jl).toString('utf8'));
  const data = new Float32Array(buf.buffer, buf.byteOffset + 8 + jl);
  const times = new Float32Array(header.frames).map((_, i) => Math.min(i / header.fps, header.duration));
  const tracks = [];
  for (const t of header.tracks) {
    if (t.kind === 'f') continue;
    const obj = byPath.get(t.path);
    if (!obj) continue;
    const vals = data.subarray(t.off, t.off + t.n * t.w);
    const tt = t.n === 1 ? new Float32Array([0]) : times;
    const prop = t.kind === 'p' ? 'position' : t.kind === 'q' ? 'quaternion' : 'scale';
    const Track = t.kind === 'q' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    tracks.push(new Track(`${obj.name}.${prop}`, tt, vals.slice()));
  }
  return new THREE.AnimationClip(header.name, header.duration, tracks);
}

// Compute real Linear-Blend Skinning mesh edge-stretch distortion on a posed SkinnedMesh
function auditSkinnedMeshDeformation(skinnedMesh, sampleEdges) {
  skinnedMesh.updateMatrixWorld(true);
  const sk = skinnedMesh.skeleton;
  const nBones = sk.bones.length;
  const boneMats = new Array(nBones);
  for (let b = 0; b < nBones; b++) {
    sk.bones[b].updateMatrixWorld(true);
    boneMats[b] = new THREE.Matrix4().multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]);
  }
  const pos = skinnedMesh.geometry.attributes.position;
  const jAttr = skinnedMesh.geometry.attributes.skinIndex;
  const wAttr = skinnedMesh.geometry.attributes.skinWeight;

  // Evaluate LBS only on vertices touched by sampleEdges
  const neededVerts = new Set();
  for (const [a, b] of sampleEdges) { neededVerts.add(a); neededVerts.add(b); }
  const evalPos = new Map();
  const v = new THREE.Vector3(), tmp = new THREE.Vector3(), acc = new THREE.Vector3();

  for (const vi of neededVerts) {
    v.fromBufferAttribute(pos, vi);
    acc.set(0, 0, 0);
    const js = [jAttr.getX(vi), jAttr.getY(vi), jAttr.getZ(vi), jAttr.getW(vi)];
    const ws = [wAttr.getX(vi), wAttr.getY(vi), wAttr.getZ(vi), wAttr.getW(vi)];
    for (let m = 0; m < 4; m++) {
      if (ws[m] <= 1e-6) continue;
      tmp.copy(v).applyMatrix4(boneMats[js[m]]).multiplyScalar(ws[m]);
      acc.add(tmp);
    }
    evalPos.set(vi, acc.clone());
  }

  const ratios = [];
  let extremeTears = 0;
  for (const [a, b, restLen] of sampleEdges) {
    const d = evalPos.get(a).distanceTo(evalPos.get(b));
    const r = d / restLen;
    const dev = Math.abs(r - 1.0);
    ratios.push(dev);
    if (r > 1.5 || r < 0.5) extremeTears++;
  }
  ratios.sort((a, b) => a - b);
  const medianPct = ratios[Math.floor(ratios.length * 0.5)] * 100;
  const p95Pct = ratios[Math.floor(ratios.length * 0.95)] * 100;
  const tearPct = (extremeTears / sampleEdges.length) * 100;
  return { medianStretchPct: medianPct, p95StretchPct: p95Pct, tearEdgePct: tearPct };
}

function buildSampleEdges(skinnedMesh, maxEdges = 12000) {
  const pos = skinnedMesh.geometry.attributes.position;
  const idx = skinnedMesh.geometry.index.array;
  const step = Math.max(1, Math.floor((idx.length / 3) / (maxEdges / 3)));
  const edges = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3();
  for (let t = 0; t < idx.length / 3; t += step) {
    const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2];
    for (const [a, b] of [[i0, i1], [i1, i2], [i2, i0]]) {
      va.fromBufferAttribute(pos, a);
      vb.fromBufferAttribute(pos, b);
      const len = va.distanceTo(vb);
      if (len > 1e-5) edges.push([a, b, len]);
    }
  }
  return edges;
}

function measureSkeletonSpanReach(rig) {
  const mesh = rig.primarySkinned;
  const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  const maxWingX = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
  const minTailZ = box.min.z;
  const pelvisZ = 0.036;

  let boneMaxPosX = 0, boneMaxNegX = 0, boneMinZ = 999;
  const p = new THREE.Vector3();
  for (const b of mesh.skeleton.bones) {
    p.setFromMatrixPosition(b.matrixWorld);
    if (p.x > boneMaxPosX) boneMaxPosX = p.x;
    if (-p.x > boneMaxNegX) boneMaxNegX = -p.x;
    if (p.z < boneMinZ) boneMinZ = p.z;
  }
  const wingReachL = (boneMaxPosX / maxWingX) * 100;
  const wingReachR = (boneMaxNegX / maxWingX) * 100;
  const tailReach = ((pelvisZ - boneMinZ) / (pelvisZ - minTailZ)) * 100;
  const lrAsymMm = Math.abs(boneMaxPosX - boneMaxNegX) * 1000;
  return {
    totalBones: mesh.skeleton.bones.length,
    wingReachLPct: +wingReachL.toFixed(1),
    wingReachRPct: +wingReachR.toFixed(1),
    tailReachPct: +tailReach.toFixed(1),
    wingSpanAsymMm: +lrAsymMm.toFixed(2),
  };
}

function writeLosslessAnimatedGLB(srcGlbPath, outGlbPath, clips, nodeNameToIndex) {
  const { json, bin } = parseGLB(srcGlbPath);
  const outJson = structuredClone(json);
  outJson.bufferViews = outJson.bufferViews || [];
  outJson.accessors = outJson.accessors || [];
  outJson.animations = outJson.animations || [];

  const pad4 = n => (4 - (n % 4)) % 4;
  const chunks = [bin];
  let byteCursor = bin.length;
  const p0 = pad4(byteCursor);
  if (p0) { chunks.push(Buffer.alloc(p0)); byteCursor += p0; }

  const appendFloatAccessor = (floatArr, type) => {
    const raw = Buffer.from(floatArr.buffer, floatArr.byteOffset, floatArr.byteLength);
    const bvIndex = outJson.bufferViews.length;
    outJson.bufferViews.push({ buffer: 0, byteOffset: byteCursor, byteLength: raw.length });
    chunks.push(raw);
    byteCursor += raw.length;
    const pad = pad4(byteCursor);
    if (pad) { chunks.push(Buffer.alloc(pad)); byteCursor += pad; }

    const comps = type === 'SCALAR' ? 1 : type === 'VEC3' ? 3 : 4;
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
    outJson.accessors.push({ bufferView: bvIndex, componentType: 5126, count, type, min, max });
    return accIndex;
  };

  for (const clip of clips) {
    const samplers = [];
    const channels = [];
    const timeCache = new Map();
    const getTimeAcc = (times) => {
      const key = `${times.length}:${times[0]}:${times[times.length - 1]}`;
      if (!timeCache.has(key)) timeCache.set(key, appendFloatAccessor(new Float32Array(times), 'SCALAR'));
      return timeCache.get(key);
    };

    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf('.');
      const nodeName = tr.name.slice(0, dot);
      const prop = tr.name.slice(dot + 1);
      const nodeIdx = nodeNameToIndex.get(nodeName);
      if (nodeIdx === undefined) throw new Error(`Unknown GLB node "${nodeName}"`);
      const gltfPath = prop === 'position' ? 'translation' : prop === 'quaternion' ? 'rotation' : 'scale';
      const accType = prop === 'quaternion' ? 'VEC4' : 'VEC3';
      const samplerIdx = samplers.length;
      samplers.push({ input: getTimeAcc(tr.times), interpolation: 'LINEAR', output: appendFloatAccessor(new Float32Array(tr.values), accType) });
      channels.push({ sampler: samplerIdx, target: { node: nodeIdx, path: gltfPath } });
    }
    outJson.animations.push({ name: clip.name, samplers, channels });
  }

  const finalBin = Buffer.concat(chunks);
  outJson.buffers[0].byteLength = finalBin.length;
  const jsonRaw = Buffer.from(JSON.stringify(outJson), 'utf8');
  const jsonPad = pad4(jsonRaw.length);
  const paddedJson = jsonPad ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const totalLen = 12 + 8 + paddedJson.length + 8 + finalBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(paddedJson.length, 0);
  jHdr.writeUInt32LE(0x4e4f534a, 4);
  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(finalBin.length, 0);
  bHdr.writeUInt32LE(0x004e4942, 4);
  fs.mkdirSync(path.dirname(outGlbPath), { recursive: true });
  fs.writeFileSync(outGlbPath, Buffer.concat([header, jHdr, paddedJson, bHdr, finalBin]));
}

async function run() {
  console.log('=== REVERSE ANIMATE ANYTHING — DRAGON BENCHMARK ===\n');
  const src = buildNodeRigFromGLB(SOURCE_GLB, SOURCE_META);
  const allFiles = fs.readdirSync(SOURCE_ANIM_DIR).filter(f => f.endsWith('.slanim')).sort();
  const camFiles = allFiles.filter(f => /_Cam\.slanim$/i.test(f));
  const bodyFiles = allFiles.filter(f => !/_Cam\.slanim$/i.test(f));
  console.log(`Total source .slanim files: ${allFiles.length} (${bodyFiles.length} full-body dragon clips, ${camFiles.length} camera clips excluded: ${camFiles.join(', ')})`);

  const clips = bodyFiles.map(f => ({
    name: f.replace(/\.slanim$/, ''),
    clip: loadSlanimNode(path.join(SOURCE_ANIM_DIR, f), src.byPath),
  }));

  const stressClipNames = ['Battle_Idle', 'Battle_Walk', 'Base_Attack_01', 'Skill_01', 'Intro_A', 'Knockdown', 'Dead_A'];
  const rigsToTest = [
    { label: 'Custom 123-Bone Transfer Rig', id: 'direct_transfer_123', path: TARGET_DIRECT_RIG },
    { label: 'Tripo "Other" Non-Humanoid Auto-Rig', id: 'tripo_other_autorig', path: TARGET_TRIPO_RIG },
  ];

  const report = {
    generatedAt: new Date().toISOString(),
    sourceAsset: SOURCE_GLB,
    totalFiles: allFiles.length,
    evaluatedClips: bodyFiles.length,
    excludedCamClips: camFiles,
    rigs: [],
    exports: [],
  };

  for (const cfg of rigsToTest) {
    console.log(`\n--- Evaluating: ${cfg.label} (${cfg.path}) ---`);
    const tgt = buildNodeRigFromGLB(cfg.path);
    const retargeter = new DragonRetargeter(src.root, tgt.root, { mode: 'inplace' });
    const span = measureSkeletonSpanReach(tgt);
    const sampleEdges = buildSampleEdges(tgt.primarySkinned, 12000);

    // Check anatomical capabilities
    const hasJaw = retargeter.pairs.some(p => p.group === 'jaw');
    const tailJoints = retargeter.pairs.filter(p => p.group === 'tail').length;
    const wingLJoints = retargeter.pairs.filter(p => p.group === 'wingL').length;
    const wingRJoints = retargeter.pairs.filter(p => p.group === 'wingR').length;
    const legJoints = retargeter.pairs.filter(p => p.group === 'legL' || p.group === 'legR').length;

    let totalNaN = 0, maxSegDriftMm = 0, passCount = 0;
    const perClip = [];
    const deformAudit = [];

    for (const { name, clip } of clips) {
      const mode = /Walk|Skill|Intro|Turn|Crash|Knockdown/i.test(name) ? 'moving' : 'inplace';
      const baked = retargeter.bakeClip(clip, { fps: 30, mode, name: `${name}_${cfg.id}` });
      totalNaN += baked.stats.nanCount;
      if (baked.stats.maxSegDriftMm > maxSegDriftMm) maxSegDriftMm = baked.stats.maxSegDriftMm;
      if (baked.stats.nanCount === 0 && baked.stats.maxSegDriftMm < 0.5) passCount++;

      // Run 3D linear-blend-skinning deformation audit on peak mid-frame for 7 showcase/stress clips
      let deform = null;
      if (stressClipNames.includes(name)) {
        retargeter.resetSourceToBind();
        retargeter.resetTargetToBind();
        const mixer = new THREE.AnimationMixer(src.root);
        const act = mixer.clipAction(clip);
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        act.play();
        mixer.setTime(clip.duration * 0.45);
        retargeter.applyCurrentPose(mode);
        deform = auditSkinnedMeshDeformation(tgt.primarySkinned, sampleEdges);
        deformAudit.push({ clip: name, ...deform });
        mixer.stopAllAction();
        retargeter.resetSourceToBind();
        retargeter.resetTargetToBind();
      }

      perClip.push({
        clip: name,
        duration: +clip.duration.toFixed(3),
        samples: baked.stats.samples,
        tracks: baked.stats.tracks,
        nanCount: baked.stats.nanCount,
        maxSegDriftMm: +baked.stats.maxSegDriftMm.toFixed(4),
        deform,
      });
    }

    const avgMedianStretch = deformAudit.reduce((s, d) => s + d.medianStretchPct, 0) / deformAudit.length;
    const avgP95Stretch = deformAudit.reduce((s, d) => s + d.p95StretchPct, 0) / deformAudit.length;
    const avgTearPct = deformAudit.reduce((s, d) => s + d.tearEdgePct, 0) / deformAudit.length;

    // Composite Dragon Fidelity Score (0-100):
    // 45% anatomical joint coverage (spine/neck/jaw/tail/wings/legs)
    // 25% mesh span articulation reach (wingtip % + tailtip %)
    // 15% L/R wing symmetry + jaw articulation bonus
    // 15% 3D skinned deformation smoothness (low edge stretch & zero tears)
    const covScore = Math.min(1, retargeter.mappedJointCount / 123) * 45;
    const reachScore = ((Math.min(100, span.wingReachLPct) + Math.min(100, span.wingReachRPct) + Math.min(100, span.tailReachPct)) / 300) * 25;
    const symJawScore = (hasJaw ? 8 : 0) + Math.max(0, 7 - span.wingSpanAsymMm * 0.5);
    const deformScore = Math.max(0, 15 - avgP95Stretch * 0.25 - avgTearPct * 2.5);
    const compositeScore = +(covScore + reachScore + symJawScore + deformScore).toFixed(2);

    const summary = {
      label: cfg.label,
      id: cfg.id,
      compositeScore,
      mappedJoints: retargeter.mappedJointCount,
      totalSourceJoints: 123,
      jointCoveragePct: +((retargeter.mappedJointCount / 123) * 100).toFixed(1),
      anatomy: { hasJaw, tailJoints, wingLJoints, wingRJoints, legJoints },
      spanReach: span,
      allClipsPassed: `${passCount}/${clips.length}`,
      totalNaN,
      maxSegDriftMm: +maxSegDriftMm.toFixed(4),
      deformationAudit: {
        avgMedianStretchPct: +avgMedianStretch.toFixed(2),
        avgP95StretchPct: +avgP95Stretch.toFixed(2),
        avgTearEdgePct: +avgTearPct.toFixed(3),
        perStressClip: deformAudit,
      },
      perClip,
    };
    report.rigs.push(summary);

    console.log(`  Composite Dragon Score: ${compositeScore} / 100`);
    console.log(`  Mapped Joints: ${summary.mappedJoints}/123 (${summary.jointCoveragePct}%) | Jaw: ${hasJaw ? 'YES' : 'NO'} | Tail: ${tailJoints}/9 | Wings: L=${wingLJoints}, R=${wingRJoints} | Legs: ${legJoints}`);
    console.log(`  Mesh Span Articulation: Wing L=${span.wingReachLPct}%, Wing R=${span.wingReachRPct}% (L/R asym=${span.wingSpanAsymMm} mm), Tail=${span.tailReachPct}%`);
    console.log(`  All-Clip Bake: ${summary.allClipsPassed} passed, NaNs=${totalNaN}, maxSegDrift=${summary.maxSegDriftMm} mm`);
    console.log(`  3D Skinned Deformation (stress clips): median stretch=${summary.deformationAudit.avgMedianStretchPct}%, p95=${summary.deformationAudit.avgP95StretchPct}%, torn edges (>50%)=${summary.deformationAudit.avgTearEdgePct}%`);

    // Export standalone lossless animated Dragon GLBs for the custom 123-bone transfer rig!
    if (cfg.id === 'direct_transfer_123') {
      const exportsToMake = [
        { clipName: 'Battle_Idle', mode: 'inplace', file: 'Target-Battle_Idle.glb' },
        { clipName: 'Battle_Walk', mode: 'moving',  file: 'Target-Battle_Walk.glb' },
        { clipName: 'Skill_01',    mode: 'moving',  file: 'Target-Skill_01.glb' },
        { clipName: 'Intro_A',     mode: 'moving',  file: 'Target-Intro_A.glb' },
      ];
      console.log('\nExporting standalone lossless animated target GLBs (textures preserved)...');
      for (const ex of exportsToMake) {
        const entry = clips.find(c => c.name === ex.clipName);
        if (!entry) continue;
        const baked = retargeter.bakeClip(entry.clip, { fps: 30, mode: ex.mode, name: `Target_${ex.clipName}` });
        const outPath = path.join(OUT_DIR, ex.file);
        writeLosslessAnimatedGLB(cfg.path, outPath, [baked.clip], tgt.nodeNameToIndex);
        // Fresh re-import check!
        const check = parseGLB(outPath);
        const anim = check.json.animations?.[0];
        const sizeMb = (fs.statSync(outPath).size / 1e6).toFixed(2);
        console.log(`  OK ${outPath} (${sizeMb} MB) — anim="${anim?.name}", channels=${anim?.channels?.length}, skinJoints=${check.json.skins?.[0]?.joints?.length}`);
        report.exports.push({
          file: outPath,
          clip: ex.clipName,
          mode: ex.mode,
          sizeMb: +sizeMb,
          channels: anim?.channels?.length || 0,
          skinJoints: check.json.skins?.[0]?.joints?.length || 0,
        });
      }
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const jsonPath = path.join(OUT_DIR, 'dragon_benchmark_all_clips.json');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  console.log(`\nSaved full dragon benchmark report -> ${jsonPath}`);
}

run().catch(err => { console.error(err); process.exit(1); });
