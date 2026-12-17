// Rig inspection, validation, and canonical frame analysis for retargeting.
// Works with both Three.js WebGPU and standard Three.js builds (pass THREE or import core math).
import * as THREE from "three";

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _s0 = new THREE.Vector3();

/**
 * Resolve semantic node name: prefers the source exporter's `userData.slName` (glTF `extras.slName`) when present,
 * falling back to `obj.name`.
 */
export function semanticName(obj) {
  return obj?.userData?.slName || obj?.name || "";
}

/**
 * Collect full rig report: hierarchy, local/world rest transforms, skin weights,
 * duplicate/missing bone diagnostics, bounding box, and canonical orientation.
 */
export function inspectRig(root, { label = "rig", useSlName = false } = {}) {
  root.updateMatrixWorld(true);

  const allNodes = [];
  const nameCounts = new Map();
  const byName = new Map();
  const skinnedMeshes = [];
  const boneSet = new Set();

  root.traverse((o) => {
    allNodes.push(o);
    const name = useSlName ? semanticName(o) : o.name;
    nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
    if (name && !byName.has(name)) byName.set(name, o);
    if (o.isSkinnedMesh) {
      skinnedMeshes.push(o);
      if (o.skeleton?.bones) {
        for (const b of o.skeleton.bones) boneSet.add(b);
      }
    }
  });

  // Duplicate names (separate bone duplicates from wrapper duplicates)
  const duplicateNames = [];
  const duplicateBoneNames = [];
  const boneNameCounts = new Map();
  for (const b of boneSet) {
    const n = useSlName ? semanticName(b) : b.name;
    boneNameCounts.set(n, (boneNameCounts.get(n) || 0) + 1);
  }
  for (const [name, count] of nameCounts) {
    if (count > 1) duplicateNames.push({ name, count });
  }
  for (const [name, count] of boneNameCounts) {
    if (count > 1) duplicateBoneNames.push({ name, count });
  }

  // Prefer bone objects in byName if a non-bone shares a name
  const bonesByName = new Map();
  for (const b of boneSet) {
    const n = useSlName ? semanticName(b) : b.name;
    if (n && !bonesByName.has(n)) bonesByName.set(n, b);
  }

  // Record rest transforms for every node in rig-root-local space (immune to preview wrapper offsets/scales)
  const rootMatInv = root.matrixWorld.clone().invert();
  const rootQuatInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rootScale = root.getWorldScale(new THREE.Vector3());
  const rest = new Map();
  for (const o of allNodes) {
    const wp = o.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootMatInv);
    const wq = rootQuatInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const ws = o.getWorldScale(new THREE.Vector3()).divide(rootScale);
    rest.set(o, {
      name: useSlName ? semanticName(o) : o.name,
      rawName: o.name,
      parent: o.parent,
      localPosition: o.position.clone(),
      localQuaternion: o.quaternion.clone(),
      localScale: o.scale.clone(),
      worldPosition: wp,
      worldQuaternion: wq,
      worldScale: ws,
      isBone: boneSet.has(o) || !!o.isBone,
    });
  }

  // Skin weight integrity & rig-root-local bounding box
  const bbox = new THREE.Box3();
  const skinStats = {
    meshCount: skinnedMeshes.length,
    totalVertices: 0,
    totalFaces: 0,
    zeroWeightVertices: 0,
    nonUnitWeightVertices: 0,
    nonFiniteVertices: 0,
    boneCount: boneSet.size,
    activeBones: 0,
    zeroWeightBones: [],
    perBoneVertCounts: new Map(),
    perBoneMinY: new Map(),
  };

  const meshToRig = new THREE.Matrix4();
  for (const mesh of skinnedMeshes) {
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    const skinIdx = geom.attributes.skinIndex;
    const skinWt = geom.attributes.skinWeight;
    const bones = mesh.skeleton?.bones || [];
    const vertCount = pos ? pos.count : 0;
    skinStats.totalVertices += vertCount;
    skinStats.totalFaces += geom.index ? geom.index.count / 3 : vertCount / 3;

    if (pos) {
      meshToRig.multiplyMatrices(rootMatInv, mesh.matrixWorld);
      for (let i = 0; i < vertCount; i++) {
        _v0.fromBufferAttribute(pos, i).applyMatrix4(meshToRig);
        if (!Number.isFinite(_v0.x) || !Number.isFinite(_v0.y) || !Number.isFinite(_v0.z)) {
          skinStats.nonFiniteVertices++;
        }
        bbox.expandByPoint(_v0);

        if (skinIdx && skinWt) {
          let sum = 0;
          let badWeight = false;
          for (let k = 0; k < 4; k++) {
            const w = skinWt.getComponent(i, k);
            const ji = skinIdx.getComponent(i, k);
            if (!Number.isFinite(w) || !Number.isFinite(ji)) {
              badWeight = true;
              continue;
            }
            sum += w;
            if (w > 0.005 && bones[ji]) {
              const b = bones[ji];
              const bn = useSlName ? semanticName(b) : b.name;
              skinStats.perBoneVertCounts.set(bn, (skinStats.perBoneVertCounts.get(bn) || 0) + 1);
              const prevMin = skinStats.perBoneMinY.get(bn);
              if (prevMin === undefined || _v0.y < prevMin) skinStats.perBoneMinY.set(bn, _v0.y);
            }
          }
          if (badWeight) skinStats.nonFiniteVertices++;
          else if (sum < 1e-4) skinStats.zeroWeightVertices++;
          else if (Math.abs(sum - 1) > 0.02) skinStats.nonUnitWeightVertices++;
        }
      }
    }
  }

  for (const b of boneSet) {
    const bn = useSlName ? semanticName(b) : b.name;
    if ((skinStats.perBoneVertCounts.get(bn) || 0) > 0) skinStats.activeBones++;
    else skinStats.zeroWeightBones.push(bn);
  }

  const size = bbox.isEmpty() ? new THREE.Vector3() : bbox.getSize(new THREE.Vector3());

  return {
    label,
    root,
    allNodes,
    skinnedMeshes,
    boneSet,
    byName,
    bonesByName,
    duplicateNames,
    duplicateBoneNames,
    rest,
    bbox,
    height: size.y,
    size,
    skinStats,
    useSlName,
  };
}

