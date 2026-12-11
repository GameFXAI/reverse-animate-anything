// Explicit semantic bone mapping between Biped (Bip001) source rigs
// and Tripo Studio Humanoid target presets (Unity Humanoid, UE5 Mannequin, VRM 1.0, Mixamo, ActorCore).

/**
 * Canonical parent-first order for core humanoid retargeting.
 */
export const CORE_ROLES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "head",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "leftToes",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "rightToes",
];

export const REQUIRED_ROLES = new Set([
  "hips",
  "spine",
  "neck",
  "head",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
]);

export const FINGER_ROLES = [];
for (const side of ["left", "right"]) {
  for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
    for (const seg of ["Proximal", "Intermediate", "Distal"]) {
      FINGER_ROLES.push(`${side}${finger}${seg}`);
    }
  }
}

function makeBip001FingerRoles() {
  const out = {};
  const map = { Thumb: "0", Index: "1", Middle: "2", Ring: "3", Pinky: "4" };
  for (const [side, s] of [["left", "L"], ["right", "R"]]) {
    for (const [f, d] of Object.entries(map)) {
      out[`${side}${f}Proximal`] = `Bip001 ${s} Finger${d}`;
      out[`${side}${f}Intermediate`] = `Bip001 ${s} Finger${d}1`;
      out[`${side}${f}Distal`] = `Bip001 ${s} Finger${d}2`;
    }
  }
  return out;
}

function makeUnityFingerRoles() {
  const out = {};
  for (const [side, s] of [["left", "Left"], ["right", "Right"]]) {
    for (const f of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
      out[`${side}${f}Proximal`] = `${s}_${f}Proximal`;
      out[`${side}${f}Intermediate`] = `${s}_${f}Intermediate`;
      out[`${side}${f}Distal`] = `${s}_${f}Distal`;
    }
  }
  return out;
}

function makeUE5FingerRoles() {
  const out = {};
  const map = { Thumb: "thumb", Index: "index", Middle: "middle", Ring: "ring", Pinky: "pinky" };
  for (const [side, s] of [["left", "l"], ["right", "r"]]) {
    for (const [f, fn] of Object.entries(map)) {
      out[`${side}${f}Proximal`] = `${fn}_01_${s}`;
      out[`${side}${f}Intermediate`] = `${fn}_02_${s}`;
      out[`${side}${f}Distal`] = `${fn}_03_${s}`;
    }
  }
  return out;
}

function makeVRMFingerRoles() {
  const out = {};
  const map = { Thumb: "Thumb", Index: "Index", Middle: "Middle", Ring: "Ring", Pinky: "Little" };
  for (const [side, s] of [["left", "L"], ["right", "R"]]) {
    for (const [f, fn] of Object.entries(map)) {
      out[`${side}${f}Proximal`] = `J_Bip_${s}_${fn}1`;
      out[`${side}${f}Intermediate`] = `J_Bip_${s}_${fn}2`;
      out[`${side}${f}Distal`] = `J_Bip_${s}_${fn}3`;
    }
  }
  return out;
}

function makeMixamoFingerRoles(prefix) {
  const out = {};
  for (const [side, s] of [["left", "Left"], ["right", "Right"]]) {
    for (const f of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
      out[`${side}${f}Proximal`] = `${prefix}${s}Hand${f}1`;
      out[`${side}${f}Intermediate`] = `${prefix}${s}Hand${f}2`;
      out[`${side}${f}Distal`] = `${prefix}${s}Hand${f}3`;
    }
  }
  return out;
}

function makeActorCoreFingerRoles() {
  const out = {};
  const map = { Thumb: "Thumb", Index: "Index", Middle: "Mid", Ring: "Ring", Pinky: "Pinky" };
  for (const [side, s] of [["left", "L"], ["right", "R"]]) {
    for (const [f, fn] of Object.entries(map)) {
      out[`${side}${f}Proximal`] = `${s}_${fn}1`;
      out[`${side}${f}Intermediate`] = `${s}_${fn}2`;
      out[`${side}${f}Distal`] = `${s}_${fn}3`;
    }
  }
  return out;
}

