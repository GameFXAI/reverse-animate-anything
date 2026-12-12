import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { splitPaver } from './vortex.js';

export function courtyard(scene) {
  const compound = new THREE.Group();
  scene.add(compound);
  let seed = 164;
  function random() {
    seed = (1664525*seed+1013904223) >>> 0;
    return seed / 4294967296;
  }
  const box = new THREE.BoxGeometry();
  const rock = new THREE.DodecahedronGeometry(1);
  const matrix = new THREE.Object3D();
  function batch(geometry, capacity, options={}) {
    const mesh = new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial(options),capacity);
    mesh.count = 0;
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  function place(mesh, color, x,y,z, width,height,depth, yaw=0, tilt=0, roll=0) {
    if(mesh===grove && z>12 && z<22 && Math.abs(x)<9 && y>2) return;
    matrix.position.set(x,y,z);
    matrix.scale.set(width,height,depth);
    matrix.rotation.set(tilt,yaw,roll);
    matrix.updateMatrix();
    mesh.setMatrixAt(mesh.count,matrix.matrix);
    mesh.setColorAt(mesh.count++,new THREE.Color(color));
  }
  let grove;
  const frame = batch(box,17500);
  const tileset = batch(new THREE.CylinderGeometry(.5,.5,1,8),9000);
  compound.add(tileset);
  const roof = 0x294449, wood = 0x503932;
  const masonry = batch(box,2800);
  for(let row=0; row<3; row++) {
    for(let column=-24;column<24;column++) {
      const x = (column+.5+row%2*.5)*.62;
      if(Math.abs(x)<2.65) continue;
      const tone = new THREE.Color(0x918c7e).multiplyScalar(.62+random()*.5);
      place(masonry,tone,x,.11+row*.21,-17.5,.605,.2,.55);
    }
  }
  for(let index=0;index<30;index++) {
    const x = index-14.5;
    place(frame,0xdbcbb3,x,1.2,19,1,2.4,.32);
    place(frame,roof,x,2.5,19,1,.28,.84);
    place(frame,wood,x,.27,19,1,.54,.5);
    if(index%3===0) place(frame,wood,x,1.2,19,.14,2.4,.45);
  }
  for (const side of [-1,1]) {
    for(const z of [-17.95,-17.05]) {
      place(frame,wood,side*1.72,2,z,.36,4,.36);
      place(frame,0x787777,side*1.72,.24,z,.54,.48,.54);
      place(frame,wood,side*1.72,3.8,z,1.15,.22,.52);
    }
    for(let bay=0;bay<10;bay++) {
      const z = (bay-4.5)*2.1;
      const window = bay%3!==0;
      for(const x of [10.92,14.8]) {
        place(frame,0xede2cd,side*x,1.94,z,.16,3.12,2.1);
        place(frame,wood,side*(x-.12),1.9,z-1.05,.2,3.35,.17);
        for(const y of [.57,1.05,2.98,3.32]) place(frame,wood,side*(x-.12),y,z,.21,.115,2.1);
      }
      for(let slat=0;slat<12;slat++) {
        const offset=z-.96+slat*.175;
        place(frame,0x47332b,side*10.78,.74,offset,.12,.63,.162);
        if(window) place(frame,wood,side*10.68,1.98,offset,.09,1.87,.046);
      }
      if(window) {
        place(frame,0x867867,side*10.77,2,z,.085,1.88,2);
        for(let row=0;row<8;row++) place(frame,wood,side*10.67,1.13+row*.25,z,.1,.047,2.04);
      }
      for(let plank=0;plank<6;plank++) place(frame,0x624638,side*(9.92+plank*.17),.44,z,.162,.09,2.08);
      for(let rib=0;rib<8;rib++) place(frame,wood,side*11.05,3.59,z-.91+rib*.26,3.9,.13,.115,0,0,side*.12);
      place(frame,wood,side*10,3.42,z,.28,.23,2.11);
      place(frame,0x72695e,side*12.8,.18,z,4.2,.36,2.1);
    }
    for(const sign of [-1,1]){
      const cx=12.85*sign;
      for(const bay of [-1,1]){
        const x=cx+bay;
        place(frame,0xdacdb6,x,1.95,side*10.5,2,3.1,.2);
        place(frame,0x806950,x,1.7,side*10.61,1.8,1.97,.1);
        for(let row=0;row<17;row++) place(frame,wood,x,.78+row*.117,side*10.68,1.8,.046,.09);
        for(const y of [.48,.72,2.7,3.4]) place(frame,wood,x,y,side*10.65,2,.14,.19);
        for(let col=0;col<8;col++){
          const dx=col*.25+.125, height=1.55-dx*.56;
          place(frame,0xdacdb6,cx+bay*dx,3.5+height/2,side*10.51,.25,height,.13);
        }
        place(frame,wood,x,4.52,side*10.64,2.36,.16,.18,0,0,-bay*.52);
      }
      for(const dx of [-1.94,0,1.94]){
        const h=dx?3.96:5.06;
        place(frame,wood,cx+dx,h/2,side*10.68,.16,h,.21);
      }
    }
    tiledRoof(side*12.7,3.65,0,3.75,22.8,false);
    for (let bay=0;bay<12;bay++) {
      const cross = bay<5;
      const x = side*(cross ? 3.75+bay*2.5 : 15);
      const z = cross ? -17.5 : -15+(bay-5)*5;
      const width = cross ? 2.5 : 5;
      const yaw = cross ? 0 : Math.PI/2;
      place(frame,0xdbcbb3,x,1.2,z,width,2.4,.32,yaw);
      place(frame,0x726f65,x,.22,z,width,.44,.49,yaw);
      place(frame,wood,x,2.32,z,width,.14,.56,yaw);
      place(frame,wood,x,1.2,z,.135,2.4,.39,yaw);
      place(frame,roof,x,2.5,z,width,.22,.93,yaw);
      for(let offset=-width/2;offset<width/2;offset+=.18) {
        place(frame,0x426064,x+(cross?offset:0),2.6,z+(cross?0:offset),.075,.11,.96,yaw);
      }
    }
    for (const z of [-13,-7,7,13]) {
      const x = side*8.75;
      for (const [y,w,h,color] of [[.13,.77,.26,0x888780],[.57,.29,.8,0x797875],[1,.65,.13,0x56595a],[1.28,.41,.47,0xffcf80],[1.55,.8,.12,roof],[1.67,.54,.15,roof],[1.83,.16,.19,roof]]) {
        place(frame,color,x,y,z,w,h,w);
      }
      for (const dx of [-.21,.21]) for (const dz of [-.21,.21]) place(frame,wood,x+dx,1.28,z+dz,.052,.49,.052);
    }
  }
  const foliage = document.createElement('canvas');
  foliage.width = foliage.height = 768;
  const brush = foliage.getContext('2d');
  brush.scale(3,3);
  for(let cluster=0;cluster<54;cluster++) {
    const theta = random()*Math.PI*2;
    const radius = Math.sqrt(random())*94;
    const cx = 128+Math.cos(theta)*radius, cy = 128+Math.sin(theta)*radius;
    for(let leaf=0;leaf<44;leaf++) {
      const shade = Math.floor(105+random()*85+(1-cy/256)*64);
      const dx=random()*46-23,dy=random()*42-21;
      const len=2.2+random()*5, width=1.2+random()*1.45, angle=random()*1.1-.55;
      const c=Math.min(255,shade+18-dy*1.35);
      brush.save();
      brush.translate(cx+dx,cy+dy);
      brush.rotate(Math.atan2(dy,dx)+angle);
      // The folded blade catches light on one side of the midrib.
      for(const side of [-1,1]){
        const v=c*(side===1?.73:1);
        brush.fillStyle='rgb('+v+','+v+','+(v*.92)+')';
        brush.beginPath();
        brush.moveTo(-len,0);
        brush.quadraticCurveTo(-len*.32,side*width*1.9,len,0);
        brush.fill();
      }
      brush.restore();
    }
  }
  const canopy = new THREE.CanvasTexture(foliage);
  canopy.colorSpace = THREE.SRGBColorSpace;
  grove = batch(new THREE.PlaneGeometry(),17000,{map:canopy,alphaTest:.42,side:THREE.DoubleSide});
  canopy.anisotropy=4;
  grove.material.alphaTest=.31;
  grove.material.alphaToCoverage=true;
  grove.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 crown;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      crown=(instanceMatrix*vec4(position,1.)).xyz;
    `);
    shader.fragmentShader='varying vec3 crown;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float high=smoothstep(.4,14.,crown.y);
      float patches=sin(crown.x*1.6+crown.z*.73)+sin(crown.z*2.7-crown.y*1.4)+.6*sin(crown.y*5.+crown.x*3.);
      float sunlight=smoothstep(.42,1.94,patches+.67*high);
      float gleam=smoothstep(.38,.93,texture2D(map,vMapUv).g);
      outgoingLight*=vec3(.76,.97,1.04)*(.64+.32*high+.31*sunlight);
      outgoingLight+=diffuseColor.rgb*(vec3(.13,.21,.23)+vec3(1.05,.82,.22)*sunlight*(.21+gleam));
      #include <opaque_fragment>
    `);
  };
  const trunks = batch(new THREE.CylinderGeometry(.52,1,1,10),5400);
  const upAxis=new THREE.Vector3(0,1,0);
  function limb(a,b,r){
    matrix.position.lerpVectors(a,b,.5);
    matrix.scale.set(r,a.distanceTo(b)+r*.45,r);
    matrix.quaternion.setFromUnitVectors(upAxis,b.clone().sub(a).normalize());
    matrix.updateMatrix();
    trunks.setMatrixAt(trunks.count,matrix.matrix);
    trunks.setColorAt(trunks.count++,new THREE.Color(0x584439));
  }
  const hills = batch(new THREE.IcosahedronGeometry(1,2),80);
  for(let index=0;index<60;index++) {
    const angle = index*2.4;
    const radius = 51+random()*19;
    place(hills,0x264c40,Math.sin(angle)*radius,-3,Math.cos(angle)*radius,13,9+random()*15,14,angle);
  }
  for(let index=0;index<1400;index++) {
    const angle = random()*Math.PI*2;
    const radius = 22+random()*12;
    const x = Math.sin(angle)*radius, z = Math.cos(angle)*radius;
    if(Math.abs(x)<3 && z>-28) continue;
    place(grove,random()>.5?0x375934:0x668443,x,random()*4,z,4,3.8,1,angle,random()-.5,random());
  }
  for(let index=0;index<125;index++) {
    const angle = random()*Math.PI*2;
    const radius = 20+random()*25;
    const x = radius*Math.sin(angle), z = radius*Math.cos(angle);
    if (Math.abs(x)<16 && Math.abs(z)<18) continue;
    const height = 8+random()*13;
    place(trunks,wood,x,height*.33,z,.36,height*.78,.36,angle);
    for(let fork=0;fork<5;fork++) {
      const direction = random()*Math.PI*2;
      const root=new THREE.Vector3(x,height*(.31+fork*.065),z);
      const bend=root.clone().add(new THREE.Vector3(Math.sin(direction),1.85,Math.cos(direction)));
      const tip=new THREE.Vector3(x+3.1*Math.sin(direction),height-2,z+3.1*Math.cos(direction));
      limb(root,bend,.19);
      limb(bend,tip,.11);
      for(const side of [-1,1]){
        const twig=bend.clone().lerp(tip,.51);
        const end=tip.clone().add(new THREE.Vector3(side*1.73*Math.cos(direction),.77,-side*1.73*Math.sin(direction)));
        limb(twig,end,.055);
        place(grove,side>0?0x759639:0x48723b,end.x,end.y,end.z,2.7,1.96,1,direction,side*.47,.25);
      }
    }
    for(let branch=0;branch<12;branch++) {
      const bx=x+random()*7-3.5, by=height-random()*5, bz=z+random()*7-3.5;
      const shade = new THREE.Color().setHSL(.20+random()*.14,.47,.23+random()*.24);
      for(let tuft=0;tuft<6;tuft++) {
        place(grove,shade,bx+random()*3-1.5,by+random()*2-1,bz+random()*3-1.5,4.25,3.45,1,random()*6,random()*2-1,random());
      }
    }
  }
  for(let index=0;index<2400;index++) {
    const x=(random()>.5?1:-1)*(9.3+random()*5);
    const z=random()*34-17;
    if(Math.abs(z)<9.6) continue;
    place(grove,random()>.5?0x47632f:0x9eae40,x,random()*.55,z,1.28,1.1,1,random()*6,random(),random());
  }
  const litter = batch(new THREE.CircleGeometry(1,5),3200);
  for(let index=0;index<3200;index++) {
    const x = (random()>.5?1:-1)*(7.8+random()*2.2);
    const z = random()*32-16;
    place(litter,random()>.5?0xb39946:0x687334,x,.012,z,.068,.024,1,0,-Math.PI/2,random()*6);
  }
  for(let index=0;index<350;index++) {
    const x = random()*28-14;
    const z = 24+random()*3;
    place(grove,0x829c41,x,5+random()*5,z,3,2,1,random()*6,random(),random());
  }
  for(const side of [-1,1]) {
    for(let step=0;step<4;step++) {
      place(masonry,0x948e83,side*(8.92+step*.29),.075+step*.075,0,.32,.15+step*.15,3.8);
    }
    place(masonry,wood,side*10.51,.35,0,1.34,.16,21.6);
    place(masonry,wood,side*10.51,3.35,0,1.34,.19,21.6);
    for(let bay=0;bay<10;bay++) {
      place(masonry,wood,side*10.14,1.66,bay*2.35-10.575,.15,3.32,.16);
      place(masonry,0x81796e,side*10.14,.16,bay*2.35-10.575,.31,.32,.31);
    }
  }
  for(const y of [3.25,3.68,4]) place(frame,wood,0,y,-17.5,4.9,.25,1.45);
  tiledRoof(0,4.12,-17.5,1.7,5.8,true);
  function tiledRoof(cx,base,cz,span,length,gate) {
    const columns = Math.round(length/.205);
    const pitch = length/columns;
    for(let column=0;column<columns;column++) {
      const along = (column+.5)*pitch-length/2;
      const curl = .46*(2*along/length)**8;
      const x = gate?cx+along:cx;
      const z = gate?cz:cz+along;
      place(frame,0x233d42,x,base+span*.43+.16+curl*.35,z,gate?pitch+.01:.36,.34,gate?.36:pitch+.01);
      for(const side of [-1,1]) {
        const height = t=>base+span*.43*(1-t)**1.65+curl*(.35+.65*t);
        for(let row=0;row<6;row++) {
          const start = height(row/6), end = height((row+1)/6);
          const slope = Math.atan2(end-start,span/6)*side;
          const reach = side*(row+.5)*span/6;
          const width = Math.hypot(end-start,span/6)+.025;
          const px = gate?x:x+reach, pz = gate?z+reach:z;
          const y = (start+end)/2;
          const shade = new THREE.Color(0x24464c).multiplyScalar(.73+random()*.46);
          place(frame,shade,px,y,pz,gate?pitch+.007:width,.135,gate?width:pitch+.007,0,gate?-slope:0,gate?0:slope);
          place(tileset,0x34565b,px,y+.074,pz,.106,width,.106,0,gate?Math.PI/2-slope:0,gate?0:slope-Math.PI/2);
          if(row===5) place(frame,wood,px,y-.12,pz,gate?pitch:.32,.15,gate?.32:pitch);
        }
      }
    }
  }
  // Bracket sets, transoms and stone footings are separate breakable parts.
  for(const side of [-1,1]){
    for(let i=0;i<10;i++){
      const z=i*2.35-10.575;
      for(let j=0;j<3;j++){
        place(frame,j===1?0x815e40:wood,side*(10.14-.07*j),3.02+j*.105,z,.27+j*.16,.102,.36+j*.18);
      }
      place(frame,0x97795a,side*10.14,.36,z,.186,.06,.19);
      place(frame,0x8c8276,side*10.14,.08,z,.4,.15,.41);
    }
    for(let i=0;i<10;i++){
      const z=(i-4.5)*2.1;
      for(let j=0;j<9;j++) place(frame,wood,side*10.6,3.155,z-.91+.23*j,.078,.26,.038);
      for(const y of [2.26,2.77]) place(frame,0x72513a,side*10.62,y,z,.082,.048,2.08);
      place(frame,0x826341,side*9.86,.467,z,.07,.07,2.08);
    }
    for(let j=0;j<4;j++){
      place(frame,0x785337,side*1.72,3.08+j*.14,-17.5,.51+.23*j,.12,1.43+j*.12);
      for(const dz of [-.69,.69]) place(frame,0xa48454,side*(1.72+.1*j),3.07+j*.14,-17.5+dz,.12,.082,.24);
    }
    for(const z of [-13,-7,7,13]){
      const x=side*8.75;
      for(const d of [-1,1]){
        for(const y of [1.18,1.33]){
          place(frame,wood,x+.221*d,y,z,.038,.027,.41);
          place(frame,wood,x,y,z+.221*d,.41,.027,.038);
        }
        place(frame,wood,x+.225*d,1.28,z,.029,.44,.026);
        place(frame,wood,x,1.28,z+.225*d,.026,.44,.029);
      }
      for(let k=0;k<4;k++) place(frame,0x496062,x,1.612+k*.039,z,.76-.107*k,.049,.76-.107*k);
      place(frame,0x797267,x,.33,z,.394,.095,.395);
    }
  }
  const moss = batch(new THREE.CircleGeometry(1,5),2400);
  compound.add(moss);
  for(let index=0;index<2400;index++) {
    const x = Math.round(random()*18-9);
    const z = random()*32-16;
    if(Math.abs(x)<6 && random()<.84) continue;
    place(moss,random()<.5?0x71843b:0x9e963a,x+random()*.08-.04,.008,z,.025,.055,1,0,-Math.PI/2,random()*6);
  }
  const surface = document.createElement('canvas');
  for(let index=0;index<1600;index++) {
    const x = random()*50-25;
    const y = random()*10;
    const z = -21-random()*17;
    if(Math.abs(x)<2.8 && y<4 && z>-33) continue;
    const shade = new THREE.Color().setHSL(.21+random()*.12,.5,.18+random()*.33);
    place(grove,shade,x,y,z,3.8,2.6,1,random()*2-1,random()-.5,random());
  }
  surface.width = surface.height = 512;
  const paint = surface.getContext('2d');
  paint.fillStyle = '#fff';
  paint.fillRect(0,0,512,512);
  for(let index=0;index<39000;index++) {
    const size = 1+random()**9*46;
    paint.fillStyle = 'rgba(62,43,32,'+random()*.22/Math.sqrt(size)+')';
    paint.fillRect(random()*512,random()*512,size,size*.6);
  }
  for(let index=0;index<600;index++) {
    const x = random()*512, y = random()*512;
    const stain = paint.createRadialGradient(x,y,0,x,y,random()*48+3);
    stain.addColorStop(0,'rgba(49,44,37,.043)');
    stain.addColorStop(1,'rgba(64,55,48,0)');
    paint.fillStyle = stain;
    paint.fillRect(x-52,y-52,104,104);
  }
  const grain = new THREE.CanvasTexture(surface);
  frame.material.map = grain;
  masonry.material.map = grain;
  trunks.material.map = grain.clone();
  trunks.material.map.wrapS=trunks.material.map.wrapT=THREE.RepeatWrapping;
  trunks.material.map.repeat.set(5,1.4);
  trunks.material.bumpMap=trunks.material.map;
  trunks.material.bumpScale=.035;
  grain.colorSpace = THREE.SRGBColorSpace;
  grain.anisotropy = 8;
  const slab=new RoundedBoxGeometry(1,.21,1,1,.014).scale(1,1/.21,1);
  const paving = batch(slab,1800,{map:grain,bumpMap:grain,bumpScale:.012,roughness:.72});
  // Object-local wear follows each board and slab when the courtyard breaks.
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  tileset.material.roughness=.36;
  tileset.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 pos=(vec4(-vViewPosition,1.)*viewMatrix).xyz+cameraPosition;
      float patina=texture2D(map,pos.xz*.19).g*.64+texture2D(map,pos.xz*.85).g*.36;
      float lichen=1.-smoothstep(.47,.67,patina);
      diffuseColor.rgb=mix(diffuseColor.rgb*1.38,vec3(.21,.22,.07),lichen*.7);
    `);
  };
  tileset.material.map=grain;
  for(const mesh of [frame,paving,masonry]){
    const stone=mesh!==frame;
    if(mesh===frame)mesh.material.emissive.setRGB(.005,.003,.001);
    mesh.material.customProgramCacheKey=()=>stone?'stone-wear':'timber-wear';
    mesh.material.onBeforeCompile=shader=>{
      const vary='varying vec3 localSize, localPoint; varying float grainSeed;\n';
      shader.vertexShader=vary+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        localSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        localPoint=position*localSize;
        grainSeed=fract(float(gl_InstanceID)*.618034);
      `);
      shader.fragmentShader=vary+shader.fragmentShader.replace('#include <map_fragment>',`
        vec2 faceUV=vMapUv;
        vec2 edgeDist=min(faceUV,1.-faceUV);
        float edge=min(edgeDist.x,edgeDist.y);
        vec2 coord=localPoint.xz+localPoint.y*vec2(.41,.83)+grainSeed*9.;
        float stain=texture2D(map,coord*.52).g;
        float fleck=texture2D(map,coord*2.35).g;
        ${stone?`
          float joint=1.-smoothstep(.002,.036,edge+.028*(fleck-.6));
          float moss=joint*(1.-smoothstep(.32,.68,stain));
          float wash=texture2D(map,coord*.24).r;
          diffuseColor.rgb*=clamp(.06+.62*stain+.31*fleck+.33*wash,.39,1.19)*(1.-.48*joint);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.078,.096,.033),moss*.71);
        `:`
          bool timber=diffuseColor.r<.26 && diffuseColor.r>diffuseColor.b*1.25;
          bool upright=localSize.y>max(localSize.x,localSize.z);
          float along=upright?localPoint.y:localPoint.x+localPoint.z;
          float across=upright?localPoint.x+localPoint.z:localPoint.y;
          float fibre=texture2D(map,vec2(along*.23,across*4.+.033*stain)+grainSeed).g;
          float wear=1.-smoothstep(.0,.051,edge);
          if(diffuseColor.r>.95 && diffuseColor.g<.7)totalEmissiveRadiance+=vec3(.84,.38,.085);
          if(timber){
            diffuseColor.rgb*=vec3(1.48,1.31,1.19)*(.38+.81*fibre+.28*stain);
            diffuseColor.rgb+=vec3(.041,.024,.011)*wear*fleck;
          }else{
            float base=1.-smoothstep(.0,.68,localPoint.y+.5*localSize.y+.54*(fleck-.6));
            float chips=1.-smoothstep(.44,.55,stain*.57+fleck*.43);
            diffuseColor.rgb*=.47+.39*stain+.23*fleck-.19*wear;
            diffuseColor.rgb*=1.-base*(.24+.49*chips);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.156,.095),base*chips*.55);
          }
        `}
      `);
    };
  }
  const sweptStone=splitPaver().map(({geometry,dx,dz})=>{
    const mesh=batch(geometry,1280,{map:grain,flatShading:true});
    mesh.frustumCulled=false;
    return {mesh,dx,dz};
  });
  compound.add(frame,masonry,litter);
  // Stagger the undergrowth along the road instead of ending at a flat wall.
  for(let n=0;n<460;n++){
    const side=n%2?1:-1,z=-18.7-((n*.618034)%1)*22;
    const x=side*(2.25+3.1*((n*.2331)%1));
    place(grove,n%5?0x476634:0x9aaf49,x,.17+.39*Math.sin(n*2.39),z,1.63,.98,1,n*.81,.38,.28);
  }
  for(const side of [-1,1]) for(let i=0;i<7;i++){
    const x=side*(3.46+.47*Math.sin(i)),z=-20.8-i*3;
    const root=new THREE.Vector3(x,0,z), fork=new THREE.Vector3(x+.2,4.7,z+.36);
    limb(root,fork,.27);
    limb(fork,new THREE.Vector3(x+1.6,8,z+1.3),.15);
    limb(fork,new THREE.Vector3(x-1.6,9,z-.64),.13);
    for(let n=0;n<8;n++)place(grove,n%3?0x487437:0x869f3a,x+2*Math.cos(n),7+.72*Math.sin(n*2.21),z+2*Math.sin(n),3.7,2.4,1,n,.38,n*.32);
  }
  const path = batch(box,90,{map:grain});
  for(let index=0;index<20;index++) {
    for(let column=-2;column<2;column++) place(path,0xb5a18a,column+.5,-.13,-21.5-index,.986,.2,.984);
  }
  const broken = batch(rock,4400,{flatShading:true,map:grain});
  const pit = new THREE.PlaneGeometry(100,100,200,200).rotateX(-Math.PI/2);
  const soil = new THREE.Mesh(pit,new THREE.MeshStandardMaterial({color:0x624631,flatShading:true,map:grain.clone()}));
  soil.material.map.wrapS = soil.material.map.wrapT = THREE.RepeatWrapping;
  soil.material.map.repeat.set(28,28);
  soil.receiveShadow = true;
  scene.add(soil);
  const smooth = THREE.MathUtils.smoothstep;
  const tiles = [];
  for(let x=-15.5;x<16;x++) for(let z=-20.5;z<19;z++) {
    const distance = Math.hypot(x+.7,z-3)+random()*.84;
    const tone = new THREE.Color(0xffe6d3).multiplyScalar((.76+random()*.28)*(1-.4*THREE.MathUtils.smoothstep(Math.abs(x),7,10)));
    const bearing = Math.atan2(x+.7,3-z);
    const radius = Math.hypot(x+.7,z-3);
    const track = 10.1+4*Math.cos(bearing)**4;
    tiles.push({x,z,distance,tone,twist:random()-.5,drop:depth(x,z),
      phase:bearing<0?bearing+Math.PI*2:bearing,
      offset:Math.abs(radius-track),radius});
  }
  function depth(x,z) {
    const distance = Math.hypot(x,z);
    const island = Math.hypot(x+.7,z-3);
    const noise = Math.sin(x*5+z)*.34+Math.cos(z*4-x)*.45+Math.sin(z*1.7+x*.73)*.51;
    const rim=Math.hypot(x,z*1.08)+noise*.73;
    return smooth(island+noise*.32,1.43,2.74)*(1-smooth(rim,13.4,16.75))*(5.8+noise);
  }
  const points = pit.attributes.position;
  const depths = Float32Array.from({length:points.count},(_,index)=>depth(points.getX(index),points.getZ(index)));
  const field = [];
  const colors = new THREE.BufferAttribute(new Float32Array(points.count*3).fill(1),3);
  pit.setAttribute('color',colors);
  soil.material.vertexColors = true;
  for(let i=0;i<points.count;i++){
    points.setY(i,-.07);
    if(!depths[i]) continue;
    const x=points.getX(i)+.7, z=3-points.getZ(i);
    const radius=Math.hypot(x,z), angle=Math.atan2(x,z);
    const separation=Math.abs(radius-10.1-4*Math.cos(angle)**4);
    const phase=angle<0 ? angle+Math.PI*2 : angle;
    field.push({i,radius,phase:phase+separation*.06,cut:1-smooth(separation,2.3,4.4)});
  }
  function excavate(amount,sweep){
    for(const {i,radius,phase,cut} of field){
      const local=cut*smooth(sweep-phase,.03,.69);
      const wave=smooth(amount*26-radius,-.8,2.7)*smooth(amount,0,.1);
      const d=depths[i]*Math.max(wave,local*.76);
      points.setY(i,-.07-d);
      const shade=1-.38*smooth(d,.1,6.6);
      colors.setXYZ(i,shade,shade,shade*(1+.35*local));
    }
    colors.needsUpdate = points.needsUpdate = true;
    pit.computeVertexNormals();
  }
  const wreck = batch(box,420,{map:grain});
  for(let index=0;index<640;index++) {
    const angle = random()*Math.PI*2, radius = 2+random()*18;
    const x = Math.cos(angle)*radius, z = Math.sin(angle)*radius;
    if(Math.hypot(x+.7,z-3)<2.5) continue;
    const size = .09+random()**2*.98;
    const y = -depth(x,z);
    place(broken,random()<.5?0x493326:0x927c68,x,y,z,size,size*.68,size*.81,angle,random());
    if(index<400) {
      const timber = index%3===0;
      place(wreck,timber?wood:index%2?roof:0xb5a28a,x,y+.18,z,timber?3.5:1,.17,timber?.19:.85,angle,random(),random());
    }
  }
  const parts = [frame,masonry,tileset].map(mesh=>{
    mesh.frustumCulled = false;
    const initial = mesh.instanceMatrix.array.slice();
    const phases = Array.from({length:mesh.count},(_,index)=>{
      mesh.getMatrixAt(index,matrix.matrix);
      matrix.matrix.decompose(matrix.position,matrix.quaternion,matrix.scale);
      const {x,z} = matrix.position;
      if((z<-17 && Math.abs(x)>3.6)||(Math.abs(x)>14.9 && z<-8.8 && matrix.position.y<2.8)){
        return null;
      }
      const angle = Math.atan2(x+.7,3-z);
      return {angle:angle<-.22?angle+2*Math.PI:angle,delay:random()*.19,origin:matrix.position.clone(),scale:matrix.scale.clone(),rotation:matrix.quaternion.clone()};
    });
    return {mesh,initial,phases};
  });
  const spin = new THREE.Quaternion();
  const axis = new THREE.Vector3(.5,1,.4).normalize();
  const lintel = new THREE.Vector3(0,4.12,-17.5);
  const tumble = new THREE.Euler();
  function fracture(sweep) {
    const fall=smooth(sweep,.08,1.12);
    const tilt=spin.setFromEuler(tumble.set(.24*fall,.18*fall,-.31*fall)).clone();
    for(const {mesh,initial,phases} of parts) {
      mesh.instanceMatrix.array.set(initial);
      if(sweep>=0) phases.forEach((part,index)=>{
        if(!part) return;
        const {angle,delay,origin,scale,rotation}=part;
        if(Math.abs(origin.x)<3.1 && origin.z<-15.6 && origin.y>=3.2){
          matrix.position.copy(origin).sub(lintel).applyQuaternion(tilt).add(lintel);
          matrix.position.y-=2.74*fall-.22*Math.sin(Math.PI*fall);
          matrix.position.z+=.81*fall;
          matrix.quaternion.copy(tilt).multiply(rotation);
          matrix.scale.copy(scale);
          matrix.updateMatrix();
          mesh.setMatrixAt(index,matrix.matrix);
          return;
        }
        // The leading edge of Blue reaches the outer bays before its centre.
        const age = sweep-angle-delay+.23*smooth(Math.abs(origin.x),6,10);
        if(age<=0) return;
        if(age>1.3) {
          mesh.instanceMatrix.array.fill(0,index*16,index*16+16);
          return;
        }
        const pull = smooth(age,0,1.3);
        matrix.position.copy(origin);
        const reach = 10.1+4*Math.cos(sweep)**4;
        matrix.position.x += (Math.sin(sweep)*reach-.7-origin.x)*pull;
        matrix.position.z += (3-Math.cos(sweep)*reach-origin.z)*pull;
        matrix.position.y += (1.2+delay*19)*Math.sin(age*2.42)+pull*(2.5-origin.y);
        matrix.scale.copy(scale).multiplyScalar(1-pull);
        matrix.quaternion.copy(rotation).multiply(spin.setFromAxisAngle(axis,age*(index%9-4)));
        matrix.updateMatrix();
        mesh.setMatrixAt(index,matrix.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  for(let i=0;i<1900;i++){
    const a=random()*Math.PI*2, center=i<310;
    const r=center?1.54+random()*.72:13.1+random()*3.8;
    const x=Math.cos(a)*r-(center?.7:0),z=Math.sin(a)*r/(center?1:1.08)+(center?3:0);
    const y=-depth(x,z);
    const size=(.07+random()**2*.63)*(center?.46:1);
    place(broken,y>-.65?0xb5a798:random()<.5?0x453123:0x796354,
      x,y-.08,z,size,size*.74,size*.67,a,random());
  }
  for(let i=0;i<1450;i++){
    const theta=i*2.39996,center=i<370;
    const h=random(),r=(center?1.54+h:16.5-h*2.9)+.32*Math.sin(theta*7)+random()*.23;
    const x=r*Math.cos(theta)-(center?.7:0),z=r*Math.sin(theta)/(center?1:1.08)+(center?3:0);
    const size=(.11+.68*random()**2)*(center?.56:1);
    const y=-.29-h*5.45;
    const tone=new THREE.Color(i%3?0x674736:0x887563).multiplyScalar(1-.68*h);
    place(broken,tone,x,y,z,size,size*(.58+random()*.61),size*1.35,theta,.2*random(),.2*Math.sin(theta));
  }
  // The casting ring and the floor share the same tile records, even on a seek.
  const sources = tiles.filter(t=>t.radius>2.05 && t.radius<5.9)
    .sort((a,b)=>a.twist-b.twist).slice(0,42);
  sources.forEach((tile,i)=>{
    tile.release=.09+.26*(tile.radius-2)+.55*((i*17)%42)/42;
  });
  sources.sort((a,b)=>a.release-b.release);
  const gravel=batch(rock,sources.length*24,{map:grain,flatShading:true});
  for(const {x,z} of sources){
    for(let i=0;i<24;i++){
      const side=i%4, edge=(side<2?-1:1)*(.38+random()*.1);
      const along=random()-.5, size=.022+.085*random()**2;
      place(gravel,i%3?0x867869:0x544437,x+(side%2?edge:along),-.067,z+(side%2?along:edge),
        size,size*.44,size*.78,random()*6,random()*.24);
    }
  }
  let lastAmount = -1, lastSweep = -1, lastReleased = -1;
  function damage(amount,sweep=amount?8:-1,seconds=amount||sweep>=0?Infinity:0) {
    let released=0;
    while(released<sources.length && sources[released].release<=seconds) released++;
    const terrainChanged=amount!==lastAmount || sweep!==lastSweep;
    if(!terrainChanged && released===lastReleased) return;
    if(terrainChanged){
      fracture(sweep);
      excavate(amount,sweep);
    }
    lastReleased=released;
    gravel.count=released*24;
    gravel.position.y=-7*smooth(amount,.04,.32);
    gravel.visible=released>0 && amount<.32;
    gravel.frustumCulled=false;
    lastSweep=sweep;
    compound.visible = true;
    litter.visible = moss.visible = amount<.2;
    paving.count = 0;
    for(const {mesh} of sweptStone) mesh.count=0;
    for (const {x,z,distance,tone,twist,phase,offset,radius,drop,release} of tiles) {
      if(release!==undefined && seconds>=release) continue;
      const age = sweep-phase+.12-offset*.06;
      if(age>0 && offset<3.6+twist && radius>4) {
        if(age<.88) {
          const reach = 10.1+4*Math.cos(sweep)**4;
          const yaw=Math.round(twist*4)*Math.PI/2;
          for(const [i,{mesh,dx,dz}] of sweptStone.entries()){
            const seed=twist*173+i*2.4;
            const pull=smooth(age,0,.73+.14*Math.sin(seed));
            const arc=Math.sin(pull*Math.PI);
            const size=1-smooth(pull,.52,1);
            const lift=pull*2.45+(.95+.73*Math.sin(seed*3)+.58*twist)*arc;
            const px=x+dx*Math.cos(yaw)+dz*Math.sin(yaw);
            const pz=z+dz*Math.cos(yaw)-dx*Math.sin(yaw);
            const spin=age*smooth(age,0,.17);
            place(mesh,tone,px+(reach*Math.sin(sweep)-.7-px)*pull+.85*arc*Math.sin(seed),lift-.105,
              pz+(3-reach*Math.cos(sweep)-pz)*pull+.85*arc*Math.cos(seed),
              size,size,size,yaw+spin*7*Math.cos(seed),spin*5,spin*9*Math.sin(seed));
          }
        }
        continue;
      }
      const wave = smooth(amount*26-distance,-1.2,2.4)*smooth(amount,0,.1);
      const tip = wave*smooth(drop,.04,1.5);
      const lift = Math.sin(wave*Math.PI)*smooth(drop,0,1.2);
      const size = .987*(1-(.52+twist*.42)*tip);
      const shift = tip*(.14+twist*.5);
      const color=tip>0?tone.clone().multiplyScalar(1-tip*.68):tone;
      place(paving,color,x+shift,-.105-drop*wave+lift*(1.55+twist)+tip*.07,z-shift,
        size,.21,size,Math.round(twist*4)*Math.PI/2+tip*twist,(tip+lift)*twist*2,(tip+lift)*.52);
    }
    paving.instanceMatrix.needsUpdate = paving.instanceColor.needsUpdate = true;
    for(const {mesh} of sweptStone){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
    if(amount===lastAmount) return;
    lastAmount = amount;
    wreck.position.y = broken.position.y = (amount-1)*9;
    wreck.visible = broken.visible = amount>.7;
  }
  return {damage,sources,grain};
}
