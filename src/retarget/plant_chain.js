import { Quaternion, Vector3 } from 'three';

/**
 * Pin a two-link leg to a world anchor. A hock between knee and foot keeps
 * its pose, so the second link is the whole knee-to-foot vector. The knee
 * pole is a direction in the pelvis frame. The parent may be scaled.
 * The caller supplies the current pose and any desired ankle orientation.
 */
export function plantChain({ hip, knee, foot, target, pole, orientation, margin = 0.002 }) {
  const parent = hip.parent;
  const hock = foot.parent !== knee ? foot.parent : null;
  if (!parent || knee.parent !== hip || (hock && hock.parent !== knee)) {
    throw Error('Expected hip -> knee -> optional hock -> foot');
  }
  if (![hip, knee].every(o => o.scale.distanceToSquared(new Vector3(1,1,1)) < 1e-12)) {
    throw Error('Apply joint scales before planting');
  }
  if (!(margin >= 0 && margin < 1)) throw Error('Invalid reach margin');
  const goal = parent.worldToLocal(target.clone()).sub(hip.position);
  const restUpper = knee.position.clone();
  const restLower = foot.position.clone();
  if (hock) restLower.multiply(hock.scale).applyQuaternion(hock.quaternion).add(hock.position);
  const upper = restUpper.length(), lower = restLower.length(), distance = goal.length();
  const min = Math.abs(upper-lower) + 1e-6, max = (upper+lower)*(1-margin);
  if (!(distance > 1e-8 && min < max)) throw Error('Degenerate leg or target');
  const d = Math.max(min, Math.min(max, distance));
  const axis = goal.normalize();
  const bend = pole.clone().projectOnPlane(axis);
  if (!(bend.lengthSq() > 1e-12)) throw Error('Choose a pole away from the reach axis');
  const along = (upper*upper-lower*lower+d*d)/(2*d);
  const pivot = axis.clone().multiplyScalar(along)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, upper*upper-along*along)));
  hip.quaternion.setFromUnitVectors(restUpper.normalize(), pivot.clone().normalize());
  const shin = axis.multiplyScalar(d).sub(pivot).normalize().applyQuaternion(hip.quaternion.clone().invert());
  knee.quaternion.setFromUnitVectors(restLower.normalize(), shin);
  if (orientation) {
    const parentQ = foot.parent.getWorldQuaternion(new Quaternion());
    foot.quaternion.copy(parentQ.invert()).multiply(orientation);
  }
  foot.updateWorldMatrix(true, true);
  return { clamped: distance !== d, error: foot.getWorldPosition(new Vector3()).distanceTo(target) };
}
