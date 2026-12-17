// Bake observed image-plane bone directions onto a named local TRS hierarchy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { printLinks } from '../src/links.js';

export const SCALE_UNIFORM_REL_TOL = 1e-4;

export function hasInvalidNodeTransform(node, relTol = SCALE_UNIFORM_REL_TOL) {
  if (node.matrix) return true;
  if (!node.scale) return false;
  const s0 = node.scale[0];
  if (!Number.isFinite(s0) || s0 <= 0) return true;
  return node.scale.some(s => !Number.isFinite(s) || s <= 0 || Math.abs(s / s0 - 1) > relTol);
}

export function bakeMotionClip(input, glb, mapping, output) {
  if (!output) throw Error('Usage: node tools/motion_clip.mjs motion.json rig.glb map.json clip.json');
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const motion = read(input), map = read(mapping);
  const bytes = fs.readFileSync(glb);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2) throw Error('Expected GLB 2');
  const { nodes } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  if (!motion.frames.length || !(motion.fps > 0) || !Object.keys(map).length) throw Error('Empty take or map');
  if (![motion.width,motion.height,motion.fps].every(x => Number.isFinite(x) && x > 0))
    throw Error('Invalid video dimensions or rate');
  motion.frames.forEach((row,i) => {
    if (row.frame !== i) throw Error('Expected contiguous zero-based frames at ' + i);
    for (const [name,point] of Object.entries(row.points)) {
      if (!Array.isArray(point) || point.length !== 2 ||
          !point.every(x => Number.isFinite(x) && x >= 0 && x < 1))
        throw Error('Invalid landmark ' + name + ' at ' + i);
    }
  });
  const parent = new Map();
  nodes.forEach((node, i) => node.children?.forEach(j => {
    if (!Number.isInteger(j) || !nodes[j] || parent.has(j)) throw Error('Invalid parent for node ' + j);
    parent.set(j,i);
  }));
  const find = name => {
    const match = nodes.map((node, i) => node.name === name ? i : -1).filter(i => i >= 0);
    if (match.length !== 1) throw Error('Expected one node named ' + name);
    return match[0];
  };
  const specs = new Map();
  for (const [name, { child, from, to }] of Object.entries(map)) {
    const i = find(name), j = find(child);
    if (parent.get(j) !== i || !from || !to) throw Error('Map a direct child and two landmarks for ' + name);
    const axis = new Vector3(...(nodes[j].translation ?? [0,0,0]));
    if (!axis.length()) throw Error('Zero-length bone ' + name);
    specs.set(i, { name, from, to, axis:axis.normalize(), values:[], hits:0, estimated:0 });
  }
  const times = motion.frames.map((row, i) => i/motion.fps);
  for (const row of motion.frames) {
    const cache = new Map(), active = new Set();
    function solve(i) {
      if (cache.has(i)) return cache.get(i);
      if (active.has(i)) throw Error('Cycle in rig');
      active.add(i);
      const node = nodes[i], spec = specs.get(i);
      if (hasInvalidNodeTransform(node))
        throw Error('Bake matrix, negative or nonuniform scale into TRS first: ' + node.name);
      const base = parent.has(i) ? solve(parent.get(i)).clone() : new Quaternion();
      const local = new Quaternion(...(node.rotation ?? [0,0,0,1]));
      if (spec) {
        if (row.cut) spec.last = null;
        // Carry the previous local roll through the shot. Re-aiming from rest on
        // every sample can flip the twist as a bone passes opposite its rest axis.
        if (spec.last) local.copy(spec.last);
        const a = row.points[spec.from], b = row.points[spec.to];
        if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
          const d = new Vector3((b[0]-a[0])*motion.width,(a[1]-b[1])*motion.height,0)
            .normalize().applyQuaternion(base.clone().invert());
          const axis = spec.axis.clone().applyQuaternion(local);
          local.premultiply(new Quaternion().setFromUnitVectors(axis,d)).normalize();
          spec.hits++;
          if (row.estimated?.some(k => k === spec.from || k === spec.to)) spec.estimated++;
        }
        if (spec.last && local.dot(spec.last) < 0) local.fromArray(local.toArray().map(x => -x));
        spec.last = local;
        spec.values.push(...local.toArray());
      }
      cache.set(i, base.multiply(local));
      return cache.get(i);
    }
    for (const i of specs.keys()) solve(i);
  }
  const tracks = Array.from(specs.values(), s => {
    if (!s.hits) throw Error('No observed pairs for ' + s.name);
    console.error(s.name, s.hits, '/', times.length, 'usable, including', s.estimated, 'estimated');
    return new QuaternionKeyframeTrack(s.name + '.quaternion', times, s.values);
  });
  const clip = new AnimationClip('Video motion', times.length/motion.fps, tracks);
  if (!clip.validate()) throw Error('Invalid animation');
  fs.writeFileSync(output, JSON.stringify(AnimationClip.toJSON(clip)), { flag:'wx' });
  return clip;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  printLinks();
  const [input, glb, mapping, output] = process.argv.slice(2);
  bakeMotionClip(input, glb, mapping, output);
}
