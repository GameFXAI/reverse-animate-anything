import { standin } from './standin.js';
import { shadeCharacter } from './character.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { vortex } from './vortex.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { courtyard } from './garden.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import './style.css';
const canvas=document.querySelector('canvas');
const smooth=THREE.MathUtils.smoothstep;
const target=new THREE.Vector3();
const world=node=>node.getWorldPosition(new THREE.Vector3());
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, 1, .05, 170);
const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
const composer = new EffectComposer(renderer);
composer.renderTarget1.samples = composer.renderTarget2.samples = 4;
composer.addPass(new RenderPass(scene,camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.22,.55,.9);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms:{tDiffuse:{value:null},energy:{value:0},rush:{value:0},closeUp:{value:0},aftermath:{value:0},charge:{value:0},flare:{value:0},focus:{value:new THREE.Vector2(.5,.5)},lens:{value:new THREE.Vector2(1,1)},shotFrame:{value:-1},spark:{value:new THREE.Vector3()}},
  vertexShader:`
    varying vec2 uv0;
    void main(){
      uv0=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    varying vec2 uv0;
    uniform sampler2D tDiffuse;
    uniform vec2 focus,lens;
    uniform vec3 spark;
    uniform float energy,rush,closeUp,aftermath,charge,flare,shotFrame;
    void main(){
      vec2 offset=uv0-focus;
      vec2 stepSize=clamp(offset,vec2(-.6),vec2(.6))*rush*smoothstep(.04,.55,length(offset))*.006;
      vec3 rgb=texture2D(tDiffuse,uv0).rgb;
      if(rush>.001){
        int samples=rush>2.?24:5;
        float weight=1.;
        for(int i=1;i<=24;i++){
          if(i>samples) break;
          float u=float(i)/float(samples);
          rgb+=texture2D(tDiffuse,uv0-stepSize*(5.*u)).rgb*(1.-.8*u);
          weight+=1.-.8*u;
        }
        rgb/=weight;
      }
      // Integrate light along the tangent of the rotating rubble, then scatter
      // the highlights across the near edges without blurring the entire frame.
      vec2 p=offset*vec2(lens.x,1.);
      float radial=length(p)/max(.001,lens.y);
      float falloff=energy*(1.-smoothstep(.38,1.72,radial));
      if(falloff>.001){
        vec2 tangent=vec2(-p.y/lens.x,p.x);
        vec3 motion=vec3(0.), scatter=vec3(0.);
        for(int i=0;i<9;i++){
          float t=float(i)/8.;
          vec3 sampleLight=texture2D(tDiffuse,uv0+tangent*(t-.5)*.064).rgb;
          motion+=min(sampleLight,vec3(3.));
          vec3 ray=texture2D(tDiffuse,uv0-offset*(.04+.56*t)).rgb;
          scatter+=min(ray,vec3(2.))*smoothstep(.32,1.8,ray.b)*(1.-t);
        }
        rgb=mix(rgb,motion/9.,falloff*.59);
        rgb+=scatter*vec3(.004,.064,.089)*falloff;
      }
      if(closeUp>0.){
        vec2 radius=vec2(.006,.011)*smoothstep(.06,.41,length(uv0-.5));
        vec3 soft=rgb;
        for(int i=1;i<=12;i++){
          float a=float(i)*2.39996;
          soft+=texture2D(tDiffuse,uv0+radius*sqrt(float(i)/12.)*vec2(cos(a),sin(a))).rgb;
        }
        rgb=mix(rgb,soft/13.,.94*closeUp);
        float spill=exp(-6.*length(offset));
        rgb+=closeUp*vec3(.006,.17,.54)*spill;
        rgb*=mix(vec3(1.),vec3(.12,.79,1.3),closeUp*(1.-smoothstep(.1,.32,length(offset))));
      }
      float luma=dot(rgb,vec3(.2126,.7152,.0722));
      float highlights=smoothstep(.28,2.,luma);
      vec3 tint=mix(vec3(.64,.83,1.08),vec3(.46,1.05,1.34),highlights);
      rgb*=mix(vec3(1.),tint,energy);
      rgb=mix(vec3(luma),rgb,1.08);
      vec2 fromCenter=uv0-.5;
      if(energy>0.){
        float streak=exp(-abs(p.y)*155.)+.24*exp(-abs(p.y)*34.);
        rgb+=vec3(.064,.46,1.3)*streak*flare*exp(-abs(p.x)*1.25);
        float blue=smoothstep(.04,.65,rgb.b-rgb.r);
        float core=smoothstep(.2,1.8,rgb.b);
        float ion=blue*energy;
        float hot=smoothstep(.72,4.2,rgb.g);
        vec3 plasma=vec3(.012+.048*hot,.045+.94*(1.-exp(-rgb.g*1.35)),1.92);
        rgb=mix(rgb,plasma,ion*smoothstep(.52,1.8,rgb.b));
        rgb.g+=ion*core*.09;
        rgb*=1.-charge*.32*(1.-smoothstep(.1,.45,rgb.g));
        float edge=smoothstep(.12,.48,length(fromCenter));
        rgb*=1.-edge*energy*.28;
      }
      if(aftermath>0.){
        float side=smoothstep(.04,.25,abs(fromCenter.x));
        float blur=max(side,smoothstep(.66,.95,uv0.y));
        vec3 soft=rgb;
        for(int i=1;i<=12;i++){
          float a=float(i)*2.39996;
          soft+=texture2D(tDiffuse,uv0+blur*vec2(.004,.007)*sqrt(float(i)/12.)*vec2(cos(a),sin(a))).rgb;
        }
        rgb=mix(rgb,soft/13.,.36*(1.-smoothstep(.2,2.,rush)));
        float haze=exp(-length(vec2(fromCenter.x*1.6,uv0.y-.95))*5.);
        rgb+=vec3(.012,.43,.28)*haze*haze*max(aftermath-1.,0.);
        rgb*=mix(vec3(1.),vec3(.95,.96,.91),min(aftermath,1.));
        rgb*=.7+.3*smoothstep(.0,.52,uv0.y);
      }
      rgb*=1.-(.4+.56*energy)*dot(fromCenter,fromCenter);
      if(spark.z>0.){
        vec2 d=(uv0-spark.xy)*vec2(lens.x,1.);
        float r=length(d);
        float streak=exp(-abs(d.y+.21*d.x)*190.-abs(d.x)*14.);
        rgb+=spark.z*(vec3(.01,.19,1.)*(2.5*exp(-r*22.)+streak)
          +vec3(.75,1.,1.)*3.*exp(-r*125.));
      }
      if(shotFrame>=0. && shotFrame<72.){
        // The opening shot frames opaque black satin.
        rgb*=vec3(.94,.97,1.);
      }
      if(shotFrame>=72. && shotFrame<218.){
        float catchLight=smoothstep(199.,204.,shotFrame)*(1.-smoothstep(205.,211.,shotFrame));
        float dark=1.-smoothstep(.15,.83,rgb.g);
        rgb*=mix(vec3(.64,.62,.66),vec3(.42,.65,.76),dark);
        rgb*=.52+.48*smoothstep(.0,.56,uv0.y);
        rgb=mix(rgb,rgb*vec3(.15,.21,.23)+vec3(.004,.052,.082)*dark,catchLight);
        rgb+=catchLight*vec3(.011,.09,.13)*exp(-4.*length(fromCenter));
      }
      if(shotFrame>=527. && shotFrame<734.){
        float frame=shotFrame-527.;
        float pass=1.-smoothstep(149.,207.,frame);
        float close=smoothstep(42.,60.,frame)*(1.-smoothstep(100.,128.,frame));
        float speed=frame*.044;
        float x=uv0.x;
        float shaft=0.;
        for(int i=0;i<4;i++){
          float k=float(i);
          float phase=1.74*k+speed*(1.+.04*k);
          float curve=.46+.57*sin(.72*phase)+(.84+.29*cos(phase))*(x-.5);
          curve+=.138*sin(4.2*x+phase)+.013*sin(23.*x+phase*2.);
          float width=.012+.084*pow(.5+.5*cos(3.6*x+1.6*phase),2.);
          width*=1.+.28*sin(8.*x+2.6*phase)+.19*sin(17.*x-phase);
          float distanceY=abs(uv0.y-curve);
          float soften=.012+.024*float(i%2)+.042*close;
          float body=1.-smoothstep(width*.57,width+soften,distanceY);
          float tail=exp(-abs(distanceY-1.6*width)*92.);
          float taper=smoothstep(.04,.44,.54+.5*cos(6.*x+2.6*phase));
          shaft+=taper*(body*(.23+width*5.)+.047*tail);
        }
        float haze=exp(-length(p)*3.2);
        rgb*=mix(vec3(1.),vec3(.48,.62,.75),pass);
        rgb+=vec3(.003,.084,.29)*haze*pass;
        float occlusion=clamp(shaft*pass*(1.-close*.66),0.,.75);
        rgb=mix(rgb,vec3(.46,.61,.77)*(1.+haze),occlusion);
        rgb*=.72+.28*smoothstep(.02,.4,uv0.y);
      }
      if(shotFrame>=720. && shotFrame<871.){
        float pull=smoothstep(731.,741.,shotFrame);
        float burst=smoothstep(770.,774.,shotFrame);
        float r=length(p);
        float fog=exp(-r*3.);
        float hot=smoothstep(.22,1.05,rgb.g);
        float penumbra=1.-smoothstep(.05,.6,rgb.g);
        vec3 cooled=mix(rgb,vec3(rgb.r*.68,rgb.g*.93,rgb.b*.51),penumbra*.77);
        rgb=mix(rgb,cooled,pull);
        rgb+=vec3(.003,.21,.23)*fog*hot;
        rgb+=vec3(.012,.068,.28)*pull*(.29+.48*fog);
        rgb*=1.-burst*.23*smoothstep(.12,.6,r);
        float trailY=uv0.y-.61*uv0.x+.25-.077*sin(4.*uv0.x+.15*shotFrame);
        float ribbon=exp(-abs(trailY)*10.)+.4*exp(-abs(trailY-.17)*39.);
        rgb+=vec3(.23,.35,.51)*(1.-burst)*ribbon;
        if(burst>.01){
          float outline=0.;
          float centerGreen=texture2D(tDiffuse,uv0).g;
          for(int i=0;i<4;i++){
            float a=float(i)*1.5707963;
            vec3 adj=texture2D(tDiffuse,uv0+vec2(.0016,.00284)*vec2(cos(a),sin(a))).rgb;
            outline=max(outline,abs(log(.06+adj.g)-log(.06+centerGreen)));
          }
          rgb*=1.-.3*smoothstep(.68,1.74,outline)*(1.-hot);
          rgb=mix(rgb,vec3(.33,.31,.4)*luma,.36*(1.-hot));
          rgb*=mix(vec3(1.,.79,.73),vec3(.58,1.17,.81),hot);
          rgb*=.52+.48*smoothstep(.05,.52,uv0.y);
        }
      }
      if(shotFrame>=871. && shotFrame<957.){
        float radius=length((uv0-focus)*vec2(lens.x,1.));
        float fog=exp(-radius*3.);
        rgb*=vec3(.69,.85,.82)*(.55+.45*smoothstep(.04,.51,uv0.y));
        rgb+=vec3(.012,.14,.66)*fog*fog;
        float snap=exp(-abs(shotFrame-939.)*.56);
        rgb+=vec3(.001,.08,.56)*snap*exp(-abs(uv0.y-.338)*133.);
        rgb*=1.-.39*(1.-smoothstep(.07,.46,radius))*exp(-abs(shotFrame-883.)*.097);
      }
      if(shotFrame==948. || shotFrame==953. || shotFrame==958.){
        // One exposure between successive held drawings on the slap.
        vec2 travel=shotFrame==948.?vec2(-.029,.073):vec2(.052,.042);
        vec3 streak=vec3(0.);
        for(int i=0;i<11;i++) streak+=texture2D(tDiffuse,uv0+travel*(float(i)*.1-.5)).rgb;
        rgb=mix(rgb,streak/11.,.79)*vec3(.62,.77,.89);
      }
      if(shotFrame>=963. && shotFrame<1021.){
        // Rack focus from the outer stones into the rapidly approaching core.
        float f=shotFrame;
        float dive=smoothstep(985.,1007.,f);
        float blur=1.-smoothstep(963.,972.,f)
          +smoothstep(1000.,1004.,f)*(1.-smoothstep(1005.,1007.,f))
          +smoothstep(1009.,1012.,f)*(1.-smoothstep(1013.,1015.,f))
          +smoothstep(1016.,1018.,f)*(1.-smoothstep(1018.,1020.,f));
        if(blur>.01){
          vec3 diffuse=vec3(0.);
          for(int i=0;i<20;i++){
            float a=float(i)*2.39996;
            vec2 disc=vec2(cos(a)/lens.x,sin(a))*sqrt((float(i)+.5)/20.);
            diffuse+=min(texture2D(tDiffuse,uv0+disc*.054*blur).rgb,vec3(2.));
          }
          rgb=mix(rgb,diffuse*.05,blur*.93);
        }
        float haze=exp(-length(p)*(2.7-1.6*dive));
        float lit=smoothstep(.15,1.3,rgb.g);
        rgb=min(rgb,vec3(2.6,3.8,5.));
        rgb*=mix(vec3(.19,.42,.84),vec3(.065,1.37,1.),lit);
        rgb+=vec3(.002,.047,.39)*haze*(1.+dive);
        rgb+=vec3(.004,.14,.12)*lit*haze;
      }
      if(shotFrame>=218. && shotFrame<355.){
        float intro=1.-smoothstep(222.,234.,shotFrame);
        float fold=smoothstep(251.,267.,shotFrame)*(1.-smoothstep(278.,299.,shotFrame));
        float r=length(p);
        float spin=shotFrame*.083;
        float flow=p.y*3.1-p.x*1.6+.38*sin(p.x*5.+spin)+.18*sin(p.y*6.-spin);
        float tear=sin(13.*p.y+5.*p.x-spin)*sin(14.*p.x+spin)+.45*sin(32.*p.y+9.*p.x+spin);
        float seam=sin(flow*6.+1.3*sin(3.*flow)+1.4*tear)+.33*tear;
        float mist=exp(-r*3.1);
        float wind=smoothstep(.55,.95,seam)*(1.-smoothstep(.42,.91,r));
        float rim=smoothstep(.42,.52,seam)*(1.-smoothstep(.54,.65,seam));
        float ribbon=p.y-.12*sin(2.4*p.x+spin)-.12*p.x;
        float flash=smoothstep(218.,226.,shotFrame);
        rgb*=mix(vec3(.64,.86,1.),vec3(.11,.29,.55),intro);
        rgb+=vec3(.006,.18,.38)*mist;
        rgb=mix(rgb,vec3(.016,.054,.21),.82*fold*rim);
        rgb+=vec3(.58,.94,1.37)*wind*(.04+fold*.48);
        rgb*=1.-.33*fold;
        rgb+=vec3(.43,.58,.86)*intro*(.25+flash)*exp(-abs(ribbon)*10.);
        rgb*=1.-.52*smoothstep(.34,.99,r);
      }
      if(shotFrame>=355. && shotFrame<527.){
        float glow=smoothstep(.14,.67,rgb.b-rgb.r);
        float hot=smoothstep(.72,2.1,rgb.g);
        vec3 ion=vec3(.001+.02*hot,.018+.61*pow(clamp(rgb.g,0.,1.16),1.6),.54+.34*hot);
        ion+=vec3(.32,.33,.31)*smoothstep(.83,1.,hot);
        float radius=length(p);
        float halo=1.-smoothstep(.22,.74,radius);
        // Two-tone reflected light across the fingers, with a separate
        // cyan corona so that dark gaps between fingers stay readable.
        float skin=smoothstep(.008,.066,rgb.r-rgb.g)*smoothstep(.045,.15,rgb.r);
        vec3 cel=mix(vec3(.11,.055,.16),vec3(.94,.69,.79),smoothstep(.26,.32,rgb.r));
        rgb=mix(rgb,cel,skin*.73);
        rgb=mix(rgb*vec3(.87,.75,.96),ion,glow*halo*.59);
        float heat=smoothstep(.22,.91,rgb.g);
        vec3 fireTone=mix(vec3(.002,.012,.39),vec3(.001,1.14,.91),heat);
        rgb=mix(rgb,fireTone,glow*.69);
        rgb*=.52+.48*max(halo,smoothstep(.04,.31,rgb.r));
        float angle=atan(p.y,p.x)+.14*sin(shotFrame*.16);
        float eddy=sin(5.*angle+radius*21.+sin(angle*3.))+sin(11.*angle-radius*39.)*.46;
        float corona=exp(-radius*radius*8.5)*(1.+.26*eddy);
        rgb*=1.-.36*glow*halo;
        rgb+=(1.-.96*skin)*(vec3(.001,.085,.38)*corona+
          vec3(.13,.41,.19)*exp(-radius*radius*68.)+vec3(.002,.18,.11)*glow*halo);
        float gust=smoothstep(399.,429.,shotFrame);
        float phase=(shotFrame-425.)*.045;
        float path=uv0.y-.52*uv0.x+.13+.19*sin(phase+uv0.x*2.7)+.035*sin(8.*uv0.x-phase);
        float veil=exp(-pow(abs(path)*13.,2.))+.38*exp(-abs(path-.109)*46.);
        rgb+=vec3(.28,.54,.76)*gust*veil*smoothstep(.1,.8,uv0.x);
      }
      // Preserve the plasma white point while warming sunlit plaster.
      if(shotFrame<0. || shotFrame>=1021.){
        float ambient=1.-smoothstep(.06,.68,rgb.b-rgb.r);
        float sunlit=smoothstep(.04,.57,luma);
        vec3 printTone=mix(vec3(.92,1.03,1.08),vec3(1.13,1.035,.89),sunlit);
        rgb*=mix(vec3(1.),printTone,ambient);
        rgb+=vec3(.003,.005,.009)*(1.-sunlit);
        // Gentle highlight diffusion at roof and canopy silhouettes.
        vec3 halo=vec3(0.);
        for(int i=0;i<8;i++){
          float a=float(i)*2.39996;
          vec2 tap=vec2(cos(a)/lens.x,sin(a))*(.003+.002*float(i));
          halo+=clamp(texture2D(tDiffuse,uv0+tap).rgb-.55,0.,1.4);
        }
        rgb+=halo*.012*(1.-sunlit);
      }
      gl_FragColor=vec4(max(rgb,vec3(0.)),1.);
    }`
});
composer.addPass(grade);
// Recover chroma after the ACES shoulder, before display encoding.
// Use the HDR blue excess to separate emissive pixels from neutral whites.
const output = new OutputPass();
output.material.uniforms.blueFrame = grade.uniforms.shotFrame;
output.material.uniforms.blueFocus = grade.uniforms.focus;
output.material.fragmentShader = 'uniform highp vec2 blueFocus; uniform highp float blueFrame;\n'+output.material.fragmentShader
  .replace('// tone mapping', 'vec3 source = gl_FragColor.rgb;')
  .replace('#ifdef SRGB_TRANSFER', `
    if(blueFrame>80. && blueFrame<1484.){
      float live=smoothstep(80.,128.,blueFrame)*(1.-smoothstep(1450.,1484.,blueFrame));
      float excess=source.b-max(source.r,0.);
      float mask=live*smoothstep(.12,.66,excess)*smoothstep(.24,.68,excess/(source.b+.001));
      vec3 c=gl_FragColor.rgb;
      float nearCore=1.-smoothstep(.10,.36,length((vUv-blueFocus)*vec2(1.7,1.)));
      float coverage=mix(nearCore,1.,smoothstep(325.,370.,blueFrame));
      mask*=mix(.12,1.,coverage)*smoothstep(.42,.95,c.b);
      float hot=smoothstep(.55,1.,c.g);
      float white=smoothstep(.26,.77,c.r);
      vec3 electric=vec3(c.r*mix(.065,.95,white),
                         c.g*mix(.39,1.,hot)+.018*c.b,
                         c.b*1.17);
      gl_FragColor.rgb=mix(c,electric,mask);
    }
    #ifdef SRGB_TRANSFER`);