/**
 * Default semantic role -> Bip001 source node-name table (3ds Max Biped humanoid rigs).
 */
export const BIPED_SOURCE_SPEC = {
  id: "bip001",
  label: "Biped (Bip001)",
  motionNodes: {
    translate: "Translate",
    bipRoot: "Bip001",
  },
  roles: {
    hips: "Bip001 Pelvis",
    spine: "Bip001 Spine",
    chest: "Bip001 Spine1",
    upperChest: "Bip001 Spine2",
    neck: "Bip001 Neck",
    head: "Bip001 Head",
    leftShoulder: "Bip001 L Clavicle",
    leftUpperArm: "Bip001 L UpperArm",
    leftLowerArm: "Bip001 L Forearm",
    leftHand: "Bip001 L Hand",
    rightShoulder: "Bip001 R Clavicle",
    rightUpperArm: "Bip001 R UpperArm",
    rightLowerArm: "Bip001 R Forearm",
    rightHand: "Bip001 R Hand",
    leftUpperLeg: "Bip001 L Thigh",
    leftLowerLeg: "Bip001 L Calf",
    leftFoot: "Bip001 L Foot",
    leftToes: "Bip001 L Toe0",
    rightUpperLeg: "Bip001 R Thigh",
    rightLowerLeg: "Bip001 R Calf",
    rightFoot: "Bip001 R Foot",
    rightToes: "Bip001 R Toe0",
  },
  fingerRoles: makeBip001FingerRoles(),
  handLandmarks: {
    left: { index: "Bip001 L Finger1", middle: "Bip001 L Finger2", pinky: "Bip001 L Finger4", thumb: "Bip001 L Finger0" },
    right: { index: "Bip001 R Finger1", middle: "Bip001 R Finger2", pinky: "Bip001 R Finger4", thumb: "Bip001 R Finger0" },
  },
};

/**
 * 1. Tripo H3.5 Unity Humanoid Compatible preset (63 joints, sibling Neck_Twist_A).
 */
export const UNITY_HUMANOID_TARGET_SPEC = {
  id: "unity",
  label: "Unity Humanoid Compatible",
  detectBone: "UpperChest",
  roles: {
    hips: "Hips",
    spine: "Spine",
    chest: "Chest",
    upperChest: "UpperChest",
    neck: "Neck",
    head: "Head",
    leftShoulder: "Left_Shoulder",
    leftUpperArm: "Left_UpperArm",
    leftLowerArm: "Left_LowerArm",
    leftHand: "Left_Hand",
    rightShoulder: "Right_Shoulder",
    rightUpperArm: "Right_UpperArm",
    rightLowerArm: "Right_LowerArm",
    rightHand: "Right_Hand",
    leftUpperLeg: "Left_UpperLeg",
    leftLowerLeg: "Left_LowerLeg",
    leftFoot: "Left_Foot",
    leftToes: "Left_Toes",
    rightUpperLeg: "Right_UpperLeg",
    rightLowerLeg: "Right_LowerLeg",
    rightFoot: "Right_Foot",
    rightToes: "Right_Toes",
  },
  // Sibling/helper twist bones present on the target rig that carry skin weights.
  twistBones: [
    { name: "Neck_Twist_A", parentRole: "neck", driverRole: "head", weight: 0.5, reason: "Sibling of Head under Neck with 41% head/neck skin weight" },
  ],
  interpolatedBones: [],
  fingerRoles: makeUnityFingerRoles(),
  handLandmarks: {
    left: { index: "Left_IndexProximal", middle: "Left_MiddleProximal", pinky: "Left_PinkyProximal", thumb: "Left_ThumbProximal" },
    right: { index: "Right_IndexProximal", middle: "Right_MiddleProximal", pinky: "Right_PinkyProximal", thumb: "Right_ThumbProximal" },
  },
  toeTips: { left: "Left_ToesEnd", right: "Right_ToesEnd" },
  fingerRegex: /^(Left|Right)_(Thumb|Index|Middle|Ring|Pinky)/,
};

