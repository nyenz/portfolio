import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './squid.css';
import { U, updateEnv } from '../world/env.js';
import { createWater } from '../world/water.js';
import { createParticles } from '../world/particles.js';
import { createShafts } from '../world/shafts.js';
import { createPost, LENS } from '../fx/post.js';
import { quality, isTouch } from '../core/quality.js';
import { createFish } from '../creatures/fish.js';

// Fish study page: one koi in open water, with free look-around and the same soft camera focus as the squid page.
const cfg = quality.cfg;
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('sq-world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, cfg.dpr);
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 400);
const DEPTH_Y = -6;
const anchor = new THREE.Vector3(0, DEPTH_Y, 0);
const target = anchor.clone();
camera.position.set(0.8, DEPTH_Y + 0.7, 5.0);

const controls = new OrbitControls(camera, canvas);
controls.target.copy(target);
controls.enableDamping = true; controls.dampingFactor = 0.06;
controls.enablePan = false; controls.minDistance = 1.6; controls.maxDistance = 12;
controls.autoRotate = !params.has('still'); controls.autoRotateSpeed = 0.3;
canvas.addEventListener('pointerdown', () => { controls.autoRotate = false; });

const water = createWater();
const shafts = createShafts(cfg.shafts);
const far = createParticles('far', Math.round(cfg.far * 0.6));
const mid = createParticles('mid', cfg.mid);
const near = createParticles('near', cfg.near);
scene.add(water.mesh, shafts.mesh, far.points, mid.points, near.points);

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

const KINDS = { koi: { type: 'koi', palette: params.get('koi') || 'sanke', size: 2.6 }, ember: { type: 'betta', palette: 'ember', size: 2.2 }, opal: { type: 'betta', palette: 'opal', size: 2.2 } };
let fish = null;
function setFish(name) {
  const k = KINDS[name] || KINDS.koi, old = fish;
  fish = createFish(k);
  fish.group.position.copy(old ? old.group.position : anchor);
  if (old) { fish.state.pos.copy(old.state.pos); fish.state.yaw = old.state.yaw; fish.state.wpInit = false; }
  scene.add(fish.group);
  fish.group.traverse((o) => o.layers.enable(1));
  if (old) { scene.remove(old.group); old.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  if (window.__fish) window.__fish.fish = fish;
  document.querySelectorAll('[data-fish]').forEach((b) => b.classList.toggle('is-on', b.dataset.fish === name));
}
setFish(params.get('fish') || 'koi');
document.querySelectorAll('[data-fish]').forEach((b) => b.addEventListener('click', () => setFish(b.dataset.fish)));

const post = createPost(renderer, scene, camera, cfg, { dof: { layer: 1, taps: isTouch ? 16 : 28 } });
let focus = camera.position.distanceTo(target);
LENS.uniforms.uLid.value = 1; LENS.uniforms.uDark.value = 0; LENS.uniforms.uCA.value = 0.0035;

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post.resize(innerWidth, innerHeight, dpr);
});

let last = performance.now(), time = 0, pendingT = 0;
const MANUAL = params.has('manual');
const ctx = { anchor, reach: 8, lure: null, lureSpeed: 0 };
// pointer -> a point in the water at the fish's depth (the fish reacts to it)
const P = { x: 0, y: 0, px: 0, py: 0, speed: 0, on: false }, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
addEventListener('pointermove', (e) => { P.x = (e.clientX / innerWidth) * 2 - 1; P.y = -((e.clientY / innerHeight) * 2 - 1); P.speed = Math.hypot(e.movementX || 0, e.movementY || 0) / 14; P.on = true; });
function aimPointer() {
  if (!P.on) { ctx.lure = null; return; }
  plane.constant = -fish.group.position.y; ray.setFromCamera({ x: P.x, y: P.y }, camera);
  ctx.lure = ray.ray.intersectPlane(plane, hit) ? hit : null; ctx.lureSpeed = P.speed; P.speed *= 0.9;
}
function step(h) { time += h; U.uTime.value = time; fish.update(h, ctx); }
renderer.setAnimationLoop((now) => {
  let dt = Math.min((now - last) / 1000, 1 / 20);
  if (MANUAL) { dt = 0; while (pendingT > 1e-6) { const h = Math.min(1 / 60, pendingT); pendingT -= h; step(h); } }
  last = now;
  updateEnv(300);   // open water, a little brighter than the squid's deep
  U.uTop.value.set(0x1a6f80); U.uMid.value.set(0x0a4455); U.uDeep.value.set(0x03222c); U.uFog.value.set(0x07404f);
  U.uTorch.value = 0.0;
  U.uPx.value = innerHeight * dpr / (2 * Math.tan((camera.fov * Math.PI) / 360));
  if (dt > 0) { time += dt; U.uTime.value = time; aimPointer(); fish.update(dt, ctx); }

  // the camera keeps its angle but follows the fish gently
  const dl = fish.group.position.clone().sub(target).multiplyScalar(1 - Math.exp(-dt * 1.4));
  target.add(dl); controls.target.add(dl); camera.position.add(dl);
  if (controls.enabled) controls.update();
  U.uCamPos.value.copy(camera.position);
  water.update(camera); shafts.update(camera);
  U.uFlow.value.y -= dt * 0.15; U.uFlow.value.x -= dt * 0.1;

  focus += (camera.position.distanceTo(fish.group.position) - focus) * (1 - Math.exp(-dt * 2.2));
  post.dof.uniforms.uFocus.value = window.__fixFocus || focus;
  post.dof.uniforms.uAper.value = 0.009 * innerHeight * dpr; post.dof.uniforms.uMax.value = Math.max(3, 0.007 * innerHeight * dpr);   // a lighter focus blur than the squid page
  post.bloom.strength = 0.55 * (isTouch ? 0.85 : 1); post.bloom.radius = 0.8; post.bloom.threshold = 0.75;
  LENS.uniforms.uTime.value = time;
  post.composer.render(dt);
});
window.__fish = { ctx, fish, camera, controls, target, post, advance(t) { pendingT += t; }, snapFocus() { focus = camera.position.distanceTo(fish.group.position); }, simNow(t) { while (t > 1e-6) { const h = Math.min(1 / 60, t); t -= h; step(h); } this.snapCam(); },
  snapCam() { const dl = fish.group.position.clone().sub(target); target.add(dl); controls.target.add(dl); camera.position.add(dl); controls.update(); focus = camera.position.distanceTo(fish.group.position); },
  view(name) {   // fixed views relative to the fish: side, top, front, three-quarter
    const q = fish.group.quaternion, d = new THREE.Vector3(...({ side: [0.1, 0.12, 1], top: [0.2, 1, 0.05], front: [1, 0.15, 0.3], tq: [0.2, 0.9, 0.6], rear: [-1, 0.15, 0.4] }[name] || [0, 0, 1])).normalize().applyQuaternion(q);
    camera.position.copy(fish.group.position).addScaledVector(d, name === 'side' || name === 'top' ? 4.2 : 3.6); controls.update(); focus = camera.position.distanceTo(fish.group.position);
  } };
