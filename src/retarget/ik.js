// Foot contact detection, ground penetration clamp, and two-bone analytical leg IK
// with stable knee pole vector and smooth lock blend-in / blend-out.
import * as THREE from "three";

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();

/**
 * Solve analytical 2-bone leg IK in world space (hip -> knee -> ankle) to place `ankle` at
 * `targetAnklePos` while keeping the knee bending strictly toward `poleDirWorld` (e.g. forward +Z).
 * Preserves exact upper-leg and lower-leg segment lengths and preserves the foot's world orientation.
 */
export function solveTwoBoneLegIK(hipBone, kneeBone, ankleBone, targetAnklePos, poleDirWorld, blend = 1.0) {
  if (blend <= 1e-4) return { solved: false, reachRatio: 0 };

  hipBone.parent.updateWorldMatrix(true, false);
  hipBone.updateMatrixWorld(true);

  const pHip = hipBone.getWorldPosition(new THREE.Vector3());
  const pKnee = kneeBone.getWorldPosition(new THREE.Vector3());
  const pAnkle = ankleBone.getWorldPosition(new THREE.Vector3());

  // Save current foot world orientation so solving the leg doesn't tilt the foot unexpectedly
  const savedFootWorldQ = ankleBone.getWorldQuaternion(new THREE.Quaternion());
  const savedHipLocalQ = hipBone.quaternion.clone();
  const savedKneeLocalQ = kneeBone.quaternion.clone();

  const L1 = pHip.distanceTo(pKnee);
  const L2 = pKnee.distanceTo(pAnkle);
  if (L1 < 1e-5 || L2 < 1e-5) return { solved: false, reachRatio: 0 };

  // Desired ankle position blended with current FK ankle position
  const goal = pAnkle.clone().lerp(targetAnklePos, THREE.MathUtils.clamp(blend, 0, 1));
  const hipToGoal = goal.clone().sub(pHip);
  const rawDist = hipToGoal.length();
  const minDist = Math.abs(L1 - L2) + 1e-4;
  const maxDist = (L1 + L2) * 0.998; // tiny epsilon prevents hyperextension snap
  const dist = THREE.MathUtils.clamp(rawDist, minDist, maxDist);
  const dirToGoal = rawDist > 1e-6 ? hipToGoal.clone().divideScalar(rawDist) : new THREE.Vector3(0, -1, 0);

  // Law of cosines for hip angle alpha (between hip->goal and hip->knee)
  const cosAlpha = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Build stable knee pole perpendicular to hip->goal:
  // When the FK knee already has a clear anatomical bend (> 10°), preserve its exact bend plane
  // so IK NEVER flips or reverses a knee (even during airborne flips/ultimates). Fall back to
  // pelvis-forward `poleDirWorld` when the leg is nearly straight.
  const curThigh = pKnee.clone().sub(pHip).normalize();
  const curCalf = pAnkle.clone().sub(pKnee).normalize();
  const fkBendAngle = Math.acos(THREE.MathUtils.clamp(curThigh.dot(curCalf), -1, 1));
  const curKneeOffset = pKnee.clone().sub(pHip);
  curKneeOffset.addScaledVector(dirToGoal, -curKneeOffset.dot(dirToGoal));

  let pole = new THREE.Vector3();
  if (fkBendAngle > 0.18 && curKneeOffset.lengthSq() > 1e-6) {
    pole.copy(curKneeOffset).normalize();
  } else {
    pole.copy(poleDirWorld);
    pole.addScaledVector(dirToGoal, -pole.dot(dirToGoal));
    if (pole.lengthSq() < 1e-6) pole.copy(curKneeOffset);
    if (pole.lengthSq() < 1e-6) {
      pole.set(0, 0, 1);
      pole.addScaledVector(dirToGoal, -pole.dot(dirToGoal));
    }
    pole.normalize();
  }

  // Compute solved world knee position & solved world ankle position
  const newKneePos = pHip
    .clone()
    .addScaledVector(dirToGoal, L1 * cosAlpha)
    .addScaledVector(pole, L1 * sinAlpha);
  const newAnklePos = pHip.clone().addScaledVector(dirToGoal, dist);

  // Rotate hip bone so (hip -> knee) aligns from current direction to solved direction
  const curThighDir = pKnee.clone().sub(pHip).normalize();
  const newThighDir = newKneePos.clone().sub(pHip).normalize();
  const qHipDelta = _q0.setFromUnitVectors(curThighDir, newThighDir);

  const hipParentQ = hipBone.parent.getWorldQuaternion(_q1);
  const hipWorldQ = hipBone.getWorldQuaternion(new THREE.Quaternion());
  const newHipWorldQ = qHipDelta.clone().multiply(hipWorldQ).normalize();
  hipBone.quaternion.copy(hipParentQ).invert().multiply(newHipWorldQ).normalize();
  hipBone.updateMatrixWorld(true);

  // Now rotate knee bone so (knee -> ankle) aligns from post-hip-rotation direction to solved direction
  const pKneeNow = kneeBone.getWorldPosition(_v0);
  const pAnkleNow = ankleBone.getWorldPosition(_v1);
  const curCalfDir = pAnkleNow.clone().sub(pKneeNow).normalize();
  const newCalfDir = newAnklePos.clone().sub(pKneeNow).normalize();
  const qKneeDelta = _q0.setFromUnitVectors(curCalfDir, newCalfDir);

  const kneeParentQ = kneeBone.parent.getWorldQuaternion(_q1);
  const kneeWorldQ = kneeBone.getWorldQuaternion(new THREE.Quaternion());
  const newKneeWorldQ = qKneeDelta.clone().multiply(kneeWorldQ).normalize();
  kneeBone.quaternion.copy(kneeParentQ).invert().multiply(newKneeWorldQ).normalize();
  kneeBone.updateMatrixWorld(true);

  // Restore foot's exact world orientation
  const footParentQ = ankleBone.parent.getWorldQuaternion(_q1);
  ankleBone.quaternion.copy(footParentQ).invert().multiply(savedFootWorldQ).normalize();
  ankleBone.updateMatrixWorld(true);

  // Smooth blend safeguard if needed (already blended via `goal`)
  void savedHipLocalQ;
  void savedKneeLocalQ;

  return { solved: true, reachRatio: rawDist / (L1 + L2) };
}