/**
 * 2. Tripo UE5 Mannequin preset (66 skinned joints: 5-bone spine, 2-bone serial neck, metacarpals).
 * Note: Tripo emits UE5 limb twist nodes (`lowerarm_twist_*`, `upperarm_twist_*`, `thigh_twist_*`, `calf_twist_*`)
 * with 0 painted skin weights; intermediate spine_02 / spine_04 / neck_01 carry real weights and are
 * interpolated smoothly in parent-first world space.
 */
export const UE5_TARGET_SPEC = {
  id: "ue5",
  label: "UE5 Mannequin",
  detectBone: "spine_05",
  roles: {
    hips: "pelvis",
    spine: "spine_01",
    chest: "spine_03",
    upperChest: "spine_05",
    neck: "neck_02",
    head: "head",
    leftShoulder: "clavicle_l",
    leftUpperArm: "upperarm_l",
    leftLowerArm: "lowerarm_l",
    leftHand: "hand_l",
    rightShoulder: "clavicle_r",
    rightUpperArm: "upperarm_r",
    rightLowerArm: "lowerarm_r",
    rightHand: "hand_r",
    leftUpperLeg: "thigh_l",
    leftLowerLeg: "calf_l",
    leftFoot: "foot_l",
    leftToes: "ball_l",
    rightUpperLeg: "thigh_r",
    rightLowerLeg: "calf_r",
    rightFoot: "foot_r",
    rightToes: "ball_r",
  },
  twistBones: [],
  // Serial intermediate bones in parent-first chain (solved between fromRole and toRole)
  interpolatedBones: [
    { name: "spine_02", fromRole: "spine", toRole: "chest", weight: 0.5, reason: "5-bone UE5 spine interpolation (4,320 weighted verts)" },
    { name: "spine_04", fromRole: "chest", toRole: "upperChest", weight: 0.5, reason: "5-bone UE5 spine interpolation (3,490 weighted verts)" },
    { name: "neck_01", fromRole: "upperChest", toRole: "neck", weight: 0.5, reason: "2-bone serial UE5 neck interpolation (3,327 weighted verts)" },
  ],
  fingerRoles: makeUE5FingerRoles(),
  handLandmarks: {
    left: { index: "index_01_l", middle: "middle_01_l", pinky: "pinky_01_l", thumb: "thumb_01_l" },
    right: { index: "index_01_r", middle: "middle_01_r", pinky: "pinky_01_r", thumb: "thumb_01_r" },
  },
  toeTips: { left: null, right: null },
  fingerRegex: /^(thumb|index|middle|ring|pinky)_(metacarpal|\d+)_[lr]$/,
};

/**
 * 3. Tripo VRM 1.0 Humanoid preset (55 joints: exact 1:1 serial humanoid chain matching Bip001, no Neck_Twist_A).
 */
