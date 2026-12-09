import * as THREE from 'three';

// DNA, exactly as drawn in Nyenz's own code (dna_combined): a double helix made only of small white dots and
// small white cubes with black edges. Spheres at the backbone nodes, thin rods between them, and rungs with a gap in the middle.
// Every dot and cube drifts a little around its place all the time. This file is the base; later improvements are added one at a time.
export function createDNA() {
const root = new THREE.Group();
root.rotation.set(0.30, 0.0, -0.72);
root.position.set(0, -1, 0);
/* ── DNA skeleton ── */
const N=18, HEIGHT=18, RADIUS=2.2, TURNS=1.5;
const NR=0.38, CR=0.09, RR=0.065, RUNG_GAP_FRAC=0.05;
const sA=[], sB=[];
for(let i=0;i<N;i++){
  const t=i/(N-1), y=-HEIGHT/2+t*HEIGHT, angle=t*Math.PI*2*TURNS;
  sA.push(new THREE.Vector3(Math.cos(angle)*RADIUS,y,Math.sin(angle)*RADIUS));
  sB.push(new THREE.Vector3(Math.cos(angle+Math.PI)*RADIUS,y,Math.sin(angle+Math.PI)*RADIUS));
}

/* ════════════════════════════════════════════
   GROUP WRAPPER — both layers share one group for Y-oscillation
════════════════════════════════════════════ */


/* ════════════════════════════════════════════
   PARTICLE DATA — store base positions + per-particle metadata
   Each particle gets:
     basePos  : original XYZ
     radialDir: outward direction (for scatter)
     phase    : random phase offset [0, 2π]
     freq     : individual oscillation speed multiplier
     scatterAmp: how far it drifts outward
════════════════════════════════════════════ */
const ptBase   = []; // flat [x,y,z, x,y,z, ...]
const ptPhase  = []; // per-point phase
const ptFreq   = []; // per-point freq multiplier
const ptRadX   = []; // radial direction x
const ptRadY   = [];
const ptRadZ   = [];
const ptSAmp   = []; // scatter amplitude

function addPt(x,y,z, cx,cy,cz){
  ptBase.push(x,y,z);
  ptPhase.push(Math.random()*Math.PI*2);
  ptFreq.push(0.6 + Math.random()*0.8);
  // radial direction from helix axis (x-z plane from centre)
  const rx=x-cx, ry=y-cy, rz=z-cz;
  const rl=Math.sqrt(rx*rx+ry*ry+rz*rz)||1;
  ptRadX.push(rx/rl); ptRadY.push(ry/rl); ptRadZ.push(rz/rl);
  ptSAmp.push(0.04+Math.random()*0.10); // gentle scatter 0.04–0.14 units
}

function sampleSphere_pts(cx,cy,cz,r,count){
  for(let i=0;i<count;i++){
    const u=Math.random()*2-1, theta=Math.random()*Math.PI*2, s=Math.sqrt(1-u*u);
    const px=cx+r*s*Math.cos(theta), py=cy+r*u, pz=cz+r*s*Math.sin(theta);
    addPt(px,py,pz, cx,cy,cz);
  }
}
function sampleCylinder_pts(ax,ay,az,bx,by,bz,r,count){
  const dx=bx-ax,dy=by-ay,dz=bz-az, len=Math.sqrt(dx*dx+dy*dy+dz*dz);
  if(len<0.001)return;
  const up=new THREE.Vector3(dx,dy,dz).normalize();
  let perp=new THREE.Vector3(1,0,0);
  if(Math.abs(up.dot(perp))>0.9) perp=new THREE.Vector3(0,1,0);
  const s1=new THREE.Vector3().crossVectors(up,perp).normalize();
  const s2=new THREE.Vector3().crossVectors(up,s1).normalize();
  const mx=(ax+bx)/2, my=(ay+by)/2, mz=(az+bz)/2;
  for(let i=0;i<count;i++){
    const t=Math.random(), a=Math.random()*Math.PI*2;
    const px=ax+dx*t+r*Math.cos(a)*s1.x+r*Math.sin(a)*s2.x;
    const py=ay+dy*t+r*Math.cos(a)*s1.y+r*Math.sin(a)*s2.y;
    const pz=az+dz*t+r*Math.cos(a)*s1.z+r*Math.sin(a)*s2.z;
    addPt(px,py,pz, mx,my,mz);
  }
}

const SPHERE_BASE=140, CYL_PER_UNIT=60, RUNG_PER_UNIT=45;
for(let i=0;i<N;i++){
  const cnt=Math.round(SPHERE_BASE*(NR*NR)/(0.38*0.38));
  sampleSphere_pts(sA[i].x,sA[i].y,sA[i].z,NR,cnt);
  sampleSphere_pts(sB[i].x,sB[i].y,sB[i].z,NR,cnt);
}
for(let i=0;i<N-1;i++){
  const la=sA[i].distanceTo(sA[i+1]), lb=sB[i].distanceTo(sB[i+1]);
  sampleCylinder_pts(sA[i].x,sA[i].y,sA[i].z,sA[i+1].x,sA[i+1].y,sA[i+1].z,CR,Math.round(la*CYL_PER_UNIT));
  sampleCylinder_pts(sB[i].x,sB[i].y,sB[i].z,sB[i+1].x,sB[i+1].y,sB[i+1].z,CR,Math.round(lb*CYL_PER_UNIT));
}
for(let i=0;i<N;i++){
  const ax=sA[i].x,ay=sA[i].y,az=sA[i].z,bx=sB[i].x,by=sB[i].y,bz=sB[i].z;
  const half=(1-RUNG_GAP_FRAC)/2;
  const p1x=ax+(bx-ax)*half,p1y=ay+(by-ay)*half,p1z=az+(bz-az)*half;
  const p2x=ax+(bx-ax)*(1-half),p2y=ay+(by-ay)*(1-half),p2z=az+(bz-az)*(1-half);
  const la=Math.sqrt((p1x-ax)**2+(p1y-ay)**2+(p1z-az)**2);
  const lb=Math.sqrt((bx-p2x)**2+(by-p2y)**2+(bz-p2z)**2);
  sampleCylinder_pts(ax,ay,az,p1x,p1y,p1z,RR,Math.round(la*RUNG_PER_UNIT));
  sampleCylinder_pts(p2x,p2y,p2z,bx,by,bz,RR,Math.round(lb*RUNG_PER_UNIT));
}

const nPts = ptBase.length/3;
// working position buffer — updated every frame
const ptPos = new Float32Array(ptBase);
const ptColors = new Float32Array(nPts*3).fill(1);

const ptGeo = new THREE.BufferGeometry();
ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos,3));
ptGeo.setAttribute('color',    new THREE.Float32BufferAttribute(ptColors,3));
const ptMat = new THREE.PointsMaterial({size:0.065,vertexColors:true,sizeAttenuation:true});
root.add(new THREE.Points(ptGeo,ptMat));

