import * as THREE from 'three';

// A neutral scale reference for a fresh checkout. The left arm uses the
// names in the starter mapping, so two tracked segments can play immediately.
export function standin(){
  const root=new THREE.Group();
  const surface=new THREE.MeshStandardMaterial({color:0xb5cce2,roughness:.7});
  const hinge=new THREE.MeshStandardMaterial({color:0x193750,roughness:.65});
  function add(parent,name,x,y,z,geometry,mat=surface){
    const obj=new THREE.Mesh(geometry,mat);
    obj.name=name;
    obj.position.set(x,y,z);
    obj.castShadow=true;
    parent.add(obj);
    return obj;
  }
  function joint(parent,name,x,y,z,r=.058){
    return add(parent,name,x,y,z,new THREE.SphereGeometry(r,20,14),hinge);
  }
  function bar(parent,x,y,z,r){
    const d=new THREE.Vector3(x,y,z);
    const link=add(parent,'',x/2,y/2,z/2,new THREE.CylinderGeometry(r*.83,r,d.length(),20));
    link.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
  }
  add(root,'Body',0,1.19,0,new THREE.CapsuleGeometry(.18,.32,8,24)).scale.set(1,1,.67);
  add(root,'Head',0,1.67,0,new THREE.SphereGeometry(.13,24,18)).scale.y=1.18;
  for(const s of [-1,1]){
    const side=s>0?'L_':'R_';
    const leg=add(root,side+'Leg',s*.126,.535,0,new THREE.CylinderGeometry(.085,.061,.98,20));
    leg.rotation.z=s*.075;
    add(root,side+'Foot',s*.165,.048,.048,new THREE.BoxGeometry(.145,.095,.25),hinge);
    const shoulder=joint(root,side+'UpperArm',s*.2,1.422,0,.073);
    bar(shoulder,s*.30,0,0,.057);
    const elbow=joint(shoulder,side+'Forearm',s*.30,0,0);
    bar(elbow,s*.27,0,0,.05);
    const wrist=joint(elbow,side+'Hand',s*.27,0,0,.047);
    add(wrist,side+'Finger2',s*.075,0,0,new THREE.BoxGeometry(.136,.082,.043));
    shoulder.rotation.z=-s*1.35;
  }
  return root;
}