export const VRM_TARGET_SPEC = {
  id: "vrm",
  label: "VRM 1.0 Humanoid",
  detectBone: "J_Bip_C_Hips",
  roles: {
    hips: "J_Bip_C_Hips",
    spine: "J_Bip_C_Spine",
    chest: "J_Bip_C_Chest",
    upperChest: "J_Bip_C_UpperChest",
    neck: "J_Bip_C_Neck",
    head: "J_Bip_C_Head",
    leftShoulder: "J_Bip_L_Shoulder",
    leftUpperArm: "J_Bip_L_UpperArm",
    leftLowerArm: "J_Bip_L_LowerArm",
    leftHand: "J_Bip_L_Hand",
    rightShoulder: "J_Bip_R_Shoulder",
    rightUpperArm: "J_Bip_R_UpperArm",
    rightLowerArm: "J_Bip_R_LowerArm",
    rightHand: "J_Bip_R_Hand",
    leftUpperLeg: "J_Bip_L_UpperLeg",
    leftLowerLeg: "J_Bip_L_LowerLeg",
    leftFoot: "J_Bip_L_Foot",
    leftToes: "J_Bip_L_ToeBase",
    rightUpperLeg: "J_Bip_R_UpperLeg",
    rightLowerLeg: "J_Bip_R_LowerLeg",
    rightFoot: "J_Bip_R_Foot",
    rightToes: "J_Bip_R_ToeBase",
  },
  twistBones: [],
  interpolatedBones: [],
  fingerRoles: makeVRMFingerRoles(),
  handLandmarks: {
    left: { index: "J_Bip_L_Index1", middle: "J_Bip_L_Middle1", pinky: "J_Bip_L_Little1", thumb: "J_Bip_L_Thumb1" },
    right: { index: "J_Bip_R_Index1", middle: "J_Bip_R_Middle1", pinky: "J_Bip_R_Little1", thumb: "J_Bip_R_Thumb1" },
  },
  toeTips: { left: null, right: null },
  fingerRegex: /^J_Bip_[LR]_(Thumb|Index|Middle|Ring|Little)\d+$/,
};

/**
 * 4. Standard Mixamo preset (mixamorig:Hips or mixamorigHips or bare Spine1/Spine2/LeftArm).
 */
export function makeMixamoSpec(prefix = "mixamorig:") {
  const p = (n) => `${prefix}${n}`;
  return {
    id: "mixamo",
    label: "Mixamo",
    detectBone: p("LeftArm"),
    roles: {
      hips: p("Hips"),
      spine: p("Spine"),
      chest: p("Spine1"),
      upperChest: p("Spine2"),
      neck: p("Neck"),
      head: p("Head"),
      leftShoulder: p("LeftShoulder"),
      leftUpperArm: p("LeftArm"),
      leftLowerArm: p("LeftForeArm"),
      leftHand: p("LeftHand"),
      rightShoulder: p("RightShoulder"),
      rightUpperArm: p("RightArm"),
      rightLowerArm: p("RightForeArm"),
      rightHand: p("RightHand"),
      leftUpperLeg: p("LeftUpLeg"),
      leftLowerLeg: p("LeftLeg"),
      leftFoot: p("LeftFoot"),
      leftToes: p("LeftToeBase"),
      rightUpperLeg: p("RightUpLeg"),
      rightLowerLeg: p("RightLeg"),
      rightFoot: p("RightFoot"),
      rightToes: p("RightToeBase"),
    },
    twistBones: [],
    interpolatedBones: [],
    fingerRoles: makeMixamoFingerRoles(prefix),
    handLandmarks: {
      left: { index: p("LeftHandIndex1"), middle: p("LeftHandMiddle1"), pinky: p("LeftHandPinky1"), thumb: p("LeftHandThumb1") },
      right: { index: p("RightHandIndex1"), middle: p("RightHandMiddle1"), pinky: p("RightHandPinky1"), thumb: p("RightHandThumb1") },
    },
    toeTips: { left: p("LeftToe_End"), right: p("RightToe_End") },
    fingerRegex: /(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)/,
  };
}

/**
 * 5. Tripo ActorCore preset (inspected directly from a Tripo ActorCore export).
 * Note: `Hip` is the common root of both `Pelvis` (legs) and `Waist` (spine), so `hips` maps to `Hip`.
 * `NeckTwist01 -> NeckTwist02 -> Head` is a 2-bone serial neck chain (unweighted spacers carrying Head).
 */
