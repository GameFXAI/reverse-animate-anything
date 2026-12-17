// Core humanoid animation retargeter:
// - Parent-first world-space delta retargeting in a shared canonical character frame
// - Leg-length scaled pelvis height & root translation (in-place & moving modes)
// - Sibling twist bone driving (e.g., Neck_Twist_A)
// - Foot contact detection, two-bone leg IK cleanup, and ground-penetration clamp
// - 30/60 Hz AnimationClip baking with normalized, sign-continuous quaternions and seamless loops
import * as THREE from "three";
import { inspectRig, analyzeCharacterFrame, snapshotTransforms, restoreTransforms, disambiguateNonBoneDuplicates } from "./rig_inspect.js";
import { buildBoneMapping, BIPED_SOURCE_SPEC, UNITY_HUMANOID_TARGET_SPEC } from "./mapping.js";
import { calibrateReferencePose, DEFAULT_CALIBRATION_OPTIONS } from "./calibrate.js";
import { solveTwoBoneLegIK, detectFootContacts, estimateInPlaceForwardSpeed } from "./ik.js";

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m0 = new THREE.Matrix4();

/**
 * Helper: convert a bone's world position into its rig's root-local space, then canonical character frame.
 */
function boneRigLocalPos(bone, rigRoot) {
  rigRoot.updateMatrixWorld(true);
  _m0.copy(rigRoot.matrixWorld).invert();
  return bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(_m0);
}

function boneRigLocalQuat(bone, rigRoot) {
  const rootQInv = rigRoot.getWorldQuaternion(_q0).invert();
  return bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQInv).normalize();
}

function setBoneCanonicalWorldQuat(bone, canonQ, targetRigRoot, targetFromCanonQ) {
  // rigLocalQ = fromCanon * canonQ
  const rigLocalQ = _q0.copy(targetFromCanonQ).multiply(canonQ).normalize();
  // worldQ = targetRootWorldQ * rigLocalQ
  const rootWorldQ = targetRigRoot.getWorldQuaternion(_q1);
  const worldQ = _q2.copy(rootWorldQ).multiply(rigLocalQ).normalize();
  // localQ = inv(parentWorldQ) * worldQ
  bone.parent.updateWorldMatrix(true, false);
  const parentWorldQ = bone.parent.getWorldQuaternion(_q1);
  bone.quaternion.copy(parentWorldQ).invert().multiply(worldQ).normalize();
  bone.updateMatrixWorld(true);
}

function setBoneCanonicalWorldPos(bone, canonPos, targetRigRoot, targetFromCanonQ) {
  const rigLocalPos = _v0.copy(canonPos).applyQuaternion(targetFromCanonQ);
  const worldPos = targetRigRoot.localToWorld(rigLocalPos);
  bone.parent.updateWorldMatrix(true, false);
  bone.position.copy(bone.parent.worldToLocal(worldPos));
  bone.updateMatrixWorld(true);
}

export class HumanoidRetargeter {
  constructor(sourceRoot, targetRoot, {
    sourceSpec = BIPED_SOURCE_SPEC,
    targetSpec = null, // null -> auto-detect preset (Unity, UE5, VRM, Mixamo, ActorCore)
    includeFingers = true,
    calibrationOptions = DEFAULT_CALIBRATION_OPTIONS,
    sourceLabel = "Source",
    targetLabel = "Target",
  } = {}) {
    this.sourceRig = inspectRig(sourceRoot, { label: sourceLabel, useSlName: true });
    this.targetRig = inspectRig(targetRoot, { label: targetLabel, useSlName: false });

    // Disambiguate duplicate non-bone wrapper names (like Tripo's nested `node_0`) without touching bones
    this.renamedWrappers = disambiguateNonBoneDuplicates(targetRoot, this.targetRig.boneSet);

    this.mapping = buildBoneMapping(this.sourceRig, this.targetRig, { sourceSpec, targetSpec, includeFingers });
    this.sourceFrame = analyzeCharacterFrame(this.sourceRig, this.mapping.sourceRoles);
    this.targetFrame = analyzeCharacterFrame(this.targetRig, this.mapping.targetRoles);

    this.sourceFromCanonQ = this.sourceFrame.frameQuaternion.clone();
    this.targetFromCanonQ = this.targetFrame.frameQuaternion.clone();

    // Save clean bind poses for instant reset & neutral-pose comparison
    this.sourceBindSnap = snapshotTransforms(sourceRoot);
    this.targetBindSnap = snapshotTransforms(targetRoot);

    this.calibrationOptions = { ...DEFAULT_CALIBRATION_OPTIONS, ...calibrationOptions };
    this.calibration = calibrateReferencePose(
      this.sourceRig,
      this.targetRig,
      this.mapping,
      this.sourceFrame,
      this.targetFrame,
      this.calibrationOptions,
    );

    // Compute shoe sole offset below ankle/toes in target's native units for ground-penetration clamping
    this.targetGroundY = this.targetFrame.groundY; // ~0.0004
    const lToeName = this.mapping.byRole.leftToes?.targetName;
    const rToeName = this.mapping.byRole.rightToes?.targetName;
    const lFootName = this.mapping.byRole.leftFoot?.targetName;
    const rFootName = this.mapping.byRole.rightFoot?.targetName;
    const toeSoleY = Math.min(
      this.targetRig.skinStats.perBoneMinY.get(lToeName) ?? this.targetGroundY,
      this.targetRig.skinStats.perBoneMinY.get(rToeName) ?? this.targetGroundY,
    );
    const footSoleY = Math.min(
      this.targetRig.skinStats.perBoneMinY.get(lFootName) ?? this.targetGroundY,
      this.targetRig.skinStats.perBoneMinY.get(rFootName) ?? this.targetGroundY,
    );
    this.targetToeRestY = this.targetFrame.toeRestHeight + this.targetGroundY;
    this.targetFootRestY = this.targetFrame.footRestHeight + this.targetGroundY;
    this.targetToeSoleClearance = Math.max(0.004, this.targetToeRestY - toeSoleY);
    this.targetFootSoleClearance = Math.max(0.01, this.targetFootRestY - footSoleY);

    this._assertFiniteCalibration();
  }

