// Node.js GLB loader with EXT_meshopt_compression and KHR_mesh_quantization support
// (no DOM / ImageBitmap required). Used by retarget_verify, retarget_benchmark, and dragon_benchmark.
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

await MeshoptDecoder.ready;

const COMPONENT_TYPED_ARRAY = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};

const TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

// Extensions natively decoded by this loader, plus material/texture-only extensions that have
// no effect on geometry, skinning, or animation data when building headless Three.js rigs.
export const SUPPORTED_REQUIRED_EXTENSIONS = new Set([
  "EXT_meshopt_compression",
  "KHR_mesh_quantization",
  "EXT_texture_webp",
  "KHR_texture_basisu",
  "KHR_texture_transform",
  "KHR_materials_unlit",
  "KHR_materials_pbrSpecularGlossiness",
  "KHR_materials_ior",
  "KHR_materials_specular",
  "KHR_materials_clearcoat",
  "KHR_materials_sheen",
  "KHR_materials_transmission",
  "KHR_materials_emissive_strength",
  "KHR_materials_volume",
]);

function readComponentFromDataView(dv, componentType, offset) {
  switch (componentType) {
    case 5120: return dv.getInt8(offset);
    case 5121: return dv.getUint8(offset);
    case 5122: return dv.getInt16(offset, true);
    case 5123: return dv.getUint16(offset, true);
    case 5125: return dv.getUint32(offset, true);
    case 5126: return dv.getFloat32(offset, true);
    default: throw new Error(`Unsupported glTF accessor componentType: ${componentType}`);
  }
}

function normalizeIntegerArray(raw, componentType) {
  const out = new Float32Array(raw.length);
  switch (componentType) {
    case 5120: // BYTE: max(c / 127.0, -1.0)
      for (let i = 0; i < raw.length; i++) out[i] = Math.max(raw[i] / 127, -1);
      return out;
    case 5121: // UNSIGNED_BYTE: c / 255.0
      for (let i = 0; i < raw.length; i++) out[i] = raw[i] / 255;
      return out;
    case 5122: // SHORT: max(c / 32767.0, -1.0)
      for (let i = 0; i < raw.length; i++) out[i] = Math.max(raw[i] / 32767, -1);
      return out;
    case 5123: // UNSIGNED_SHORT: c / 65535.0
      for (let i = 0; i < raw.length; i++) out[i] = raw[i] / 65535;
      return out;
    default:
      for (let i = 0; i < raw.length; i++) out[i] = raw[i];
      return out;
  }
}

export function decodeMeshoptBufferViews(json, bin, label = "GLB") {
  const decodedViews = new Map();
  const bufferViews = json.bufferViews || [];
  for (let i = 0; i < bufferViews.length; i++) {
    const bv = bufferViews[i];
    const ext = bv.extensions?.EXT_meshopt_compression;
    if (!ext) continue;
    if (ext.buffer !== undefined && ext.buffer !== 0) {
      throw new Error(`${label}: EXT_meshopt_compression references external buffer ${ext.buffer} (only GLB buffer 0 is supported)`);
    }
    if (!bin) {
      throw new Error(`${label}: missing BIN chunk for EXT_meshopt_compression bufferView ${i}`);
    }
    const byteOffset = ext.byteOffset || 0;
    const byteLength = ext.byteLength;
    if (byteOffset < 0 || byteLength < 0 || byteOffset + byteLength > bin.byteLength) {
      throw new Error(`${label}: EXT_meshopt_compression bufferView ${i} out of BIN bounds`);
    }
    const src = new Uint8Array(bin.buffer, bin.byteOffset + byteOffset, byteLength);
    const dst = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(
      dst,
      ext.count,
      ext.byteStride,
      src,
      ext.mode,
      ext.filter || "NONE",
    );
    decodedViews.set(i, dst);
  }
  return decodedViews;
}