/**
 * Confirm canonical character axes (up, left, forward) from resolved semantic bones
 * (hips, shoulders/upperArms, head/neck, feet/toes).
 * Returns { up, left, forward, rightHanded, frameMatrix, frameQuaternion, toCanonicalQuat,
 *           leftRightConfirmed, legLength, pelvisHeight, footSoleOffset }.
 */
export function analyzeCharacterFrame(rigInfo, roleNodes) {
  const posOf = (role) => {
    const n = roleNodes[role];
    if (!n) return null;
    return rigInfo.rest.get(n)?.worldPosition.clone() ?? n.getWorldPosition(new THREE.Vector3());
  };

  const hips = posOf("hips");
  const head = posOf("head") || posOf("neck") || posOf("upperChest") || posOf("spine");
  const lSh = posOf("leftUpperArm") || posOf("leftShoulder");
  const rSh = posOf("rightUpperArm") || posOf("rightShoulder");
  const lHip = posOf("leftUpperLeg");
  const rHip = posOf("rightUpperLeg");
  const lKnee = posOf("leftLowerLeg");
  const rKnee = posOf("rightLowerLeg");
  const lFoot = posOf("leftFoot");
  const rFoot = posOf("rightFoot");
  const lToe = posOf("leftToes");
  const rToe = posOf("rightToes");

  if (!hips || !head || !lSh || !rSh || !lHip || !rHip) {
    throw new Error(`[${rigInfo.label}] Cannot determine character frame: missing core bones (hips/head/shoulders/upperLegs).`);
  }

  // Up axis: hips -> head
  const rawUp = _v0.subVectors(head, hips).normalize();
  // Left axis: average of (rSh -> lSh) and (rHip -> lHip)
  const shLeft = _v1.subVectors(lSh, rSh).normalize();
  const hipLeft = _v2.subVectors(lHip, rHip).normalize();
  const rawLeft = shLeft.clone().add(hipLeft).normalize();

  // Confirm L/R consistency between hips and shoulders
  const lrDot = shLeft.dot(hipLeft);
  const leftRightConfirmed = lrDot > 0.85;

  // Orthonormal right-handed basis:
  // Canonical convention: +Y = Up, +X = Character Left, +Z = Character Forward
  // Check: (+X) x (+Y) = +Z -> Left x Up = Forward!
  const up = snapNearAxis(rawUp, 0.92);
  const left = rawLeft.clone().addScaledVector(up, -rawLeft.dot(up)).normalize();
  const snappedLeft = snapNearAxis(left, 0.92);
  const forward = new THREE.Vector3().crossVectors(snappedLeft, up).normalize();

  // Verify forward against foot->toe direction if available
  let forwardConfirmedByToes = null;
  if (lFoot && lToe && rFoot && rToe) {
    const toeDir = lToe.clone().sub(lFoot).add(rToe.clone().sub(rFoot));
    toeDir.addScaledVector(up, -toeDir.dot(up));
    if (toeDir.lengthSq() > 1e-6) {
      toeDir.normalize();
      forwardConfirmedByToes = toeDir.dot(forward) > 0.5;
    }
  }

  // Frame matrix columns: X = left, Y = up, Z = forward
  const frameMatrix = new THREE.Matrix4().makeBasis(snappedLeft, up, forward);
  const frameQuaternion = new THREE.Quaternion().setFromRotationMatrix(frameMatrix);
  // Quaternion that maps vectors from this rig's world space into canonical (+X=L, +Y=Up, +Z=Fwd)
  const toCanonicalQuat = frameQuaternion.clone().invert();

  // Leg lengths (segment sums: upperLeg->lowerLeg + lowerLeg->foot)
  const legLen = (u, l, f) => (u && l && f ? u.distanceTo(l) + l.distanceTo(f) : 0);
  const lLegLen = legLen(lHip, lKnee, lFoot);
  const rLegLen = legLen(rHip, rKnee, rFoot);
  const legLength = lLegLen && rLegLen ? 0.5 * (lLegLen + rLegLen) : lLegLen || rLegLen;

  // Ground Y: never above the actual rest toe/foot bones (some GLBs like Tripo UE5 have
  // an unskinned mesh bbox min.y higher than the posed toe bones, which otherwise makes
  // ground-penetration IK shove the feet upward and force an unnatural bent-knee squat).
  const lowestBoneY = Math.min(lToe?.y ?? Infinity, rToe?.y ?? Infinity, lFoot?.y ?? Infinity, rFoot?.y ?? Infinity);
  const bboxMinY = !rigInfo.bbox.isEmpty() ? rigInfo.bbox.min.y : Infinity;
  const groundY = Number.isFinite(lowestBoneY)
    ? Math.min(bboxMinY, lowestBoneY - 0.004)
    : (Number.isFinite(bboxMinY) ? bboxMinY : 0);
  const pelvisHeight = hips.y - groundY;
  const footRestHeight = lFoot && rFoot ? 0.5 * (lFoot.y + rFoot.y) - groundY : 0;
  const toeRestHeight = lToe && rToe ? 0.5 * (lToe.y + rToe.y) - groundY : 0;

  return {
    up,
    left: snappedLeft,
    forward,
    frameMatrix,
    frameQuaternion,
    toCanonicalQuat,
    leftRightConfirmed,
    lrDot,
    forwardConfirmedByToes,
    legLength,
    leftLegLength: lLegLen,
    rightLegLength: rLegLen,
    groundY,
    pelvisHeight,
    footRestHeight,
    toeRestHeight,
  };
}