  _assertFiniteCalibration() {
    for (const rig of [this.sourceRig, this.targetRig]) {
      if ((rig.skinStats?.nonFiniteVertices || 0) > 0) {
        throw new Error(
          `[${rig.label}] Non-finite mesh vertex/weight data detected (${rig.skinStats.nonFiniteVertices} vertices); check GLB decompression and attribute quantization.`,
        );
      }
    }

    const scalars = [
      ["sourceFrame.groundY", this.sourceFrame.groundY],
      ["sourceFrame.pelvisHeight", this.sourceFrame.pelvisHeight],
      ["sourceFrame.footRestHeight", this.sourceFrame.footRestHeight],
      ["sourceFrame.toeRestHeight", this.sourceFrame.toeRestHeight],
      ["sourceFrame.legLength", this.sourceFrame.legLength],
      ["targetFrame.groundY", this.targetFrame.groundY],
      ["targetFrame.pelvisHeight", this.targetFrame.pelvisHeight],
      ["targetFrame.footRestHeight", this.targetFrame.footRestHeight],
      ["targetFrame.toeRestHeight", this.targetFrame.toeRestHeight],
      ["targetFrame.legLength", this.targetFrame.legLength],
      ["calibration.legScale", this.calibration.legScale],
      ["calibration.heightScale", this.calibration.heightScale],
      ["targetGroundY", this.targetGroundY],
      ["targetToeSoleClearance", this.targetToeSoleClearance],
      ["targetFootSoleClearance", this.targetFootSoleClearance],
    ];
    for (const [name, val] of scalars) {
      if (!Number.isFinite(val)) {
        throw new Error(`HumanoidRetargeter calibration produced non-finite ${name} (${val})`);
      }
    }
    if (this.sourceFrame.legLength <= 0 || this.targetFrame.legLength <= 0 || this.calibration.legScale <= 0 || this.calibration.heightScale <= 0) {
      throw new Error(
        `HumanoidRetargeter calibration produced non-positive scale/length (srcLeg=${this.sourceFrame.legLength}, tgtLeg=${this.targetFrame.legLength}, heightScale=${this.calibration.heightScale})`,
      );
    }

    for (const [label, v] of [
      ["calibration.srcRestPelvisCanon", this.calibration.srcRestPelvisCanon],
      ["calibration.tgtRestPelvisCanon", this.calibration.tgtRestPelvisCanon],
    ]) {
      if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
        throw new Error(`HumanoidRetargeter calibration produced non-finite vector ${label}`);
      }
    }

