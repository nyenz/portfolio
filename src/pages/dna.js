import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './squid.css';
import { U, updateEnv } from '../world/env.js';
import { createParticles } from '../world/particles.js';
import { createPost, LENS } from '../fx/post.js';
import { quality, isTouch } from '../core/quality.js';
import { createDNA } from '../creatures/dna.js';

// DNA study page: the real double helix as cubes, beads and light dust, and the copying fork. Look around by dragging; the pointer pushes the dust.
const cfg = quality.cfg;
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('sq-world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, cfg.dpr);
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02090d);
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.1, 400);
camera.position.set(1.5, 2, 15);
const target = new THREE.Vector3();
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.06; controls.enablePan = false; controls.minDistance = 6; controls.maxDistance = 45;
controls.autoRotate = !params.has('still'); controls.autoRotateSpeed = 0.35;
canvas.addEventListener('pointerdown', () => { controls.autoRotate = false; });

const mid = createParticles('mid', cfg.mid), near = createParticles('near', cfg.near), far = createParticles('far', Math.round(cfg.far * 0.5));
scene.add(far.points, mid.points, near.points);

// light: sun coming down through the water, blue-green sky light, and a soft environment so the scales shine
{
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(), sg = new THREE.SphereGeometry(30, 32, 16), pa = sg.attributes.position, cl = [];
  for (let i = 0; i < pa.count; i++) {
    const h = Math.min(1, Math.max(0, pa.getY(i) / 60 + 0.5)), c = new THREE.Color(0.01, 0.05, 0.07).lerp(new THREE.Color(0.35, 0.72, 0.78), Math.pow(h, 1.6)); cl.push(c.r, c.g, c.b);
  }
  sg.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  es.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  for (const [x, y, z, w, h, k] of [[3, 14, 5, 12, 8, 7], [-10, 8, -4, 5, 9, 3.5], [8, 3, -9, 4, 8, 2.5]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k * 0.8, k * 0.95, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m);
  }
  scene.environment = pm.fromScene(es, 0.03).texture;
  scene.environmentIntensity = 0.9;
}
const SUN = new THREE.Vector3(3, 5, 6).normalize();
const key = new THREE.DirectionalLight(0xfff3dd, 1.4); key.position.copy(SUN).multiplyScalar(10);
scene.add(key, new THREE.HemisphereLight(0x9fe6ee, 0x0a2a36, 0.7));


const dna = createDNA({ N: 56, quality: quality.name });
dna.group.rotation.z = -0.5;
scene.add(dna.group);
dna.group.traverse((o) => o.layers.enable(1));
const mode = params.get('mode') || 'copy';
if (mode !== 'copy') dna.setMode(mode);
document.querySelectorAll('[data-mode]').forEach((b) => { b.classList.toggle('is-on', b.dataset.mode === dna.state.mode); b.addEventListener('click', () => { dna.setMode(b.dataset.mode); document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('is-on', x === b)); }); });

const post = createPost(renderer, scene, camera, cfg, { dof: { layer: 1, taps: isTouch ? 16 : 28 } });
LENS.uniforms.uLid.value = 1; LENS.uniforms.uDark.value = 0; LENS.uniforms.uCA.value = 0.003;
let focus = camera.position.distanceTo(target);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); post.resize(innerWidth, innerHeight, dpr); });

const MANUAL = params.has('manual');
let last = performance.now(), time = 0, pendingT = 0;
const P = { x: 0, y: 0, on: false }, rc = new THREE.Raycaster(), ctx = { ray: null, px: 800 }, fw = new THREE.Vector3();
addEventListener('pointermove', (e) => { P.x = (e.clientX / innerWidth) * 2 - 1; P.y = -((e.clientY / innerHeight) * 2 - 1); P.on = true; });
function step(h) {
  time += h; U.uTime.value = time;
  ctx.px = innerHeight * dpr / (2 * Math.tan((camera.fov * Math.PI) / 360));
  camera.updateMatrixWorld(); dna.group.updateMatrixWorld(true);
  if (P.on) { rc.setFromCamera({ x: P.x, y: P.y }, camera); ctx.ray = rc.ray.clone(); } else ctx.ray = null;
  dna.update(h, ctx);
}
renderer.setAnimationLoop((now) => {
  let dt = Math.min((now - last) / 1000, 1 / 20); last = now;
  if (MANUAL) { dt = 0; while (pendingT > 1e-6) { const h = Math.min(1 / 60, pendingT); pendingT -= h; step(h); } }
  updateEnv(0);
  U.uPx.value = innerHeight * dpr / (2 * Math.tan((camera.fov * Math.PI) / 360));
  U.uTorch.value = 0; U.uCamPos.value.copy(camera.position);
  if (dt > 0) step(dt);
  // the camera keeps its angle but follows the copying fork
  fw.copy(dna.state.forkWorld); dna.body.localToWorld(fw); dna.group.localToWorld(fw);
  if (dna.state.mode !== 'copy') fw.set(0, 0, 0).applyMatrix4(dna.group.matrixWorld);
  const dl = fw.sub(target).multiplyScalar(1 - Math.exp(-dt * 1.6)); target.add(dl); controls.target.add(dl); camera.position.add(dl);
  if (controls.enabled) controls.update();
  focus += (camera.position.distanceTo(target) - focus) * (1 - Math.exp(-dt * 2.2));
  post.dof.uniforms.uFocus.value = focus;
  post.dof.uniforms.uAper.value = 0.0055 * innerHeight * dpr; post.dof.uniforms.uMax.value = Math.max(3, 0.006 * innerHeight * dpr);
  post.bloom.strength = 0.7; post.bloom.radius = 0.7; post.bloom.threshold = 0.95;
  LENS.uniforms.uTime.value = time;
  post.composer.render(dt);
});
window.__dna = { dna, camera, controls, target, advance(t) { pendingT += t; }, simNow(t) { while (t > 1e-6) { const h = Math.min(1 / 60, t); t -= h; step(h); } this.snap(); },
  snap() { fw.copy(dna.state.forkWorld); dna.group.localToWorld(fw); const dl = fw.sub(target); target.add(dl); controls.target.add(dl); camera.position.add(dl); controls.update(); focus = camera.position.distanceTo(target); } };