export function parseGLB(filePath) {
  const buf = fs.readFileSync(filePath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.byteLength < 12 || dv.getUint32(0, true) !== 0x46546c67) {
    throw new Error(`Not a GLB: ${filePath}`);
  }
  const version = dv.getUint32(4, true);
  if (version !== 2) {
    throw new Error(`Unsupported GLB version ${version}: ${filePath}`);
  }
  const totalLen = dv.getUint32(8, true);
  let offset = 12, json = null, bin = null;
  while (offset + 8 <= totalLen && offset + 8 <= buf.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString("utf8"));
    else if (type === 0x004e4942) bin = Buffer.from(data);
    offset += 8 + len;
  }
  if (!json) throw new Error(`Missing JSON chunk in GLB: ${filePath}`);

  const unsupported = (json.extensionsRequired || []).filter(
    (ext) => !SUPPORTED_REQUIRED_EXTENSIONS.has(ext),
  );
  if (unsupported.length > 0) {
    throw new Error(`Unsupported glTF extensionsRequired in ${filePath}: ${unsupported.join(", ")}`);
  }

  const decodedViews = decodeMeshoptBufferViews(json, bin, filePath);
  return { json, bin, decodedViews };
}

export function readAccessor(json, bin, idx, decodedViews = null) {
  const acc = json.accessors[idx];
  if (!acc) throw new Error(`Invalid accessor index: ${idx}`);
  const comps = TYPE_COMPONENTS[acc.type];
  const Typed = COMPONENT_TYPED_ARRAY[acc.componentType];
  if (!comps || !Typed) {
    throw new Error(`Unsupported accessor format: type=${acc.type} componentType=${acc.componentType}`);
  }

  const raw = new Typed(acc.count * comps);
  if (acc.bufferView !== undefined) {
    const bv = json.bufferViews[acc.bufferView];
    if (!bv) throw new Error(`Invalid bufferView index ${acc.bufferView} for accessor ${idx}`);

    let viewBuf;
    let byteOffset;
    let stride;
    const meshoptExt = bv.extensions?.EXT_meshopt_compression;
    if (meshoptExt) {
      if (decodedViews?.has(acc.bufferView)) {
        viewBuf = decodedViews.get(acc.bufferView);
      } else {
        const src = new Uint8Array(bin.buffer, bin.byteOffset + (meshoptExt.byteOffset || 0), meshoptExt.byteLength);
        viewBuf = new Uint8Array(meshoptExt.count * meshoptExt.byteStride);
        MeshoptDecoder.decodeGltfBuffer(
          viewBuf,
          meshoptExt.count,
          meshoptExt.byteStride,
          src,
          meshoptExt.mode,
          meshoptExt.filter || "NONE",
        );
      }
      byteOffset = acc.byteOffset || 0;
      stride = bv.byteStride || (meshoptExt.mode === "ATTRIBUTES" ? meshoptExt.byteStride : 0);
    } else {
      viewBuf = bin;
      byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      stride = bv.byteStride || 0;
    }

    const bpe = Typed.BYTES_PER_ELEMENT;
    const tightlyPacked = !stride || stride === comps * bpe;
    const aligned = (viewBuf.byteOffset + byteOffset) % bpe === 0;
    if (tightlyPacked && aligned) {
      raw.set(new Typed(viewBuf.buffer, viewBuf.byteOffset + byteOffset, acc.count * comps));
    } else {
      const step = stride || comps * bpe;
      const dv = new DataView(viewBuf.buffer, viewBuf.byteOffset, viewBuf.byteLength);
      for (let i = 0; i < acc.count; i++) {
        for (let c = 0; c < comps; c++) {
          const off = byteOffset + i * step + c * bpe;
          raw[i * comps + c] = readComponentFromDataView(dv, acc.componentType, off);
        }
      }
    }
  }

  // Apply glTF 2.0 normalization for integer attributes (KHR_mesh_quantization / normalized WEIGHTS_0, NORMAL, etc.)
  const data = acc.normalized && acc.componentType !== 5126
    ? normalizeIntegerArray(raw, acc.componentType)
    : raw;

  return { acc, comps, data };
}

