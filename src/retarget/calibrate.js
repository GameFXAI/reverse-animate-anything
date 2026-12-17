// Common reference pose (T-pose) calibration for world-space delta retargeting.
// Builds a temporary calibrated T-pose on the source rig matching the target's actual bind pose
// (segment directions, elbow/knee bend planes, and wrist/palm roll), records canonical world
// orientations for both rigs, and restores the source rig untouched before sampling clips.
import * as THREE from "three";
import { snapshotTransforms, restoreTransforms } from "./rig_inspect.js";

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _mA = new THREE.Matrix4();
const _mB = new THREE.Matrix4();

/**
 * Default per-character calibration options for a Biped source rig -> Tripo Unity Humanoid target.
 * - forearmRollShare: fraction of the T-pose wrist/forearm pronation calibration roll placed on
 *   Forearm vs Hand (0.65 splits ~90° palm-down->palm-forward roll across forearm and wrist so
 *   sleeves twist naturally without pinching at the cuff, while preserving exact hand world frame).
 * - alignLegs: align thigh/calf/foot/toe rest directions to target's bind stance.
 * - alignSpine: false keeps neutral upright spine rest pose (both characters stand upright within ~5°).
 * - eulerOffsetsDeg: optional per-role fine calibration offsets in canonical character space
 *   (degrees, XYZ Euler applied to calibrated target reference orientation).
 */
export const DEFAULT_CALIBRATION_OPTIONS = {
  forearmRollShare: 0.65,
  alignClavicles: true,
  alignLegs: true,
  alignFeet: true,
  alignSpine: false,
  eulerOffsetsDeg: {},
};

function rigLocalPos(obj, rigRoot, toCanon = null) {
  const invRoot = _mB.copy(rigRoot.matrixWorld).invert();
  const p = obj.getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
  if (toCanon) p.applyQuaternion(toCanon);
  return p;
}

function rigLocalQuat(obj, rigRoot, toCanon = null) {
  const rootQInv = rigRoot.getWorldQuaternion(_qA).invert();
  const q = obj.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQInv).normalize();
  if (toCanon) q.premultiply(toCanon).normalize();
  return q;
}

function rigLocalDir(fromObj, toObj, rigRoot, toCanon = null) {
  const a = rigLocalPos(fromObj, rigRoot, toCanon);
  const b = rigLocalPos(toObj, rigRoot, toCanon);
  return b.sub(a).normalize();
}

/**
 * Apply a delta rotation (given in canonical character space) to a single bone,
 * accounting for both the rig root's world transform and the bone's parent world orientation.
 */
