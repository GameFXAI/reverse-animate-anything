import * as T from 'three';
// Local-space temporal outliers. Process one uniformly sampled clip at a time.
// Anchored chains may be excluded by contactMask. All thresholds are per sample.
export function refineRotations(tracks,{rate=60,iterations=24,limit=900,acceleration=24000,contactMask=()=>false}={}){
 if(!(rate>0 && limit>0 && acceleration>0 && Number.isInteger(iterations) && iterations>0))
  throw new RangeError('Check the sample rate, iteration budget and angular limits');
 for(const t of tracks.filter(t=>t.name.endsWith('.quaternion'))){
  if(t.values.length!==4*t.times.length)throw Error('Bake cubic tangents before filtering');
  for(let i=0;i<t.times.length;i++){
   const k=i*4;
   if(!Number.isFinite(t.times[i]) || (i && Math.abs((t.times[i]-t.times[i-1])*rate-1)>.001))
    throw Error('Expected uniform pose samples on '+t.name);
   const length=Math.hypot(...t.values.subarray(k,k+4));
   if(!Number.isFinite(length)||length<1e-8)throw Error('Invalid quaternion on '+t.name+' at '+i);
  }
 }
 const log=[];
 const angle=(a,b)=>a.angleTo(b)*180/Math.PI;
 const list=tracks.filter(t=>t.name.endsWith('.quaternion')).map(t=>[t,Array.from(t.times,(_,i)=>new T.Quaternion().fromArray(t.values,4*i).normalize())]);
 for(let pass=0;pass<iterations;pass++){
  let worst=0,changed=0;
  for(const [t,keys] of list){
   const next=keys.slice();
   for(let i=1;i<keys.length-1;i++){
    const [a,b,c]=[keys[i-1],keys[i],keys[i+1]];
    const speed=Math.max(angle(a,b),angle(b,c)),mid=a.clone().slerp(c,.5);
    worst=Math.max(worst,speed);
    if(contactMask(t.name,i))continue;
    const err=Math.max(speed/(limit/rate),angle(b,mid)*2/(acceleration/rate**2));
    if(err>1){next[i]=b.clone().slerp(mid,Math.min(.62,.25+err*.11));changed++}
   }
   for(let i=0;i<keys.length;i++){
    keys[i]=next[i];
    if(i&&keys[i].dot(keys[i-1])<0){const v=keys[i];v.set(-v.x,-v.y,-v.z,-v.w)}
    keys[i].toArray(t.values,i*4);
   }
  }
  log.push({pass,worst,changed});
  if(!changed)break;
 }
 return log;
}

// Measure the actual export after every change, including the final pass.
// Each sample contains the minimum height of each shoe, in world units.
// The root must translate along world Y with constant positive parent scale.
export async function resolveFloor(clips,measure,{unitsPerMeter=1,tolerance=.0005,radius=6,passes=4}={}){
 if(!(unitsPerMeter>0 && radius>=1 && tolerance>=0 && passes>=1))throw RangeError('Invalid floor settings');
 const log=[];
 const count=clips.reduce((n,t)=>n+t.times.length,0);
 for(let pass=0;pass<passes;pass++){
  const heights=await measure();
  if(heights.length!==count||!count)throw Error('Missing floor samples');
  let low=Infinity;
  for(const sample of heights){
   if(!sample.length||!sample.every(Number.isFinite))throw Error('Invalid shoe heights');
   low=Math.min(low,...sample);
  }
  log.push(low);
  if(low>=-tolerance)return log;
  if(pass+1===passes)break;
  let off=0;
  for(const t of clips){
   const n=t.times.length;
   if(t.values.length!==n*3)throw Error('Expected a baked root position track');
   for(let i=0;i<n;i++){
    let up=0;
    for(let j=Math.max(0,i-radius+1);j<=Math.min(n-1,i+radius-1);j++){
     const gain=.5+.5*Math.cos(Math.PI*(j-i)/radius);
     up=Math.max(up,-Math.min(...heights[off+j])*gain);
    }
    t.values[i*3+1]+=up*unitsPerMeter;
   }
   off+=n;
  }
 }
 throw Error('Floor verification failed after '+passes+' measurements');
}