/* ════════════════════════════════════════════
   CUBE PARTICLES — same per-particle scatter approach
════════════════════════════════════════════ */
let _seed=12345;
function rnd(){ _seed=(_seed*1664525+1013904223)>>>0; return _seed/4294967296; }
function randomQuat(){ return new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd()*Math.PI*2,rnd()*Math.PI*2,rnd()*Math.PI*2)); }

// store cube base data
const cbBase=[]; // {bx,by,bz, rx,ry,rz, amp, phase, freq, size, quat}

function storeCube(px,py,pz, cx,cy,cz, size){
  const rx=px-cx,ry=py-cy,rz=pz-cz, rl=Math.sqrt(rx*rx+ry*ry+rz*rz)||1;
  cbBase.push({
    bx:px,by:py,bz:pz,
    rx:rx/rl,ry:ry/rl,rz:rz/rl,
    amp:0.04+rnd()*0.10,
    phase:rnd()*Math.PI*2,
    freq:0.6+rnd()*0.8,
    size, quat:randomQuat()
  });
}

function addParticlesSphere_cb(cx,cy,cz,r,count){
  for(let k=0;k<count;k++){
    const dir=new THREE.Vector3(rnd()*2-1,rnd()*2-1,rnd()*2-1);
    if(dir.lengthSq()<0.0001)dir.set(1,0,0); dir.normalize();
    const dist=r*0.45*Math.pow(rnd(),1/3);
    storeCube(cx+dir.x*dist,cy+dir.y*dist,cz+dir.z*dist, cx,cy,cz, r*(0.45+rnd()*0.45));
  }
}
function addParticlesCyl_cb(ax,ay,az,bx,by,bz,r,count,gapFrac){
  gapFrac=gapFrac||0;
  const dx=bx-ax,dy=by-ay,dz=bz-az,len=Math.sqrt(dx*dx+dy*dy+dz*dz);
  if(len<0.001)return;
  const dir=new THREE.Vector3(dx,dy,dz).normalize();
  let up=new THREE.Vector3(0,1,0);
  if(Math.abs(dir.dot(up))>0.99)up=new THREE.Vector3(1,0,0);
  const p1=new THREE.Vector3().crossVectors(dir,up).normalize();
  const p2=new THREE.Vector3().crossVectors(dir,p1).normalize();
  const gapLo=(1-gapFrac)/2;
  const mx=(ax+bx)/2,my=(ay+by)/2,mz=(az+bz)/2;
  for(let k=0;k<count;k++){
    let t=rnd()*(1-gapFrac); if(t>=gapLo)t+=gapFrac;
    const ang=rnd()*Math.PI*2,rad=r*0.5*Math.sqrt(rnd());
    const ox=Math.cos(ang)*rad,oy=Math.sin(ang)*rad;
    storeCube(
      ax+dx*t+p1.x*ox+p2.x*oy,
      ay+dy*t+p1.y*ox+p2.y*oy,
      az+dz*t+p1.z*ox+p2.z*oy,
      mx,my,mz, r*(0.9+rnd()*0.6)
    );
  }
}