function applyCanonicalDeltaToBone(bone, deltaCanonQuat, rigRoot, toCanonQuat) {
  const fromCanon = toCanonQuat.clone().invert();
  const deltaRig = fromCanon.multiply(deltaCanonQuat).multiply(toCanonQuat);
  const rootQ = rigRoot.getWorldQuaternion(new THREE.Quaternion());
  const deltaWorld = rootQ.clone().multiply(deltaRig).multiply(rootQ.clone().invert());
  bone.parent.updateWorldMatrix(true, false);
  const parentWorldQ = bone.parent.getWorldQuaternion(_qA);
  const boneWorldQ = bone.getWorldQuaternion(_qB);
  const newWorldQ = deltaWorld.multiply(boneWorldQ).normalize();
  bone.quaternion.copy(parentWorldQ).invert().multiply(newWorldQ).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * Compute orthonormal hand frame in canonical space:
 *   X = finger forward (hand -> middle)
 *   Y = radial / thumb-side (pinky -> index, orthogonalized against X)
 *   Z = palm normal (Left: X x Y, Right: Y x X -> points out of palm)
 */
function computeHandBasis(handObj, landmarks, side, rigRoot, toCanon) {
  if (!handObj || !landmarks?.middle || !landmarks?.index || !landmarks?.pinky) return null;
  const fwd = rigLocalDir(handObj, landmarks.middle, rigRoot, toCanon);
  const pIdx = rigLocalPos(landmarks.index, rigRoot, toCanon);
  const pPnk = rigLocalPos(landmarks.pinky, rigRoot, toCanon);
  const rad = pIdx.sub(pPnk);
  rad.addScaledVector(fwd, -rad.dot(fwd));
  if (rad.lengthSq() < 1e-8) return null;
  rad.normalize();
  const palm = side === "left"
    ? new THREE.Vector3().crossVectors(fwd, rad).normalize()
    : new THREE.Vector3().crossVectors(rad, fwd).normalize();
  // Ensure right-handed basis matrix: columns = (fwd, rad, fwd x rad)
  const third = new THREE.Vector3().crossVectors(fwd, rad).normalize();
  const mat = new THREE.Matrix4().makeBasis(fwd, rad, third);
  return { fwd, rad, palm, mat, quat: new THREE.Quaternion().setFromRotationMatrix(mat) };
}

/**
 * Measure signed twist angle (radians) around unit axis `axis` needed to rotate vector `fromVec`
 * onto `toVec` (both projected onto the plane perpendicular to `axis`).
 */
function signedTwistAngle(fromVec, toVec, axis) {
  const a = fromVec.clone().addScaledVector(axis, -fromVec.dot(axis));
  const b = toVec.clone().addScaledVector(axis, -toVec.dot(axis));
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return 0;
  a.normalize();
  b.normalize();
  const sinA = _vC.crossVectors(a, b).dot(axis);
  const cosA = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  return Math.atan2(sinA, cosA);
}

/**
 * Calibrate a common T-pose reference between source and target rigs.
 * Temporarily poses the source rig to match the target's bind pose (horizontal arms, aligned
 * elbow/knee bend planes, aligned wrist/palm roll), records both rigs' calibrated world
 * orientations in canonical character space, and restores the source rig completely.
 */
export function calibrateReferencePose(sourceRig, targetRig, mapping, sourceFrame, targetFrame, opts = {}) {
  const cfg = { ...DEFAULT_CALIBRATION_OPTIONS, ...opts };
  const sCanon = sourceFrame.toCanonicalQuat;
  const tCanon = targetFrame.toCanonicalQuat;

  // Snapshot source so we leave zero mutation on the live source rig
  const srcSnap = snapshotTransforms(sourceRig.root);
  sourceRig.root.updateMatrixWorld(true);
  targetRig.root.updateMatrixWorld(true);

  const report = {
    options: cfg,
    adjustments: [],
  };

  const sRoot = sourceRig.root;
  const tRoot = targetRig.root;

  // Pre-record the source rig's actual elbow hinge axis in UpperArm local space (from slightly pre-bent rest pose)
  // AND knee hinge axis in Thigh local space so bend planes remain geometrically faithful!
  const srcElbowLocalHinge = {};
  const srcKneeLocalHinge = {};
  for (const side of ["left", "right"]) {
    const ua = mapping.sourceRoles[`${side}UpperArm`];
    const la = mapping.sourceRoles[`${side}LowerArm`];
    const ha = mapping.sourceRoles[`${side}Hand`];
    if (ua && la && ha) {
      const u = rigLocalDir(ua, la, sRoot, sCanon);
      const f = rigLocalDir(la, ha, sRoot, sCanon);
      const hingeCanon = new THREE.Vector3().crossVectors(u, f);
      if (hingeCanon.lengthSq() > 1e-5) {
        hingeCanon.normalize();
        const uaCanonQ = rigLocalQuat(ua, sRoot, sCanon);
        srcElbowLocalHinge[side] = hingeCanon.clone().applyQuaternion(uaCanonQ.invert()).normalize();
      }
    }
    const ul = mapping.sourceRoles[`${side}UpperLeg`];
    const ll = mapping.sourceRoles[`${side}LowerLeg`];
    const ft = mapping.sourceRoles[`${side}Foot`];
    if (ul && ll && ft) {
      const u = rigLocalDir(ul, ll, sRoot, sCanon);
      const l = rigLocalDir(ll, ft, sRoot, sCanon);
      const hingeCanon = new THREE.Vector3().crossVectors(u, l);
      if (hingeCanon.lengthSq() > 1e-5) {
        hingeCanon.normalize();
        const ulCanonQ = rigLocalQuat(ul, sRoot, sCanon);
        srcKneeLocalHinge[side] = hingeCanon.clone().applyQuaternion(ulCanonQ.invert()).normalize();
      }
    }
  }

  // Helper: align a source bone's segment direction to the target bone's bind segment direction
  const alignSegment = (role, childRole, label) => {
    const sBone = mapping.sourceRoles[role];
    const sChild = mapping.sourceRoles[childRole];
    const tBone = mapping.targetRoles[role];
    const tChild = mapping.targetRoles[childRole];
    if (!sBone || !sChild || !tBone || !tChild) return null;
    const sDir = rigLocalDir(sBone, sChild, sRoot, sCanon);
    const tDir = rigLocalDir(tBone, tChild, tRoot, tCanon);
    const delta = new THREE.Quaternion().setFromUnitVectors(sDir, tDir);
    const deg = (2 * Math.acos(THREE.MathUtils.clamp(Math.abs(delta.w), 0, 1)) * 180) / Math.PI;
    applyCanonicalDeltaToBone(sBone, delta, sRoot, sCanon);
    report.adjustments.push({ role, kind: "swing", label, deg: +deg.toFixed(2) });
    return { sDir, tDir, deg };
  };

  // 1. Optional spine alignment (normally off because both stand upright)
  if (cfg.alignSpine) {
    alignSegment("spine", "chest", "spine->chest");
    alignSegment("chest", "upperChest", "chest->upperChest");
    alignSegment("upperChest", "neck", "upperChest->neck");
    alignSegment("neck", "head", "neck->head");
  }

  // 2. Arms: Clavicle -> UpperArm (swing + elbow bend-plane twist) -> LowerArm (swing + forearm roll share) -> Hand (full 3D palm/radial basis)
  for (const side of ["left", "right"]) {
    const shRole = `${side}Shoulder`;
    const uaRole = `${side}UpperArm`;
    const laRole = `${side}LowerArm`;
    const haRole = `${side}Hand`;

    if (cfg.alignClavicles) {
      alignSegment(shRole, uaRole, `${side} clavicle horizontal`);
    }

    // UpperArm swing to horizontal T-pose matching the target's actual UpperArm -> LowerArm segment
    const uaAlign = alignSegment(uaRole, laRole, `${side} upperArm T-pose`);
    const sUA = mapping.sourceRoles[uaRole];
    const sLA = mapping.sourceRoles[laRole];
    const sHA = mapping.sourceRoles[haRole];

    // Elbow bend-plane alignment on UpperArm:
    // In T-pose (Left along +X, Right along -X), anatomical elbow flexion bends forearm FORWARD (+Z):
    //   Left hinge (u x f) = (+X) x (+Z) = -Y
    //   Right hinge (u x f) = (-X) x (+Z) = +Y
    if (sUA && sLA && srcElbowLocalHinge[side] && uaAlign) {
      const uaAxis = rigLocalDir(sUA, sLA, sRoot, sCanon);
      const uaCanonQ = rigLocalQuat(sUA, sRoot, sCanon);
      const curHinge = srcElbowLocalHinge[side].clone().applyQuaternion(uaCanonQ).normalize();
      const desiredHinge = new THREE.Vector3(0, side === "left" ? -1 : 1, 0);
      const twistRad = signedTwistAngle(curHinge, desiredHinge, uaAxis);
      const twistQ = new THREE.Quaternion().setFromAxisAngle(uaAxis, twistRad);
      applyCanonicalDeltaToBone(sUA, twistQ, sRoot, sCanon);
      report.adjustments.push({
        role: uaRole,
        kind: "elbowPlaneTwist",
        label: `${side} elbow hinge -> ${side === "left" ? "-Y" : "+Y"}`,
        deg: +((twistRad * 180) / Math.PI).toFixed(2),
      });
    }

    // LowerArm (Forearm) swing: straighten the source's pre-bent elbow so Forearm -> Hand matches the target's LowerArm -> Hand
    alignSegment(laRole, haRole, `${side} forearm straighten`);

    // Hand & Forearm wrist-roll alignment against the target's actual bind pose hand (palms forward +Z, thumbs up +Y)
    const tHA = mapping.targetRoles[haRole];
    const srcHandBasis = computeHandBasis(sHA, mapping.sourceHandLandmarks[side], side, sRoot, sCanon);
    const tgtHandBasis = computeHandBasis(tHA, mapping.targetHandLandmarks[side], side, tRoot, tCanon);

    if (sLA && sHA && srcHandBasis && tgtHandBasis) {
      // Measure roll difference around the forearm axis between the source's raised palm and the target's bind palm
      const faAxis = rigLocalDir(sLA, sHA, sRoot, sCanon);
      const palmRollRad = signedTwistAngle(srcHandBasis.palm, tgtHandBasis.palm, faAxis);
      const faRollRad = palmRollRad * cfg.forearmRollShare;
      if (Math.abs(faRollRad) > 1e-4) {
        const faRollQ = new THREE.Quaternion().setFromAxisAngle(faAxis, faRollRad);
        applyCanonicalDeltaToBone(sLA, faRollQ, sRoot, sCanon);
        report.adjustments.push({
          role: laRole,
          kind: "forearmRoll",
          label: `${side} forearm roll share (${Math.round(cfg.forearmRollShare * 100)}% of ${((palmRollRad * 180) / Math.PI).toFixed(1)}°)`,
          deg: +((faRollRad * 180) / Math.PI).toFixed(2),
        });
      }

      // Now align Hand's full 3D orientation (fwd + radial + palmNormal) to the target's exact bind Hand basis!
      const srcHandAfter = computeHandBasis(sHA, mapping.sourceHandLandmarks[side], side, sRoot, sCanon);
      if (srcHandAfter) {
        const handDeltaMat = _mA.multiplyMatrices(tgtHandBasis.mat, _mB.copy(srcHandAfter.mat).transpose());
        const handDeltaQ = new THREE.Quaternion().setFromRotationMatrix(handDeltaMat).normalize();
        const deg = (2 * Math.acos(THREE.MathUtils.clamp(Math.abs(handDeltaQ.w), 0, 1)) * 180) / Math.PI;
        applyCanonicalDeltaToBone(sHA, handDeltaQ, sRoot, sCanon);
        report.adjustments.push({
          role: haRole,
          kind: "handBasis",
          label: `${side} hand palm/radial align`,
          deg: +deg.toFixed(2),
        });
      }
    }

    // Calibrate all 5 fingers (Proximal -> Intermediate -> Distal) when mapped:
    // Aligns each source phalanx segment (slightly curved in rest pose) onto Tripo's straight splayed T-pose
    // so world-space deltas cleanly transfer fist clenches, thumb tuck, and open hands!
    if (mapping.includeFingers) {
      for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
        const pRole = `${side}${finger}Proximal`;
        const iRole = `${side}${finger}Intermediate`;
        const dRole = `${side}${finger}Distal`;
        alignSegment(pRole, iRole, `${side} ${finger} prox`);
        alignSegment(iRole, dRole, `${side} ${finger} inter`);
        // Straighten the source's distal tip (which has a small rest curl relative to Intermediate) so it matches Tripo's straight distal phalanx
        const sD = mapping.sourceRoles[dRole];
        const sI = mapping.sourceRoles[iRole];
        if (sD && sI) {
          sD.quaternion.identity();
          sD.updateMatrixWorld(true);
        }
      }
    }
  }

  // 3. Legs: Thigh -> Calf (swing + knee bend-plane twist) -> Foot -> Toes
  if (cfg.alignLegs) {
    for (const side of ["left", "right"]) {
      const ulRole = `${side}UpperLeg`;
      const llRole = `${side}LowerLeg`;
      const ftRole = `${side}Foot`;
      const toRole = `${side}Toes`;

      alignSegment(ulRole, llRole, `${side} thigh stance`);

      // Confirm knee bend plane: bending knee backward moves calf from -Y toward -Z, so u x l = (-Y) x (-Z) = +X
      const sUL = mapping.sourceRoles[ulRole];
      const sLL = mapping.sourceRoles[llRole];
      if (sUL && sLL && srcKneeLocalHinge[side]) {
        const ulAxis = rigLocalDir(sUL, sLL, sRoot, sCanon);
        const ulCanonQ = rigLocalQuat(sUL, sRoot, sCanon);
        const curHinge = srcKneeLocalHinge[side].clone().applyQuaternion(ulCanonQ).normalize();
        const desiredHinge = new THREE.Vector3(1, 0, 0); // +X = Left for both knees
        const twistRad = signedTwistAngle(curHinge, desiredHinge, ulAxis);
        // Only apply if reasonable (< 45°) to avoid noise from nearly straight legs
        if (Math.abs(twistRad) < Math.PI / 4) {
          const twistQ = new THREE.Quaternion().setFromAxisAngle(ulAxis, twistRad);
          applyCanonicalDeltaToBone(sUL, twistQ, sRoot, sCanon);
          report.adjustments.push({
            role: ulRole,
            kind: "kneePlaneTwist",
            label: `${side} knee hinge -> +X`,
            deg: +((twistRad * 180) / Math.PI).toFixed(2),
          });
        }
      }

      alignSegment(llRole, ftRole, `${side} calf stance`);

      if (cfg.alignFeet) {
        alignSegment(ftRole, toRole, `${side} foot->toe pitch/yaw`);
        const sTO = mapping.sourceRoles[toRole];
        const tFT = mapping.targetRoles[ftRole];
        const tTO = mapping.targetRoles[toRole];
        const tTip = mapping.targetToeTips?.[side];
        if (sTO && tTO) {
          let tToeDir;
          if (tTip) {
            tToeDir = rigLocalDir(tTO, tTip, tRoot, tCanon);
          } else if (tFT) {
            // Fallback for presets without a ToesEnd leaf (UE5, VRM, ActorCore): horizontal Foot -> Toes direction
            tToeDir = rigLocalDir(tFT, tTO, tRoot, tCanon);
            tToeDir.y = 0;
            if (tToeDir.lengthSq() > 1e-6) tToeDir.normalize();
            else tToeDir.set(0, 0, 1);
          }
          if (tToeDir) {
            const sToeQ = rigLocalQuat(sTO, sRoot, sCanon);
            const sToeFwd = new THREE.Vector3(1, 0, 0).applyQuaternion(sToeQ).normalize();
            const toeDelta = new THREE.Quaternion().setFromUnitVectors(sToeFwd, tToeDir);
            const deg = (2 * Math.acos(THREE.MathUtils.clamp(Math.abs(toeDelta.w), 0, 1)) * 180) / Math.PI;
            applyCanonicalDeltaToBone(sTO, toeDelta, sRoot, sCanon);
            report.adjustments.push({ role: toRole, kind: "toeAlign", label: `${side} toe forward`, deg: +deg.toFixed(2) });
          }
        }
      }
    }
  }

  // Record calibrated orientations in canonical rig-local space for EVERY mapped pair!
  sourceRig.root.updateMatrixWorld(true);
  targetRig.root.updateMatrixWorld(true);

  const srcCalibCanonQ = {};
  const tgtCalibCanonQ = {};
  for (const pair of mapping.pairs) {
    const sq = rigLocalQuat(pair.source, sRoot, sCanon);
    const tq = rigLocalQuat(pair.target, tRoot, tCanon);
    const off = cfg.eulerOffsetsDeg?.[pair.role];
    if (off && (off[0] || off[1] || off[2])) {
      const oq = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(THREE.MathUtils.degToRad(off[0]), THREE.MathUtils.degToRad(off[1]), THREE.MathUtils.degToRad(off[2]), "XYZ"),
      );
      tq.premultiply(oq).normalize();
    }
    srcCalibCanonQ[pair.role] = sq;
    tgtCalibCanonQ[pair.role] = tq;
  }

  // Record calibrated twist & interpolated bone canonical orientations
  const twistCalibCanonQ = {};
  for (const tb of mapping.twistBones) {
    twistCalibCanonQ[tb.name] = rigLocalQuat(tb.node, tRoot, tCanon);
  }
  const interpCalibCanonQ = {};
  for (const ib of mapping.interpolatedBones || []) {
    interpCalibCanonQ[ib.name] = rigLocalQuat(ib.node, tRoot, tCanon);
  }

  // Record rest pelvis positions in canonical rig-local space (immune to wrapper offsets/scales!)
  const srcRestPelvisCanon = rigLocalPos(mapping.sourceRoles.hips, sRoot, sCanon);
  const tgtRestPelvisCanon = rigLocalPos(mapping.targetRoles.hips, tRoot, tCanon);

  // Restore source rig completely before returning!
  restoreTransforms(srcSnap);
  sourceRig.root.updateMatrixWorld(true);

  const legScale = targetFrame.legLength / sourceFrame.legLength;
  const heightScale = (sourceRig.bbox.isEmpty() || targetRig.bbox.isEmpty())
    ? legScale
    : targetRig.height / sourceRig.height;

  return {
    srcCalibCanonQ,
    tgtCalibCanonQ,
    twistCalibCanonQ,
    interpCalibCanonQ,
    srcRestPelvisCanon,
    tgtRestPelvisCanon,
    legScale,
    heightScale,
    report,
  };
}
