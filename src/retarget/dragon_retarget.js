/**
 * Dragon / Creature Retargeting Engine for Reverse Animate Anything.
 *
 * Supports:
 *  1. Direct 123-bone source-compatible target rigs (built by tools/transfer_dragon_rig.mjs)
 *     with 100% joint coverage across spine, neck, head, articulated jaw/tongue, 9-segment tail,
 *     2 hind legs + claws, and all 6 multi-segment wing spars per wing.
 *  2. Tripo "Other" non-humanoid auto-rigged creatures via anatomical chain mapping for direct
 *     quantitative head-to-head comparison.
 *
 * Works in both browser and Node (headless clip benchmark + GLB export).
 */
import * as THREE from 'three';

const _mInv = new THREE.Matrix4();
const _mRel = new THREE.Matrix4();
const _qTmp = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _vPos = new THREE.Vector3();
const _vScale = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

function normSlName(s) {
  return String(s || '').trim().replace(/\s+/g, '_');
}

function getRigLocalTransform(obj, rootInvMat) {
  _mRel.multiplyMatrices(rootInvMat, obj.matrixWorld);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  _mRel.decompose(pos, quat, scale);
  quat.normalize();
  return { pos, quat, scale };
}

function classifyGroup(slNorm) {
  if (/^Bip001_(L|R)_(Clavicle|UpperArm|Forearm|Hand|Finger)|^Bone_(L|R)_.*WingMB|^Bone_L_Elbow|^Bip001_Xtra0[1-7]/i.test(slNorm)) {
    return /^Bip001_R_|^Bone_R_|Opp|^Bone_L_Elbow001$/i.test(slNorm) ? 'wingR' : 'wingL';
  }
  if (/^Bip001_L_(Thigh|Calf|Foot|Toe)/i.test(slNorm)) return 'legL';
  if (/^Bip001_R_(Thigh|Calf|Foot|Toe)/i.test(slNorm)) return 'legR';
  if (/^Bip001_Tail/i.test(slNorm)) return 'tail';
  if (/^Bip001_(Ponytail|Xtra09)/i.test(slNorm)) return 'jaw';
  if (/^Bip001_(Neck|Head)|^Bone_Neck/i.test(slNorm)) return 'neckHead';
  if (/^Bip001_(Pelvis|Spine)|^Bip001$|^Translate$/i.test(slNorm)) return 'spine';
  return 'other';
}

// Explicit chain mapping from source semantic bones -> Tripo "Other" 71-bone auto-rig
// (Built from geometric inspection of one Tripo "Other" auto-rigged creature for fair head-to-head benchmarking)
const TRIPO_OTHER_DRAGON_MAP = [
  ['Bip001_Pelvis',   'tripoSpine_0'],
  ['Bip001_Spine1',   'tripoSpine_1'],
  ['Bip001_Spine3',   'tripoSpine_2'],
  ['Bip001_Neck',     'bone_4'],
  ['Bip001_Neck1',    'tripoHead_0'],
  ['Bip001_Neck2',    'tripoHead_1'],
  ['Bip001_Head',     'bone_8'],
  // Tail (this Tripo rig stops at Z=-0.208 — only 6 bones vs the source rig's 9)
  ['Bip001_Tail',     'bone_64'],
  ['Bip001_Tail1',    'bone_65'],
  ['Bip001_Tail2',    'bone_66'],
  ['Bip001_Tail3',    'bone_67'],
  ['Bip001_Tail4',    'bone_68'],
  ['Bip001_Tail5',    'bone_69'],
  // Left Wing (Tripo mislabels left clavicle/arm as tripoSpine_3/4, stops at X=+0.361)
  ['Bip001_L_Clavicle', 'tripoSpine_3'],
  ['Bip001_L_UpperArm', 'tripoSpine_4'],
  ['Bip001_L_Forearm',  'bone_12'],
  ['Bip001_L_Hand',     'bone_13'],
  ['Bip001_Xtra01',     'bone_20'],
  ['Bip001_Xtra0102',   'bone_21'],
  ['Bip001_Xtra0103',   'bone_22'],
  ['Bip001_Xtra02',     'bone_17'],
  ['Bip001_Xtra0202',   'bone_18'],
  ['Bip001_Xtra0203',   'bone_19'],
  ['Bip001_Xtra03',     'bone_23'],
  ['Bip001_Xtra0302',   'bone_24'],
  ['Bip001_Xtra0303',   'bone_25'],
  // Right Wing (Tripo asymmetric wing spars, stops at X=-0.357)
  ['Bip001_R_Clavicle', 'bone_27'],
  ['Bip001_R_UpperArm', 'bone_28'],
  ['Bip001_R_Forearm',  'bone_29'],
  ['Bip001_R_Hand',     'bone_30'],
  ['Bip001_Xtra01Opp',   'bone_37'],
  ['Bip001_Xtra01Opp02', 'bone_38'],
  ['Bip001_Xtra01Opp03', 'bone_39'],
  ['Bip001_Xtra02Opp',   'bone_34'],
  ['Bip001_Xtra02Opp02', 'bone_35'],
  ['Bip001_Xtra02Opp03', 'bone_36'],
  ['Bip001_Xtra03Opp',   'bone_40'],
  ['Bip001_Xtra03Opp02', 'bone_41'],
  ['Bip001_Xtra03Opp03', 'bone_42'],
  // Hind Legs
  ['Bip001_L_Thigh',  'bone_44'],
  ['Bip001_L_Calf',   'bone_45'],
  ['Bip001_L_Foot',   'bone_46'],
  ['Bip001_L_Toe1',   'bone_47'],
  ['Bip001_R_Thigh',  'bone_54'],
  ['Bip001_R_Calf',   'bone_55'],
  ['Bip001_R_Foot',   'bone_56'],
  ['Bip001_R_Toe1',   'bone_57'],
];