composer.addPass(output);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
function resize() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  renderer.setSize(width,height,false);
  composer.setSize(width,height);
  camera.aspect = width/height;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener('resize', resize);
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * .49;
controls.maxDistance = 48;
controls.minDistance = 2;
const overview = new THREE.Vector3(-5.3, 5.75, 18.1);
const focus = new THREE.Vector3(-4.42, 1.72, -3);
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(130,48,24),new THREE.ShaderMaterial({
  side:THREE.BackSide,depthWrite:false,
  uniforms:{night:{value:0}},
  vertexShader:`
    varying vec3 direction;
    void main(){
      direction = position;
      gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    varying vec3 direction;
    uniform float night;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 cell=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),mix(hash(cell+vec2(0,1)),hash(cell+1.),f.x),f.y);
    }
    void main(){
      vec3 ray=normalize(direction);
      vec2 p=ray.xz*3./max(.08,ray.y);
      float clouds=noise(p)*.54+noise(p*2.3)*.26+noise(p*5.)*.13+noise(p*13.)*.07;
      vec3 sky=mix(vec3(.48,.81,1.),vec3(.012,.28,.84),smoothstep(.0,.48,ray.y));
      sky=mix(sky,vec3(1.7),smoothstep(.56,.74,clouds)*smoothstep(.05,.21,ray.y));
      gl_FragColor=vec4(mix(sky,sky*vec3(.045,.09,.23),night),1.);
    }`
}));
scene.add(skyDome);
scene.fog = new THREE.FogExp2(0x9ac1d7, .012);
const sun = new THREE.DirectionalLight(0xffe6bc, 2.55);
sun.position.set(14, 23, -15);
sun.color.set(0xffedce);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {left:-24,right:24,top:24,bottom:-24,far:80});
sun.shadow.mapSize.set(3072,3072);
sun.shadow.radius=2.1;
sun.shadow.normalBias = .012;
sun.shadow.bias = -.0002;
const glow = new THREE.PointLight(0x008aff, 0, 26);
const blueSky = new THREE.Color(0x719aff);
const blueFog = new THREE.Color(0x244ea2);
const sky = new THREE.HemisphereLight(0xd9edff,0xa8998e,1.55);
scene.add(sun,sky,glow);
const keyFill={value:0},blueEdge={value:0},backlight={value:0},castLight={value:new THREE.Vector4()};

