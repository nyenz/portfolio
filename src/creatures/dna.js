import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// DNA, exactly as drawn in Nyenz's own code (dna_combined): a double helix made only of small white dots and
// small white cubes with black edges. Spheres at the backbone nodes, thin rods between them, and rungs with a gap in the middle.
// Every dot and cube drifts a little around its place all the time. This file is the base; later improvements are added one at a time.
// ---- looks: the same shape and the same cubes, made of different stuff. Edges are drawn inside the cube material (one part, clean at any size).
function edgeMaterial(mat, name, e) {
  mat.userData.edge = { uEc: { value: new THREE.Color(e.c) }, uEw: { value: e.w }, uEs: { value: e.s }, uEg: { value: e.g }, uT: { value: 0 }, uGl: { value: e.gl || 0 }, uDp: { value: e.dp || 0 } };
  mat.customProgramCacheKey = () => 'dna-edge-' + name;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mat.userData.edge);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vAx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vAx = (instanceMatrix * vec4(0.,0.,0.,1.)).y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLoc; varying float vAx; uniform vec3 uEc; uniform float uEw, uEs, uEg, uT, uGl, uDp;
float dnaEdge(){
  vec3 d = vec3(0.5) - abs(vLoc);
  float lo = min(d.x, min(d.y, d.z)), hi = max(d.x, max(d.y, d.z)), mid = d.x + d.y + d.z - lo - hi;
  float px = mid / max(length(fwidth(vLoc)), 1e-6);
  return 1.0 - smoothstep(uEw * 0.5, uEw * 1.5, px);
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat eg = dnaEdge(); diffuseColor.rgb *= 1.0 - uDp * smoothstep(12.0, 23.0, length(vViewPosition)); diffuseColor.rgb = mix(diffuseColor.rgb, uEc, eg * uEs); diffuseColor.a = mix(diffuseColor.a, 1.0, eg * uEs);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat glint = uGl * pow(0.5 + 0.5 * sin(vAx * 0.85 - uT * 1.3), 8.0); totalEmissiveRadiance += uEc * (eg * (uEg + glint * 2.2) + glint * 0.3);');
  };
  return mat;
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const roundGeo = (r) => new RoundedBoxGeometry(1, 1, 1, 2, r);
export const LOOKS = {
  ink: {   // matte paper-white cubes, crisp black edges, flat black ground: a printed, graphic look
    label: 'Ink', bg: 0x000000, tone: 'none', exposure: 1, bloom: 0, lens: 0, env: 0, light: 1,
    mat: () => edgeMaterial(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.85, metalness: 0 }), 'ink', { c: 0x000000, w: 0.8, s: 1, g: 0 }),
    geo: () => boxGeo, dots: { soft: 0.15, col: [1, 1, 1], size: 0.065 },
  },
  glass: {   // clear glass cubes with bright edges, soft focus and glow
    label: 'Glass', bg: 0x01060a, tone: 'aces', exposure: 0.62, bloom: 0.14, th: 1.0, lens: 0.0022, grain: 0.02, env: 0.8, light: 0.18, rim: 1.2,
    mat: () => { const m = edgeMaterial(new THREE.MeshPhysicalMaterial({ color: 0x7fb4c6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4, depthWrite: false }), 'glass', { c: 0xbfeaff, w: 0.9, s: 0.75, g: 0.4, gl: 1, dp: 0.6 }); m.userData.dofDepth = true; return m; },
    geo: () => roundGeo(0.08), dots: { soft: 0.9, col: [0.28, 0.5, 0.6], size: 0.055 },
  },
  pearl: {   // glossy pearl cubes with a soft sheen and a gentle crease at the edges
    label: 'Pearl', bg: 0x07070a, tone: 'aces', exposure: 0.55, bloom: 0.1, th: 1.0, lens: 0.0022, env: 0.9, light: 0.3, rim: 0.9,
    mat: () => edgeMaterial(new THREE.MeshPhysicalMaterial({ color: 0xe9e2d6, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12, sheen: 1, sheenColor: new THREE.Color(0xffe4f0), sheenRoughness: 0.3, iridescence: 0.5, iridescenceIOR: 1.4, envMapIntensity: 1.3 }), 'pearl', { c: 0x8f857c, w: 1.5, s: 0.38, g: 0 }),
    geo: () => roundGeo(0.14), dots: { soft: 0.8, col: [0.7, 0.67, 0.62], size: 0.065 },
  },
};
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
const ptMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uPx: { value: 800 }, uSize: { value: 0.065 }, uSoft: { value: 0.2 }, uCol: { value: new THREE.Color(1, 1, 1) } },
  vertexShader: 'uniform float uPx, uSize; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.6, uSize * uPx / -mv.z); }',
  fragmentShader: 'uniform vec3 uCol; uniform float uSoft; void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard; float a = 1. - smoothstep(.5 * (1. - uSoft), .5, d); gl_FragColor = vec4(uCol, a); }',
});
root.add(new THREE.Points(ptGeo,ptMat));