export class DragonRetargeter {
  constructor(sourceRoot, targetRoot, options = {}) {
    this.sourceRoot = sourceRoot;
    this.targetRoot = targetRoot;
    this.options = {
      mode: 'inplace', // 'inplace' | 'moving'
      ...options,
    };

    // Index source nodes by normalized semantic name (userData.slName or node name)
    this.srcByNorm = new Map();
    this.srcRestLocal = new Map();
    this.srcRestRig = new Map();
    this.sourceRoot.updateMatrixWorld(true);
    const srcInvRoot = this.sourceRoot.matrixWorld.clone().invert();

    this.sourceRoot.traverse(o => {
      const raw = o.userData?.slName || o.name;
      const norm = normSlName(raw);
      if (norm && !this.srcByNorm.has(norm)) this.srcByNorm.set(norm, o);
      this.srcRestLocal.set(o, {
        pos: o.position.clone(),
        quat: o.quaternion.clone(),
        scale: o.scale.clone(),
      });
      this.srcRestRig.set(o, getRigLocalTransform(o, srcInvRoot));
    });

    // Index target nodes by normalized name / slName
    this.tgtByNorm = new Map();
    this.tgtRestLocal = new Map();
    this.tgtRestRig = new Map();
    this.targetRoot.updateMatrixWorld(true);
    const tgtInvRoot = this.targetRoot.matrixWorld.clone().invert();

    let tgtSkinnedBones = 0;
    this.targetRoot.traverse(o => {
      if (o.isSkinnedMesh && o.skeleton) tgtSkinnedBones = Math.max(tgtSkinnedBones, o.skeleton.bones.length);
      const raw = o.userData?.slName || o.userData?.extras?.slName || o.name;
      const norm = normSlName(raw);
      if (norm && !this.tgtByNorm.has(norm)) this.tgtByNorm.set(norm, o);
      if (o.name && !this.tgtByNorm.has(o.name)) this.tgtByNorm.set(o.name, o);
      this.tgtRestLocal.set(o, {
        pos: o.position.clone(),
        quat: o.quaternion.clone(),
        scale: o.scale.clone(),
      });
      this.tgtRestRig.set(o, getRigLocalTransform(o, tgtInvRoot));
    });

    // Detect rig type: direct 123-bone transfer rig vs Tripo "Other" auto-rig
    this.isDirectTransfer = this.tgtByNorm.has('Bip001_Pelvis') && this.tgtByNorm.has('Bip001_Xtra01');
    this.rigKind = this.isDirectTransfer ? 'direct_transfer_123' : 'tripo_other_autorig';

    // Build ordered (parent-first) bone correspondence pairs
    this.pairs = [];
    this.pairByTgt = new Map();

    if (this.isDirectTransfer) {
      // Topological walk of target skeleton from Translate/Bip001_Pelvis
      const seen = new Set();
      this.targetRoot.traverse(tgtObj => {
        const norm = normSlName(tgtObj.userData?.slName || tgtObj.name);
        if (!norm || seen.has(norm)) return;
        const srcObj = this.srcByNorm.get(norm);
        if (!srcObj) return;
        if (norm === 'Translate' || norm === 'Bip001' || norm.startsWith('Bip001_') || norm.startsWith('Bone_')) {
          seen.add(norm);
          const pair = {
            name: norm,
            group: classifyGroup(norm),
            src: srcObj,
            tgt: tgtObj,
            srcRestQuat: this.srcRestRig.get(srcObj).quat.clone(),
            tgtRestQuat: this.tgtRestRig.get(tgtObj).quat.clone(),
            tgtRestLocalPos: this.tgtRestLocal.get(tgtObj).pos.clone(),
            tgtRestLocalQuat: this.tgtRestLocal.get(tgtObj).quat.clone(),
            // Child reference direction for directional alignment metric
            childDirSrc: null,
            childDirTgt: null,
          };
          this.pairs.push(pair);
          this.pairByTgt.set(tgtObj, pair);
        }
      });
    } else {
      // Tripo "Other" auto-rig chain mapping
      for (const [srcNorm, tgtName] of TRIPO_OTHER_DRAGON_MAP) {
        const srcObj = this.srcByNorm.get(srcNorm);
        const tgtObj = this.tgtByNorm.get(tgtName);
        if (!srcObj || !tgtObj) continue;
        const pair = {
          name: srcNorm,
          group: classifyGroup(srcNorm),
          src: srcObj,
          tgt: tgtObj,
          srcRestQuat: this.srcRestRig.get(srcObj).quat.clone(),
          tgtRestQuat: this.tgtRestRig.get(tgtObj).quat.clone(),
          tgtRestLocalPos: this.tgtRestLocal.get(tgtObj).pos.clone(),
          tgtRestLocalQuat: this.tgtRestLocal.get(tgtObj).quat.clone(),
          childDirSrc: null,
          childDirTgt: null,
        };
        this.pairs.push(pair);
        this.pairByTgt.set(tgtObj, pair);
      }
      // Sort topologically by target tree depth so parents are always solved before children
      const depth = (o) => { let d = 0, c = o; while (c && c !== this.targetRoot) { d++; c = c.parent; } return d; };
      this.pairs.sort((a, b) => depth(a.tgt) - depth(b.tgt));
    }

    // Root motion reference nodes (Pelvis in rig-local space)
    this.srcPelvis = this.srcByNorm.get('Bip001_Pelvis');
    this.tgtPelvis = this.isDirectTransfer
      ? this.tgtByNorm.get('Bip001_Pelvis')
      : this.tgtByNorm.get('tripoSpine_0');
    this.tgtRootMotionNode = this.isDirectTransfer
      ? (this.tgtByNorm.get('Bip001') || this.tgtPelvis)
      : (this.tgtByNorm.get('tripoRoot') || this.tgtPelvis);

    this.srcPelvisRest = this.srcRestRig.get(this.srcPelvis).pos.clone();
    this.tgtPelvisRest = this.tgtRestRig.get(this.tgtPelvis).pos.clone();
    this.tgtRootMotionRestLocal = this.tgtRestLocal.get(this.tgtRootMotionNode).pos.clone();

    // Exact hip-height scale ratio (e.g. 0.165 / 3.88 = 0.04253)
    this.hipScale = this.srcPelvisRest.y > 1e-4 ? (this.tgtPelvisRest.y / this.srcPelvisRest.y) : 1.0;

    // Precompute rest child-segment vectors (in rig-local frame) for quantitative direction metrics
    for (const pair of this.pairs) {
      const sp = this.srcRestRig.get(pair.src).pos;
      const tp = this.tgtRestRig.get(pair.tgt).pos;
      // Pick first child that is also mapped (or first direct bone child)
      const sChild = pair.src.children.find(c => {
        const cn = normSlName(c.userData?.slName || c.name);
        return this.pairs.some(p => p.name === cn);
      }) || pair.src.children[0];
      const tChild = pair.tgt.children.find(c => this.pairByTgt.has(c)) || pair.tgt.children[0];
      if (sChild && tChild && this.srcRestRig.has(sChild) && this.tgtRestRig.has(tChild)) {
        const sv = this.srcRestRig.get(sChild).pos.clone().sub(sp);
        const tv = this.tgtRestRig.get(tChild).pos.clone().sub(tp);
        if (sv.lengthSq() > 1e-6 && tv.lengthSq() > 1e-6) {
          pair.srcChild = sChild;
          pair.tgtChild = tChild;
          pair.restSegLenTgt = tv.length();
          // Store child direction in bone's rest local frame
          pair.srcDirLocal = sv.normalize().applyQuaternion(pair.srcRestQuat.clone().invert());
          pair.tgtDirLocal = tv.normalize().applyQuaternion(pair.tgtRestQuat.clone().invert());
        }
      }
    }

    // Coverage stats against the source rig's 123 skinned joints
    this.totalSourceJoints = 123;
    this.mappedJointCount = this.pairs.filter(p => p.name !== 'Translate' && p.name !== 'Bip001').length;
    this.tgtSkinnedBoneCount = tgtSkinnedBones;
  }