export const ACTORCORE_TARGET_SPEC = {
  id: "actorcore",
  label: "ActorCore",
  detectBone: "BoneRoot",
  roles: {
    hips: "Hip",
    spine: "Waist",
    chest: "Spine01",
    upperChest: "Spine02",
    neck: "NeckTwist01",
    head: "Head",
    leftShoulder: "L_Clavicle",
    leftUpperArm: "L_Upperarm",
    leftLowerArm: "L_Forearm",
    leftHand: "L_Hand",
    rightShoulder: "R_Clavicle",
    rightUpperArm: "R_Upperarm",
    rightLowerArm: "R_Forearm",
    rightHand: "R_Hand",
    leftUpperLeg: "L_Thigh",
    leftLowerLeg: "L_Calf",
    leftFoot: "L_Foot",
    leftToes: "L_ToeBase",
    rightUpperLeg: "R_Thigh",
    rightLowerLeg: "R_Calf",
    rightFoot: "R_Foot",
    rightToes: "R_ToeBase",
  },
  twistBones: [],
  interpolatedBones: [
    { name: "NeckTwist02", fromRole: "neck", toRole: "head", weight: 0.5, reason: "2-bone serial ActorCore neck chain" },
  ],
  fingerRoles: makeActorCoreFingerRoles(),
  handLandmarks: {
    left: { index: "L_Index1", middle: "L_Mid1", pinky: "L_Pinky1", thumb: "L_Thumb1" },
    right: { index: "R_Index1", middle: "R_Mid1", pinky: "R_Pinky1", thumb: "R_Thumb1" },
  },
  toeTips: { left: null, right: null },
  fingerRegex: /^[LR]_(Thumb|Index|Mid|Ring|Pinky)\d+$/,
};

export const ALL_TARGET_SPECS = [
  UE5_TARGET_SPEC,
  VRM_TARGET_SPEC,
  ACTORCORE_TARGET_SPEC,
  makeMixamoSpec("mixamorig:"),
  makeMixamoSpec("mixamorig"),
  makeMixamoSpec(""),
  UNITY_HUMANOID_TARGET_SPEC,
];

/**
 * Auto-detect the matching target skeleton preset spec by inspecting the rig's actual bone names.
 */
export function detectTargetSpec(targetRig) {
  for (const spec of ALL_TARGET_SPECS) {
    if (targetRig.bonesByName.has(spec.detectBone) || targetRig.byName.has(spec.detectBone)) {
      return spec;
    }
  }
  return UNITY_HUMANOID_TARGET_SPEC;
}

function findUniqueNode(rigInfo, name, { requireBone = false } = {}) {
  if (!name) return { node: null, error: null };
  const matches = [];
  for (const o of rigInfo.allNodes) {
    const n = rigInfo.useSlName ? (o.userData?.slName || o.name) : o.name;
    if (n === name) matches.push(o);
  }
  if (matches.length === 0) return { node: null, error: null };
  if (matches.length === 1) return { node: matches[0], error: null };
  const boneMatches = matches.filter((m) => rigInfo.boneSet.has(m) || m.isBone);
  if (boneMatches.length === 1) return { node: boneMatches[0], error: null };
  if (requireBone || boneMatches.length > 1) {
    return {
      node: null,
      error: `[${rigInfo.label}] Ambiguous duplicate bone "${name}" (${matches.length} matches, ${boneMatches.length} bones). Disambiguate by path or rename before retargeting.`,
    };
  }
  return { node: matches[0], error: null };
}

function depthOf(obj) {
  let d = 0;
  let cur = obj;
  while (cur && cur.parent) {
    d++;
    cur = cur.parent;
  }
  return d;
}

/**
 * Resolve source and target specs into a validated mapping table (auto-detecting target preset if omitted).
 * Produces a topological parent-first `solveOrder` covering core roles, interpolated chain bones, and twist bones.
 */
