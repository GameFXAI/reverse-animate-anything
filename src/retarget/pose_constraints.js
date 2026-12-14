import * as T from 'three';
const V=(...a)=>new T.Vector3(...a),Q=()=>new T.Quaternion(),pos=b=>b.getWorldPosition(V()),rot=b=>b.getWorldQuaternion(Q());
const deg=Math.PI/180;

function frame(d,hint){
 const x=d.clone().normalize(),z=V().crossVectors(x,hint);
 if(z.lengthSq()<1e-10)throw Error('Ambiguous joint plane');
 z.normalize();
 return Q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,V().crossVectors(z,x),z));
}
function setWorld(b,q){
 b.quaternion.copy(rot(b.parent).invert().multiply(q)).normalize();
 b.updateWorldMatrix(false,false);
}
// Construct in the canonical frame after scale and orientation calibration.
// Store each rest-space hinge frame once. Never infer the hinge from last frame's IK.
export function makeHinge(upper,lower,end,pole,{min=6,max=138}={}){
 const ray=(a,b)=>pos(b).sub(pos(a)),u=ray(upper,lower),v=ray(lower,end);
 const l1=u.length(),l2=v.length();
 if(!(min>=0 && min<max && max<180 && l1>1e-6 && l2>1e-6))throw RangeError('Invalid hinge or bone length');
 const bindU=frame(u,pole).invert().multiply(rot(upper));
 const bindV=frame(v,pole).invert().multiply(rot(lower));
 const bindEnd=rot(end);
 const dist=angle=>Math.sqrt(l1*l1+l2*l2+2*l1*l2*Math.cos(angle*deg));
 function solve(goal,bend){
  const dir=goal.clone().sub(pos(upper)),length=dir.length();
  if(!(length>1e-7))throw Error("Ambiguous limb target");
  const d=T.MathUtils.clamp(length,dist(max),dist(min));
  dir.normalize();
  const normal=V().crossVectors(dir,bend).normalize();
  const tangent=V().crossVectors(normal,dir);
  const x=(d*d+l1*l1-l2*l2)/(2*d),y=Math.sqrt(Math.max(0,l1*l1-x*x));
  const a=dir.clone().multiplyScalar(x).addScaledVector(tangent,y).normalize();
  const b=dir.clone().multiplyScalar(d-x).addScaledVector(tangent,-y).normalize();
  setWorld(upper,frame(a,V().crossVectors(normal,a)).multiply(bindU));
  setWorld(lower,frame(b,V().crossVectors(normal,b)).multiply(bindV));
  return {a,b,normal,miss:Math.abs(length-d),endRotation:bindEnd.clone()};
 }
 return {solve,l1,l2};
}
export {frame,setWorld};