/* ════════════════════════════════════════════
   CUBE PARTICLES — same per-particle scatter approach
════════════════════════════════════════════ */
let _seed=12345;
function rnd(){ _seed=(_seed*1664525+1013904223)>>>0; return _seed/4294967296; }
function randomQuat(){ return new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd()*Math.PI*2,rnd()*Math.PI*2,rnd()*Math.PI*2)); }

// store cube base data
const cbBase=[]; // {bx,by,bz, rx,ry,rz, amp, phase, freq, size, quat}

function storeCube(px,py,pz, cx,cy,cz, size, ao){
  const rx=px-cx,ry=py-cy,rz=pz-cz, rl=Math.sqrt(rx*rx+ry*ry+rz*rz)||1;
  cbBase.push({
    bx:px,by:py,bz:pz,
    rx:rx/rl,ry:ry/rl,rz:rz/rl,
    amp:0.04+rnd()*0.10,
    phase:rnd()*Math.PI*2,
    freq:0.6+rnd()*0.8,
    size, quat:randomQuat(), ao: ao === undefined ? 1 : ao
  });
}

function addParticlesSphere_cb(cx,cy,cz,r,count){
  for(let k=0;k<count;k++){
    const dir=new THREE.Vector3(rnd()*2-1,rnd()*2-1,rnd()*2-1);
    if(dir.lengthSq()<0.0001)dir.set(1,0,0); dir.normalize();
    const dist=r*0.45*Math.pow(rnd(),1/3);
    storeCube(cx+dir.x*dist,cy+dir.y*dist,cz+dir.z*dist, cx,cy,cz, r*(0.45+rnd()*0.45), dist/(r*0.45));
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

const cbCount = cbBase.length;
const mat4=new THREE.Matrix4(), v3=new THREE.Vector3(), s3=new THREE.Vector3();

const fillMesh = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial(), cbCount);
fillMesh.frustumCulled = false;
const grey = new THREE.Color();
// a little depth shading: cubes deep inside a node clump are darker than the ones on its surface
cbBase.forEach((p, i) => { grey.setScalar(0.8 + 0.2 * Math.pow(p.ao, 0.7) * (0.94 + 0.06 * (i % 7) / 6)); fillMesh.setColorAt(i, grey); });
fillMesh.instanceColor.needsUpdate = true;
root.add(fillMesh);
const mats = {};
function setLook(name) {
  const L = LOOKS[name] || LOOKS.ink;
  mats[name] = mats[name] || { m: L.mat(), g: L.geo() };
  fillMesh.material = mats[name].m; fillMesh.geometry = mats[name].g;
  ptMat.uniforms.uSoft.value = L.dots.soft; ptMat.uniforms.uCol.value.setRGB(...L.dots.col); ptMat.uniforms.uSize.value = L.dots.size;
  return L;
}
setLook('ink');
root.traverse((o) => o.layers.enable(1));

const AMP = 20 * Math.PI / 180, SPEED = 0.018, SCATTER_SPEED = 0.28;
const inv = new THREE.Matrix4(), rayL = new THREE.Ray(), cp = new THREE.Vector3(), dv = new THREE.Vector3();
const pushed = (p, k) => { const d = rayL.distanceToPoint(p), n = d < 2.2 ? Math.pow(1 - d / 2.2, 2) : 0; if (n > 0) { rayL.closestPointToPoint(p, cp); dv.subVectors(p, cp); const l = dv.length() || 1; p.addScaledVector(dv, (n * k) / l); } return n; };
function update(sec, yAngle, px, ray) {
  if (px) ptMat.uniforms.uPx.value = px;
  for (const k in mats) mats[k].m.userData.edge.uT.value = sec;
  const hasRay = !!ray; if (hasRay) { root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert(); rayL.copy(ray).applyMatrix4(inv); }
  root.rotation.y = yAngle;
  const posArr = ptGeo.attributes.position.array;
  for (let i = 0; i < nPts; i++) {
    const s = Math.sin(sec * SCATTER_SPEED * Math.PI * 2 * ptFreq[i] + ptPhase[i]) * ptSAmp[i], bi = i * 3;
    posArr[bi] = ptBase[bi] + ptRadX[i] * s; posArr[bi + 1] = ptBase[bi + 1] + ptRadY[i] * s; posArr[bi + 2] = ptBase[bi + 2] + ptRadZ[i] * s;
    if (hasRay) { v3.set(posArr[bi], posArr[bi + 1], posArr[bi + 2]); pushed(v3, 0.7); posArr[bi] = v3.x; posArr[bi + 1] = v3.y; posArr[bi + 2] = v3.z; }
  }
  ptGeo.attributes.position.needsUpdate = true;
  cbBase.forEach((p, i) => {
    const s = Math.sin(sec * SCATTER_SPEED * Math.PI * 2 * p.freq + p.phase) * p.amp;
    v3.set(p.bx + p.rx * s, p.by + p.ry * s, p.bz + p.rz * s); s3.setScalar(p.size);
    if (hasRay) { const n = pushed(v3, 1.0); s3.multiplyScalar(1 + 0.3 * n); }
    mat4.compose(v3, p.quat, s3); fillMesh.setMatrixAt(i, mat4);
  });
  fillMesh.instanceMatrix.needsUpdate = true;
}
return { group: root, update, setLook, AMP, SPEED };
}
