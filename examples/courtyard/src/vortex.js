import * as THREE from 'three';

export function splitPaver(){
  const perimeter=[[-.4935,-.4935],[-.12,-.4935],[.4935,-.4935],[.4935,.09],
    [.4935,.4935],[.14,.4935],[-.4935,.4935],[-.4935,-.07]];
  // Adjacent shards share their fracture line when still resting in the floor.
  const cracks=perimeter.map(([x,z],i)=>[.29,.49,.74].map((t,j)=>{
    const kink=Math.sin(i*12.3+j*4.54)*.078;
    return [.046+(x-.046)*t-z*kink,-.036+(z+.036)*t+x*kink];
  }));
  return perimeter.map(([x,z],i)=>{
    const [u,v]=perimeter[(i+1)%8];
    const shape=new THREE.Shape();
    shape.moveTo(.046,-.036);
    for(const point of cracks[i]) shape.lineTo(...point);
    shape.lineTo(x,z);
    shape.lineTo(u,v);
    for(const point of [...cracks[(i+1)%8]].reverse()) shape.lineTo(...point);
    shape.closePath();
    const dx=(x+u+.046)/3, dz=(z+v-.036)/3;
    const geometry=new THREE.ExtrudeGeometry(shape,{depth:.21,bevelEnabled:false})
      .translate(-dx,-dz,-.105).rotateX(Math.PI/2);
    const {position,normal,uv}=geometry.attributes;
    for(let j=0;j<position.count;j++){
      if(Math.abs(normal.getY(j))>.99)
        uv.setXY(j,.5+(position.getX(j)+dx)/.987,.5-(position.getZ(j)+dz)/.987);
    }
    return {geometry,dx,dz};
  });
}