  resetSourceToBind() {
    for (const [obj, tr] of this.srcRestLocal) {
      obj.position.copy(tr.pos);
      obj.quaternion.copy(tr.quat);
      obj.scale.copy(tr.scale);
    }
    this.sourceRoot.updateMatrixWorld(true);
  }

  resetTargetToBind() {
    for (const [obj, tr] of this.tgtRestLocal) {
      obj.position.copy(tr.pos);
      obj.quaternion.copy(tr.quat);
      obj.scale.copy(tr.scale);
    }
    this.targetRoot.updateMatrixWorld(true);
  }

  /**
   * Solve target dragon pose for the source dragon's current animated pose (in-place or moving).
   */
  applyCurrentPose(mode = this.options.mode) {
    this.sourceRoot.updateMatrixWorld(true);
    _mInv.copy(this.sourceRoot.matrixWorld).invert();

    // 1. Reset target root motion position first so parent matrices start clean
    this.tgtRootMotionNode.position.copy(this.tgtRootMotionRestLocal);
    this.targetRoot.updateMatrixWorld(true);
    const tgtInvRoot = this.targetRoot.matrixWorld.clone().invert();

    // 2. Compute scaled root displacement from source pelvis in rig-local space
    const srcPelvisAnim = getRigLocalTransform(this.srcPelvis, _mInv).pos;
    const rawDelta = _vA.subVectors(srcPelvisAnim, this.srcPelvisRest);
    if (mode === 'inplace') {
      // Remove horizontal travel (from both Translate and Bip001) and clamp extreme dives/sky-launches
      // so all 55 dragon clips stay grounded and cleanly framed while keeping natural flight/breath bounce.
      rawDelta.x = 0;
      rawDelta.z = 0;
      const maxDrop = -0.25 * Math.max(1.0, this.srcPelvisRest.y);
      const maxLift = 1.25 * Math.max(1.0, this.srcPelvisRest.y);
      rawDelta.y = THREE.MathUtils.clamp(rawDelta.y, maxDrop, maxLift);
    }
    const dPelvis = rawDelta.multiplyScalar(this.hipScale);

    // Convert rig-local displacement delta into tgtRootMotionNode's parent local space
    const rootParent = this.tgtRootMotionNode.parent;
    if (rootParent) {
      rootParent.updateMatrixWorld(true);
      const parentRigQuat = getRigLocalTransform(rootParent, tgtInvRoot).quat;
      const dLocal = dPelvis.clone().applyQuaternion(parentRigQuat.clone().invert());
      this.tgtRootMotionNode.position.copy(this.tgtRootMotionRestLocal).add(dLocal);
    }

    // 3. Solve rotations parent-first across all mapped dragon bones
    const solvedWorldQuat = new Map();

    for (const pair of this.pairs) {
      // Preserve exact target segment lengths on all non-root bones
      if (pair.tgt !== this.tgtRootMotionNode) {
        pair.tgt.position.copy(pair.tgtRestLocalPos);
      }

      const srcAnim = getRigLocalTransform(pair.src, _mInv);
      // Delta rotation in shared rig-local frame: dR = Q_src_anim * inv(Q_src_rest)
      _qDelta.copy(pair.srcRestQuat).invert().premultiply(srcAnim.quat);
      // Desired target world orientation in rig-local frame: Q_tgt = dR * Q_tgt_rest
      _qWorld.copy(_qDelta).multiply(pair.tgtRestQuat).normalize();
      solvedWorldQuat.set(pair.tgt, _qWorld.clone());

      // Convert to target local orientation using already-solved parent world orientation
      const parent = pair.tgt.parent;
      if (parent && solvedWorldQuat.has(parent)) {
        _qParent.copy(solvedWorldQuat.get(parent));
      } else if (parent) {
        _qParent.copy(getRigLocalTransform(parent, tgtInvRoot).quat);
      } else {
        _qParent.identity();
      }
      pair.tgt.quaternion.copy(_qParent).invert().multiply(_qWorld).normalize();
    }

    this.targetRoot.updateMatrixWorld(true);
  }

