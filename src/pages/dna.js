import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createDNA, LOOKS } from '../creatures/dna.js';
import { createPost, LENS } from '../fx/post.js';
import { quality, isTouch } from '../core/quality.js';

// DNA study page. The shape is Nyenz's own (dna_combined); the looks change only what it is made of.
// Use ?look=ink|glass|pearl. Drag to turn it a little, scroll to zoom in.
const params = new URLSearchParams(location.search);
const cv = document.getElementById('cv'), wrap = document.getElementById('wrap');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500); camera.position.set(0, 0, 17);
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; }
// the old three version treated light strength differently; the factor keeps the same look
const amb = new THREE.AmbientLight(0xffffff, 0.5 * Math.PI);
const dl = new THREE.DirectionalLight(0xffffff, 0.9 * Math.PI); dl.position.set(5, 8, 10);
const dl2 = new THREE.DirectionalLight(0xffffff, 0.4 * Math.PI); dl2.position.set(-5, -6, 6);
const rim = new THREE.DirectionalLight(0xbfe4ff, 0); rim.position.set(-6, 3, -8);
scene.add(amb, dl, dl2, rim);

const dna = createDNA(); scene.add(dna.group);
const { AMP, SPEED } = dna;
const post = createPost(renderer, scene, camera, quality.cfg, { dof: { layer: 1, taps: isTouch ? 16 : 28 } });
LENS.uniforms.uLid.value = 1; LENS.uniforms.uDark.value = 0; LENS.uniforms.uCA.value = 0.0025;
function rsz() { const w = wrap.clientWidth, h = wrap.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); post.resize(w, h, dpr); }
rsz(); addEventListener('resize', rsz);

let look = LOOKS.ink, lookName = 'ink';
function setLook(name) {
  lookName = LOOKS[name] ? name : 'ink'; look = dna.setLook(lookName);
  scene.background = new THREE.Color(look.bg);
  scene.environmentIntensity = look.env;
  amb.intensity = 0.5 * Math.PI * look.light; dl.intensity = 0.9 * Math.PI * look.light; dl2.intensity = 0.4 * Math.PI * look.light; rim.intensity = look.rim || 0;
  renderer.toneMapping = look.tone === 'none' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = look.exposure;
  LENS.uniforms.uGrain.value = look.grain === undefined ? 0.045 : look.grain;
  document.querySelectorAll('[data-look]').forEach((b) => b.classList.toggle('is-on', b.dataset.look === lookName));
}
setLook(params.get('look') || 'glass');
document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => setLook(b.dataset.look)));

let isDragging = false, dragStartX = 0, dragBaseY = 0, mouseAngleY = null;
cv.addEventListener('pointerdown', (e) => { isDragging = true; dragStartX = e.clientX; dragBaseY = mouseAngleY !== null ? mouseAngleY : Math.sin(performance.now() * 0.001 * SPEED * Math.PI * 2) * AMP; });
addEventListener('pointermove', (e) => { if (!isDragging) return; mouseAngleY = Math.max(-AMP, Math.min(AMP, dragBaseY + (e.clientX - dragStartX) * 0.005)); });
addEventListener('pointerup', () => { isDragging = false; });
const START_Z = 17; let camZ = START_Z;   // zoom in only
cv.addEventListener('wheel', (e) => { e.preventDefault(); camZ = Math.max(5, Math.min(START_Z, camZ + e.deltaY * 0.02)); camera.position.z = camZ; }, { passive: false });

// the pointer pushes the cubes and dots aside, like a hand in water
const rc = new THREE.Raycaster(), P = { x: 0, y: 0, sx: 0, sy: 0, on: false };
addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); P.x = ((e.clientX - r.left) / r.width) * 2 - 1; P.y = -(((e.clientY - r.top) / r.height) * 2 - 1); if (!P.on) { P.sx = P.x; P.sy = P.y; } P.on = true; });
document.addEventListener('pointerleave', () => { P.on = false; });
let manualT = null;
renderer.setAnimationLoop((t) => {
  const sec = manualT !== null ? manualT : t * 0.001, h = wrap.clientHeight * dpr;
  dna.update(sec, mouseAngleY !== null ? mouseAngleY : Math.sin(sec * SPEED * Math.PI * 2) * AMP, h / (2 * Math.tan((camera.fov * Math.PI) / 360)), P.on ? (P.sx += (P.x - P.sx) * 0.25, P.sy += (P.y - P.sy) * 0.25, rc.setFromCamera({ x: P.sx, y: P.sy }, camera), rc.ray) : null);
  if (look.lens === 0 && look.bloom === 0) { renderer.render(scene, camera); return; }   // ink: straight to the screen, so the edges stay crisp
  post.dof.uniforms.uFocus.value = camera.position.length();
  post.dof.uniforms.uAper.value = look.lens * h * 1.4; post.dof.uniforms.uMax.value = Math.max(3, 0.007 * h);
  post.bloom.strength = look.bloom; post.bloom.radius = 0.7; post.bloom.threshold = look.th || 0.85;
  post.composer.render(0.016);
});
window.__dna = { setTime(t) { manualT = t; }, setLook, camera };
