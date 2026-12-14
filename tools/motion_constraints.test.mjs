import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import * as T from 'three';
import {makeHinge} from '../src/retarget/pose_constraints.js';
import {refineRotations,resolveFloor} from '../src/retarget/refine_motion.js';

test('hinge keeps the preferred bend side, segment lengths and reach limits',()=>{
 const root=new T.Group(),a=new T.Bone(),b=new T.Bone(),c=new T.Bone();
 root.add(a);a.add(b);b.add(c);b.position.y=c.position.y=-1;
 const front=new T.Vector3(0,0,1),v=()=>new T.Vector3();
 const limb=makeHinge(a,b,c,front,{min:10,max:130});
 for(const y of [-1,-.01,-20,-1]){
  const r=limb.solve(new T.Vector3(0,y,0),front);
  assert(b.getWorldPosition(v()).z>0);
  assert(Math.abs(c.getWorldPosition(v()).distanceTo(b.getWorldPosition(v()))-1)<1e-7);
  const angle=T.MathUtils.radToDeg(r.a.angleTo(r.b));
  assert(angle>=9.999 && angle<=130.001);
 }
 assert.throws(()=>limb.solve(v(),front));
});
test('rotation outlier is reduced with endpoints intact',()=>{
 const axis=new T.Vector3(1,0,0);
 const t=new T.QuaternionKeyframeTrack('knee.quaternion',[0,1/60,2/60],[0,2,0].flatMap(a=>new T.Quaternion().setFromAxisAngle(axis,a).toArray()));
 const original=t.values.slice();
 refineRotations([t],{contactMask:()=>true});
 assert(t.values.every((x,i)=>Math.abs(x-original[i])<1e-6));
 const r=refineRotations([t]);
 assert(r.at(-1).changed===0);
 assert(Math.abs(t.values[4])<.05);
 assert.equal(t.values[3],1);assert.equal(t.values[11],1);
 t.times[1]=.003;assert.throws(()=>refineRotations([t]));
});
test('floor iteration remeasures and never spills across cuts',async()=>{
 const track=()=>new T.VectorKeyframeTrack('root.position',[0,1/60],[0,0,0,0,0,0]);
 const a=track(),b=track();
 const log=await resolveFloor([a,b],async()=>[[0],[a.values[4]-.03],[0],[0]]);
 assert.equal(log.length,2);assert.equal(b.values[1],0);
 await assert.rejects(resolveFloor([b],async()=>[[-1],[-1]],{passes:2}));
});


import { exportReferenceViews } from '../src/retarget/reference_views.js';
test('reference view failure restores visibility and renderer settings', async () => {
  const scene = new T.Scene(), stage = new T.Group(), target = new T.Group();
  scene.add(stage, target);
  const background = scene.background = new T.Color(0);
  const renderer = {
    getSize: size => size.set(800, 600), getPixelRatio: () => 2,
    setSize(w,h){ this.size = [w,h]; }, setPixelRatio(r){ this.ratio = r; }
  };
  await assert.rejects(exportReferenceViews({
    host: {renderer, scene}, stage, target, source: {meshes: []}
  }), /no visible vertices/);
  assert.equal(target.visible, true);
  assert.equal(scene.background, background);
  assert.deepEqual(renderer.size, [800,600]);
  assert.equal(renderer.ratio, 2);
});