const message=document.querySelector('#loading');
const options=new URLSearchParams(location.search);
const [model,film,customClip]=await Promise.all([
  options.has('rig') ? new GLTFLoader().loadAsync('./character.glb') : null,
  options.has('camera') ? fetch('./direction.bin').then(r=>r.arrayBuffer()).then(b=>{
    if(b.byteLength!==2004*14*4)throw Error('Missing camera data');
    return new Float32Array(b);
  }) : null,
  options.has('clip') ? fetch('./clip.json').then(r=>r.json()).then(data=>THREE.AnimationClip.parse(data)):null
]).catch(error=>{
  message.textContent='Could not load the scene. '+error.message;
  throw error;
});
const hero=model?.scene ?? standin();
hero.position.set(-.7,0,3);
scene.add(hero);
const mixer=new THREE.AnimationMixer(hero);
const clip=customClip ?? model?.animations[0];
const action=clip && mixer.clipAction(clip);
if(action){
  action.setLoop(THREE.LoopOnce,1);
  action.clampWhenFinished=true;
  action.play();
}
const wrist=hero.getObjectByName('R_Hand') ?? hero;
const knuckle=hero.getObjectByName('R_Finger2') ?? wrist;
if(options.has('cel') && model)shadeCharacter(hero,renderer,{keyFill,blueEdge,backlight,castLight,
  shotFrame:grade.uniforms.shotFrame,energy:grade.uniforms.energy,orb:{value:glow.position},sunPos:{value:sun.position}});