function buildPrimitiveGeometry(json, bin, decodedViews, prim) {
  const geom = new THREE.BufferGeometry();
  const pos = readAccessor(json, bin, prim.attributes.POSITION, decodedViews);
  geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos.data), 3));
  if (prim.attributes.NORMAL !== undefined) {
    const nrm = readAccessor(json, bin, prim.attributes.NORMAL, decodedViews);
    geom.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nrm.data), 3));
  }
  if (prim.attributes.JOINTS_0 !== undefined) {
    const j = readAccessor(json, bin, prim.attributes.JOINTS_0, decodedViews);
    geom.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(j.data), 4));
  }
  if (prim.attributes.WEIGHTS_0 !== undefined) {
    const w = readAccessor(json, bin, prim.attributes.WEIGHTS_0, decodedViews);
    geom.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array(w.data), 4));
  }
  if (prim.indices !== undefined) {
    const ind = readAccessor(json, bin, prim.indices, decodedViews);
    geom.setIndex(new THREE.BufferAttribute(ind.data, 1));
  }
  return geom;
}

/**
 * Reconstruct a Three.js scene with SkinnedMeshes, Skeletons, and BufferGeometries from a GLB in Node
 * (no DOM/ImageBitmap required). Supports EXT_meshopt_compression and KHR_mesh_quantization.
 */
export function buildNodeRigFromGLB(glbPath, metaPath = null) {
  const { json, bin, decodedViews } = parseGLB(glbPath);
  const meta = metaPath ? JSON.parse(fs.readFileSync(metaPath, "utf8")) : null;

  const skinJointIndices = new Set((json.skins || []).flatMap((s) => s.joints));
  const extraPrimitiveMeshes = new Map();

  const nodes = json.nodes.map((n, i) => {
    let obj;
    if (n.mesh !== undefined && n.skin !== undefined) {
      const meshDef = json.meshes[n.mesh];
      const prim0 = meshDef.primitives[0];
      obj = new THREE.SkinnedMesh(
        buildPrimitiveGeometry(json, bin, decodedViews, prim0),
        new THREE.MeshBasicMaterial(),
      );
      if (meshDef.primitives.length > 1) {
        const extras = [];
        for (let pi = 1; pi < meshDef.primitives.length; pi++) {
          const childMesh = new THREE.SkinnedMesh(
            buildPrimitiveGeometry(json, bin, decodedViews, meshDef.primitives[pi]),
            new THREE.MeshBasicMaterial(),
          );
          childMesh.name = `${THREE.PropertyBinding.sanitizeNodeName(n.name ?? `node_${i}`)}_prim${pi}`;
          obj.add(childMesh);
          extras.push(childMesh);
        }
        extraPrimitiveMeshes.set(i, extras);
      }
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
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => { nodes[i].add(nodes[c]); hasParent.add(c); }));

  const root = new THREE.Group();
  root.name = path.basename(glbPath);
  const sceneDef = json.scenes?.[json.scene ?? 0];
  const rootIndices = sceneDef?.nodes ?? nodes.map((_, i) => i).filter((i) => !hasParent.has(i));
  rootIndices.forEach((r) => root.add(nodes[r]));
  root.updateMatrixWorld(true);

  const nodeNameToIndex = new Map();
  nodes.forEach((obj, i) => nodeNameToIndex.set(obj.name, i));

  // Bind skins
  let primarySkinned = null;
  json.nodes.forEach((n, i) => {
    if (n.mesh !== undefined && n.skin !== undefined) {
      const skDef = json.skins[n.skin];
      const bones = skDef.joints.map((ji) => nodes[ji]);
      const ibms = [];
      if (skDef.inverseBindMatrices !== undefined) {
        const raw = readAccessor(json, bin, skDef.inverseBindMatrices, decodedViews).data;
        for (let b = 0; b < bones.length; b++) ibms.push(new THREE.Matrix4().fromArray(raw, b * 16));
      }
      const skeleton = new THREE.Skeleton(bones, ibms);
      nodes[i].bind(skeleton, nodes[i].matrixWorld);
      for (const extra of extraPrimitiveMeshes.get(i) || []) {
        extra.bind(skeleton, extra.matrixWorld);
      }
      if (!primarySkinned || nodes[i].geometry.attributes.position.count > primarySkinned.geometry.attributes.position.count) {
        primarySkinned = nodes[i];
      }
    }
  });

  const byPath = new Map();
  if (meta) {
    meta.nodes.forEach((n, i) => { if (nodes[i]) byPath.set(n.path, nodes[i]); });
  }
  return { root, nodes, byPath, nodeNameToIndex, primarySkinned, json, bin, decodedViews };
}