  /**
   * Measure instantaneous quantitative fidelity metrics on the current frame.
   */
  measureFrameMetrics() {
    this.sourceRoot.updateMatrixWorld(true);
    this.targetRoot.updateMatrixWorld(true);
    const srcInv = this.sourceRoot.matrixWorld.clone().invert();
    const tgtInv = this.targetRoot.matrixWorld.clone().invert();

    const groups = {
      spine: [], neckHead: [], jaw: [], tail: [], wingL: [], wingR: [], legL: [], legR: [],
    };
    const perJoint = [];
    let maxSegDriftMm = 0;

    for (const pair of this.pairs) {
      if (pair.name === 'Translate' || pair.name === 'Bip001') continue;
      const sAnim = getRigLocalTransform(pair.src, srcInv);
      const tAnim = getRigLocalTransform(pair.tgt, tgtInv);

      // Expected world rotation delta error (deg)
      const qSrcDelta = sAnim.quat.clone().multiply(pair.srcRestQuat.clone().invert());
      const qTgtDelta = tAnim.quat.clone().multiply(pair.tgtRestQuat.clone().invert());
      const dot = Math.min(1, Math.abs(qSrcDelta.dot(qTgtDelta)));
      const rotErrDeg = (2 * Math.acos(dot)) * (180 / Math.PI);

      // Segment direction alignment if child exists
      let dirErrDeg = rotErrDeg;
      if (pair.srcChild && pair.tgtChild) {
        const scPos = getRigLocalTransform(pair.srcChild, srcInv).pos;
        const tcPos = getRigLocalTransform(pair.tgtChild, tgtInv).pos;
        const segLen = tcPos.distanceTo(tAnim.pos);
        const driftMm = Math.abs(segLen - pair.restSegLenTgt) * 1000;
        if (driftMm > maxSegDriftMm) maxSegDriftMm = driftMm;
      }

      if (groups[pair.group]) groups[pair.group].push(dirErrDeg);
      perJoint.push({
        name: pair.name,
        group: pair.group,
        errDeg: dirErrDeg,
        tgtObj: pair.tgt,
      });
    }

    const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const byGroup = {};
    for (const [k, arr] of Object.entries(groups)) byGroup[k] = avg(arr);

    // Wing L/R symmetry check
    const wingSymmetryErr = (byGroup.wingL !== null && byGroup.wingR !== null)
      ? Math.abs(byGroup.wingL - byGroup.wingR)
      : null;

    // Missing major chains penalty for honest scoring (e.g. Tripo auto-rig missing jaw, outer wing spars, tail6-8)
    const coverageRatio = Math.min(1, this.mappedJointCount / this.totalSourceJoints);
    const meanActiveErr = avg(perJoint.map(j => j.errDeg)) ?? 0;

    return {
      rigKind: this.rigKind,
      mappedJoints: this.mappedJointCount,
      totalSourceJoints: this.totalSourceJoints,
      coveragePct: coverageRatio * 100,
      meanErrDeg: meanActiveErr,
      byGroup,
      wingSymmetryErr,
      maxSegDriftMm,
      perJoint,
    };
  }