// Each row has camera position, quaternion, field of view, near plane,
// projection offsets and the centre of Blue. Sample on frame boundaries
// so cuts never interpolate through an intervening camera position.
function pose(frame){
  if(action)action.paused=false;
  mixer.setTime(frame/60);
  if(!model && !customClip){
    const phase=smooth(frame,14,264);
    hero.getObjectByName('L_UpperArm').rotation.z=-1.35+2.42*phase;
    hero.getObjectByName('L_Forearm').rotation.z=.62*Math.sin(phase*Math.PI);
  }
  hero.updateMatrixWorld(true);
}
function direct(frame){
  pose(frame);
  if(!film){
    const t=frame/60-10;
    const orbit=smooth(t,6,14)*Math.PI*2;
    const radius=.52+smooth(t,0,6)*9;
    blue.centre.set(-.7+radius*Math.sin(orbit),1.35+smooth(t,1,7)*1.8,3-radius*Math.cos(orbit));
    const distance=4.5+smooth(t,-1,7)*18;
    camera.clearViewOffset();
    camera.fov=43;
    camera.near=.04;
    camera.position.set(-.7+distance*.4,1.9+distance*.31,3+distance);
    camera.lookAt(-.7,1-smooth(t,13,16)*2,3);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return;
  }
  const i=frame*14;
  camera.position.fromArray(film,i);
  camera.quaternion.fromArray(film,i+3);

  camera.fov=film[i+7];
  camera.near=film[i+8];
  camera.setViewOffset(240,135,120*film[i+9],-67.5*film[i+10],240,135);
  camera.updateMatrixWorld();
  if(frame<72){
    camera.clearViewOffset();
    camera.fov=33;
    camera.position.set(1.05-.46*frame/72,1.42,8.35-1.42*frame/72);
    camera.lookAt(-.7,1.05,3);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  blue.centre.fromArray(film,i+11);
}
const {damage,sources,grain} = courtyard(scene);
const dustMap = document.createElement('canvas');
dustMap.width = dustMap.height = 256;
const brush = dustMap.getContext('2d');
const plume = brush.createImageData(256,256);
const lattice = Float32Array.from({length:4096},(_,i)=>{
  const hash=Math.sin(i*875.7)*43758.5453;
  return hash-Math.floor(hash)-.5;
});
function billow(x,y){
  const u=Math.floor(x), v=Math.floor(y), k=u+v*64;
  const a=smooth(x-u,0,1), b=smooth(y-v,0,1);
  return (lattice[k]*(1-a)+lattice[k+1]*a)*(1-b)+(lattice[k+64]*(1-a)+lattice[k+65]*a)*b;
}
for(let j=0;j<256;j++) for(let i=0;i<256;i++){
  const u=i/256,v=j/256;
  const noise=billow(u*5,v*5)+.46*billow(u*13,v*13)+.18*billow(u*31,v*31)+.07*billow(u*60,v*60);
  const r=Math.hypot(u-.5,v-.5)*2+noise*.35;
  const shade=smooth(noise+.32*v,-.03,.12);
  const value=249-45*shade-52*v+noise*27;
  const alpha=(1-smooth(r,.49,.79))*.72+(1-smooth(r,.66,.95))*.28;
  plume.data.set([value,value,value,255*alpha*(1-.38*shade)],(j*256+i)*4);
}
brush.putImageData(plume,0,0);
const mist = new THREE.CanvasTexture(dustMap);
const wake = Array.from({length:76},(_,i)=>{
  const cloud=new THREE.Sprite(new THREE.SpriteMaterial({map:mist,depthWrite:false,color:i%3?0xafada0:0xc2b59b}));
  scene.add(cloud);
  return cloud;
});
const reflectedDust=Array.from({length:36},(_,i)=>{
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:mist,depthWrite:false,
    color:i%3?0xe1ecff:0x9ac4ff}));
  s.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying float heightAboveFloor;\n'+shader.vertexShader.replace(
      '#include <fog_vertex>',
      'heightAboveFloor=cameraPosition.y+dot(viewMatrix[1].xyz,mvPosition.xyz);\n#include <fog_vertex>');
    shader.fragmentShader='varying float heightAboveFloor;\n'+shader.fragmentShader.replace(
      '#include <map_particle_fragment>',
      '#include <map_particle_fragment>\ndiffuseColor.a*=smoothstep(-.05,.42,heightAboveFloor);');
  };
  scene.add(s);
  return s;
});
function trailDust(time,orbit){
  const flash=smooth(time,11.27,12.24)*(1-smooth(time,13.74,14.39));
  reflectedDust.forEach((s,i)=>{
    s.visible=flash>.001;
    if(!s.visible) return;
    const t=i/36,phase=orbit+.43;
    const side=(t-.5)*17+1.6*Math.sin(i+time*2);
    const dist=3.8+2.6*Math.sin(i*37.4);
    s.position.set(-.7+Math.sin(phase)*dist+Math.cos(phase)*side,
      .28+.45*Math.sin(i*2.39+time*3),3-Math.cos(phase)*dist+Math.sin(phase)*side);
    s.scale.set(6,2.4+1.6*Math.sin(i*19.5),1);
    s.material.rotation=.23*Math.sin(i+time);
    s.material.opacity=flash*.42*(1-.58*smooth(time,12.6,13.2));
  });
  const power=smooth(time,6.82,7.44)*(1-smooth(time,14,14.84));
  wake.forEach((s,i)=>{
    s.visible=power>0;
    if(!s.visible) return;
    const age=i/wake.length,phase=orbit-age*1.38;
    const r=10.1+4*Math.cos(phase)**4+1.6*Math.cos(i*13.8);
    s.position.set(-.7+Math.sin(phase)*r,.18+age*(1.9+1.65*Math.sin(i*2.4)),3-Math.cos(phase)*r);
    s.scale.setScalar(1.6+age*4.2);
    s.material.rotation=phase+i*2.4;
    s.material.opacity=.39*power*smooth(phase,-.12,.15)*(1-smooth(age,.53,1));
  });
}
const drawBlue = vortex(scene,sources,grain,mist);
const afterglow = new THREE.PointLight(0x49ffce,0,28);
afterglow.position.set(-1,7,-6);
scene.add(afterglow);
const clouds = Array.from({length:418},(_,index)=>{
  const cloud = new THREE.Sprite(new THREE.SpriteMaterial({
    map:mist,color:index%3?0xc6ad8c:0x937961,depthWrite:false
  }));
  scene.add(cloud);
  return cloud;
});
const shard = new THREE.Shape();
shard.moveTo(-.5,-.4);
for(const [x,y] of [[-.35,-.52],[.5,-.39],[.31,-.1],[.48,.21],[.16,.5],[-.42,.37],[-.33,.18]]) shard.lineTo(x,y);
shard.closePath();
const splinter = new THREE.ExtrudeGeometry(shard,{depth:1,bevelEnabled:false}).center().rotateX(Math.PI/2);
const fragments = new THREE.InstancedMesh(splinter,new THREE.MeshStandardMaterial({
  color:0xbcb8b2,map:grain,roughness:.89,emissive:0x16131a
}),180);
for(let i=0;i<fragments.count;i++) fragments.setColorAt(i,new THREE.Color(i%3?0x94684c:i%2?0x70798b:0xae956f));
const mint = new THREE.Color(0x89ffd2);
fragments.frustumCulled = false;
scene.add(fragments);
const piece = new THREE.Object3D();
const wideCut=907/60;
function fallout(age) {
  const spread = smooth(age,0,1.8);
  const burst = smooth(age,1.54,2.51)*(1-smooth(age,2.78,3.43));
  const swirl = smooth(age,1.53,2.38)*(1-smooth(age,7.2,9.73));
  afterglow.intensity = 360*(burst+.45*swirl);
  clouds.forEach((cloud,index)=>{
    if(index>=398){
      const n=index-398, phase=n*2.39;
      const surge=smooth(age,1.29+n*.006,1.71);
      cloud.position.set(-5.4+surge*5+Math.sin(phase)*3.2,
        Math.cos(phase)*1.6+1+surge,4.2+n%3*.65);
      cloud.scale.set(6.7,2.4+n%3*.74,1);
      cloud.material.rotation=.44+.28*Math.sin(phase+age*3);
      cloud.material.color.set(n%4?0x858b8a:0x505c60);
      cloud.material.opacity=age<wideCut-13.38 ? (.11+.29*smooth(age,1.56,1.72))*surge : 0;
      cloud.visible=cloud.material.opacity>.001;
      return;
    }
    if(index>=340){
      const n=index-340, t=(n%29)/28;
      const drift=smooth(age,5.3,10.2);
      const sign=n>=29?1:-1;
      const horizontal=sign*(-.7+drift*5+t+Math.sin(t*7+age*.9)) + Math.sin(t*13+n*.16)*drift*1.35;
      cloud.position.set(-3+horizontal*.88,-2+t*(4.4+drift*2)+.36*Math.cos(n*32),-2-horizontal*.47);
      cloud.scale.setScalar((5.2-3.85*t+Math.sin(n*16)*.52)*(1-.29*drift));
      cloud.material.rotation=age*.36+2.4*n;
      cloud.material.color.set(n>=29?0xc0ad8e:0x958667);
      cloud.material.opacity=.76*smooth(age,5.1,6.3)*(1-smooth(age,9.7,11.3));
      cloud.visible=cloud.material.opacity>.001;
      return;
    }
    if(index>=160){
      const n = index-160;
      const t = (n%60)/60;
      const phase = n*2.39996;
      const column = n<60;
      const angle = column ? phase+age*2 : t*6.28+age*.84+Math.floor(n/60)*Math.PI;
      const radius = column ? .32+t*1.1 : 5+t*11+1.35*Math.cos(3*angle+age)+.34*Math.sin(phase);
      const height = column ? t*(4+7*burst)-1 : -1+t*4.6+.37*Math.cos(phase)+.58*Math.sin(angle*2+age);
      const expansion = column?1:.54+.46*smooth(age,1.54,3.52);
      cloud.position.set(-.7+Math.sin(angle)*radius*expansion,height,3+Math.cos(angle)*radius*expansion);
      if(column) cloud.position.x+=1.24*Math.sin(t*7-age*4);
      cloud.scale.set(column?2.3+1.9*burst:6,column?3+burst:2.38+Math.sin(phase)*.75,1);
      cloud.material.rotation = column ? phase+age : .13*Math.sin(phase)+.26*Math.sin(angle*2);
      cloud.material.color.set(index%5?0xc2b894:0x938967);
      if(column) cloud.material.color.lerp(mint,smooth(t,.58,1));
      cloud.material.opacity = column ? .39*burst : .43*swirl*smooth(t,0,.17)*(1-smooth(t,.84,1))*(.64+.34*Math.cos(phase));
      cloud.visible = cloud.material.opacity>.001;
      return;
    }
    if(index<40) {
      const progress = smooth(age,.72+.025*(index%10),1.21);
      const phase = index*2.39996;
      cloud.position.set(-4+progress*(index%10+2*Math.sin(phase)),progress*(1+index%5),-7+progress*8-index%3);
      cloud.scale.setScalar((5+index%6)*(.35+progress));
      cloud.material.rotation = phase+age*Math.cos(phase);
      cloud.material.color.set(index%2?0xa2adb2:0x555f65).lerp(blueFog,1-smooth(age,.75,1.22));
      cloud.material.opacity = age<wideCut-13.38 ? progress*.64 : 0;
      return;
    }
    const angle = index*2.4+age*.035;
    const radius = (6+index%16)*spread;
    cloud.position.set(Math.sin(angle)*radius,spread*(index%7)-2-age*.4,Math.cos(angle)*radius);
    cloud.scale.set(14*spread,8*spread,1);
    const foreground = Math.cos(angle)>.2 && Math.abs(Math.sin(angle))<.61;
    cloud.material.opacity = Math.max(.04,.44-.06*age)*spread*smooth(age,2.14,3.26)*(foreground?.17:1)*(1-.76*swirl);
  });
  fragments.visible = age>0 && age<6;
  if(!fragments.visible) return;
  for(let index=0;index<fragments.count;index++) {
    const angle = index*2.4;
    const late = index%3===0;
    const flight = Math.max(0,age-index%10*.05-(late?1.32:0))*(late?.67:1);
    const radius = 5+flight*(3+index%6);
    piece.position.set(Math.cos(angle)*radius,flight*(7+index%9-6*flight),Math.sin(angle)*radius);
    piece.rotation.set(angle,flight*4,flight*7+angle);
    const clearance = 1-smooth(piece.position.z,2.4,5.6)*(1-smooth(age,1.66,2.1));
    piece.scale.set(index%5===0?1.4:.38,.09,late?.48:.13).multiplyScalar(smooth(flight,0,.18)*clearance);
    if(late){
      const i=index/3;
      const t=Math.max(0,age-1.35-((i*.4137)%1)*.92);
      const velocity=4.75+2.36*Math.sin(i*43.2);
      const reach=2.2+t*(3.25+3.66*((i*.75488)%1));
      const theta=i*2.39996+.67*Math.log(1+t*2);
      piece.position.set(-.7+Math.sin(theta)*reach, t*(velocity-2.03*t),3+Math.cos(theta)*reach);
      piece.rotation.set(angle+t*(1.9+Math.sin(i)),t*2.7+angle,angle-t*2.42);
      const timber=i%3===0;
      const span=.67+.58*Math.sin(i*2.51);
      piece.scale.set(timber?1.95:1.27,.14,timber?.24:.79)
        .multiplyScalar((.38+span)*smooth(t,.08,.51)*(1-smooth(piece.position.z,9.8,14))*(1-smooth(age,5.6,6)));
      if(age<wideCut-13.38) piece.scale.multiplyScalar(clearance);
    }
    piece.updateMatrix();
    fragments.setMatrixAt(index,piece.matrix);
  }
  fragments.instanceMatrix.needsUpdate = true;
}
const blue = {centre:new THREE.Vector3()};
const panel = document.createElement('nav');
panel.id = 'courtyard';
panel.innerHTML = '<button>Before</button><button>Cast Blue <kbd>Q</kbd></button><button>After</button>';
document.body.append(panel);
let time = null;
let shotStart = null;
let sweep = -1;
function show(mode) {
  shotStart=null;
  canvas.classList.toggle('film',mode===1);
  resize();
  sweep = -1;
  scene.fog.density=.008;
  glow.intensity = 0;
  keyFill.value=blueEdge.value=backlight.value=castLight.value.w=0;
  grade.uniforms.shotFrame.value=-1;
  grade.uniforms.flare.value=grade.uniforms.spark.value.z=0;
  sky.color.set(0xd9edff);
  scene.fog.color.set(0x9ac1d7);
  drawBlue(blue.centre,0,0);
  trailDust(0,0);
  bloom.strength = .22;
  grade.uniforms.energy.value = grade.uniforms.rush.value = grade.uniforms.closeUp.value = 0;
  skyDome.material.uniforms.night.value = 0;
  sun.intensity = 3.75;
  sky.intensity = 1.62;
  damage(mode===2?1:0);
  fallout(mode===2?12:0);
  grade.uniforms.aftermath.value = 0;
  grade.uniforms.charge.value = 0;
  renderer.shadowMap.needsUpdate = true;
  camera.near = .1;
  camera.fov = 44;
  camera.updateProjectionMatrix();
  pose(mode===2?2003:0);
  camera.clearViewOffset();
  controls.enabled = mode!==1;
  time = mode===1 ? -10 : null;
  camera.position.copy(overview);
  controls.target.copy(focus);
  if(mode===2) {
    camera.position.set(3,14,13);
    controls.target.set(0,-2,2);
  }
  controls.update();
  panel.inert=mode===1;
  panel.style.opacity = mode===1?'0':'1';
  panel.style.pointerEvents = mode===1?'none':'auto';
  Array.from(panel.children).forEach((button,index)=>button.setAttribute('aria-pressed',String(index===mode)));
}
Array.from(panel.children).forEach((button,index)=>button.onclick=()=>show(index));
window.addEventListener('keydown',event=>{
  if(event.code==='Escape' && time!==null)show(0);
  if(event.code==='KeyQ' && !event.repeat && !event.target.matches('input,textarea,select')){
    show(1);
  }
});
show(0);
function sample(rows,f){
  let j=0;
  while(j+1<rows.length && rows[j+1][0]<=f) j++;
  const a=rows[j],b=rows[j+1];
  if(!b||a[0]===f)return a.slice(1);
  const t=(f-a[0])/(b[0]-a[0]);
  return a.slice(1,b.length).map((v,i)=>v+(b[i+1]-v)*t);
}
// Separate exposure keys at edits prevent a white impact frame from
// changing the brightness of the next shot.
const exposureKeys=[
  [0,1.04],[71,1.18],[72,.72],[121,.64],[122,.61],[205,.58],[218,.59],
  [227,1.03],[261,1.02],[270,.76],[300,.66],[354,.75],[355,1.02],[526,1.06],
  [527,1.08],[589,.87],[623,.47],[650,.42],[680,.79],[711,.87],[770,.74],
  [774,1.41],[870,1.47],[871,1.46],[958,1.47],[978,1.8],[1139,1.5],[1278,1.97],
  [1289,2.83],[1338,2.83],[1353,1.39],[1507,1.35],[1776,1.27],[1777,.81],[2003,.91]
];
function renderShot(dt){
  grade.uniforms.shotFrame.value=-1;
  grade.uniforms.spark.value.z=0;
  keyFill.value=0;
  blueEdge.value=0;
  backlight.value=0;
  castLight.value.w=0;
  if(time!==null) {

    const frame=THREE.MathUtils.clamp(Math.round(time*60+600),0,2003);
    const orbit=THREE.MathUtils.clamp((time-7)/7,0,1)*Math.PI*2;
    const launch=smooth(time,5.6,7);
    direct(frame);
    const energy = (.43*smooth(time,-8.66,-7.84)+.57*smooth(time,-6.62,-6.15))*(1-smooth(time,14.22,14.72));
    const tick=time*60+600;
    if(tick>106 && tick<151){
      const tip=world(knuckle).project(camera);
      grade.uniforms.spark.value.set(.54+.5*tip.x,.57+.5*tip.y,2.4*smooth(tick,106,128)*(1-smooth(tick,140,151)));
    }
    drawBlue(blue.centre,time,energy*smooth(time,-6.47,-6.19));
    trailDust(time,orbit);
    skyDome.material.uniforms.night.value = energy;
    bloom.strength = .14+energy*.05+.28*Math.exp(-((time-14.24)**2)*100);
    if(tick>=1325&&tick<1424)bloom.strength=.06;
    if(tick>=963&&tick<1021)bloom.strength=.13;
    glow.position.copy(blue.centre);
    glow.intensity = energy*(.19+.91*smooth(time,-4.11,-3.55)+6.9*smooth(time,.5,1.55)+19*smooth(time,1,3)+56*launch);
    glow.color.set(0x298dff);
    sky.color.set(0xd9edff).lerp(blueSky,energy);
    scene.fog.density=.012;
    scene.fog.color.set(0x9ac1d7).lerp(blueFog,energy);
    const wallLight = smooth(time,6.54,7.22)*(1-smooth(time,9.61,9.95))*(1+.87*smooth(time,8.72,9.12));
    glow.intensity+=energy*wallLight*38*(1-smooth(time,8.94,9.44));
    sun.intensity = 3.75-energy*3.1+wallLight*1.3+.64*smooth(time,6.6,7.3)*(1-smooth(time,13.7,14.4));
    sky.intensity = 1.25-energy*.37+wallLight*1.32;
    renderer.shadowMap.needsUpdate = time<17;
    if(time<6.8) {
      sweep = -1;
      damage(0,-1,time);
    }
    if(time>=6.8 && (time<17 || sweep<0)) {
      sweep = orbit+Math.max(0,time-14)*1.6;
      damage(smooth(time,14.18,15.55),sweep);
    }
    fallout(Math.max(0,time-13.38));
    camera.updateMatrixWorld();
    target.copy(blue.centre).project(camera);
    grade.uniforms.focus.value.set(.5+.5*target.x,.5+.5*target.y);
    if(time>=wideCut) grade.uniforms.focus.value.set(.5,.46);
    const depth=blue.centre.distanceTo(camera.position);
    grade.uniforms.lens.value.set(camera.aspect,
      ( .3+1.3*smooth(time,0,3) )/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov*.5))*depth));
    grade.uniforms.energy.value = energy*(.49+.51*smooth(time,.5,1.42));
    grade.uniforms.flare.value = Math.exp(-((time-2.04)**2)*94)+.47*Math.exp(-((time-5.67)**2)*175);
    grade.uniforms.charge.value = 1-smooth(time,5.75,6.45);
    grade.uniforms.aftermath.value = time<wideCut ? 0 : time<1177/60 ? 1.72 : 1;
    grade.uniforms.closeUp.value = time>=689/60 ? 1-smooth(time,12.18,12.43)
      : .23*smooth(time,-4.21,-4.08)*(1-smooth(time,-1.34,-1.22));
    const f=Math.round(time*60+600);
    keyFill.value=.4*smooth(f,71,79)*(1-smooth(f,103,127))+smooth(f,106,135)*(1-smooth(f,207,228))
      +.67*smooth(f,219,239)*(1-smooth(f,344,360));
    grade.uniforms.shotFrame.value=f;
    backlight.value=smooth(f,1324,1347)*(1-smooth(f,1423,1443))
      +.78*smooth(f,870,882)*(1-smooth(f,957,966));
    const palmCenter=world(wrist).lerp(world(knuckle),.86);
    castLight.value.set(palmCenter.x,palmCenter.y,palmCenter.z,
      .27*smooth(f,945,951)*(1-smooth(f,961,970))+
      .18*smooth(f,1280,1289)*(1-smooth(f,1330,1341))+
      .72*smooth(f,1363,1384)*(1-smooth(f,1411,1421)));
    keyFill.value+=.46*smooth(f,927,936)*(1-smooth(f,958,964));
    const approach=smooth(f,569,584)*(1-smooth(f,596,614));
    blueEdge.value=smooth(f,519,535)*(1-smooth(f,710,734))*(1+1.08*approach);
    keyFill.value+=.93*approach+.72*smooth(f,640,658)*(1-smooth(f,673,694));
    renderer.toneMappingExposure=sample(exposureKeys,f)[0];
    const whip=3.8*Math.exp(-((f-110)**2)/27)+2.3*Math.exp(-((f-275)**2)/46)
      +1.48*Math.exp(-((f-610)**2)/96)+.76*Math.exp(-((f-540)**2)/96)
      +2.1*Math.exp(-((f-907)**2)/20)+1.3*Math.exp(-((f-922)**2)/19);
    grade.uniforms.rush.value = whip+.25*energy+1.6*Math.exp(-((time-6.4)**2)*7)+9*Math.exp(-((time-15.1)**2)*54);
    if(time>23.4)show(2);
  }
  if(time===null) renderer.toneMappingExposure = 1.08;
  composer.render(dt);
}
message.remove();
// Use a single playback clock for the skeleton, camera and environment.
// Rebase after a background tab pause so hidden time never skips a shot.
document.addEventListener('visibilitychange',()=>{shotStart=null;});
renderer.setAnimationLoop(now=>{
  if(time!==null&&!document.hidden){
    if(shotStart===null)shotStart=now-(time+10)*1000;
    time=(now-shotStart)/1000-10;
  }else shotStart=null;
  renderShot(0);
});
