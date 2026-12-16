import * as T from 'three';
import { plantChain } from '../../src/retarget/plant_chain.js';

export const fps = 24, frames = 84;
const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const clamp = t => Math.max(0, Math.min(1,t));
const ease = t => clamp(t)**2 * (3 - 2*clamp(t));
const bark = 0x392e35, horn = 0xdbc397, moss = 0x57733b;
function joint(parent,name,x,y,z) {
  const part = new T.Group();
  part.name = name;
  part.position.set(x,y,z);
  parent.add(part);
  return part;
}
function form(parent,color,p,size,geometry=new T.IcosahedronGeometry(1,1)) {
  const shape = new T.Mesh(geometry,new T.MeshStandardMaterial({color,flatShading:true}));
  shape.position.set(...p);
  shape.scale.set(...size);
  shape.castShadow = true;
  parent.add(shape);
  return shape;
}

export function createShot() {
  const player = new T.Group(), bull = new T.Group();
  player.name = 'Traveler'; bull.name = 'Bull';
  const pelvis = joint(player,'Pelvis',0,.54,0);
  const chest = joint(pelvis,'Chest',0,.08,0);
  form(chest,0x754327,[0,.09,0],[.18,.24,.13]);
  form(chest,0xe29d6e,[0,.39,0],[.175,.19,.16]);
  form(chest,0xa94622,[0,.48,-.035],[.201,.164,.186]);
  form(chest,moss,[0,.24,0],[.26,.084,.193]);
  for(let i=0;i<9;i++){
    const a=2*Math.PI*i/9;
    form(chest,i%2?0xa94622:0x9a3618,[.147*Math.cos(a),.455+.018*Math.sin(i*17),.137*Math.sin(a)-.038],[.079,.136,.075]).rotation.z=.28*Math.cos(a);
  }
  const cape = [];
  for (let i=0;i<5;i++) {
    const row = joint(cape[i-1] || chest,'Cape'+i,0,i?-.109:.24,i?0:-.12);
    const cloth = new T.BoxGeometry(2,2,2,8,1,1);
    const pos = cloth.attributes.position;
    for (let j=0;j<pos.count;j++) {
      const t = i + (pos.getY(j)<0?1:0);
      const x = pos.getX(j);
      pos.setX(j,x*(.19+.022*t));
      pos.setZ(j,.012*pos.getZ(j)+.016*Math.cos(x*8));
    }
    cloth.computeVertexNormals();
    form(row,moss,[0,-.055,0],[1,.062,1],cloth);
    cape.push(row);
  }
  const legs = [], arms = [];
  for (const s of [-1,1]) {
    const hip = joint(pelvis,'Hip'+s,s*.08,0,0);
    const knee = joint(hip,'Knee'+s,0,-.267,0);
    const foot = joint(knee,'Foot'+s,0,-.265,0);
    form(hip,bark,[0,-.13,0],[.076,.164,.072]);
    form(knee,0x573722,[0,-.133,0],[.063,.15,.067]);
    form(foot,bark,[0,0,.043],[.069,.055,.12]);
    const arm = joint(chest,'Arm'+s,.18*s,.17,0);
    form(arm,0x8c5332,[0,-.15,0],[.068,.2,.068]);
    arms.push(arm);
    legs.push({hip,knee,foot, target:vec(s*.16,.055,-s*.079),
      pole:vec(s*.13,0,1), orientation:new T.Quaternion()});
  }
  player.rotation.y = Math.PI;
  const body = joint(bull,'Withers',0,1.56,0);
  const head = joint(body,'Skull',0,.02,1.07);
  form(body,bark,[0,0,0],[1.08,1.04,1.58]);
  form(body,0x59423c,[0,.32,.5],[1.13,.97,1.08]);
  form(head,bark,[0,0,.51],[.82,.77,.91]);
  form(head,0x60433b,[0,-.39,1.06],[.55,.37,.45]);
  const hooves = [];
  for (const s of [-1,1]) {
    form(head,0xff9d42,[s*.421,.062,1.22],[.095,.055,.08]);
    form(head,horn,[s*1.03,.39,.45],[.29,.91,.29],new T.ConeGeometry(1,2,9)).rotation.z=-s*1.12;
    form(head,horn,[s*1.58,.85,.45],[.195,.60,.195],new T.ConeGeometry(1,2,9)).rotation.z=-s*.38;
    for (const z of [-1,1]) {
      const leg = joint(body,'Stride'+s+'_'+z,.63*s,0,z*.8);
      form(leg,bark,[0,-.69,0],[.325,.864,.31]);
      form(leg,0x261f21,[0,-1.41,.03],[.22,.164,.26]);
      hooves.push(leg);
    }
  }
  const camera = new T.PerspectiveCamera(42,16/9,.012,195);
  function pose(f, side=0, press=Infinity) {
    const leap = ease((f-30)/30), rise = Math.sin(leap*Math.PI);
    const success = side !== 0 && press >= 28 && press <= 51;
    const move = side && press>=28 ? ease((f-press)/15) : 0;
    const spring = Math.sin(move*Math.PI);
    const hit = ease((f-60)/10);
    const x = side*1.72*move;
    player.position.set(x,.22*spring,success?0:hit*.45);
    player.rotation.set(0,Math.PI+side*.49*spring,side*.54*spring);
    pelvis.position.y = .547-.067*ease((f-5)/25)-.07*hit;
    chest.rotation.x = .18+.14*rise+.34*spring+(success?0:hit*.65);
    const errors = [];
    for (const leg of legs) {
      // Solve in the moving root only after takeoff. While braced, the
      // targets stay fixed even as the pelvis lowers and camera advances.
      const target = player.localToWorld(leg.target.clone());
      const orientation = player.quaternion.clone();
      errors.push(plantChain({...leg,target,orientation}).error);
    }
    arms.forEach((a,i)=>{a.rotation.z=(i?1:-1)*(.21+.95*spring);a.rotation.x=.33*rise});
    cape.forEach((row,i)=>{
      row.rotation.x=(i===0?.68+.77*rise+.24*spring:.024)+.087*Math.sin(f*.23-i*.89);
      row.rotation.z=.057*Math.cos(f*.19-i*.72);
    });
    bull.position.set(0,1.25*rise,-11.4+8.22*leap**1.45);
    head.rotation.x=.14+.26*leap+.2*hit;
    body.rotation.x=-.19*rise;
    hooves.forEach((leg,i)=>{leg.rotation.x=rise*(i%2?.78:-.6)});
    camera.position.set(x*.43+.42,1.22+rise*.08,3.01+.86*move);
    camera.lookAt(x*.39,.79+.68*rise+.28*move,-.68);
    camera.rotateZ(-side*.087*spring);
    camera.updateMatrixWorld();
    return {success, drift:Math.max(...errors)};
  }
  return {player,bull,camera,pose};
}