export function vortex(scene,sources,grain,mist) {
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms:{clock:{value:0},power:{value:0}},
    vertexShader:`
      varying vec2 plane;
      void main(){
        plane = position.xy;
        vec4 center = modelViewMatrix[3];
        center.xy += plane * length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader:`
      varying vec2 plane;
      uniform float clock, power;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p = plane;
        float r = length(p);
        float angle = atan(p.y,p.x);
        float spiral = angle + 1.18*log(.09+r) - clock*2.6;
        vec2 q=vec2(cos(spiral),sin(spiral))*r*9.;
        float vapor=.53*noise(q+clock*.8)+.3*noise(q*2.3-clock)+.17*noise(q*5.8);
        float d=r+.29*(vapor-.5);
        float caustic=smoothstep(.35,.76,vapor+.11*sin(spiral*4.+r*19.));
        vec3 light=vec3(.001,.043,1.)*(.45+caustic)*exp(-d*4.8)*3.;
        light+=vec3(.002,.68,1.7)*(.3+caustic*2.)*exp(-d*d*18.);
        light+=vec3(.06,1.1,1.65)*smoothstep(.56,.82,vapor)*(1.-smoothstep(.08,.38,r));
        float early=1.-smoothstep(-1.5,-1.,clock)+smoothstep(2.4,2.9,clock)*(1.-smoothstep(4.46,4.7,clock));
        float launch=smoothstep(6.05,6.27,clock)*(1.-smoothstep(6.85,7.01,clock));
        early=max(early,launch);
        if(early>0.){
          float tongues=noise(1.7*q+vec2(.3,clock))*.63+.37*noise(q*4.2);
          float edge=r+.37*(tongues-.52)+.052*sin(spiral*7.+14.*vapor);
          float shell=1.-smoothstep(.26,.32,edge);
          float fleck=smoothstep(.55,.65,vapor+.18*sin(spiral*6.-r*14.));
          float core=1.-smoothstep(.08,.14,edge);
          vec3 flame=vec3(.001,.036,1.)*exp(-d*3.6)*2.1;
          flame+=vec3(.0,.48,1.1)*shell*(.31+1.66*fleck);
          flame+=vec3(.05,1.55,1.16)*core*(1.1+.5*sin(clock*32.));
          flame+=vec3(.0,.44,.94)*fleck*exp(-abs(edge-.36)*23.);
          light=mix(light,flame,early);
        }
        // A turbulent updraft only during ignition. The travelling core
        // keeps its original light field, with no second rotating shell.
        float build=smoothstep(-5.34,-5.06,clock)*(1.-smoothstep(-1.28,-.85,clock));
        if(build>0.){
          float t=clock*6.4;
          vec2 bend=vec2(.31*sin(t*1.7),.26*cos(t*1.13));
          vec2 plume=p*vec2(9.,5.8)+bend-vec2(.21*sin(t*4.),t);
          float drift=noise(plume*.68+vec2(t*.3,0.));
          plume.x+=1.95*(drift-.5);
          float flame=.58*noise(plume)+.28*noise(plume*2.35-vec2(.5*t,t))+.14*noise(plume*5.);
          float edge=r+.58*(flame-.51)-.15*max(p.y,0.)+.036*sin(5.*t+6.*drift);
          float shell=1.-smoothstep(.243,.266,edge);
          float ember=smoothstep(.57,.72,drift)*(1.-smoothstep(.31,.52,edge));
          float hot=1.-smoothstep(.08,.14,.56*edge+.44*r);
          vec3 fire=vec3(.001,.022,1.22)*exp(-r*4.);
          fire+=vec3(.0,.21,1.27)*shell+vec3(.0,.74,.58)*(ember+.83*(1.-smoothstep(.145,.162,edge)));
          fire+=vec3(.39,1.37,1.07)*hot;
          // Sharp cobalt gaps and torn, cyan tongues of changing lengths.
          float strand=angle+2.7*r+.57*sin(1.6*t+r*8.)+.31*drift;
          vec2 flow=vec2(cos(strand),sin(strand))*vec2(7.,6.);
          float flicker=noise(flow+vec2(r*6.-t,1.5*t));
          float tear=r-.15*sin(strand*5.-t*1.7)-.32*(flicker-.46);
          float spur=1.-smoothstep(.32,.346,tear+.13*(flame-.5));
          float vein=1.-smoothstep(.034,.052,abs(tear-.33));
          float burst=.83+.17*sin(t*3.5);
          fire*=.13+.47*shell;
          fire+=vec3(.001,.036,1.35)*(spur+vein)*burst;
          fire+=vec3(.0,1.24,.88)*spur*smoothstep(.42,.54,flame)*burst;
          fire+=vec3(.04,1.41,.84)*vein*ember;
          fire+=vec3(.65,1.8,1.32)*hot*burst;
          light=mix(light,fire,build);
        }
        gl_FragColor = vec4(light,power*(1.-smoothstep(.75,1.,r)));
      }`
  });
  const orb = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  scene.add(orb);
  const pressure=Array.from({length:32},(_,i)=>{
    const cloud=new THREE.Sprite(new THREE.SpriteMaterial({
      map:mist,color:i%3===0?0xc1def2:0xb1b5df,depthWrite:false,transparent:true
    }));
    cloud.material.rotation=i*2.39;
    scene.add(cloud);
    return cloud;
  });
  // Eight matching prisms tessellate a slab. Their local origins are the
  // centroids so each fragment tumbles about its own centre after separation.
  const stone = new THREE.MeshStandardMaterial({map:grain,roughness:.94,flatShading:true});
  const bounce={value:0};
  const charge={value:0},attractor={value:new THREE.Vector3()};
  stone.onBeforeCompile=shader=>{
    shader.uniforms.uBounce=bounce;
    shader.uniforms.uCharge=charge;
    shader.uniforms.uAttractor=attractor;
    shader.fragmentShader='uniform float uBounce,uCharge; uniform vec3 uAttractor;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      float rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
      float skyLight=.54+.46*inverseTransformDirection(normal,viewMatrix).y;
      outgoingLight+=uBounce*vec3(.11,.29,.51)*(.04+.28*skyLight+.23*rim);
      vec3 source=(viewMatrix*vec4(uAttractor,1.)).xyz+vViewPosition;
      float lit=dot(normal,normalize(source));
      float key=smoothstep(.15,.23,lit);
      float edge=smoothstep(.62,.95,lit)*(.6+rim);
      float rangeToCore=length(source);
      float scatter=exp(-rangeToCore*1.35);
      vec3 shade=mix(vec3(.057,.025,.048),vec3(.22,.15,.22),key)*(.43+skyLight);
      vec3 glint=vec3(.92,.9,1.15)*edge/(.47+dot(source,source)*.32);
      vec3 fill=vec3(.04,.21,.51)*scatter+.32*vec3(.24,.28,.66)*smoothstep(3.,5.,vViewPosition.z);
      outgoingLight=mix(outgoingLight,fill+shade+glint+diffuseColor.rgb*(.25+.51*key),uCharge);
      #include <opaque_fragment>`);
  };
  const pieces=splitPaver().map(({geometry,dx,dz})=>{
    const mesh=new THREE.InstancedMesh(geometry,stone,sources.length);
    mesh.frustumCulled=false;
    mesh.castShadow=mesh.receiveShadow=true;
    scene.add(mesh);
    return {mesh,dx,dz};
  });
  const puffs=sources.map(({x,z},i)=>{
    const puff=new THREE.Sprite(new THREE.SpriteMaterial({map:mist,color:0xbbafa0,depthWrite:false}));
    puff.material.rotation=i*2.39;
    puff.position.set(x,0,z);
    scene.add(puff);
    return puff;
  });
  const smooth=THREE.MathUtils.smoothstep;
  const tint=new THREE.Color();
  const start=new THREE.Vector3();
  const palette=[0x475576,0x948f88,0xb7b6ac,0x36405b,0x746d67].map(c=>new THREE.Color(c));
  const piece = new THREE.Object3D();
  const streaks = new THREE.BufferGeometry();
  const paths = new THREE.BufferAttribute(new Float32Array(48*20*6),3);
  streaks.setAttribute('position',paths);
  const trails = new THREE.LineSegments(streaks,new THREE.LineBasicMaterial({color:0x65bdff,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));
  trails.frustumCulled = false;
  scene.add(trails);
  const ribbons = new THREE.BufferGeometry();
  const ribbonPoints=new THREE.BufferAttribute(new Float32Array(6*49*2*3),3);
  ribbons.setAttribute('position',ribbonPoints);
  const faces=[];
  const ribbonUV=[];
  for(let i=0;i<6;i++) for(let j=0;j<=48;j++) ribbonUV.push(j/48,0,j/48,1);
  ribbons.setAttribute('uv',new THREE.Float32BufferAttribute(ribbonUV,2));
  for(let i=0;i<6;i++) for(let j=0;j<48;j++){
    const k=(i*49+j)*2;
    faces.push(k,k+1,k+2,k+1,k+3,k+2);
  }
  ribbons.setIndex(faces);
  const wind=new THREE.Mesh(ribbons,new THREE.ShaderMaterial({
    uniforms:{intensity:{value:0},gust:{value:0},clock:{value:0}},
    vertexShader:`
      varying vec2 coord;
      varying float rangeZ;
      void main(){
        coord=uv;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        rangeZ=-mv.z;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying float rangeZ;
      uniform float intensity,gust,clock;
      void main(){
        float s=coord.x*31.-clock*7.;
        float wave=.11*sin(s)+.05*sin(2.4*s+3.*coord.y)+.025*sin(5.3*s);
        float edge=abs(coord.y*2.-1.+wave*gust);
        float seam=.18*(1.-smoothstep(.015,.074,abs(edge-.85)));
        float band=1.-smoothstep(.24,1.,edge);
        float blade=.84*(1.-smoothstep(.31,.91,edge))+.3*seam;
        float a=mix(band,blade,gust)*sin(coord.x*3.14159);
        a*=smoothstep(.18,.85,rangeZ);
        vec3 light=mix(vec3(1.,1.45,1.9),vec3(.11,.47,1.),edge);
        gl_FragColor=vec4(mix(light,vec3(1.43,1.31,1.16),gust),intensity*a);
      }`,
    side:THREE.DoubleSide,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false
  }));
  wind.frustumCulled=false;
  wind.material.forceSinglePass=true;
  scene.add(wind);
  function spiral(center,time,power){
    const draw=smooth(time,1.41,1.97)*(1-smooth(time,2.45,2.94));
    const prelude=smooth(time,-8.32,-7.76)*(1-smooth(time,-4.47,-4.06));

    wind.visible=prelude>0 || (power>0 && draw>0);
    if(!wind.visible) return;
    const crossing=smooth(time,-7.77,-7.37)*(1-smooth(time,-7.21,-6.88));
    wind.material.uniforms.intensity.value=(draw*(.25+.54*smooth(time,.1,1)))*power+(.39+.38*crossing)*prelude;
    wind.material.uniforms.gust.value=prelude;
    wind.material.uniforms.clock.value=time;
    wind.position.copy(center);
    if(prelude)wind.position.set(-.7,1.85+.36*smooth(time,-8.1,-7.2)-.46*smooth(time,-6.45,-5.7),3);
    for(let i=0;i<6;i++){
      const pitch=.69*Math.sin(i*2.39+time);
      for(let j=0;j<=48;j++){
        const t=j/48;
        const theta=time*(3.25+.23*i)+i*2.4-t*(2.2+i*.28);
        const radius=(.44+t*(2.42+.2*i))*(.36+.64*smooth(time,.47,1.84)+.14*prelude);
        const x=radius*Math.sin(theta),z=radius*Math.cos(theta);
        const y=-radius*(.29+.17*Math.sin(i*14))+pitch*z;
        const width=(i%3===0?.29:.088)*Math.sin(t*Math.PI)**.78*(.62+t)*(1-.39*prelude);
        const k=(49*i+j)*2;
        ribbonPoints.setXYZ(k,x-width*Math.sin(theta),y+width,z-width*Math.cos(theta));
        ribbonPoints.setXYZ(k+1,x+width*Math.sin(theta),y-width,z+width*Math.cos(theta));
      }
    }
    ribbonPoints.needsUpdate=true;
  }
  const motes=new THREE.BufferGeometry();
  const dust=new THREE.BufferAttribute(new Float32Array(680*3),3);
  motes.setAttribute('position',dust);
  const sparks=new THREE.Points(motes,new THREE.PointsMaterial({
    color:0xa7ddff,size:.023,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
  }));
  sparks.frustumCulled=false;
  scene.add(sparks);
  const rayData=new THREE.BufferAttribute(new Float32Array(17*3*3),3);
  const rays=new THREE.BufferGeometry();
  rays.setAttribute('position',rayData);
  const flash=new THREE.Mesh(rays,new THREE.MeshBasicMaterial({
    color:0xfffaff,transparent:true,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending
  }));
  flash.frustumCulled=false;
  flash.material.forceSinglePass=true;
  scene.add(flash);
  function scintillate(center,time,power){
    const pulse=smooth(time,2.79,3.04)*(1-smooth(time,4.14,4.38));
    flash.visible=pulse>0 && power>0;
    if(flash.visible){
      flash.position.copy(center);
      flash.material.opacity=.87*pulse;
      for(let i=0;i<17;i++){
        const t=(time*(1.9+i%4*.53)+i*.618)%1;
        const a=i*2.39996+time*.37, b=Math.acos(1-2*((i*.38197+.31)%1));
        const extent=.24+3.1*t, thickness=.127*Math.sin(Math.PI*t);
        const tip=piece.position.setFromSphericalCoords(extent,b,a);
        rayData.setXYZ(i*3,tip.x,tip.y,tip.z);
        for(let s=0;s<2;s++){
          const w=(s*2-1)*thickness;
          rayData.setXYZ(i*3+1+s,tip.x*.29+w*Math.cos(a),tip.y*.29,tip.z*.29-w*Math.sin(a));
        }
      }
      rayData.needsUpdate=true;
    }
    sparks.visible=power>0 && time>.61 && time<4.6;
    if(!sparks.visible)return;
    sparks.position.copy(center);
    sparks.material.opacity=power*smooth(time,.61,1.8)*(1-smooth(time,4.1,4.6))*(.44+.51*pulse);
    for(let i=0;i<dust.count;i++){
      const a=i*2.39996+time*(1.15+.09*(i%9));
      const r=(.42+3.39*(1-(i*.75488+time*.36)%1))*power;
      const p=piece.position.setFromSphericalCoords(r,Math.acos(1-2*((i*.56984)%1)),a);
      dust.setXYZ(i,p.x,p.y,p.z);
    }
    dust.needsUpdate=true;
  }
  return (center,time,power)=>{
    scintillate(center,time,power);
    spiral(center,time,power);
    orb.position.copy(center);
    const pressureWave=smooth(time,2.27,2.93)*(1-smooth(time,4.29,4.59))*power;
    pressure.forEach((s,i)=>{
      s.visible=pressureWave>.001;
      if(!s.visible)return;
      const phase=i*2.39996+.57*time;
      const radius=3.45+.56*Math.sin(phase*2.+time);
      s.position.setFromSphericalCoords(radius,.63+.84*((i*.618)%1),phase).add(center);
      s.scale.setScalar(3.2+1.6*Math.cos(phase+time));
      s.material.opacity=pressureWave*(.42+.2*Math.cos(phase*3.));
      s.material.rotation=phase*.22;
    });
    orb.visible = power>0;
    const growth = THREE.MathUtils.smoothstep(time,0,3);
    orb.scale.setScalar(.17+.105*smooth(time,-5.66,-4.74)+1.55*smooth(time,-4.16,-3.92)
      -.61*smooth(time,-1.41,-1.19)-.71*smooth(time,-.54,-.22)+.945*smooth(time,.29,1.42)+growth*3.9);
    orb.scale.multiplyScalar(1+(.11*Math.sin(29*time)-.21)*smooth(time,-5.38,-5)*(1-smooth(time,-1.45,-1.21)));
    orb.scale.multiplyScalar(1-.4*smooth(time,-5.34,-5.02)*(1-smooth(time,-4.32,-4.11)));
    let active=0;
    while(power>0 && active<sources.length && time>=sources[active].release) active++;
    for(const {mesh} of pieces) mesh.count=active;
    puffs.forEach((puff,i)=>{
      const age=time-sources[i].release;
      puff.visible=i<active && age<.91;
      if(!puff.visible) return;
      puff.position.y=.03+age*.63;
      puff.scale.set(1+age*1.6,.34+age*1.5,1);
      puff.material.opacity=.61*smooth(age,0,.12)*(1-smooth(age,.19,.91));
    });
    trails.visible = active>=6;
    if(!power) return;
    trails.position.copy(center);
    trails.material.opacity = power*.024*smooth(time,1.8,2.7);
    const size = (.3+growth*1.3)*power;
    const chargeSpread=smooth(time,1.51,2.09)*(1-smooth(time,3.6,4.46));
    const frame=time*60+600;
    const wake=smooth(frame,963,983)*(1-smooth(frame,993,1014));
    // Slow the orbit during the push-in and return to scene time on the cut.
    const debrisTime=frame<1021?time-.76*Math.max(0,frame-994)/60:time;
    bounce.value=power*(.53*smooth(time,.68,1.82)+.66*chargeSpread);
    for(let index=0;index<active*8;index++) {
      const tile=index>>3;
      const {x,z,release,tone,twist}=sources[tile];
      const {mesh,dx,dz}=pieces[index%8];
      const age=time-release;
      const crack=smooth(age,0,.16);
      const flight=smooth(age,.086,.89+.031*(index%13));
      const speed = 1.65+index%11*.16;
      const phase = debrisTime*speed+index*2.4;
      const radius = size*(.34+(index%31)/32)*(1+chargeSpread*(index%5===0?.68:.24));
      const pitch = Math.asin((2*((index*.618034)%1)-1)*.92)+.24*Math.sin(index*151.7+time*.65);
      piece.position.setFromSphericalCoords(radius,pitch+Math.PI/2,phase);
      // The outside slabs lag the acceleration, then get pulled back into
      // the vortex. Reuse the fragments already torn out of the floor.
      if(wake>0&&index%9===3){
        const lag=wake*(2.5+3.1*((index*.618034)%1));
        const turn=.84-.024*(frame-963)+.12*Math.sin(index);
        piece.position.x+=lag*Math.cos(turn);
        piece.position.z+=lag*Math.sin(turn);
        piece.position.y-=lag*(.18+.1*Math.sin(index*3.1));
      }
      // Stones already in the column cross the lens at different depths.
      // Let gravity bow each trajectory before it is pulled into the core.
      if(frame>=871 && frame<963 && index%5===1){
        const t=(frame-871)/92;
        const seed=(index*.618034)%1;
        const age=t*1.21-.21*seed;
        const spread=Math.sin(Math.PI*smooth(age,0,1));
        piece.position.x+=spread*(seed-.5)*8.;
        piece.position.z+=spread*Math.cos(index*1.94)*4.3;
        piece.position.y-=spread*(.46+2.9*((index*.331)%1));
      }
      piece.position.add(center);
      const stretch=1+crack*.145;
      const yaw=Math.round(twist*4)*Math.PI/2;
      const sx=x+(dx*Math.cos(yaw)+dz*Math.sin(yaw))*stretch+.7;
      const sz=z+(dz*Math.cos(yaw)-dx*Math.sin(yaw))*stretch-3;
      const bend=(1.68+.21*Math.sin(index))*flight;
      start.set(-.7+sx*Math.cos(bend)+sz*Math.sin(bend),
        -.105+crack*(.085+.021*(index%7))+(1.05+.28*Math.sin(index))*Math.sin(flight*Math.PI),
        3+sz*Math.cos(bend)-sx*Math.sin(bend));
      piece.position.lerp(start,1-flight);
      const spin=age*smooth(age,.1,.59);
      piece.rotation.set(spin*speed+.26*crack*Math.sin(index),yaw+spin*(2+speed*.5),spin*speed*1.6+.17*crack*Math.cos(index));
      const distribution=(index%17)/17;
      const width = size*(.039+.18*distribution**2)
        *(1+chargeSpread*(-.46+1.01*smooth(distribution,.72,.95)));
      piece.scale.setScalar(1+flight*(width*3.58-1));
      piece.updateMatrix();
      mesh.setMatrixAt(tile,piece.matrix);
      mesh.setColorAt(tile,tint.copy(tone).lerp(palette[index%5],flight));
      if(index>=48) continue;
      for(let step=0;step<=20;step++) {
        const tail = step*.05;
        const point = piece.position.setFromSphericalCoords(radius*(1+tail*.8),pitch+Math.PI/2+tail*.24,phase-tail*.95);
        const offset = (index*20+step)*2;
        if(step>0) paths.setXYZ(offset-1,point.x,point.y,point.z);
        if(step<20) paths.setXYZ(offset,point.x,point.y,point.z);
      }
    }
    paths.needsUpdate = true;
    for(const {mesh} of pieces){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
    material.uniforms.clock.value = time;
    charge.value=smooth(time,1.6,2.37)*(1-smooth(time,4.4,4.7));
    attractor.value.copy(center);
    material.uniforms.power.value = power*(1-.72*charge.value+.19*pressureWave);
  };
}