function snapNearAxis(v, threshold = 0.92) {
  const axes = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1),
  ];
  for (const a of axes) {
    if (v.dot(a) >= threshold) return a;
  }
  return v.clone().normalize();
}

/**
 * Snapshot all local TRS transforms of a rig so we can restore cleanly after calibration or sampling.
 */
export function snapshotTransforms(root) {
  const snap = new Map();
  root.traverse((o) => {
    snap.set(o, {
      p: o.position.clone(),
      q: o.quaternion.clone(),
      s: o.scale.clone(),
    });
  });
  return snap;
}

export function restoreTransforms(snap) {
  for (const [o, tr] of snap) {
    o.position.copy(tr.p);
    o.quaternion.copy(tr.q);
    o.scale.copy(tr.s);
  }
}

/**
 * Resolve any duplicate non-bone wrapper names (like Tripo's nested `node_0` -> `node_0`)
 * without changing bone names, so track binding and GLTF export remain unambiguous.
 */
export function disambiguateNonBoneDuplicates(root, boneSet) {
  const seen = new Map();
  const renamed = [];
  root.traverse((o) => {
    if (boneSet.has(o) || o.isBone) return;
    if (!o.name) return;
    const count = seen.get(o.name) || 0;
    seen.set(o.name, count + 1);
    if (count > 0) {
      const oldName = o.name;
      o.name = `${oldName}_${count}`;
      renamed.push({ oldName, newName: o.name });
    }
  });
  return renamed;
}