export function buildBoneMapping(sourceRig, targetRig, {
  sourceSpec = BIPED_SOURCE_SPEC,
  targetSpec = null,
  includeFingers = true,
} = {}) {
  const resolvedTargetSpec = targetSpec || detectTargetSpec(targetRig);
  const errors = [];
  const warnings = [];
  const sourceRoles = {};
  const targetRoles = {};
  const pairs = [];

  if (targetRig.duplicateBoneNames.length > 0) {
    for (const d of targetRig.duplicateBoneNames) {
      errors.push(`[${targetRig.label}] Duplicate skinned bone name "${d.name}" (x${d.count}).`);
    }
  }
  if (targetRig.duplicateNames.length > 0) {
    for (const d of targetRig.duplicateNames) {
      warnings.push(`[${targetRig.label}] Duplicate non-bone wrapper node "${d.name}" (x${d.count}); bones remain unique.`);
    }
  }

  // Resolve source motion nodes
  const sourceMotionNodes = {};
  for (const [key, name] of Object.entries(sourceSpec.motionNodes || {})) {
    const { node, error } = findUniqueNode(sourceRig, name);
    if (error) errors.push(error);
    if (node) sourceMotionNodes[key] = node;
    else warnings.push(`[${sourceRig.label}] Optional source motion node "${name}" (${key}) not found.`);
  }

  // Resolve core semantic roles
  for (const role of CORE_ROLES) {
    const srcName = sourceSpec.roles[role];
    const tgtName = resolvedTargetSpec.roles[role];
    const srcRes = findUniqueNode(sourceRig, srcName, { requireBone: REQUIRED_ROLES.has(role) });
    const tgtRes = findUniqueNode(targetRig, tgtName, { requireBone: REQUIRED_ROLES.has(role) });

    if (srcRes.error) errors.push(srcRes.error);
    if (tgtRes.error) errors.push(tgtRes.error);

    if (srcRes.node) sourceRoles[role] = srcRes.node;
    if (tgtRes.node) targetRoles[role] = tgtRes.node;

    if (REQUIRED_ROLES.has(role)) {
      if (!srcRes.node) errors.push(`[${sourceRig.label}] Missing required source bone for role "${role}" (expected "${srcName}").`);
      if (!tgtRes.node) errors.push(`[${targetRig.label}] Missing required target bone for role "${role}" (expected "${tgtName}", preset=${resolvedTargetSpec.id}).`);
    }
  }

  // Shorter spine fallback
  const effectiveSourceForRole = { ...sourceRoles };
  if (!targetRoles.upperChest && targetRoles.chest && sourceRoles.upperChest) {
    effectiveSourceForRole.chest = sourceRoles.upperChest;
    warnings.push(`[${targetRig.label}] Shorter spine (no upperChest): routing combined Spine1+Spine2 rotation into "${resolvedTargetSpec.roles.chest}".`);
  } else if (!targetRoles.upperChest && !targetRoles.chest && targetRoles.spine && sourceRoles.upperChest) {
    effectiveSourceForRole.spine = sourceRoles.upperChest;
    warnings.push(`[${targetRig.label}] Single-bone spine: routing combined Spine..Spine2 rotation into "${resolvedTargetSpec.roles.spine}".`);
  }

  for (const role of CORE_ROLES) {
    const src = effectiveSourceForRole[role];
    const tgt = targetRoles[role];
    if (src && tgt) {
      pairs.push({
        role,
        source: src,
        target: tgt,
        sourceName: sourceRig.useSlName ? (src.userData?.slName || src.name) : src.name,
        targetName: targetRig.useSlName ? (tgt.userData?.slName || tgt.name) : tgt.name,
      });
    } else if (!REQUIRED_ROLES.has(role)) {
      warnings.push(`Optional role "${role}" skipped (source=${src ? "ok" : "missing"}, target=${tgt ? "ok" : "missing"}).`);
    }
  }

  // Resolve target twist / helper bones (only if present and weighted > 0)
  const twistBones = [];
  for (const tb of resolvedTargetSpec.twistBones || []) {
    const res = findUniqueNode(targetRig, tb.name);
    if (res.node && targetRoles[tb.driverRole]) {
      const verts = targetRig.skinStats.perBoneVertCounts.get(tb.name) || 0;
      if (verts > 0) {
        twistBones.push({ ...tb, node: res.node, verts });
      }
    }
  }

  // Resolve serial intermediate interpolated bones (e.g., UE5 spine_02, spine_04, neck_01)
  const interpolatedBones = [];
  for (const ib of resolvedTargetSpec.interpolatedBones || []) {
    const res = findUniqueNode(targetRig, ib.name);
    if (res.node && targetRoles[ib.fromRole] && targetRoles[ib.toRole]) {
      interpolatedBones.push({ ...ib, node: res.node });
    }
  }

  // Resolve 30 finger phalanx roles when includeFingers is enabled
  const fingerPairs = [];
  if (includeFingers && sourceSpec.fingerRoles && resolvedTargetSpec.fingerRoles) {
    for (const fRole of FINGER_ROLES) {
      const sName = sourceSpec.fingerRoles[fRole];
      const tName = resolvedTargetSpec.fingerRoles[fRole];
      const sNode = findUniqueNode(sourceRig, sName).node;
      const tNode = findUniqueNode(targetRig, tName).node;
      if (sNode && tNode) {
        sourceRoles[fRole] = sNode;
        targetRoles[fRole] = tNode;
        const pair = {
          role: fRole,
          source: sNode,
          target: tNode,
          sourceName: sourceRig.useSlName ? (sNode.userData?.slName || sNode.name) : sNode.name,
          targetName: targetRig.useSlName ? (tNode.userData?.slName || tNode.name) : tNode.name,
          isFinger: true,
        };
        pairs.push(pair);
        fingerPairs.push(pair);
      }
    }
  }

  // Build strict topological parent-first solveOrder combining pairs (core + fingers) + interpolatedBones + twistBones!
  const solveOrder = [
    ...pairs.map((p) => ({ kind: "core", depth: depthOf(p.target), pair: p, node: p.target, name: p.targetName, isFinger: !!p.isFinger })),
    ...interpolatedBones.map((ib) => ({ kind: "interp", depth: depthOf(ib.node), interp: ib, node: ib.node, name: ib.name })),
    ...twistBones.map((tb) => ({ kind: "twist", depth: depthOf(tb.node), twist: tb, node: tb.node, name: tb.name })),
  ].sort((a, b) => a.depth - b.depth);

  // Resolve hand landmarks & toe tips for calibration
  const resolveLandmarks = (rig, spec) => {
    const out = {};
    for (const side of ["left", "right"]) {
      out[side] = {};
      for (const [k, name] of Object.entries(spec?.[side] || {})) {
        out[side][k] = findUniqueNode(rig, name).node;
      }
    }
    return out;
  };
  const sourceHandLandmarks = resolveLandmarks(sourceRig, sourceSpec.handLandmarks);
  const targetHandLandmarks = resolveLandmarks(targetRig, resolvedTargetSpec.handLandmarks);
  const targetToeTips = {
    left: findUniqueNode(targetRig, resolvedTargetSpec.toeTips?.left).node,
    right: findUniqueNode(targetRig, resolvedTargetSpec.toeTips?.right).node,
  };

  // Explicitly catalogue skipped finger bones (any finger bone not mapped in fingerPairs)
  const mappedTargetNodes = new Set(pairs.map((p) => p.target));
  const skippedFingers = [];
  if (resolvedTargetSpec.fingerRegex) {
    for (const b of targetRig.boneSet) {
      if (resolvedTargetSpec.fingerRegex.test(b.name) && !mappedTargetNodes.has(b)) skippedFingers.push(b.name);
    }
  }
  if (skippedFingers.length > 0 && !includeFingers) {
    warnings.push(`Skipped ${skippedFingers.length} target finger joints (includeFingers=false; kept in bind pose).`);
  }

  if (errors.length > 0) {
    throw new Error(`Rig mapping validation failed:\n- ${errors.join("\n- ")}`);
  }

  return {
    presetId: resolvedTargetSpec.id,
    presetLabel: resolvedTargetSpec.label,
    includeFingers,
    pairs,
    fingerPairs,
    byRole: Object.fromEntries(pairs.map((p) => [p.role, p])),
    sourceRoles,
    targetRoles,
    sourceMotionNodes,
    twistBones,
    interpolatedBones,
    solveOrder,
    sourceHandLandmarks,
    targetHandLandmarks,
    targetToeTips,
    skippedFingers,
    warnings,
  };
}