const NODE_PARTICLES=36,BACKBONE_PARTICLES=40,RUNG_PARTICLES=70;
for(let i=0;i<N;i++){
  addParticlesSphere_cb(sA[i].x,sA[i].y,sA[i].z,NR,NODE_PARTICLES);
  addParticlesSphere_cb(sB[i].x,sB[i].y,sB[i].z,NR,NODE_PARTICLES);
}
for(let i=0;i<N-1;i++){
  addParticlesCyl_cb(sA[i].x,sA[i].y,sA[i].z,sA[i+1].x,sA[i+1].y,sA[i+1].z,CR,BACKBONE_PARTICLES);
  addParticlesCyl_cb(sB[i].x,sB[i].y,sB[i].z,sB[i+1].x,sB[i+1].y,sB[i+1].z,CR,BACKBONE_PARTICLES);
}
for(let i=0;i<N;i++){
  addParticlesCyl_cb(sA[i].x,sA[i].y,sA[i].z,sB[i].x,sB[i].y,sB[i].z,RR,RUNG_PARTICLES,RUNG_GAP_FRAC);
}

const cubeGeo  = new THREE.BoxGeometry(1,1,1);
const edgesGeo = new THREE.EdgesGeometry(cubeGeo);
const fillMat  = new THREE.MeshStandardMaterial({color:0xe6e6e6,roughness:0.5});
const edgeMat  = new THREE.LineBasicMaterial({color:0x000000});

const cbCount  = cbBase.length;
const fillMesh = new THREE.InstancedMesh(cubeGeo,fillMat,cbCount);
const edgeObjs = [];
const mat4=new THREE.Matrix4(), v3=new THREE.Vector3(), s3=new THREE.Vector3();

cbBase.forEach((p,i)=>{
  v3.set(p.bx,p.by,p.bz); s3.setScalar(p.size);
  mat4.compose(v3,p.quat,s3);
  fillMesh.setMatrixAt(i,mat4);
  const e=new THREE.LineSegments(edgesGeo,edgeMat);
  e.position.copy(v3); e.quaternion.copy(p.quat); e.scale.copy(s3);
  root.add(e); edgeObjs.push(e);
});
root.add(fillMesh);


const AMP = 20 * Math.PI / 180, SPEED = 0.018, SCATTER_SPEED = 0.28;
function update(sec, yAngle) {
  root.rotation.y = yAngle;
  const posArr = ptGeo.attributes.position.array;
  for (let i = 0; i < nPts; i++) {
    const s = Math.sin(sec * SCATTER_SPEED * Math.PI * 2 * ptFreq[i] + ptPhase[i]) * ptSAmp[i], bi = i * 3;
    posArr[bi] = ptBase[bi] + ptRadX[i] * s; posArr[bi + 1] = ptBase[bi + 1] + ptRadY[i] * s; posArr[bi + 2] = ptBase[bi + 2] + ptRadZ[i] * s;
  }
  ptGeo.attributes.position.needsUpdate = true;
  cbBase.forEach((p, i) => {
    const s = Math.sin(sec * SCATTER_SPEED * Math.PI * 2 * p.freq + p.phase) * p.amp;
    v3.set(p.bx + p.rx * s, p.by + p.ry * s, p.bz + p.rz * s); s3.setScalar(p.size);
    mat4.compose(v3, p.quat, s3); fillMesh.setMatrixAt(i, mat4); edgeObjs[i].position.copy(v3);
  });
  fillMesh.instanceMatrix.needsUpdate = true;
}
return { group: root, update, AMP, SPEED };
}
