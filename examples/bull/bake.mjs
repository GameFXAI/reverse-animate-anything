// Bake exactly the same moving parts and camera used by the browser.
import * as T from 'three';
import fs from 'node:fs/promises';
import { printLinks } from '../../src/links.js';
import { join } from 'node:path';
import { createShot, frames, fps } from './shot.js';
import { exportAnimatedGLB } from '../../src/retarget/export_glb.js';

printLinks();
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const [out='assets/take01', side='left'] = process.argv.slice(2);
if (!['left','right','miss'].includes(side)) throw Error('Use left, right or miss');
const {player,bull,camera,pose}=createShot();
const axes=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2);
const shot={fps, cuts:[0], lens:36/(2*camera.aspect*Math.tan(camera.fov*Math.PI/360)),
  markers:{28:'Cue',42:side==='miss'?'Wait':'Dodge',60:'Impact'},animation:[]};
const roots=[player,bull];
const samples=new Map();
for(const root of roots)root.traverse(o=>{
  if(o.isGroup)samples.set(o,{position:[],quaternion:[]});
});
const times=[];
for(let f=0;f<frames;f++){
  const result=pose(f,side==='miss'?0:side==='left'?-1:1,42);
  if(result.drift>1e-5)throw Error('Foot target missed at '+f);
  times.push(f/fps);
  for(const [o,row] of samples){
    row.position.push(...o.position.toArray());
    row.quaternion.push(...o.quaternion.toArray());
  }
  const q=axes.clone().multiply(camera.quaternion);
  shot.animation.push({camera:camera.position.clone().applyQuaternion(axes).toArray(),
    rotation:[q.w,q.x,q.y,q.z]});
}
const files={'shot.json':JSON.stringify(shot)};
pose(0);
for(const root of roots){
  const tracks=[];
  root.traverse(o=>{
    const row=samples.get(o);
    if(!row)return;
    tracks.push(new T.VectorKeyframeTrack(o.uuid+'.position',times,row.position),
      new T.QuaternionKeyframeTrack(o.uuid+'.quaternion',times,row.quaternion));
  });
  const scene=new T.Scene();
  scene.add(root);
  const clip=new T.AnimationClip('Dodge',-1,tracks);
  const glb=await exportAnimatedGLB(scene,[clip]);
  files[root===player?'player.glb':'bull.glb']=new Uint8Array(glb);
}
await fs.mkdir(join(out,'..'),{recursive:true});
await fs.mkdir(out);
for(const [name,bytes] of Object.entries(files))await fs.writeFile(join(out,name),bytes,{flag:'wx'});
console.log('Saved',frames,'frames at',fps,'fps in',out);