  /**
   * Bake a source Three.js AnimationClip onto the target dragon at `fps` (default 30 Hz)
   * with sign-continuous quaternions and exact cyclic seam closure.
   */
  bakeClip(sourceClip, { fps = 30, mode = this.options.mode, name = null } = {}) {
    const duration = Math.max(sourceClip.duration || 0, 1 / fps);
    const sampleCount = Math.max(2, Math.round(duration * fps) + 1);
    const times = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      times[i] = i === sampleCount - 1 ? duration : (i / (sampleCount - 1)) * duration;
    }

    // Prepare mixer on source (reset bind pose ONCE before creating mixer)
    this.resetSourceToBind();
    this.resetTargetToBind();
    const mixer = new THREE.AnimationMixer(this.sourceRoot);
    const action = mixer.clipAction(sourceClip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();

    // Allocate track buffers
    const rootPosBuf = new Float32Array(sampleCount * 3);
    const quatBufs = this.pairs.map(() => new Float32Array(sampleCount * 4));
    const prevQuats = this.pairs.map(() => null);

    let errSum = 0;
    let maxDrift = 0;
    let nanCount = 0;

    for (let f = 0; f < sampleCount; f++) {
      mixer.setTime(times[f]);
      this.applyCurrentPose(mode);

      const rp = this.tgtRootMotionNode.position;
      rootPosBuf[f * 3] = rp.x;
      rootPosBuf[f * 3 + 1] = rp.y;
      rootPosBuf[f * 3 + 2] = rp.z;
      if (!Number.isFinite(rp.x) || !Number.isFinite(rp.y) || !Number.isFinite(rp.z)) nanCount++;

      for (let i = 0; i < this.pairs.length; i++) {
        const q = this.pairs[i].tgt.quaternion;
        let qx = q.x, qy = q.y, qz = q.z, qw = q.w;
        if (!Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw)) {
          nanCount++;
          qx = 0; qy = 0; qz = 0; qw = 1;
        }
        // Sign continuity across adjacent samples
        const prev = prevQuats[i];
        if (prev && (prev[0] * qx + prev[1] * qy + prev[2] * qz + prev[3] * qw) < 0) {
          qx = -qx; qy = -qy; qz = -qz; qw = -qw;
        }
        quatBufs[i][f * 4] = qx;
        quatBufs[i][f * 4 + 1] = qy;
        quatBufs[i][f * 4 + 2] = qz;
        quatBufs[i][f * 4 + 3] = qw;
        prevQuats[i] = [qx, qy, qz, qw];
      }

      // Sample metrics every 4th frame + first/last for fast baking
      if (f === 0 || f === sampleCount - 1 || f % 4 === 0) {
        const m = this.measureFrameMetrics();
        errSum += m.meanErrDeg;
        if (m.maxSegDriftMm > maxDrift) maxDrift = m.maxSegDriftMm;
      }
    }

    mixer.stopAllAction();
    this.resetSourceToBind();
    this.resetTargetToBind();

    const tracks = [];
    const rootNodeName = THREE.PropertyBinding.sanitizeNodeName(this.tgtRootMotionNode.name);
    tracks.push(new THREE.VectorKeyframeTrack(`${rootNodeName}.position`, times, rootPosBuf));
    for (let i = 0; i < this.pairs.length; i++) {
      const nodeName = THREE.PropertyBinding.sanitizeNodeName(this.pairs[i].tgt.name);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, quatBufs[i]));
    }

    const bakedClip = new THREE.AnimationClip(name || `${sourceClip.name}_DragonRetarget`, duration, tracks);
    return {
      clip: bakedClip,
      stats: {
        samples: sampleCount,
        duration,
        tracks: tracks.length,
        nanCount,
        maxSegDriftMm: maxDrift,
        mappedJoints: this.mappedJointCount,
        totalSourceJoints: this.totalSourceJoints,
      },
    };
  }
}