    for (const [mapName, map] of [
      ["srcCalibCanonQ", this.calibration.srcCalibCanonQ],
      ["tgtCalibCanonQ", this.calibration.tgtCalibCanonQ],
      ["twistCalibCanonQ", this.calibration.twistCalibCanonQ],
      ["interpCalibCanonQ", this.calibration.interpCalibCanonQ],
    ]) {
      for (const [k, q] of Object.entries(map || {})) {
        if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z) || !Number.isFinite(q.w)) {
          throw new Error(`HumanoidRetargeter calibration produced non-finite quaternion ${mapName}.${k}`);
        }
      }
    }
  }

  recalibrate(newOptions = {}) {
    this.resetTargetToBind();
    this.calibrationOptions = { ...this.calibrationOptions, ...newOptions };
    this.calibration = calibrateReferencePose(
      this.sourceRig,
      this.targetRig,
      this.mapping,
      this.sourceFrame,
      this.targetFrame,
      this.calibrationOptions,
    );
    this._assertFiniteCalibration();
    return this.calibration;
  }

  resetTargetToBind() {
    restoreTransforms(this.targetBindSnap);
    this.targetRig.root.updateMatrixWorld(true);
  }

  resetSourceToBind() {
    restoreTransforms(this.sourceBindSnap);
    this.sourceRig.root.updateMatrixWorld(true);
  }

  /**
   * Retarget the CURRENT pose of `sourceRig` onto `targetRig` (single-frame FK transfer).
   * Options:
   *  - inPlace: strip horizontal root travel (keep vertical bounce + cyclic sway)
   *  - rootMotionOffsetCanon: optional extra canonical world offset (e.g. synthesized forward travel in moving mode)
   *  - baseTranslateCanon: source Translate node horizontal offset at frame 0 (to remove initial offset cleanly)
   *  - groundClamp: lift legs via 2-bone IK if toe/foot dips below ground
   */
  applyCurrentPose({
    inPlace = true,
    rootMotionOffsetCanon = null,
    srcTranslateZeroCanon = null,
    groundClamp = false,
  } = {}) {
    this.sourceRig.root.updateMatrixWorld(true);
    this.targetRig.root.updateMatrixWorld(true);

    const sCanon = this.sourceFrame.toCanonicalQuat;
    const tFromCanon = this.targetFromCanonQ;
    const cal = this.calibration;

    // 1. Reset target local positions to exact bind pose so segment lengths are 100% preserved
    for (const pair of this.mapping.pairs) {
      const rest = this.targetRig.rest.get(pair.target);
      if (rest) pair.target.position.copy(rest.localPosition);
    }
    this.targetRig.root.updateMatrixWorld(true);

    // 2. Pelvis height & root translation (scaled by leg length, converted to target parent local space)
    const srcPelvisRigPos = boneRigLocalPos(this.mapping.sourceRoles.hips, this.sourceRig.root);
    const srcPelvisCanon = srcPelvisRigPos.clone().applyQuaternion(sCanon);
    const deltaPelvis = srcPelvisCanon.clone().sub(cal.srcRestPelvisCanon);

    if (inPlace) {
      // If the clip has genuine root travel on `Translate`, strip ONLY `Translate`'s horizontal motion
      // so cyclic pelvis sway on `Bip001` (like an in-place run cycle's ±3 cm sway) is preserved naturally!
      const trNode = this.mapping.sourceMotionNodes.translate;
      if (trNode) {
        const trPos = boneRigLocalPos(trNode, this.sourceRig.root).applyQuaternion(sCanon);
        if (srcTranslateZeroCanon) trPos.sub(srcTranslateZeroCanon);
        deltaPelvis.x -= trPos.x;
        deltaPelvis.z -= trPos.z;
      }
    }

    const tgtPelvisCanon = cal.tgtRestPelvisCanon.clone().addScaledVector(deltaPelvis, cal.legScale);
    if (rootMotionOffsetCanon) {
      tgtPelvisCanon.add(rootMotionOffsetCanon);
    }
    setBoneCanonicalWorldPos(this.mapping.targetRoles.hips, tgtPelvisCanon, this.targetRig.root, tFromCanon);

    // 3. Precompute all source canonical world rotation deltas for every mapped core role
    const roleDeltas = {};
    for (const pair of this.mapping.pairs) {
      const srcAnimRigQ = boneRigLocalQuat(pair.source, this.sourceRig.root);
      const srcAnimCanonQ = sCanon.clone().multiply(srcAnimRigQ).normalize();
      roleDeltas[pair.role] = srcAnimCanonQ.clone().multiply(cal.srcCalibCanonQ[pair.role].clone().invert()).normalize();
    }

    // 4. Solve ALL target bones (core + serial interpolated + sibling twist) in strict parent-first topological order!
    const identityQ = new THREE.Quaternion();
    for (const entry of this.mapping.solveOrder) {
      if (entry.kind === "core") {
        const pair = entry.pair;
        const tgtAnimCanonQ = roleDeltas[pair.role].clone().multiply(cal.tgtCalibCanonQ[pair.role]).normalize();
        setBoneCanonicalWorldQuat(pair.target, tgtAnimCanonQ, this.targetRig.root, tFromCanon);
      } else if (entry.kind === "interp") {
        const ib = entry.interp;
        const dFrom = roleDeltas[ib.fromRole] || identityQ;
        const dTo = roleDeltas[ib.toRole] || identityQ;
        const blendedDelta = dFrom.clone().slerp(dTo, ib.weight).normalize();
        const ibCanonQ = blendedDelta.multiply(cal.interpCalibCanonQ[ib.name]).normalize();
        setBoneCanonicalWorldQuat(ib.node, ibCanonQ, this.targetRig.root, tFromCanon);
      } else if (entry.kind === "twist") {
        const tb = entry.twist;
        const driverDelta = roleDeltas[tb.driverRole];
        const parentDelta = roleDeltas[tb.parentRole || "neck"] || identityQ;
        if (!driverDelta) continue;
        const blendedDelta = parentDelta.clone().slerp(driverDelta, tb.weight).normalize();
        const tbCanonQ = blendedDelta.multiply(cal.twistCalibCanonQ[tb.name]).normalize();
        setBoneCanonicalWorldQuat(tb.node, tbCanonQ, this.targetRig.root, tFromCanon);
      }
    }

    // 5. Optional single-frame ground penetration clamp (useful for live preview)
    if (groundClamp) {
      this._clampFootGroundPenetration("left");
      this._clampFootGroundPenetration("right");
    }
  }

  _clampFootGroundPenetration(side) {
    const hip = this.mapping.targetRoles[`${side}UpperLeg`];
    const knee = this.mapping.targetRoles[`${side}LowerLeg`];
    const foot = this.mapping.targetRoles[`${side}Foot`];
    const toe = this.mapping.targetRoles[`${side}Toes`];
    if (!hip || !knee || !foot) return 0;

    const footRig = boneRigLocalPos(foot, this.targetRig.root);
    const toeRig = toe ? boneRigLocalPos(toe, this.targetRig.root) : null;
    const minFootY = this.targetGroundY + this.targetFootSoleClearance;
    const minToeY = this.targetGroundY + this.targetToeSoleClearance;

    let liftY = 0;
    if (footRig.y < minFootY) liftY = Math.max(liftY, minFootY - footRig.y);
    if (toeRig && toeRig.y < minToeY) liftY = Math.max(liftY, minToeY - toeRig.y);

    if (liftY > 1e-4) {
      const targetFootRig = footRig.clone();
      targetFootRig.y += liftY;
      const targetFootWorld = this.targetRig.root.localToWorld(targetFootRig);
      const poleWorld = this._computeStableKneePoleWorld(side);
      solveTwoBoneLegIK(hip, knee, foot, targetFootWorld, poleWorld, 1.0);
    }
    return liftY;
  }

  /**
   * Compute a stable world-space knee pole direction (aligned with pelvis forward + slight outward splay)
   * so knees always bend anatomically forward and never pop or reverse.
   */
  _computeStableKneePoleWorld(side) {
    const hips = this.mapping.targetRoles.hips;
    const hipsRigQ = boneRigLocalQuat(hips, this.targetRig.root);
    const hipsCanonQ = this.targetFrame.toCanonicalQuat.clone().multiply(hipsRigQ);
    const hipsDeltaQ = hipsCanonQ.multiply(this.calibration.tgtCalibCanonQ.hips.clone().invert()).normalize();
    // Forward (+Z) with slight outward bias (±0.15 X) rotated by pelvis orientation
    const poleCanon = new THREE.Vector3(side === "left" ? 0.12 : -0.12, 0, 1).applyQuaternion(hipsDeltaQ).normalize();
    const poleRig = poleCanon.applyQuaternion(this.targetFromCanonQ);
    const rootWorldQ = this.targetRig.root.getWorldQuaternion(new THREE.Quaternion());
    return poleRig.applyQuaternion(rootWorldQ).normalize();
  }

  /**
   * Bake a full retargeted THREE.AnimationClip from a source AnimationClip at `sampleRate` (30 or 60 Hz).
   * Runs:
   *   Pass 1: Sample source clip cleanly across frames -> detect cyclic loop, genuine root motion,
   *           and foot contact intervals; estimate in-place forward speed for moving mode if needed.
   *   Pass 2: Retarget each frame parent-first -> apply foot IK locking (in moving mode) + ground clamp
   *           + smooth blend-in/out -> collect normalized, sign-continuous keyframe tracks.
   *   Pass 3: Restore both source and target rigs cleanly and return { clip, diagnostics }.
   */
  bakeClip(sourceClip, {
    sampleRate = 30,
    inPlace = true,
    footIK = true,
    groundClamp = true,
    clipName = null,
    cyclic = null,
  } = {}) {
    const srcSnap = snapshotTransforms(this.sourceRig.root);
    const tgtSnap = snapshotTransforms(this.targetRig.root);

    // Ensure clean bind pose before creating mixer
    this.resetSourceToBind();
    this.resetTargetToBind();

    const mixer = new THREE.AnimationMixer(this.sourceRig.root);
    const action = mixer.clipAction(sourceClip);
    action.reset().setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();

    const duration = sourceClip.duration;
    const numIntervals = Math.max(1, Math.round(duration * sampleRate));
    const frameCount = numIntervals + 1;
    const dt = duration / numIntervals;
    const times = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i++) times[i] = Math.min(i * dt, duration);

    const sCanon = this.sourceFrame.toCanonicalQuat;
    const tCanon = this.targetFrame.toCanonicalQuat;
    const tFromCanon = this.targetFromCanonQ;

    const sampleSourceAt = (t) => {
      // Do NOT overwrite node transforms before setTime(0): Three.js AnimationMixer
      // skips re-applying cached state when deltaTime === 0. Since we start from bind pose
      // and only this single action drives the mixer, all untracked bones remain at bind pose.
      action.paused = false;
      mixer.setTime(t);
      this.sourceRig.root.updateMatrixWorld(true);
    };

    // Pass 1: Sample source foot heights/Z and root Translate across all frames
    const srcLeftSamples = [];
    const srcRightSamples = [];
    const srcTranslateSamples = [];
    const srcPelvisSamples = [];

    for (let i = 0; i < frameCount; i++) {
      sampleSourceAt(times[i]);
      const lf = boneRigLocalPos(this.mapping.sourceRoles.leftFoot, this.sourceRig.root).applyQuaternion(sCanon);
      const lt = this.mapping.sourceRoles.leftToes
        ? boneRigLocalPos(this.mapping.sourceRoles.leftToes, this.sourceRig.root).applyQuaternion(sCanon)
        : lf;
      const rf = boneRigLocalPos(this.mapping.sourceRoles.rightFoot, this.sourceRig.root).applyQuaternion(sCanon);
      const rt = this.mapping.sourceRoles.rightToes
        ? boneRigLocalPos(this.mapping.sourceRoles.rightToes, this.sourceRig.root).applyQuaternion(sCanon)
        : rf;
      const pel = boneRigLocalPos(this.mapping.sourceRoles.hips, this.sourceRig.root).applyQuaternion(sCanon);
      const tr = this.mapping.sourceMotionNodes.translate
        ? boneRigLocalPos(this.mapping.sourceMotionNodes.translate, this.sourceRig.root).applyQuaternion(sCanon)
        : new THREE.Vector3();

      srcLeftSamples.push({ footY: lf.y, footZ: lf.z, toeY: lt.y, toeZ: lt.z });
      srcRightSamples.push({ footY: rf.y, footZ: rf.z, toeY: rt.y, toeZ: rt.z });
      srcPelvisSamples.push(pel);
      srcTranslateSamples.push(tr);
    }

    // Detect if clip has genuine root motion on Translate vs being an in-place locomotion loop
    const trDisp = srcTranslateSamples[frameCount - 1].clone().sub(srcTranslateSamples[0]);
    const hasNativeRootMotion = Math.hypot(trDisp.x, trDisp.z) > 0.05;

    // Auto-detect cyclic loop (frame 0 and last frame match in pelvis Y & foot positions)
    const pelEndDiff = srcPelvisSamples[0].distanceTo(srcPelvisSamples[frameCount - 1]);
    const footEndDiff =
      Math.abs(srcLeftSamples[0].footY - srcLeftSamples[frameCount - 1].footY) +
      Math.abs(srcRightSamples[0].footY - srcRightSamples[frameCount - 1].footY);
    const isCyclic = cyclic ?? (!hasNativeRootMotion && pelEndDiff < 0.02 && footEndDiff < 0.02);

    // Detect foot contact intervals in source space.
    // If a locomotion clip's lowest stance foot sits slightly above bind-pose ground
    // (e.g. forefoot-strike run or elevated animation floor, up to 12% of leg length),
    // reference contact detection against that clip stance floor without tagging airborne clips.
    const srcToeRestY = this.sourceFrame.groundY + this.sourceFrame.toeRestHeight;
    const srcFootRestY = this.sourceFrame.groundY + this.sourceFrame.footRestHeight;
    let srcMinClear = Infinity;
    let srcMaxClear = -Infinity;
    for (let i = 0; i < frameCount; i++) {
      for (const s of [srcLeftSamples[i], srcRightSamples[i]]) {
        const c = Math.min(s.toeY - srcToeRestY, s.footY - srcFootRestY);
        if (c < srcMinClear) srcMinClear = c;
        if (c > srcMaxClear) srcMaxClear = c;
      }
    }
    const srcFloorBaseline = (Number.isFinite(srcMinClear) && srcMinClear > 0 && srcMinClear <= this.sourceFrame.legLength * 0.12)
      ? srcMinClear
      : 0;
    const srcSwingSpan = Number.isFinite(srcMaxClear) && Number.isFinite(srcMinClear) ? srcMaxClear - srcMinClear : 0;
    const srcHeightTol = this.sourceFrame.legLength * (srcSwingSpan > this.sourceFrame.legLength * 0.05 ? 0.025 : 0.02);
    const leftContacts = detectFootContacts(srcLeftSamples, {
      toeGroundHeight: srcToeRestY + srcFloorBaseline,
      footRestHeight: srcFootRestY + srcFloorBaseline,
      heightTol: srcHeightTol,
      cyclic: isCyclic,
      blendFrames: Math.max(1, Math.round(sampleRate / 30)),
    });
    const rightContacts = detectFootContacts(srcRightSamples, {
      toeGroundHeight: srcToeRestY + srcFloorBaseline,
      footRestHeight: srcFootRestY + srcFloorBaseline,
      heightTol: srcHeightTol,
      cyclic: isCyclic,
      blendFrames: Math.max(1, Math.round(sampleRate / 30)),
    });

    // If moving mode on an in-place clip (e.g. an in-place run cycle), estimate forward speed from stance feet
    const synthSrcForwardSpeed = (!inPlace && !hasNativeRootMotion)
      ? estimateInPlaceForwardSpeed(srcLeftSamples, srcRightSamples, leftContacts, rightContacts, dt)
      : 0;
    const synthTgtForwardSpeed = synthSrcForwardSpeed * this.calibration.legScale;

    // Pass 2a: Retarget FK poses for all frames, record FK foot trajectories for IK lock anchors
    const trackedBones = this.mapping.solveOrder.map((e) => e.node);
    const fkQuats = new Map(trackedBones.map((b) => [b, []]));
    const fkHipsPos = [];
    const tgtFootPosPreIK = { left: [], right: [] };
    const tgtToePosPreIK = { left: [], right: [] };

    for (let i = 0; i < frameCount; i++) {
      sampleSourceAt(times[i]);
      const extraOffset = synthTgtForwardSpeed > 0
        ? new THREE.Vector3(0, 0, synthTgtForwardSpeed * times[i])
        : null;

      this.applyCurrentPose({
        inPlace,
        rootMotionOffsetCanon: extraOffset,
        srcTranslateZeroCanon: srcTranslateSamples[0],
        groundClamp: false,
      });

      fkHipsPos.push(this.mapping.targetRoles.hips.position.clone());
      for (const b of trackedBones) fkQuats.get(b).push(b.quaternion.clone());

      for (const side of ["left", "right"]) {
        const ft = this.mapping.targetRoles[`${side}Foot`];
        const to = this.mapping.targetRoles[`${side}Toes`];
        tgtFootPosPreIK[side].push(boneRigLocalPos(ft, this.targetRig.root).applyQuaternion(tCanon));
        tgtToePosPreIK[side].push(
          to ? boneRigLocalPos(to, this.targetRig.root).applyQuaternion(tCanon) : tgtFootPosPreIK[side][i].clone(),
        );
      }
    }

    const medianOf = (arr) => {
      if (!arr.length) return 0;
      const s = [...arr].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
    };

    // Pass 2a.5: Stance ground-float correction on target pelvis Y (when groundClamp is enabled).
    // Pelvis-height scaling with large leg-length ratios or deep-stance runs can leave the target's
    // stance feet systematically floating above groundY, beyond 2-bone leg IK reach. Lower the pelvis
    // cleanly by the clip's systematic stance bias (preserving flight arcs with zero takeoff/landing pop)
    // plus a lightly smoothed per-frame residual during detected stance contacts.
    let pelvisFloorShiftY = 0;
    if (groundClamp) {
      const hipsBone = this.mapping.targetRoles.hips;
      this.targetRig.root.updateMatrixWorld(true);
      hipsBone.parent.updateWorldMatrix(true, false);
      const pOriginWorld = this.targetRig.root.localToWorld(new THREE.Vector3(0, 0, 0).applyQuaternion(tFromCanon));
      const pUpWorld = this.targetRig.root.localToWorld(new THREE.Vector3(0, 1, 0).applyQuaternion(tFromCanon));
      const hipsLocalUp = hipsBone.parent.worldToLocal(pUpWorld).sub(hipsBone.parent.worldToLocal(pOriginWorld));

      const soleElevPreIK = (side, i) => Math.min(
        tgtFootPosPreIK[side][i].y - this.targetFootSoleClearance,
        tgtToePosPreIK[side][i].y - this.targetToeSoleClearance,
      ) - this.targetGroundY;

      const stanceElevs = [];
      for (let i = 0; i < frameCount; i++) {
        const lc = leftContacts.rawContact[i];
        const rc = rightContacts.rawContact[i];
        if (!lc && !rc) continue;
        const e = lc && rc
          ? Math.min(soleElevPreIK("left", i), soleElevPreIK("right", i))
          : lc ? soleElevPreIK("left", i) : soleElevPreIK("right", i);
        stanceElevs.push(e);
      }

      const medStanceElev = medianOf(stanceElevs);
      if (medStanceElev > 1e-4) {
        pelvisFloorShiftY = medStanceElev;
      }

      const rawDrop = new Float32Array(frameCount);
      for (let i = 0; i < frameCount; i++) {
        const wL = leftContacts.weights[i];
        const wR = rightContacts.weights[i];
        const w = Math.max(wL, wR);
        if (w <= 1e-4) continue;
        const e = wL > 1e-4 && wR > 1e-4
          ? Math.min(soleElevPreIK("left", i), soleElevPreIK("right", i))
          : wL > 1e-4 ? soleElevPreIK("left", i) : soleElevPreIK("right", i);
        const rem = e - pelvisFloorShiftY;
        if (rem > 1e-4) rawDrop[i] = rem * w;
      }

      const smoothDrop = new Float32Array(frameCount);
      for (let i = 0; i < frameCount; i++) {
        const prev = isCyclic ? (i - 1 + frameCount) % frameCount : Math.max(0, i - 1);
        const next = isCyclic ? (i + 1) % frameCount : Math.min(frameCount - 1, i + 1);
        smoothDrop[i] = 0.25 * rawDrop[prev] + 0.5 * rawDrop[i] + 0.25 * rawDrop[next];
      }

      for (let i = 0; i < frameCount; i++) {
        const minSoleAfterBias = Math.min(soleElevPreIK("left", i), soleElevPreIK("right", i)) - pelvisFloorShiftY;
        const residual = Math.min(smoothDrop[i], Math.max(0, minSoleAfterBias));
        const dropY = pelvisFloorShiftY + residual;
        if (dropY > 1e-5) {
          fkHipsPos[i].addScaledVector(hipsLocalUp, -dropY);
          tgtFootPosPreIK.left[i].y -= dropY;
          tgtFootPosPreIK.right[i].y -= dropY;
          tgtToePosPreIK.left[i].y -= dropY;
          tgtToePosPreIK.right[i].y -= dropY;
        }
      }
    }

    // Pass 2b: Foot IK cleanup + ground penetration clamping
    // - In moving mode: lock planted foot XZ to contact midpoint/anchor (eliminates foot sliding!) AND ground Y!
    // - In in-place mode: planted foot MUST travel backward in Z (treadmill), so only enforce clean ground Y contact (no penetration / no floating during stance)!
    const computeAnchors = (side, contacts) => {
      const anchors = new Array(frameCount).fill(null);
      const footPts = tgtFootPosPreIK[side];
      const toePts = tgtToePosPreIK[side];
      const minFootY = this.targetGroundY + this.targetFootSoleClearance;
      // Maximum allowed XZ correction from FK (12% of leg length) so IK cleans up
      // residual micro-sliding without fighting intentional dash power-slides.
      const maxPullXZ = this.targetFrame.legLength * 0.14;
      // Only wrap pad frames cyclically when in-place (in moving mode, frame 0 and N-1 are meters apart!)
      const wrapCyclic = isCyclic && inPlace;

      for (const span of contacts.intervals) {
        // Compute anchor XZ as average foot XZ over the contact interval (for moving mode)
        let sumX = 0, sumZ = 0, cnt = 0;
        for (let f = span.start; f <= span.end; f++) {
          sumX += footPts[f].x;
          sumZ += footPts[f].z;
          cnt++;
        }
        const lockX = sumX / Math.max(1, cnt);
        const lockZ = sumZ / Math.max(1, cnt);

        // Check if this span is a true planted stance vs an intentional power-slide (e.g. Dash braking slide)
        const spanDriftXZ = Math.hypot(footPts[span.end].x - footPts[span.start].x, footPts[span.end].z - footPts[span.start].z);
        const allowXZLock = !inPlace && span.end > span.start && spanDriftXZ < this.targetFrame.legLength * 0.45;

        const pad = Math.max(1, Math.round(sampleRate / 30));
        for (let f = span.start - pad; f <= span.end + pad; f++) {
          const idx = wrapCyclic ? (f + frameCount) % frameCount : f;
          if (idx < 0 || idx >= frameCount) continue;
          const w = contacts.weights[idx];
          if (w <= 0) continue;

          const fkFoot = footPts[idx];
          const fkToe = toePts[idx];
          const footAboveToe = Math.max(0, fkFoot.y - fkToe.y);
          const desiredAnkleY = Math.max(
            minFootY,
            this.targetGroundY + this.targetToeSoleClearance + footAboveToe,
          );

          let goalX = fkFoot.x;
          let goalZ = fkFoot.z;
          if (allowXZLock) {
            const dx = lockX - fkFoot.x;
            const dz = lockZ - fkFoot.z;
            const d = Math.hypot(dx, dz);
            const scale = d > maxPullXZ ? maxPullXZ / d : 1;
            goalX = fkFoot.x + dx * scale;
            goalZ = fkFoot.z + dz * scale;
          }

          anchors[idx] = {
            x: goalX,
            y: desiredAnkleY,
            z: goalZ,
            weight: w,
          };
        }
      }
      return anchors;
    };

    const leftAnchors = footIK ? computeAnchors("left", leftContacts) : new Array(frameCount).fill(null);
    const rightAnchors = footIK ? computeAnchors("right", rightContacts) : new Array(frameCount).fill(null);

    const bakedQuats = new Map(trackedBones.map((b) => [b, []]));
    const bakedHipsPos = [];

    // Metrics for acceptance diagnostics
    let maxGroundPenetration = 0;
    let maxGroundFloat = 0;
    let maxStanceFloat = 0;
    let maxFootSlideLeft = 0;
    let maxFootSlideRight = 0;
    const frameLowestSoleElevs = [];
    const stanceFloatElevs = [];
    const postFootCanon = { left: [], right: [] };
    const postToeCanon = { left: [], right: [] };

    for (let i = 0; i < frameCount; i++) {
      // Restore frame i FK pose on target
      this.mapping.targetRoles.hips.position.copy(fkHipsPos[i]);
      for (const b of trackedBones) b.quaternion.copy(fkQuats.get(b)[i]);
      this.targetRig.root.updateMatrixWorld(true);

      // Apply 2-bone leg IK for foot locks and/or ground clamping
      for (const [side, anchors] of [["left", leftAnchors], ["right", rightAnchors]]) {
        const hip = this.mapping.targetRoles[`${side}UpperLeg`];
        const knee = this.mapping.targetRoles[`${side}LowerLeg`];
        const foot = this.mapping.targetRoles[`${side}Foot`];
        const anchor = anchors[i];

        if (footIK && anchor && anchor.weight > 1e-4) {
          const goalRig = new THREE.Vector3(anchor.x, anchor.y, anchor.z).applyQuaternion(tFromCanon);
          const goalWorld = this.targetRig.root.localToWorld(goalRig);
          const poleWorld = this._computeStableKneePoleWorld(side);
          solveTwoBoneLegIK(hip, knee, foot, goalWorld, poleWorld, anchor.weight);
        }

        if (groundClamp) {
          this._clampFootGroundPenetration(side);
        }
      }

      // Measure post-IK foot/toe positions for diagnostics (ground penetration & float)
      let frameMinSoleElev = Infinity;
      const frameSideSoleElev = {};
      for (const side of ["left", "right"]) {
        const ft = this.mapping.targetRoles[`${side}Foot`];
        const to = this.mapping.targetRoles[`${side}Toes`];
        const ftP = boneRigLocalPos(ft, this.targetRig.root).applyQuaternion(tCanon);
        const toP = to ? boneRigLocalPos(to, this.targetRig.root).applyQuaternion(tCanon) : ftP;
        postFootCanon[side].push(ftP);
        postToeCanon[side].push(toP);

        const soleY = Math.min(
          ftP.y - this.targetFootSoleClearance,
          toP.y - this.targetToeSoleClearance,
        );
        const soleElev = soleY - this.targetGroundY;
        frameSideSoleElev[side] = soleElev;
        if (soleElev < frameMinSoleElev) frameMinSoleElev = soleElev;
        if (soleY < this.targetGroundY) {
          maxGroundPenetration = Math.max(maxGroundPenetration, this.targetGroundY - soleY);
        }
      }
      frameLowestSoleElevs.push(frameMinSoleElev);
      if (frameMinSoleElev > maxGroundFloat) maxGroundFloat = frameMinSoleElev;
      const lc = leftContacts.rawContact[i];
      const rc = rightContacts.rawContact[i];
      if (lc || rc) {
        const stanceElev = lc && rc
          ? Math.min(frameSideSoleElev.left, frameSideSoleElev.right)
          : lc ? frameSideSoleElev.left : frameSideSoleElev.right;
        stanceFloatElevs.push(Math.max(0, stanceElev));
        if (stanceElev > maxStanceFloat) maxStanceFloat = stanceElev;
      }

      bakedHipsPos.push(this.mapping.targetRoles.hips.position.clone());
      for (const b of trackedBones) bakedQuats.get(b).push(b.quaternion.clone().normalize());
    }

    // Measure moving-mode foot slide during stance intervals (in-place treadmill intentionally sweeps feet backward)
    const measureSlide = (pts, contacts) => {
      let maxSlide = 0;
      for (const span of contacts.intervals) {
        if (span.end <= span.start) continue;
        const p0 = pts[span.start];
        for (let f = span.start + 1; f <= span.end; f++) {
          const d = Math.hypot(pts[f].x - p0.x, pts[f].z - p0.z);
          if (d > maxSlide) maxSlide = d;
        }
      }
      return maxSlide;
    };
    maxFootSlideLeft = inPlace ? 0 : measureSlide(postFootCanon.left, leftContacts);
    maxFootSlideRight = inPlace ? 0 : measureSlide(postFootCanon.right, rightContacts);

    // Enforce exact cyclic loop seam closure (zero pop!) for cyclic clips
    if (isCyclic && frameCount > 1) {
      if (inPlace) {
        bakedHipsPos[frameCount - 1].copy(bakedHipsPos[0]);
      } else {
        // Keep moving forward Z displacement, match Y and X seam
        bakedHipsPos[frameCount - 1].y = bakedHipsPos[0].y;
      }
      for (const b of trackedBones) {
        bakedQuats.get(b)[frameCount - 1].copy(bakedQuats.get(b)[0]);
      }
    }

    // Enforce quaternion normalization & hemisphere sign continuity along every track
    let loopSeamMaxAngleDeg = 0;
    const tracks = [];

    // 1. Hips position track
    const hipsName = THREE.PropertyBinding.sanitizeNodeName(this.mapping.targetRoles.hips.name);
    const posValues = new Float32Array(frameCount * 3);
    for (let i = 0; i < frameCount; i++) {
      posValues[i * 3] = bakedHipsPos[i].x;
      posValues[i * 3 + 1] = bakedHipsPos[i].y;
      posValues[i * 3 + 2] = bakedHipsPos[i].z;
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${hipsName}.position`, times, posValues));

    // 2. Bone quaternion tracks
    for (const b of trackedBones) {
      const qs = bakedQuats.get(b);
      const qValues = new Float32Array(frameCount * 4);
      for (let i = 0; i < frameCount; i++) {
        qs[i].normalize();
        if (i > 0 && qs[i].dot(qs[i - 1]) < 0) {
          qs[i].set(-qs[i].x, -qs[i].y, -qs[i].z, -qs[i].w);
        }
        qValues[i * 4] = qs[i].x;
        qValues[i * 4 + 1] = qs[i].y;
        qValues[i * 4 + 2] = qs[i].z;
        qValues[i * 4 + 3] = qs[i].w;
      }
      if (isCyclic) {
        const dot = Math.min(1, Math.abs(qs[0].dot(qs[frameCount - 1])));
        const seamDeg = (2 * Math.acos(dot) * 180) / Math.PI;
        if (seamDeg > loopSeamMaxAngleDeg) loopSeamMaxAngleDeg = seamDeg;
      }
      const safeName = THREE.PropertyBinding.sanitizeNodeName(b.name);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${safeName}.quaternion`, times, qValues));
    }

    const name = clipName || `${sourceClip.name}_${inPlace ? "InPlace" : "Moving"}`;
    const clip = new THREE.AnimationClip(name, duration, tracks);

    // Restore both rigs cleanly
    mixer.stopAllAction();
    restoreTransforms(srcSnap);
    restoreTransforms(tgtSnap);
    this.sourceRig.root.updateMatrixWorld(true);
    this.targetRig.root.updateMatrixWorld(true);

    // Assert every baked track contains only finite values so NaN can never pass silently
    for (const tr of tracks) {
      for (let i = 0; i < tr.values.length; i++) {
        if (!Number.isFinite(tr.values[i])) {
          throw new Error(`bakeClip("${name}") produced non-finite value in track "${tr.name}" at index ${i} (${tr.values[i]})`);
        }
      }
    }

    const diagnostics = {
      clipName: name,
      sourceClipName: sourceClip.name,
      duration,
      sampleRate,
      frameCount,
      inPlace,
      footIK,
      groundClamp,
      isCyclic,
      hasNativeRootMotion,
      sourceRootTravelZ: +trDisp.z.toFixed(4),
      targetRootTravelZ: +(hasNativeRootMotion ? trDisp.z * this.calibration.legScale : synthTgtForwardSpeed * duration).toFixed(4),
      synthSrcForwardSpeed: +synthSrcForwardSpeed.toFixed(3),
      synthTgtForwardSpeed: +synthTgtForwardSpeed.toFixed(3),
      legScale: +this.calibration.legScale.toFixed(4),
      heightScale: +this.calibration.heightScale.toFixed(4),
      leftContacts: leftContacts.intervals,
      rightContacts: rightContacts.intervals,
      maxGroundPenetrationMm: +(maxGroundPenetration * 1000).toFixed(2),
      maxGroundFloatMm: +(maxGroundFloat * 1000).toFixed(2),
      medianLowestFootMm: +(medianOf(frameLowestSoleElevs) * 1000).toFixed(2),
      maxStanceFloatMm: +(maxStanceFloat * 1000).toFixed(2),
      medianStanceFloatMm: +(medianOf(stanceFloatElevs) * 1000).toFixed(2),
      pelvisFloorShiftMm: +(pelvisFloorShiftY * 1000).toFixed(2),
      maxFootSlideLeftMm: +(maxFootSlideLeft * 1000).toFixed(2),
      maxFootSlideRightMm: +(maxFootSlideRight * 1000).toFixed(2),
      loopSeamMaxAngleDeg: +loopSeamMaxAngleDeg.toFixed(4),
      trackCount: tracks.length,
      mappedRoles: this.mapping.pairs.length,
      twistBones: this.mapping.twistBones.map((t) => `${t.name} (${t.driverRole} * ${t.weight})`),
      skippedFingers: this.mapping.skippedFingers.length,
    };

    return { clip, diagnostics };
  }
}
