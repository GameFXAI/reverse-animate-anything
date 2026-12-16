import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { plantChain } from '../src/retarget/plant_chain.js';

for(const hasHock of [false,true]) test('world anchor with hock = '+hasHock,()=>{
  const [pelvis,hip,knee,hock,foot]=Array.from({length:5},()=>new Group());
  pelvis.add(hip);hip.add(knee);
  if(hasHock){
    knee.add(hock);hock.add(foot);
    hock.position.set(0,-.28,-.04);hock.rotation.x=.22;
  }else knee.add(foot);
  knee.position.y=-.63;
  foot.position.y=hasHock?-.35:-.63;
  const target=new Vector3(.14,0,.12),pole=new Vector3(0,0,1);
  pelvis.scale.set(1.17,1,.95);
  for(let i=0;i<96;i++){
    pelvis.position.set(Math.sin(i/30)*.12,1-.08*i/96,0);
    pelvis.rotation.y=i/80;
    const result=plantChain({hip,knee,foot,target,pole});
    assert.ok(!result.clamped && result.error<1e-6);
    assert.equal(knee.position.y,-.63);
  }
  target.y=-3;
  const miss=plantChain({hip,knee,foot,target,pole});
  assert.ok(miss.clamped && miss.error>1);
});
