import * as THREE from 'three';

// Keep the position before skinning so the material boundaries stay on
// the costume even when a wrist crosses the face.
const fragments = `
uniform float shotFrame,energy,keyFill,blueEdge,backlight;
uniform vec3 orb,sunPos;
uniform vec4 castLight;
varying vec3 restPoint;
float band(float x,float at,float softness){
  float w=softness+min(.06,.6*fwidth(x));
  return smoothstep(at-w,at+w,x);
}
`;
const paint = `
  float contact=vColor.r;
  vec3 tex=diffuseColor.rgb/max(contact,.3);
  float hand=smoothstep(.74,.753,abs(restPoint.x));
  tex=mix(tex,vec3(.817,.54,.401),hand);
  float head=smoothstep(1.535,1.58,restPoint.y);
  float mask=head*(1.-smoothstep(.06,.18,tex.r));
  float skin=max(hand,head*smoothstep(.015,.16,tex.r-tex.b));
  float hair=head*(1.-mask)*(1.-skin);


  vec3 N=normalize(normal), V=normalize(vViewPosition);
  vec3 L=normalize(mat3(viewMatrix)*normalize(sunPos)+vec3(-.69,.75,.9));
  vec3 toOrb=(viewMatrix*vec4(orb,1.)).xyz+vViewPosition;
  vec3 toPalm=(viewMatrix*vec4(castLight.xyz,1.)).xyz+vViewPosition;
  float pulse=castLight.w*exp(-length(toPalm)*7.);
  float bluePower=energy*(.17+1.6/(.55+dot(toOrb,toOrb)));
  float light=dot(N,L);
  float facing=clamp(dot(N,V),0.,1.);
  float highlight=dot(N,normalize(L+V));
  float key=band(light,.13,.026);
  float occlusion=band(light,-.44,.09);
  float litEdge=band(light,.73,.045);
  float rim=1.-band(facing,.265,.065);
  float outline=1.-band(facing,.115,.035);

  // The fabric has a cool two-step shadow and a narrow, violet fold light.
  float dye=clamp(tex.b/.037,.74,1.36);
  vec3 fabric=mix(vec3(.006,.005,.015),vec3(.023,.018,.044),occlusion);
  fabric=mix(fabric,vec3(.056,.041,.092),key);
  fabric+=vec3(.056,.045,.086)*litEdge*(.32+.68*band(highlight,.89,.035));
  float woods=band(shotFrame,598.,8.)*(1.-band(shotFrame,962.,4.));
  float reverse=band(shotFrame,1325.,9.)*(1.-band(shotFrame,1423.,2.));
  float opening=band(shotFrame,72.,1.)*(1.-band(shotFrame,220.,3.));
  vec3 slate=mix(vec3(.038,.041,.067),vec3(.089,.092,.13),key);
  fabric=mix(fabric,slate,opening*.78);
  vec3 forest=mix(vec3(.005,.014,.017),vec3(.028,.115,.096),key);
  fabric=mix(fabric,forest,woods*.92);
  fabric*=dye;
  // Blindfold satin reflects the sky in long broken slivers.
  vec3 satin=mix(vec3(.003,.002,.006),vec3(.017,.015,.029),key);
  float sheen=1.-band(abs(dot(N,normalize(vec3(.13,1.,.04)))-.33),.094,.045);
  satin+=vec3(.088,.09,.133)*sheen*band(highlight,.79,.05);
  satin+=vec3(.038,.041,.059)*litEdge;
  satin*=clamp(tex.r/.032,.45,1.45);

  // Preserve the painted lip line and nail beds but suppress baked black
  // occlusion between the fingers of the scan.
  float warmth=clamp(tex.r/.8,.25,1.16);
  warmth=mix(warmth,max(.82,warmth),hand);
  vec3 flesh=mix(vec3(.34,.119,.083),vec3(.54,.232,.192),occlusion);
  flesh=mix(flesh,vec3(1.,.606,.418),band(light,.03,.037));
  flesh+=vec3(.15,.16,.135)*band(highlight,.947,.026);
  flesh*=warmth*warmth;
  // Retain midtones on the hand when it passes close to the lens.
  float closeHand=hand*(1.-smoothstep(.26,.65,length(vViewPosition)));
  flesh*=mix(vec3(1.),vec3(.59,.48,.43),closeHand);
  flesh*=1.+closeHand*.29*(facing-.65);
  vec3 locks=mix(vec3(.16,.129,.256),vec3(.43,.39,.61),occlusion);
  locks=mix(locks,vec3(.94,.915,1.08),key);
  locks+=vec3(.37,.45,.54)*litEdge;
  locks*=clamp(tex.b/.79,.55,1.16);

  vec3 base=mix(fabric,satin,mask);
  base=mix(base,locks,hair);
  base=mix(base,flesh,skin);
  vec3 cool=mix(vec3(1.),vec3(.48,.49,.74),min(1.,energy*1.5));
  outgoingLight=base*contact*cool*(.86+.44*keyFill);
  float orbFacing=dot(N,normalize(toOrb));
  float bounce=band(orbFacing,.15,.13)*.38+band(orbFacing,.72,.08)*.62;
  vec3 blueInk=vec3(.024,.34,1.);
  outgoingLight+=blueInk*(.055+base)*min(bluePower,.68)*bounce;
  outgoingLight+=vec3(.22,.74,1.)*pulse*(.25+base);
  outgoingLight+=contact*rim*mix(vec3(.078,.066,.132),vec3(.24,.27,.39),litEdge)*(.5+.5*key);
  outgoingLight+=blueInk*(blueEdge+backlight+energy*bounce)*rim;
  outgoingLight=mix(outgoingLight,vec3(.003,.002,.012),outline*(.72-.55*hand));
  // The passing core backlights the body and leaves a white hair silhouette.
  float fringe=band(dot(N,normalize(vec3(-.26,.78,-.32))),.12,.025);
  float exposed=hair*max(fringe*.39,band(restPoint.y,1.865,.011));
  vec3 shadowInk=mix(vec3(.003,.004,.014),vec3(.008,.009,.019),key);
  shadowInk=mix(shadowInk,vec3(.095,.064,.091),skin);
  shadowInk=mix(shadowInk,vec3(.031,.024,.044),hair);
  shadowInk+=rim*vec3(.023,.055,.14);
  outgoingLight=mix(outgoingLight,shadowInk,reverse*.95);
  outgoingLight=mix(outgoingLight,vec3(.72,.68,.77),exposed*max(reverse,.83*woods));
  outgoingLight+=woods*hair*vec3(.35,.34,.31);
  outgoingLight+=opening*hair*vec3(.36,.34,.31);
  #include <opaque_fragment>
`;

export function shadeCharacter(hero,renderer,uniforms){
  const body=hero.getObjectByProperty('isSkinnedMesh',true);
  body.castShadow=true;
  body.frustumCulled=false;
  const mat=body.material;
  mat.side=THREE.DoubleSide;
  mat.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  mat.normalScale.setScalar(.17);
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec3 restPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nrestPoint=position;');
    shader.fragmentShader=fragments+shader.fragmentShader.replace('#include <opaque_fragment>',paint);
  };
  // Expand in screen space, capped in object space for wide shots.
  const ink=new THREE.MeshBasicMaterial({color:0x100d22,side:THREE.BackSide});
  ink.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vec3 outward=-transformedNormal;
      float width=min(.0028*gl_Position.w,.0026*projectionMatrix[1][1]);
      gl_Position.xy+=outward.xy*width*vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.);
      gl_Position.z+=.000015*gl_Position.w;
    `);
  };
  const border=new THREE.SkinnedMesh(body.geometry,ink);
  border.bind(body.skeleton,body.bindMatrix);
  border.frustumCulled=false;
  body.add(border);
}