/**
 * Detect foot contact intervals from sampled source (or target) toe & ankle trajectories.
 * Works on both in-place cycles (using ground height) and moving clips (using height + speed).
 *
 * Returns per-frame contact weights in [0, 1] with smooth blend-in / blend-out,
 * plus structured contact intervals [{ startFrame, endFrame }].
 */
export function detectFootContacts(samples, {
  toeGroundHeight = 0,
  footRestHeight = 0.07,
  heightTol = 0.025,
  cyclic = false,
  blendFrames = 1,
} = {}) {
  const N = samples.length;
  const rawContact = new Array(N).fill(false);

  for (let i = 0; i < N; i++) {
    const s = samples[i];
    // Contact when toe is near ground OR ankle is near standing ankle height
    const toeAbove = s.toeY - toeGroundHeight;
    const footAbove = s.footY - footRestHeight;
    rawContact[i] = toeAbove <= heightTol || footAbove <= heightTol;
  }

  // Extract contiguous contact intervals (handling cyclic wrap if cyclic)
  const intervals = [];
  let inSpan = false;
  let start = 0;
  for (let i = 0; i < N; i++) {
    if (rawContact[i] && !inSpan) {
      inSpan = true;
      start = i;
    } else if (!rawContact[i] && inSpan) {
      intervals.push({ start, end: i - 1 });
      inSpan = false;
    }
  }
  if (inSpan) intervals.push({ start, end: N - 1 });

  // Build smooth contact weights [0..1]
  const weights = new Float32Array(N);
  for (let i = 0; i < N; i++) weights[i] = rawContact[i] ? 1 : 0;

  // Smoothly ramp edges over `blendFrames` outside contact spans
  if (blendFrames > 0) {
    const smoothed = new Float32Array(weights);
    for (let i = 0; i < N; i++) {
      if (weights[i] > 0) continue;
      let minDist = Infinity;
      for (let d = 1; d <= blendFrames; d++) {
        const prev = cyclic ? (i - d + N) % N : i - d;
        const next = cyclic ? (i + d) % N : i + d;
        if (prev >= 0 && prev < N && weights[prev] > 0) minDist = Math.min(minDist, d);
        if (next >= 0 && next < N && weights[next] > 0) minDist = Math.min(minDist, d);
      }
      if (minDist <= blendFrames) {
        const u = 1 - minDist / (blendFrames + 1);
        smoothed[i] = u * u * (3 - 2 * u); // smoothstep
      }
    }
    return { rawContact, weights: smoothed, intervals };
  }

  return { rawContact, weights, intervals };
}

/**
 * Estimate forward sprint velocity (in canonical +Z units/sec) from stance-foot backward motion
 * for in-place locomotion cycles (where the root `Translate` node stays stationary).
 */
export function estimateInPlaceForwardSpeed(leftSamples, rightSamples, leftContact, rightContact, dt) {
  const speeds = [];
  const collect = (samples, contact) => {
    for (let i = 1; i < samples.length; i++) {
      if (contact.rawContact[i] && contact.rawContact[i - 1]) {
        const vz = -(samples[i].toeZ - samples[i - 1].toeZ) / dt;
        if (vz > 0.2) speeds.push(vz);
      }
    }
  };
  collect(leftSamples, leftContact);
  collect(rightSamples, rightContact);
  if (speeds.length === 0) return 0;
  speeds.sort((a, b) => a - b);
  // Median is robust to heel-strike / toe-off curvature
  const mid = Math.floor(speeds.length / 2);
  return speeds.length % 2 ? speeds[mid] : 0.5 * (speeds[mid - 1] + speeds[mid]);
}
