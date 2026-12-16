import * as T from 'three';
import { createShot, frames, fps } from './shot.js';

const $ = s=>document.querySelector(s);
const renderer = new T.WebGLRenderer({canvas:$('canvas'),antialias:true});
renderer.setSize(1440,810,false);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
const scene = new T.Scene();
scene.background=new T.Color(0x74add7);
scene.fog=new T.Fog(0xffdfaa,11,40);
const sun=new T.DirectionalLight(0xffe6c1,2.4);
sun.position.set(-5,9,0);
sun.castShadow=true;
sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera,{left:-12,right:12,top:15,bottom:-15});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias=.009;
scene.add(sun,new T.HemisphereLight(0xfff6ea,0x927c6a,1.85));
const ground=new T.Mesh(new T.PlaneGeometry(90,90),new T.MeshStandardMaterial({color:0x788c35}));
ground.rotation.x=-Math.PI/2;
ground.receiveShadow=true;
scene.add(ground);
const mat=new T.MeshStandardMaterial({flatShading:true});
const flowers=new T.InstancedMesh(new T.IcosahedronGeometry(1),mat,6500);
const dot=new T.Object3D();
for(let i=0;i<flowers.count;i++){
  const rand=()=>T.MathUtils.seededRandom();
  dot.position.set(rand()*36-18,.025,4-rand()*26);
  dot.scale.setScalar(.03+rand()*.051);
  dot.scale.y*=1.24;
  dot.updateMatrix();
  flowers.setMatrixAt(i,dot.matrix);
  flowers.setColorAt(i,new T.Color([0xe65930,0xffcb38,0xc0ad54,0xffebcf,0xff742a][i%5]));
}
scene.add(flowers);
for(let i=0;i<17;i++){
  const hill=new T.Mesh(new T.IcosahedronGeometry(1,1),new T.MeshStandardMaterial({color:0xa0a660,flatShading:true}));
  hill.position.set(-34+i*4,-1,-21-4*Math.sin(i));
  hill.scale.set(8,3+Math.sin(i*7),6);
  scene.add(hill);
}
const {camera,player,bull,pose}=createShot();
scene.add(player,bull);
let f=0, running=false, last=0, side=0, press=Infinity;
function tick(now){
  if(last)f=Math.min(frames-1,f+Math.min(now-last,70)*fps/1000);
  last=now;
  const {success}=pose(f,side,press);
  renderer.render(scene,camera);
  const open=f>=28 && f<60 && !side;
  $('#left').disabled=$('#right').disabled=!open;
  $('output').value=f>=60?(success?'Dodged!':'Caught'):open?'Dodge now!':side?'Moving':'Wait for the leap';
  if(f<frames-1)requestAnimationFrame(tick);
  else{running=false;$('#start').hidden=false;$('#start').textContent='Replay'}
}
function start(){
  if(running || !$('#review').hidden)return;
  running=true;side=f=last=0;press=Infinity;
  $('#start').hidden=true;
  requestAnimationFrame(tick);
}
function choose(s){
  if(running && !side && f>=28 && f<60){side=s;press=f}
}
$('#start').onclick=start;
$('#left').onclick=()=>choose(-1);
$('#right').onclick=()=>choose(1);
$('canvas').onpointerdown=e=>{
  const r=e.target.getBoundingClientRect();
  choose(e.clientX<r.x+r.width/2?-1:1);
};
window.onkeydown=e=>{
  if(e.repeat)return;
  if(e.code==='Space'){e.preventDefault();start()}
  if(['KeyA','ArrowLeft'].includes(e.code))choose(-1);
  if(['KeyD','ArrowRight'].includes(e.code))choose(1);
};
pose(0);
renderer.render(scene,camera);



import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Local 24 fps scene review for the paired Blender export.
$('#file').onchange=async e=>{
  if(!$('#review').hidden)$('#back').click();
  const file=e.target.files[0];
  e.target.value='';
  if(!file)return;
  if(running){$('output').value='Finish the round first';return}
  try {
    const manager=new T.LoadingManager();
    manager.setURLModifier(url=>{
      if(!url.startsWith('blob:') && !url.startsWith('data:'))throw Error('Use an embedded GLB');
      return url;
    });
    const asset=await new GLTFLoader(manager).parseAsync(await file.arrayBuffer(),'');
    if(asset.animations.length!==1 || !asset.cameras.length)throw Error('Choose a scene export with one clip and a camera');
    if(running)return;
    const rig=asset.scene, clip=asset.animations[0], eye=asset.cameras[0];
    const mixer=new T.AnimationMixer(rig);
    const action=mixer.clipAction(clip).setLoop(T.LoopOnce,1);
    action.clampWhenFinished=true;
    rig.traverse(o=>{if(o.isMesh)o.castShadow=true});
    scene.add(rig);
    player.visible=bull.visible=false;
    $('#game').hidden=true;
    $('#review').hidden=false;
    const seek=$('#seek');
    seek.value=0;seek.max=Math.round(clip.duration*fps);
    seek.oninput=()=>{
      action.reset().play();
      mixer.setTime(Number(seek.value)/fps);
      $('#clock').textContent='F '+seek.value+' / '+seek.max;
      renderer.render(scene,eye);
    };
    seek.oninput();
    $('#back').onclick=()=>{
      mixer.stopAllAction();mixer.uncacheRoot(rig);
      scene.remove(rig);
      rig.traverse(o=>{
        o.geometry?.dispose();
        for(const m of [o.material].flat().filter(Boolean)){
          for(const v of Object.values(m))if(v?.isTexture)v.dispose();
          m.dispose();
        }
      });
      player.visible=bull.visible=true;
      seek.oninput=null;$('#back').onclick=null;
      $('#review').hidden=true;$('#game').hidden=false;
      $('output').value='Dodge when the bull leaps';
      pose(0);renderer.render(scene,camera);
    };
  }catch(error){$('output').value=error.message}
};
