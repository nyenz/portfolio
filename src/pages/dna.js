import * as THREE from 'three';
import { createDNA } from '../creatures/dna.js';

// DNA study page, base version: your own dna_combined code, ported as it is (black background, white dots and edged cubes).
const cv = document.getElementById('cv'), wrap = document.getElementById('wrap');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500); camera.position.set(0, 0, 17);
function rsz() { const w = wrap.clientWidth, h = wrap.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
rsz(); addEventListener('resize', rsz);
// the old three version treated light strength differently; the factor keeps the same look
scene.add(new THREE.AmbientLight(0xffffff, 0.5 * Math.PI));
const dl = new THREE.DirectionalLight(0xffffff, 0.9 * Math.PI); dl.position.set(5, 8, 10); scene.add(dl);
const dl2 = new THREE.DirectionalLight(0xffffff, 0.4 * Math.PI); dl2.position.set(-5, -6, 6); scene.add(dl2);

const dna = createDNA(); scene.add(dna.group);
const { AMP, SPEED } = dna;
let isDragging = false, dragStartX = 0, dragBaseY = 0, mouseAngleY = null;
cv.addEventListener('pointerdown', (e) => { isDragging = true; dragStartX = e.clientX; dragBaseY = mouseAngleY !== null ? mouseAngleY : Math.sin(performance.now() * 0.001 * SPEED * Math.PI * 2) * AMP; });
addEventListener('pointermove', (e) => { if (!isDragging) return; mouseAngleY = Math.max(-AMP, Math.min(AMP, dragBaseY + (e.clientX - dragStartX) * 0.005)); });
addEventListener('pointerup', () => { isDragging = false; });
const START_Z = 17; let camZ = START_Z;   // zoom in only
cv.addEventListener('wheel', (e) => { e.preventDefault(); camZ = Math.max(5, Math.min(START_Z, camZ + e.deltaY * 0.02)); camera.position.z = camZ; }, { passive: false });

let manualT = null;
renderer.setAnimationLoop((t) => {
  const sec = manualT !== null ? manualT : t * 0.001;
  dna.update(sec, mouseAngleY !== null ? mouseAngleY : Math.sin(sec * SPEED * Math.PI * 2) * AMP);
  renderer.render(scene, camera);
});
window.__dna = { setTime(t) { manualT = t; }, camera };
