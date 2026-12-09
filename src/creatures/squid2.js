import * as THREE from 'three';
import { U as ENVU } from '../world/env.js';

/* Colossal squid, rebuilt from Nyenz's reference stills and swim video.
   Proportions are measured from the top and side views, in units of the body length
   (collar rim to fin tip = 1):
   - mantle: a fat egg cut open at the front (big dark collar opening, pale rim), 0.40 long,
     0.42 wide, then a sharp narrowing into a thin tail rod
   - fin: a huge heart shape from 0.40 to the tip, 0.42 wide at its rounded front lobes,
     pale see-through margins, a dark midrib groove running the whole back
   - head: 0.17 long with large silver eyes; funnel under the collar
   - 8 pale arms (~0.45) with saw-tooth hooks on the inner side and pink bands
   - 2 tentacles (~1.25) with thin banded stalks and leaf-shaped serrated clubs
   Swim: fin first, upward. The mantle pulses, the fins beat in a wave, arms gather on each
   push and open on the glide, tentacles trail with a travelling wave. Every part moves together.

   Local axes: +X = toward the fin tip (direction of travel), +Y = back (dorsal), Z = side. */

const cl = (x, a, b) => (x < a ? a : x > b ? b : x);
const lp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const k1 = (dt, r) => 1 - Math.exp(-dt * r);
const TAU = Math.PI * 2;

// part ids (shader)
const P_MANTLE = 0, P_INNER = 1, P_HEAD = 2, P_FIN = 3, P_ARM = 4, P_TENT = 5, P_EYE = 6, P_FUNNEL = 7, P_HOOK = 8;

/* ------------------------------------------------------------------ shape */
// mantle half-width along the body (x = 0 at the collar rim)
const MANTLE = [[-0.06, 0.186], [-0.03, 0.196], [0.0, 0.206], [0.05, 0.22], [0.1, 0.23], [0.16, 0.235], [0.22, 0.232], [0.28, 0.217], [0.33, 0.188], [0.37, 0.142], [0.4, 0.092], [0.425, 0.052], [0.45, 0.03], [0.5, 0.024], [0.6, 0.02], [0.8, 0.012], [0.95, 0.006], [1.0, 0.002]];
const HEAD = [[0.07, 0.078], [0.03, 0.082], [0.0, 0.088], [-0.04, 0.104], [-0.08, 0.118], [-0.12, 0.116], [-0.17, 0.106], [-0.22, 0.096], [-0.27, 0.092], [-0.31, 0.09], [-0.335, 0.074], [-0.345, 0.001]].reverse();   // narrow neck in the collar, widest at the eyes   // ascending x for curve()   // ascending x for curve()
function curve(tab, x) {
  // Catmull-Rom through the profile points (smooth, no kinks -> no shading bands)
  if (x <= tab[0][0]) return tab[0][1];
  if (x >= tab[tab.length - 1][0]) return tab[tab.length - 1][1];
  let i = 0; while (i < tab.length - 2 && tab[i + 1][0] < x) i++;
  const p0 = tab[Math.max(0, i - 1)], p1 = tab[i], p2 = tab[i + 1], p3 = tab[Math.min(tab.length - 1, i + 2)];
  const h = p2[0] - p1[0], t = (x - p1[0]) / h;
  const m1 = (p2[1] - p0[1]) / ((p2[0] - p0[0]) || 1) * h, m2 = (p3[1] - p1[1]) / ((p3[0] - p1[0]) || 1) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}
// fin half-width: rounded front lobes, straight-ish edges to a sharp tip
export function finHalf(x) {
  const u = (x - 0.4) / 0.6;
  if (u <= 0 || u >= 1) return 0;
  if (u < 0.42) return 0.32 * Math.pow(Math.sin((u / 0.42) * Math.PI / 2), 0.5);    // broad rounded fan
  const v = (u - 0.42) / 0.58;
  return 0.32 * Math.pow(Math.max(1 - Math.pow(v, 1.5), 0), 0.62);                  // full sides, short point
}

/* --------------------------------------------------------------- geometry */
function GeoBuilder() {
  const pos = [], rest = [], part = [], uv = [], idx = [];
  return {
    pos, rest, part, uv, idx,
    v(p, pr, u, w) { pos.push(p.x, p.y, p.z); rest.push(p.x, p.y, p.z); part.push(pr); uv.push(u, w); return pos.length / 3 - 1; },
    grid(nu, nv, fn, pr, flip, wrapV, uvx) {
      const b = pos.length / 3, tmp = new THREE.Vector3();
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { fn(i / nu, j / nv, tmp); this.v(tmp, pr, uvx === undefined ? i / nu : uvx, j / nv); }
      const C = nv + 1;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const a = b + i * C + j, c = a + C, d = a + 1, e = c + 1;
        if (flip) idx.push(a, d, c, d, e, c); else idx.push(a, c, d, d, c, e);
      }
      void wrapV;
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aRest', new THREE.Float32BufferAttribute(rest, 3));
      g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
      g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    },
  };
}

// cross-section of the mantle: a slightly squarish ellipse with a dorsal groove
// collar edge: the back reaches forward over the head, the belly side is cut back with a notch for the funnel
const rimX = (a) => -0.05 + 0.08 * Math.pow((1 - Math.cos(a)) / 2, 1.15) + 0.03 * Math.exp(-Math.pow((Math.abs(a) - Math.PI) / 0.32, 2));
function mantlePoint(x, a, scaleR, out) {
  // near the lip the belly side curls in, so the opening reads as a rounded mouth, not a cut tube
  const vent = Math.pow(Math.max(0, -Math.cos(a)), 1.5);
  const nearLip = 1 - ss(rimX(a), rimX(a) + 0.12, x);
  const r = curve(MANTLE, x) * scaleR * (1 + 0.03 * (1 - ss(-0.08, 0.05, x))) * (1 - 0.16 * vent * nearLip * nearLip);
  const mantleZone = 1 - ss(0.36, 0.44, x);
  const hRatio = lp(1.55, 0.75, mantleZone);   // a little lower than wide (side vs top photos)   // fullest in the front third (side photo)   // flatter at the collar, deep mid-mantle   // deepest mid-mantle (side photo)   // round at the collar, deeper than wide toward the rear (side photo)   // wide and flat at the collar, deep and round behind it   // flat and wide at the collar, round behind           // tail rod is flatter
  const ca = Math.cos(a), sa = Math.sin(a);
  const sq = 1;
  const rk = ss(0.03, 0.2, x) * mantleZone;
  const keel = ss(0.04, 0.36, x);
  const groove = (1 + 0.05 * keel * mantleZone * Math.exp(-(a * a) / 0.2))   // the side photo shows a smooth arched back   // sharp roof: a peaked, not round, profile            // roof shape
               * (1 + 0.05 * keel * Math.exp(-(a * a) / 0.004))                         // the raised rod on the midline
               * (1 - 0.06 * keel * Math.exp(-Math.pow(Math.abs(a) - 0.2, 2) / 0.004));   // a crease each side of the rod
  void rk;
  const ventralFlat = 1;
  const rr = r * sq * groove * ventralFlat;
  const yAsym = lp(1, lp(0.94, 1.1, (1 - ca) / 2), mantleZone);   // flatter back, fuller belly, kept smooth along the body   // flatter back, deep rounded belly
  // the body rides slightly high behind the mantle so the fin sits on the back
  const lift = 0.02 * ss(0.3, 0.5, x);
  return out.set(x, ca * rr * hRatio * yAsym + lift - 0.012 * mantleZone, sa * rr);
}

function buildBody() {
  const B = GeoBuilder();
  const NA = 56;
  // outer mantle + tail rod (angle a: 0 = top)
  B.grid(110, NA, (u, v, o) => { const a = (v - 0.5) * TAU; const x = lp(rimX(a), 1.0, Math.pow(u, 1.15)); mantlePoint(x, a, 1, o); }, P_MANTLE, false);
  // inner wall of the collar opening (dark), slightly inside the rim
  // rolled lip: a half-round from the outer skin to the inner wall
  B.grid(8, NA, (u, v, o) => { const a = (v - 0.5) * TAU, t = u * Math.PI; mantlePoint(rimX(a) - 0.022 * Math.sin(t), a, 1 - 0.085 * (1 - Math.cos(t)), o); }, P_MANTLE, false, undefined, 0);
  B.grid(16, NA, (u, v, o) => { const x = lp(rimX((v - 0.5) * TAU), 0.22, u); mantlePoint(x, (v - 0.5) * TAU, 0.83 * (1 - u * 0.25), o); }, P_INNER, true);
  // head (neck hidden inside the collar, bulge, crown where the arms grow)
  B.grid(40, 40, (u, v, o) => {
    const x = lp(0.07, -0.345, u), r = curve(HEAD, x), a = (v - 0.5) * TAU;
    // eye orbits: the sides swell where the eyes sit
    const orb = Math.exp(-Math.pow((x + 0.1) / 0.07, 2)) * Math.pow(Math.abs(Math.sin(a)), 1.5) * Math.exp(-Math.pow(Math.cos(a) + 0.05, 2) / 0.5);
    o.set(x, Math.cos(a) * r * 1.05 - 0.005, Math.sin(a) * r * 0.9 * (1 + 0.16 * orb));
  }, P_HEAD, true);
  // funnel: a short cone under the head, coming out of the collar
  B.grid(14, 18, (u, v, o) => {
    const x = lp(0.04, -0.14, u), r = lp(0.05, 0.022, Math.pow(u, 0.7)) * (1 + 0.22 * ss(0.85, 1, u)), a = (v - 0.5) * TAU;
    o.set(x, -0.125 - u * 0.012 + Math.cos(a) * r * 0.8, Math.sin(a) * r * 1.05);
  }, P_FUNNEL, true);
  return B.build();
}

function buildEyes() {
  const B = GeoBuilder();
  for (const side of [-1, 1]) {
    B.grid(18, 24, (u, v, o) => {
      const th = u * Math.PI, ph = v * TAU, r = 0.066;
      // the eye looks sideways (local z), u=0 at the pupil
      o.set(Math.sin(th) * Math.cos(ph) * r - 0.1, Math.sin(th) * Math.sin(ph) * r * 0.95 - 0.008, side * (0.066 + Math.cos(th) * r));
    }, P_EYE, side < 0);
  }
  return B.build();
}

/* fin: a dynamic double-sided sheet (one per side). Rebuilt on the CPU each frame for the beat. */
function buildFin() {
  const NX = 46, NZ = 14;
  const B = GeoBuilder();
  for (const side of [-1, 1]) {
    B.grid(NX, NZ, (u, v, o) => {
      // rows run from the midline (v=0) to the edge (v=1); the front of each row moves forward
      // toward the edge so the lobes overhang the waist like the reference's heart shape
      const x0 = 0.402 - 0.05 * Math.pow(v, 1.6);   // the lobes reach forward beside the mantle (dorsal photo)
      const x = lp(x0, 1.0, u), w = finHalf(x);
      o.set(x, 0, side * (0.012 + v * Math.max(w - 0.012, 0)));
    }, P_FIN, side > 0);
  }
  const g = B.build();
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  return { geo: g, NX, NZ };
}

/* limbs: tubes rebuilt from chains each frame */
function buildLimbs(specs, RAD) {
  const B = GeoBuilder();
  const rings = [];
  specs.forEach((L, li) => {
    const start = B.pos.length / 3;
    for (let i = 0; i <= L.n; i++) for (let j = 0; j <= RAD; j++) B.v(new THREE.Vector3(), L.part, i / L.n, j / RAD);
    for (let i = 0; i < L.n; i++) for (let j = 0; j < RAD; j++) {
      const a = start + i * (RAD + 1) + j, c = a + RAD + 1;
      B.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    rings.push(start);
    // rest coords for the pattern: (s along, angle, limb id)
    for (let i = 0; i <= L.n; i++) for (let j = 0; j <= RAD; j++) { const k = (start + i * (RAD + 1) + j) * 3; B.rest[k] = (i / L.n) * L.len; B.rest[k + 1] = j / RAD; B.rest[k + 2] = li; }
  });
  const g = B.build();
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  return { geo: g, rings };
}

/* hooks: small saw-tooth blades along the arms and the tentacle clubs (5 verts each, rewritten every frame) */
function buildHooks(list) {
  const n = list.length, pos = new Float32Array(n * 5 * 3), nor = new Float32Array(n * 5 * 3), rest = new Float32Array(n * 5 * 3), part = new Float32Array(n * 5), uv = new Float32Array(n * 5 * 2), idx = [];
  list.forEach((h, k) => {
    for (let v = 0; v < 5; v++) { const o = k * 5 + v; part[o] = P_HOOK; rest[o * 3] = h.s * h.len; rest[o * 3 + 1] = v === 4 ? 1 : 0; rest[o * 3 + 2] = h.li; uv[o * 2] = h.s; uv[o * 2 + 1] = v === 4 ? 1 : 0; }
    const b = k * 5;
    idx.push(b, b + 1, b + 4, b + 1, b + 2, b + 4, b + 2, b + 3, b + 4, b + 3, b, b + 4);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/* ----------------------------------------------------------------- shader */
function suckMat0Vert() {
  return /* glsl */`
      varying vec3 vN, vW; varying float vY;
      void main(){
        vY = position.y;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
}
const VERT = /* glsl */`
  attribute vec3 aRest; attribute float aPart; attribute vec2 aUv;
  uniform float uPulse, uFlare, uTime; uniform vec2 uBend;
  varying vec3 vRest, vN, vW, vL, vNL; varying float vPart; varying vec2 vUv;
  void main(){
    vec3 p = position;
    // mantle breathing: the mantle squeezes on each push, the rim flares on the refill
    if (aPart < 1.5) {
      float zone = (1.0 - smoothstep(0.30, 0.43, p.x));
      float rim = 1.0 - smoothstep(-0.05, 0.36, p.x);
      float k = 1.0 - uPulse * 0.12 * zone + uFlare * 0.5 * rim * rim;   // the collar opens like a bell (swim video)
      p.yz *= k;
    }
    // funnel: swells as water is pushed through it and swings a little with the turn
    if (aPart > 6.5 && aPart < 7.5) {
      float fk = smoothstep(0.0, -0.14, p.x);
      p.y = -0.125 + (p.y + 0.125) * (1.0 + 0.4 * uPulse * (0.4 + 0.6 * fk));
      p.z *= 1.0 + 0.4 * uPulse * (0.4 + 0.6 * fk);
      p.z += uBend.y * 4.0 * fk; p.y += 0.01 * uPulse * fk;
    }
    // the body is not a rod: it flexes a little, the tail lagging behind the head (x < -0.3 = the limbs, left alone)
    float bx = max(p.x + 0.3, 0.0), bg = bx * bx;
    p.y += uBend.x * bg; p.z += uBend.y * bg;
    vRest = aRest; vPart = aPart; vUv = aUv;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vW = w.xyz; vL = p;
    vN = normalize(mat3(modelMatrix) * normal);
    vNL = normal;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uCamPos, uSunD, uFog, uTop, uDeepTint;
  uniform float uFogD, uTime, uTorch, uLook, uFin, uPulse;
  uniform vec2 uEye;
  varying vec3 vRest, vN, vW, vL, vNL; varying float vPart; varying vec2 vUv;

  float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * n3(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }

  const vec3 RED = vec3(0.74, 0.085, 0.11);
  const vec3 RED2 = vec3(0.92, 0.2, 0.22);
  const vec3 PALE = vec3(0.92, 0.86, 0.88);
  const vec3 LIMB = vec3(0.82, 0.22, 0.3);

  void main(){
    int part = int(vPart + 0.5);
    vec3 N = normalize(vN + vec3(0.0, 1e-5, 0.0));
    vec3 V = normalize(uCamPos - vW);
    if (!gl_FrontFacing) N = -N;
    if (vPart > 3.5 && vPart < 5.5) { N = normalize(vN); if (dot(N, V) < 0.0) N = -N; }   // limbs are closed tubes: the side we see always faces us
    if (vPart < 3.5) {
      vec3 bq = vRest * 46.0;
      float e0 = n3(bq), ex = n3(bq + vec3(0.37, 0.0, 0.0)), ey = n3(bq + vec3(0.0, 0.37, 0.0)), ez = n3(bq + vec3(0.0, 0.0, 0.37));
      vec3 g = vec3(ex - e0, ey - e0, ez - e0);
      N = normalize(N - (g - N * dot(g, N)) * (vPart > 5.5 ? 0.0 : 0.35));
    }
    float alpha = 1.0;
    vec3 base; float spec = 0.38, gloss = 40.0, flecks = 0.0;

    // pattern coordinates that stick to the animal
    vec3 q = vRest;
    if (part == ${P_MANTLE} || part == ${P_HEAD} || part == ${P_FUNNEL}) {
      float m = fbm(q * vec3(7.0, 9.0, 9.0));
      base = mix(RED, RED2, smoothstep(0.35, 0.75, m));
      // pale blotches and fine white flecks (the reference has lots of them on the back)
      float blot = smoothstep(0.55, 0.66, fbm(q * vec3(5.0, 16.0, 16.0) + 3.0)) * (0.35 + 0.65 * smoothstep(0.35, 0.7, fbm(q * 2.5 + 11.0)));
      blot = max(blot, smoothstep(0.5, 0.62, fbm(q * vec3(4.0, 22.0, 22.0) + 17.0)) * (1.0 - smoothstep(0.02, 0.12, vUv.x)) * float(part == ${P_MANTLE}));
      // sharp white specks of many sizes, stretched along the body, clustered in patches
      float cl1 = smoothstep(0.4, 0.68, fbm(q * vec3(3.0, 6.0, 6.0) + 5.0));
      float fl = fbm(q * vec3(14.0, 44.0, 44.0) + 2.0) + 0.35 * (n3(q * vec3(60.0, 200.0, 200.0)) - 0.5);
      float sp1 = smoothstep(0.63, 0.645, fl);                                           // hard-edged, ragged flakes            // irregular patches
      float scr = abs(fract(dot(q, vec3(6.0, 31.0, 17.0)) + n3(q * 20.0) * 0.6) - 0.5);
      float sp2 = smoothstep(0.03, 0.0, scr) * smoothstep(0.55, 0.75, fbm(q * 9.0 + 1.0));   // thin scratches
      float fleck = max(sp1, sp2 * 0.9) * (0.35 + 0.65 * cl1);
      float dorsal = smoothstep(-0.05, 0.08, vL.y);
      flecks = clamp(blot * 0.3 + fleck * (0.7 + 0.3 * dorsal), 0.0, 1.0);
      // dark midline groove
      // bright raised rod on the midline, dark creases either side of it
      float kk = smoothstep(0.06, 0.3, vL.x) * dorsal;
      float rodK = exp(-pow(vL.z / 0.018, 2.0)) * kk;
      float crease = exp(-pow((abs(vL.z) - 0.036) / 0.011, 2.0)) * kk;
      base = mix(base, RED2 * 1.1, rodK * 0.45);
      base *= 1.0 - crease * 0.6;
      // pale collar rim
      float streak = fbm(vec3(vUv.y * 60.0, vUv.x * 6.0, 3.0));                          // streaks run back from the lip
      float streak2 = smoothstep(0.45, 0.7, fbm(vec3(vUv.y * 90.0, vUv.x * 3.0, 9.0)));
      float blotch = fbm(vec3(vUv.y * 40.0, vUv.x * 20.0, 5.0));
      float rim = 1.0 - smoothstep(0.006, 0.016 + 0.07 * streak2 * streak + 0.03 * blotch, vUv.x + (m - 0.5) * 0.04);
      rim *= 0.75 + 0.25 * smoothstep(0.3, 0.55, blotch);                                 // patchy, not an even band
      rim *= mix(0.7, 1.0, smoothstep(0.3, -0.4, vL.y / 0.2));
      if (part == ${P_MANTLE}) { base = mix(base, PALE * 0.95, rim * 0.8); flecks = max(flecks * (1.0 - rim), smoothstep(0.6, 0.75, streak) * (1.0 - smoothstep(0.04, 0.2, vUv.x)) * 0.8); }
      if (part == ${P_HEAD}) {
        float sideK = smoothstep(0.03, 0.08, abs(vL.z)) * smoothstep(0.08, -0.06, vL.y);
        float hm = fbm(vec3(vL.x * 45.0, vL.y * 45.0, vL.z * 25.0) + 3.0);
        vec3 green = mix(vec3(0.05, 0.11, 0.1), vec3(0.22, 0.32, 0.28), smoothstep(0.4, 0.7, hm));
        float nearEye = smoothstep(0.13, 0.06, length(vec2(vL.x + 0.1, vL.y + 0.008)));
        base = mix(base, green, nearEye * 0.85 * smoothstep(0.3, 0.5, hm + 0.2));   // red and green-silver mottling
        base = mix(base, green * 1.5, smoothstep(0.36, 0.56, hm) * 0.8 * smoothstep(-0.34, -0.2, vL.x));   // the whole head is mottled teal and red (close-ups)
        flecks *= 0.8;
        float de = length(vec2(vL.x + 0.1, vL.y + 0.008)) * step(0.03, abs(vL.z)) + (1.0 - step(0.03, abs(vL.z)));
        base = mix(base, vec3(0.45, 0.5, 0.45), smoothstep(0.012, 0.0, abs(de - 0.05)) * 0.3);  // faint silver rim
        base *= 1.0 - 0.25 * smoothstep(0.062, 0.05, de);
        float mot = smoothstep(0.4, 0.65, fbm(vec3(vL.x * 60.0, vL.y * 60.0, vL.z * 30.0)));
        base = mix(base, mix(vec3(0.1, 0.24, 0.23), vec3(0.34, 0.5, 0.46), mot), smoothstep(0.11, 0.07, de) * 0.75);   // mottled silvery-green skin around the eye   // silvery-green skin around the eye                                         // the socket is a little darker
        flecks *= smoothstep(0.05, 0.08, de);
      }
      if (part == ${P_MANTLE} || part == ${P_HEAD}) {   // chromatophores: slow darker waves roll along the skin, the red deepens on each push
        float cw = 0.5 + 0.5 * sin(vL.x * 9.0 - uTime * 0.7 + fbm(q * 3.0 + vec3(uTime * 0.05)) * 5.0);
        base *= 1.0 - 0.16 * cw * cw * (0.4 + 0.6 * dorsal);
        base *= mix(vec3(1.0), vec3(1.1, 0.88, 0.88), uPulse * 0.6);
      }
      if (part == ${P_FUNNEL}) { base = mix(vec3(0.3, 0.33, 0.32), vec3(0.45, 0.14, 0.17), smoothstep(0.4, 0.7, m) * 0.6); flecks *= 0.3; }   // pale grey funnel tube
    } else if (part == ${P_INNER}) {
      base = vec3(0.012, 0.02, 0.03);
      float rim = 1.0 - smoothstep(0.0, 0.05, vUv.x);
      base = mix(base, PALE * 0.9, rim * 0.8);
      spec = 0.15;
    } else if (part == ${P_FIN}) {
      float w = max(1e-3, ${'finHalfGLSL'}(vL.x));
      float e = clamp(abs(vL.z) / w, 0.0, 1.0);
      float m = fbm(q * vec3(6.0, 6.0, 9.0));
      base = mix(RED, RED2, smoothstep(0.35, 0.7, m));
      // ribs radiating from the midline and the dark midrib
      float rib = smoothstep(0.75, 1.0, sin(atan(abs(vL.z), (vL.x - 0.38)) * 60.0 + m * 4.0)) * (1.0 - e) * 0.25;
      base *= 1.0 - rib;
      base *= 1.0 - 0.6 * exp(-pow(vL.z / 0.014, 2.0));
      float vband = exp(-pow((abs(vL.z) - 0.05 * (1.0 - smoothstep(0.45, 1.0, vL.x))) / 0.016, 2.0)) * smoothstep(0.42, 0.5, vL.x);
      base *= 1.0 - vband * 0.45;                                          // the dark V on the fin's midline
      // pale, see-through margin
      float rag = fbm(vec3(vL.x * 40.0, vL.z * 6.0, 2.0));
      float margin = smoothstep(0.62, 0.9, e + (m - 0.5) * 0.3 + (rag - 0.5) * 0.35);
      base *= 1.0 - 0.9 * exp(-pow(vL.z / 0.011, 2.0)) * smoothstep(0.46, 0.56, vL.x) * (1.0 - smoothstep(0.9, 0.98, vL.x));   // the deep dark slit
      float vc = abs(vL.z) - (vL.x - 0.5) * 0.35;                                       // creases angled back from the slit
      float crease = exp(-pow(fract(vc * 22.0) - 0.5, 2.0) / 0.006) * smoothstep(0.5, 0.6, vL.x) * (1.0 - e) * smoothstep(0.02, 0.06, abs(vL.z));
      base *= 1.0 - crease * 0.35;
      base = mix(base, PALE * 1.08, margin * 0.92);
      float blot = smoothstep(0.68, 0.76, fbm(q * vec3(8.0, 8.0, 12.0) + 9.0));
      flecks = blot * 0.7 * (1.0 - margin);
      alpha = mix(1.0, 0.38, margin) * (1.0 - smoothstep(0.86 + rag * 0.12, 0.99, e));   // thin, see-through, torn edge   // ragged, see-through edge
      spec = 0.4;
    } else if (part == ${P_ARM} || part == ${P_TENT}) {
      float s = vRest.x, ang = vRest.y, f = vUv.x;  // distance along, angle around (0 = inner face), fraction along
      float c = cos(ang * 6.2831853);
      float inner = smoothstep(0.1, 0.75, c);         // oral face (where the hooks sit)
      float outer = smoothstep(0.2, -0.7, c);         // aboral back of the arm
      float m = fbm(vec3(s * 18.0, ang * 4.0, vRest.z * 3.1));
      if (part == ${P_ARM}) {
        // arm close-ups: grey-teal skin, pale streaks running along the arm, irregular red-pink patches on the
        // back that thin out toward the tip, a lighter sucker face, faint rings
        // arm close-ups: pale cream-grey skin; soft salmon-red blotches gathered in loose clusters on the back,
        // thinning toward the tip; the sucker face is darker teal. No stripes, no rings.
        float n1 = fbm(vec3(s * 7.0, ang * 2.5, vRest.z * 2.3));
        vec3 skin = mix(vec3(0.19, 0.26, 0.26), vec3(0.4, 0.45, 0.43), smoothstep(0.3, 0.72, n1));   // linear values
        float big = fbm(vec3(s * 10.0, ang * 3.2, vRest.z * 3.0 + 9.0));
        float small = fbm(vec3(s * 46.0, ang * 9.0, vRest.z * 5.0 + 3.0));
        float rpatch = smoothstep(0.47, 0.58, big * 0.58 + small * 0.42);
        rpatch *= (0.2 + 0.8 * outer) * (1.0 - 0.6 * smoothstep(0.5, 1.0, f));
        base = mix(skin, mix(vec3(0.58, 0.12, 0.13), vec3(0.7, 0.3, 0.28), small), rpatch * 0.82);
        base = mix(base, vec3(0.05, 0.14, 0.15), inner * 0.7);          // the sucker face is darker teal
        base = mix(base, RED2 * 0.85, (1.0 - smoothstep(0.02, 0.12, f)) * 0.75);   // red where it meets the head
        flecks = smoothstep(0.7, 0.78, fbm(vec3(s * 70.0, ang * 12.0, vRest.z * 7.0))) * 0.25 * outer;
      } else {
        // stalk: crisp red / white bands, red near the base; club: pale with pink blotches
        // stalk: pale and smooth like the arms, with soft uneven pink rings that come and go; fleshy red base
        float ringN = fbm(vec3(s * 5.0, vRest.z * 3.0, 1.0));
        float ring = smoothstep(0.25, 0.75, 0.5 + 0.5 * sin(s * 240.0 + ringN * 9.0)) * smoothstep(0.38, 0.6, ringN);
        vec3 stalk = mix(vec3(0.3, 0.35, 0.34), vec3(0.55, 0.17, 0.17), ring * 0.55);
        stalk = mix(stalk, RED2 * 0.8, (1.0 - smoothstep(0.0, 0.3, f)) * (0.5 + 0.5 * fbm(vec3(s * 30.0, ang * 3.0, vRest.z * 4.0 + 5.0))));   // the flesh of the head fades slowly into the stalk
        float club = smoothstep(0.81, 0.86, f);
        // club: pink-red mottled with white, the toothed edge and the tip go pale
        float mot = fbm(vec3(s * 70.0, ang * 7.0, vRest.z * 5.0 + 4.0));
        vec3 clubC = mix(vec3(0.5, 0.08, 0.12), vec3(0.4, 0.42, 0.42), smoothstep(0.42, 0.62, mot));
        float cu = clamp((f - 0.83) / 0.17, 0.0, 1.0);
        clubC = mix(clubC, vec3(0.45, 0.46, 0.45), smoothstep(0.75, 1.0, cu) * 0.7 + inner * 0.25);
        base = mix(stalk, clubC, club);
        flecks = club * smoothstep(0.66, 0.74, fbm(vec3(s * 60.0, ang * 6.0, 2.0))) * 0.6;
      }
      // the joint: near the head the limb wears the head's own skin (same red, same teal mottling), then hands over to its own colour
      float jw = 1.0 - smoothstep(0.0, part == ${P_ARM} ? 0.16 : 0.4, f);
      vec3 hb = mix(RED, RED2, smoothstep(0.35, 0.75, fbm(vL * vec3(7.0, 9.0, 9.0))));
      float hmj = fbm(vec3(vL.x * 45.0, vL.y * 45.0, vL.z * 25.0) + 3.0);
      vec3 grj = mix(vec3(0.05, 0.11, 0.1), vec3(0.22, 0.32, 0.28), smoothstep(0.4, 0.7, hmj));
      hb = mix(hb, grj * 1.5, smoothstep(0.36, 0.56, hmj) * 0.8 * smoothstep(-0.34, -0.2, vL.x));
      base = mix(base, hb, (part == ${P_ARM} ? jw * jw : jw) * 0.94);
      flecks *= 1.0 - jw;
      spec = 0.32; gloss = 30.0;
    } else if (part == ${P_HOOK}) {
      // hook: bone white, a little pink at the root, glossy
      base = mix(vec3(0.45, 0.55, 0.56), vec3(0.82, 0.86, 0.85), smoothstep(0.0, 0.8, vRest.y));
      spec = 0.5; gloss = 50.0;
    } else { // eye
      vec3 c = vec3(-0.1, -0.008, sign(vL.z) * 0.066);
      vec3 d = normalize((vL - c) / vec3(0.066, 0.0627, 0.066));   // undo the eyeball's flattening
      vec3 look = normalize(vec3(uEye.x * 0.25, uEye.y * 0.18, sign(vL.z)));
      float k = dot(d, look);
      // red lid -> silver ring -> green-grey iris -> big black pupil
      vec3 iris = mix(vec3(0.62, 0.7, 0.68), vec3(0.36, 0.44, 0.42), smoothstep(0.9, 0.95, k));
      vec3 tng = normalize(cross(look, vec3(0.0, 1.0, 0.0)));
      float ang = atan(dot(d, cross(look, tng)), dot(d, tng));
      float fib = n3(vec3(ang * 9.0, k * 30.0, 1.0)) * 0.6 + 0.2 * sin(ang * 46.0 + k * 20.0);
      vec3 lid = mix(vec3(0.3, 0.38, 0.34), vec3(0.55, 0.22, 0.24), smoothstep(0.55, 0.7, n3(d * 18.0)));   // mottled green-grey and red lid
      vec3 irisC = mix(vec3(0.09, 0.24, 0.25), vec3(0.28, 0.48, 0.47), fib * 0.7);   // linear teal
      irisC = mix(irisC, vec3(0.4, 0.55, 0.52), smoothstep(0.02, 0.0, abs(k - 0.72)) * 0.7 + smoothstep(0.02, 0.0, abs(k - 0.84)) * 0.6 + smoothstep(0.015, 0.0, abs(k - 0.91)) * 0.5);   // concentric rings
      vec3 skin = mix(RED * 0.8, vec3(0.34, 0.48, 0.44), smoothstep(0.4, 0.65, n3(d * 22.0)));   // the eyeball's edge is covered by mottled skin
      base = mix(skin, vec3(0.32, 0.4, 0.38), smoothstep(0.2, 0.3, k));            // silver-green lid ring           // dark rim around the iris
      base = mix(base, vec3(0.03, 0.06, 0.06), smoothstep(0.5, 0.56, k));
      base = mix(base, irisC, smoothstep(0.6, 0.66, k));                            // silver-teal iris
      base = mix(base, vec3(0.002, 0.003, 0.004), smoothstep(0.94, 0.955, k));   // black pupil
      if (k > 0.86) spec = 0.6;      // black pupil
      spec = 2.2; gloss = 180.0;
      // a bright window reflection on the cornea, fixed toward the light
      float glintE = smoothstep(0.985, 0.995, dot(normalize(vN), normalize(uSunD + vec3(0.0, 0.3, 0.0))));
      base += vec3(0.8) * glintE;
      base *= 0.75 + 0.25 * smoothstep(0.6, 0.85, k) + 0.3 * (1.0 - smoothstep(0.3, 0.6, k));   // the iris is deeper toward its rim (a domed lens)
    }

    float underK = 0.0;
    // counter-shading: the underside is dark blue-black with only a red rim (the belly photos)
    if (part != ${P_EYE} && part != ${P_INNER} && part != ${P_HOOK}) {
      vec3 nl = normalize(vNL + vec3(0.0, 1e-5, 0.0));
      float ny = (part == ${P_MANTLE} || part == ${P_HEAD} || part == ${P_FUNNEL}) ? (vL.y - 0.01) / max(length(vL.yz - vec2(0.01, 0.0)), 1e-3) : nl.y;
      float under = part == ${P_FIN} ? smoothstep(0.05, -0.15, dot(V, normalize(vN))) : smoothstep(-0.05, -0.65, ny);
      if (part == ${P_FIN}) under *= 1.0 - smoothstep(0.5, 0.85, clamp(abs(vL.z) / max(1e-3, finHalfGLSL(vL.x)), 0.0, 1.0));
      if (part == ${P_ARM} || part == ${P_TENT}) under *= 0.85;
      base = mix(base, vec3(0.025, 0.07, 0.09) + base * vec3(0.12, 0.04, 0.05), under * 0.82);
      flecks *= 1.0 - under * 0.9;
      underK = under;
    }
    // white flecks are brighter and a bit glossy
    base = mix(base, vec3(1.0, 0.97, 0.96), flecks * 0.95);   // the marks are crisp near-white

    // light: sun from above through water, dark blue-green belly (counter-shading)
    vec3 L = normalize(uSunD);
    float wrap = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
    float up = N.y * 0.5 + 0.5;
    vec3 amb = mix(uDeepTint * 1.6, uTop * 0.25 + vec3(0.1, 0.07, 0.07), up);
    vec3 col = base * (amb * 0.95 + vec3(1.0, 0.95, 0.9) * wrap * 1.35) + base * base * 0.22;   // self-coloured glow keeps it saturated   // the skin glows a little (the reference is luminous)
    // belly falls into a dark teal shadow
    float belly = smoothstep(0.1, -0.5, N.y);
    col = mix(col, uDeepTint * 0.9 + base * 0.12, belly * 0.3);

    // specular + glitter: tiny specks that twinkle as the squid turns (the "shine specs")
    vec3 H = normalize(L + V);
    float sp = pow(max(dot(N, H), 0.0), gloss * 0.6) * spec * (part == ${P_EYE} ? 1.1 : 0.55 + 0.9 * n3(q * 180.0)) + pow(max(dot(N, H), 0.0), 8.0) * spec * 0.1 * (part == ${P_EYE} ? 0.0 : 1.0);
    float glit = 0.0;
    if (part != ${P_EYE} && part != ${P_INNER} && part != ${P_HOOK}) {
      float g = n3(q * 140.0 + vec3(0.0, 0.0, floor(dot(V, vec3(3.1, 2.3, 1.7)) * 6.0)));
      glit = smoothstep(0.93, 0.995, g) * (0.25 + 0.75 * wrap) * (0.4 + flecks);
    }
    col += vec3(1.0, 0.96, 0.95) * (sp * (0.35 + flecks) + glit * 0.9);
    // dew: a few tiny drops of skin catch the light, flash and fade one by one (soft glitter that the bloom turns into sparkle)
    if (part != ${P_EYE} && part != ${P_INNER} && part != ${P_HOOK}) {
      vec3 dq = q * 230.0; vec3 cell = floor(dq);
      float rn = h3(cell), rn2 = h3(cell + 7.7);
      float on = step(0.985, rn);                                   // about 3 in 100 cells carry a drop
      float tw = pow(0.5 + 0.5 * sin(uTime * (0.8 + 1.6 * rn2) + rn * 40.0 + dot(V, vec3(5.0, 3.0, 2.0)) * 3.0), 5.0);
      float disc = smoothstep(0.42, 0.0, length(fract(dq) - 0.5));
      float dew = on * tw * disc * (0.25 + 0.75 * wrap) * (1.0 - underK * 0.8);
      col += mix(vec3(1.0, 0.97, 0.9), vec3(0.8, 0.92, 1.0), rn2) * dew * 2.6;
    }

    if (part == ${P_EYE}) {
      // wet glass: the cornea mirrors the bright water above and the dark below, strongest at grazing angles
      vec3 Rv = reflect(-V, N);
      float fe = 0.06 + 0.94 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
      col += mix(uDeepTint * 0.4, uTop * 1.6 + vec3(0.25), smoothstep(-0.2, 0.9, Rv.y)) * fe * 0.9;
      col += vec3(1.0) * smoothstep(0.93, 0.99, dot(Rv, normalize(L + vec3(0.25, 0.1, 0.0)))) * 0.55;   // a soft window of light beside the glint
    } else if (part != ${P_INNER}) {
      // soft skin: fine pores break the shine up, and a velvet sheen lifts the edges
      float pore = n3(q * 260.0) * 0.6 + n3(q * 90.0) * 0.4;
      col *= 0.86 + 0.26 * pore;
      col += base * pow(1.0 - max(dot(N, V), 0.0), 2.0) * 0.35 * (1.0 - underK) * ((part == ${P_ARM} || part == ${P_TENT}) ? 0.0 : 1.0);
    }
    // soft rim of water light
    float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col += uTop * fr * 0.35 * (1.0 - underK * 0.7) * (part == ${P_FIN} ? 1.4 : (part == ${P_ARM} || part == ${P_TENT}) ? 0.25 : 1.0);
    // a little subsurface: thin parts glow red when lit from behind
    if (part == ${P_FIN} || part == ${P_ARM} || part == ${P_TENT}) col += base * pow(max(dot(-N, L), 0.0), 2.0) * 0.25;

   // arms sit in the shadow of the mantle (close-ups: dark teal)
    if (part == ${P_ARM} || part == ${P_TENT}) {
      float far = smoothstep(3.0, 8.0, length(uCamPos - vW));
      col *= mix(1.0, 0.42 + 0.75 * pow(max(dot(N, V), 0.0), 0.9), smoothstep(0.0, 0.2, vUv.x)) + 0.0 * far;   // round limbs darken toward their edges, but not at the joint with the head
    }
    // torch from the cursor
    col *= 1.0 + uTorch * 0.25;

    // water fog
    float d = length(uCamPos - vW);
    float f = 1.0 - exp(-d * uFogD * 0.55);
    col = mix(col, uFog, clamp(f, 0.0, 0.45));
    if (part == ${P_INNER}) col = col * 0.3 + uTop * 0.04 * (1.0 - max(dot(N, V), 0.0));   // the mantle cavity stays dark
    gl_FragColor = vec4(col, alpha);
  }`;

const FIN_GLSL = /* glsl */`
  float finHalfGLSL(float x){
    float u = (x - 0.4) / 0.6;
    if (u <= 0.0 || u >= 1.0) return 0.0;
    if (u < 0.42) return 0.32 * pow(sin((u / 0.42) * 1.5707963), 0.5);
    float v = (u - 0.42) / 0.58;
    return 0.32 * pow(max(1.0 - pow(v, 1.5), 0.0), 0.62);
  }`;

/* ----------------------------------------------------------------- squid */
export function createSquid() {
  const holder = new THREE.Group();     // placed in the world by the caller
  const body = new THREE.Group();       // orientation + swim motion
  holder.add(body);

  const uniforms = {
    uPulse: { value: 0 }, uFlare: { value: 0 }, uBend: { value: new THREE.Vector2() }, uTime: ENVU.uTime, uFin: { value: 0 },
    uCamPos: ENVU.uCamPos, uSunD: { value: new THREE.Vector3(0.3, 1, 0.4).normalize() },
    uFog: ENVU.uFog, uFogD: ENVU.uFogD, uTop: ENVU.uTop, uDeepTint: { value: new THREE.Color(0x06222c) },
    uTorch: { value: 0.3 }, uLook: { value: 0 }, uEye: { value: new THREE.Vector2() },
  };
  const frag = FRAG.replace('precision highp float;', 'precision highp float;\n' + FIN_GLSL).replace("${'finHalfGLSL'}", 'finHalfGLSL');
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, side: THREE.DoubleSide });
  const finMat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, side: THREE.DoubleSide, transparent: true, depthWrite: true });

  const bodyMesh = new THREE.Mesh(buildBody(), mat);
  const eyeMesh = new THREE.Mesh(buildEyes(), mat);
  const fin = buildFin();
  const finMesh = new THREE.Mesh(fin.geo, finMat);
  finMesh.renderOrder = 2;
  body.add(bodyMesh, eyeMesh, finMesh);

  // ---- limbs (measured from the side and front stills)
  // arms: thick webbed bases packed tight around the crown, ~1.6 x head length, red back,
  // pale inner face lined on both edges with saw-tooth hooks, tapering to fine pale points.
  // tentacles: from between the lowest arm pair, thin red/white banded stalk, leaf-shaped club
  // (last 28%) about 5x the stalk width, with a row of large teeth along one edge.
  const RAD = 14;
  const TEMPO = 1.45;
const BODY_LEN = 1.9;              // world size of the body (collar to fin tip)
  const specs = [];
  const ARMN = 8;
  for (let i = 0; i < ARMN; i++) {
    const ang = ((i + 0.5) / ARMN) * TAU;          // around the crown, 0 = top
    const pair = Math.min(i, ARMN - 1 - i);         // 0 top .. 3 bottom
    const len = [0.68, 0.76, 0.86, 0.8][pair] * (0.96 + 0.08 * ((i * 37) % 7) / 7);
    specs.push({ kind: 'arm', part: P_ARM, ang, len, n: 80, r0: 0.027, r1: 0.0012, ph: i * 1.7 });
  }
  for (const s of [-1, 1]) specs.push({ kind: 'tent', part: P_TENT, ang: Math.PI + s * 0.78, len: 1.75, n: 200, r0: 0.04, r1: 0.0085, ph: s > 0 ? 0 : 2.4, side: s });
  const limbs = buildLimbs(specs, RAD);
  const limbMesh = new THREE.Mesh(limbs.geo, mat);
  limbMesh.frustumCulled = false; finMesh.frustumCulled = false;
  body.add(limbMesh);

  // suckers (arm and tentacle close-ups): round beads on short stalks with a pale rim and a dark cup.
  // arms: two zigzag rows down the oral face; tentacle clubs: four rows, biggest in the middle of the club;
  // the last part of each stalk carries a sparse row of small ones.
  const hookList = [];
  specs.forEach((L, li) => {
    if (L.kind === 'arm') {
      let s = 0.05, row = 0;
      while (s < 0.97) {
        hookList.push({ li, s, side: row ? 1 : -1, lat: 0.42, arm: true, k: 0.85 + Math.random() * 0.3 });
        const w = section(L, s).r;
        s += Math.max(0.0025, w * (0.46 + Math.random() * 0.08)) / L.len;   // one sucker per row every arm-width, rows offset
        row ^= 1;
      }
    } else {
      for (let s = 0.835; s < 0.985; s += 0.0095 / L.len) for (const lat of [-0.74, 0.74]) {
        hookList.push({ li, s: s + (Math.abs(lat) < 0.3 ? 0.0052 / L.len : 0), side: Math.sign(lat), lat: Math.abs(lat), arm: false, k: 0.85 + Math.random() * 0.3 });
      }
      for (let s = 0.62; s < 0.8; s += 0.022 / L.len) hookList.push({ li, s, side: 1, lat: 0, arm: false, stalk: true, k: 1 });
    }
  });
  // hooks (colossal squid): the club carries two central rows of swivelling single-claw hooks (22-25 in all);
  // each arm carries a double central row of fixed, three-pointed hooks between the suckers.
  const clawList = [];
  specs.forEach((L, li) => {
    if (L.kind === 'tent') {
      const step = 0.0175 / L.len;
      for (let s = 0.86, r = 0; s < 0.965; s += step, r++) for (const side of [-1, 1]) clawList.push({ li, s: s + (side > 0 ? step * 0.5 : 0), side, lat: 0.2, swivel: true, ph: Math.random() * 6.28, k: 0.9 + Math.random() * 0.2 });
    } else {
      for (let s = 0.1; s < 0.86;) {
        const w = section(L, s).r;
        for (const side of [-1, 1]) clawList.push({ li, s: s + (side > 0 ? 0.5 * w * 1.5 / L.len : 0), side, lat: 0.13, swivel: false, ph: 0, k: 0.9 + Math.random() * 0.2 });
        s += Math.max(0.004, w * 1.5) / L.len;
      }
    }
  });
  const clawGeo = new THREE.ConeGeometry(0.4, 1.5, 6, 3); clawGeo.translate(0, 0.75, 0);
  { const pa = clawGeo.attributes.position; for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); pa.setX(i, pa.getX(i) + 0.55 * y * y); } clawGeo.computeVertexNormals(); }   // curved like a claw
  const clawMat = new THREE.ShaderMaterial({
    uniforms: { uCamPos: ENVU.uCamPos, uFog: ENVU.uFog, uFogD: ENVU.uFogD, uSunD: uniforms.uSunD, uTop: ENVU.uTop },
    vertexShader: suckMat0Vert(),
    fragmentShader: /* glsl */`
      uniform vec3 uCamPos, uFog, uSunD, uTop; uniform float uFogD;
      varying vec3 vN, vW; varying float vY;
      void main(){
        vec3 N = normalize(vN), V = normalize(uCamPos - vW), L = normalize(uSunD);
        vec3 c = mix(vec3(0.2, 0.11, 0.05), vec3(0.015, 0.01, 0.01), smoothstep(0.1, 1.3, vY));   // amber at the foot, black at the point
        float wrap = clamp((dot(N, L) + 0.3) / 1.3, 0.0, 1.0);
        vec3 col = c * (0.7 + 0.6 * wrap) + uTop * 0.04;
        vec3 H = normalize(L + V); col += vec3(1.0, 0.95, 0.85) * pow(max(dot(N, H), 0.0), 40.0) * 0.45;   // glossy horn
        float d = length(uCamPos - vW);
        col = mix(col, uFog, clamp(1.0 - exp(-d * uFogD * 0.55), 0.0, 0.45));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const claws = new THREE.InstancedMesh(clawGeo, clawMat, clawList.length);
  claws.frustumCulled = false;
  body.add(claws);
  const suckGeo = new THREE.SphereGeometry(1, 10, 6);
  suckGeo.translate(0, 0.35, 0);                               // the bead sits on a short stalk above the skin
  const suckMat = new THREE.ShaderMaterial({
    uniforms: { uCamPos: ENVU.uCamPos, uFog: ENVU.uFog, uFogD: ENVU.uFogD, uSunD: uniforms.uSunD, uTop: ENVU.uTop },
    vertexShader: /* glsl */`
      varying vec3 vN, vW; varying float vY;
      void main(){
        vY = position.y;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCamPos, uFog, uSunD, uTop; uniform float uFogD;
      varying vec3 vN, vW; varying float vY;
      void main(){
        vec3 N = normalize(vN), V = normalize(uCamPos - vW), L = normalize(uSunD);
        // pale bead with a darker cup on top and a teal-grey stalk below
        vec3 c = mix(vec3(0.07, 0.12, 0.13), vec3(0.5, 0.58, 0.55), smoothstep(-0.3, 0.5, vY));
        c = mix(c, vec3(0.7, 0.74, 0.7), smoothstep(0.95, 1.12, vY) * (1.0 - smoothstep(1.16, 1.22, vY)));   // pale raised ring
        c = mix(c, vec3(0.02, 0.035, 0.04), smoothstep(1.18, 1.26, vY));                                   // dark hole in the cup
        float wrap = clamp((dot(N, L) + 0.4) / 1.4, 0.0, 1.0);
        vec3 col = c * (0.9 + 0.45 * wrap) + uTop * 0.1;   // beads catch light all round, so they read as whole balls
        vec3 H = normalize(L + V);
        col += vec3(1.0) * pow(max(dot(N, H), 0.0), 60.0) * 0.3;   // wet glint on each bead
        float d = length(uCamPos - vW);
        col = mix(col, uFog, clamp(1.0 - exp(-d * uFogD * 0.55), 0.0, 0.45));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const suckers = new THREE.InstancedMesh(suckGeo, suckMat, hookList.length);
  suckers.frustumCulled = false;
  body.add(suckers);
  const sm4 = new THREE.Matrix4(), sBasis = new THREE.Matrix4(), sScale = new THREE.Vector3();

  // web: the thin skin that joins the arm bases into a cup (front close-up: dark webbed centre)
  const WK = 14, WJ = 8;
  const armIdx = specs.map((L, i) => (L.kind === 'arm' ? i : -1)).filter((i) => i >= 0);
  const webGeoB = GeoBuilder();
  armIdx.forEach(() => {
    const st = webGeoB.pos.length / 3;
    for (let i = 0; i <= WK; i++) for (let j = 0; j <= WJ; j++) webGeoB.v(new THREE.Vector3(), P_HEAD, i / WK, j / WJ);
    for (let i = 0; i < WK; i++) for (let j = 0; j < WJ; j++) { const a0 = st + i * (WJ + 1) + j, c0 = a0 + WJ + 1; webGeoB.idx.push(a0, c0, a0 + 1, a0 + 1, c0, c0 + 1); }
  });
  const webGeo = webGeoB.build();
  const webPos = webGeo.attributes.position.array;
  const webMesh = new THREE.Mesh(webGeo, mat);
  webMesh.frustumCulled = false;
  body.add(webMesh);

  // per-ring frames, filled by writeTube: p(3) t(3) n(3) b(3) rW rH
  const frames = specs.map((L) => new Float32Array((L.n + 1) * 14));

  const LP = limbs.geo.attributes.position.array, LN = limbs.geo.attributes.normal.array;
  const FP = fin.geo.attributes.position.array, FN = fin.geo.attributes.normal.array, FR = fin.geo.attributes.aRest.array;

  // chain state for each limb: points + a lagged copy for drag
  const chains = specs.map((L) => ({ pts: Array.from({ length: L.n + 1 }, () => new THREE.Vector3()), lag: Array.from({ length: L.n + 1 }, () => new THREE.Vector3()), init: false }));

  // ---- swim state
  const Q = {
    t: 0, mode: 'cruise', modeT: 0,
    cyc: 0,           // mantle cycle phase 0..1
    ph: 0,            // master swim phase (radians): everything moves to this one beat
    pulse: 0,         // 0 relaxed .. 1 squeezed
    jet: 0,           // set to 1 to fire a strong jet
    jetE: 0,          // jet envelope
    slack: 0, rise: 0, agit: 0, spread: 0.3, finAmp: 0.6, speed: 0.5, surge: 0,
    yaw: 0, pitch: 0, roll: 0, eye: new THREE.Vector2(),
  };

  const tmp = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3(), tN = new THREE.Vector3(), tBn = new THREE.Vector3(), tT = new THREE.Vector3(), prevN = new THREE.Vector3();
  const qBody = new THREE.Quaternion(), qTmp = new THREE.Quaternion(), eul = new THREE.Euler();

  /* mantle cycle: quick squeeze (push) then slow refill (glide) */
  // arms: how open they are through one stroke (0 = trailing bundle, 1 = open flower)
  function openAt(c) {
    c = ((c % 1) + 1) % 1;
    const up = ss(0.0, 0.2, c), down = 1 - ss(0.28, 0.5, c);
    return up * down;
  }
  function cycleShape(c) {
    const push = 0.32;
    return c < push ? Math.sin((c / push) * Math.PI / 2) : 1 - ss(push, 1, c);
  }

  function updateFin(t) {
    const NX = fin.NX, NZ = fin.NZ;
    const ph = Q.ph, amp = Q.finAmp;
    let k = 0;
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
        const ri = k * 3; const x = FR[ri], z = FR[ri + 2];
        const w = Math.max(finHalf(x), 1e-3), e = Math.min(Math.abs(z) / w, 1);
        // the fin beats up and down in a wave running from front to tip; lobes lead
        const wave = Math.sin(ph - x * 9.0) + 0.35 * Math.sin(2.0 * ph - x * 14.0 + 1.0);   // a strong wave runs from the lobes to the tip
        const fold = Q.jetE * 0.9 + Q.pulse * 0.06;    // folds down along the body during a push
        const lift = (wave * amp * 0.08 * Math.pow(e, 1.2) - fold * 0.16 * Math.pow(e, 1.1)) * ss(0.36, 0.5, x);
        // a soft cup across the fin (edges slightly up when relaxed)
        const lobe = (1 - ss(0.5, 0.78, x)) * e * e;        // the front lobes cup and open with the beat
        const cup = 0.01 * e * e * (1 - Q.pulse) + 0.025 * Math.cos(ph - 0.6) * lobe * amp + 0.006 * Math.sin(x * 120 + ph * 0.6) * ss(0.8, 1, e);
        // the tip flicks a little
        const tip = Math.sin(ph - 6.5) * 0.012 * ss(0.85, 1, x) * amp;
        const torn = Math.sin(x * 95 + ph * 0.5) * 0.5 + Math.sin(x * 233 + 1.7) * 0.3 + Math.sin(x * 41 + 4.0) * 0.4;
        const scal = 1 + 0.05 * torn * ss(0.7, 1, e);   // torn, uneven margin   // ruffled, scalloped margin
        const zz = z * (1 - fold * 0.12 * e) * scal * (1 - 0.06 * e * e * (0.6 + 0.4 * Math.cos(ph - 0.6)));
        FP[ri] = x; FP[ri + 1] = 0.018 + 0.02 * ss(0.3, 0.5, x) + lift + cup + tip; FP[ri + 2] = zz;
        k++;
      }
    }
    // normals (fast: from neighbours in the grid)
    k = 0;
    const C = NZ + 1;
    for (let side = 0; side < 2; side++) {
      const base = side * (NX + 1) * C;
      for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
        const a = base + i * C + j;
        const ia = base + Math.min(i + 1, NX) * C + j, ib = base + Math.max(i - 1, 0) * C + j;
        const ja = base + i * C + Math.min(j + 1, NZ), jb = base + i * C + Math.max(j - 1, 0);
        tA.set(FP[ia * 3] - FP[ib * 3], FP[ia * 3 + 1] - FP[ib * 3 + 1], FP[ia * 3 + 2] - FP[ib * 3 + 2]);
        tB.set(FP[ja * 3] - FP[jb * 3], FP[ja * 3 + 1] - FP[jb * 3 + 1], FP[ja * 3 + 2] - FP[jb * 3 + 2]);
        tN.crossVectors(tB, tA); if (tN.lengthSq() < 1e-14) tN.set(0, 1, 0); tN.normalize(); if (tN.y < 0) tN.negate();
        FN[a * 3] = tN.x; FN[a * 3 + 1] = tN.y; FN[a * 3 + 2] = tN.z;
        k++;
      }
    }
    fin.geo.attributes.position.needsUpdate = true;
    fin.geo.attributes.normal.needsUpdate = true;
  }

  /* limbs: soft ropes in water.
     Each limb is a chain of points simulated in the water's frame (the holder), not glued to the body:
       - muscle pulls each point toward the pose the squid wants (strong at the base, weak at the tip;
         the tentacles are almost passive beyond their base),
       - water drags on it: hard across the limb, lightly along it, so limbs trail and whip softly,
       - the water itself streams back past the swimming body, is pushed by the jet, and wanders a little,
       - points keep their spacing, resist kinks, and are pushed out of the head and out of each other. */
  const SIMH = 1 / 60;
  const sims = specs.map((L) => {
    const n = L.kind === 'tent' ? 44 : 24;
    const mk = () => Array.from({ length: n + 1 }, () => new THREE.Vector3());
    return { n, x: mk(), px: mk(), tg: mk(), loc: mk(), sc: mk(), rad: new Float32Array(n + 1), init: false };
  });
  // every limb is its own thing: its own weight in the water, own rhythm and own slow curl, but all follow the same stroke.
  // tentacles differ a lot (they hang free), arms only a little (they are held as one bundle).
  specs.forEach((L, li) => {
    const sm = sims[li], r = (k) => { const x = Math.sin((li + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    if (L.kind === 'tent') { const sd = L.side > 0 ? 1 : -1; sm.dk = 1 + 0.16 * sd; sm.fr = 1 + 0.2 * sd; sm.ph = sd > 0 ? 0.0 : 2.1; sm.wk = 1 + 0.13 * sd; sm.am = 1 + 0.16 * sd; sm.cu = 0.12; }
    else { sm.dk = 0.95 + 0.1 * r(1); sm.fr = 0.94 + 0.12 * r(2); sm.ph = 0.5 * (r(3) - 0.5); sm.wk = 0.97 + 0.06 * r(4); sm.am = 0.93 + 0.14 * r(5); sm.cu = 0.02; }
  });
  let simAcc = 0, strokeAmp = 1, strokeSeed = 0, curSim = null;
  const armJit = new Float32Array(ARMN).fill(1);
  const vF = new THREE.Vector3(), vU = new THREE.Vector3(), vTn = new THREE.Vector3(), vD = new THREE.Vector3(), vL = new THREE.Vector3(), fwdH = new THREE.Vector3();
  const qInv = new THREE.Quaternion();
  const toH = (v) => v.multiplyScalar(BODY_LEN).applyQuaternion(body.quaternion).add(body.position);
  const toL = (v, o) => o.copy(v).sub(body.position).applyQuaternion(qInv).multiplyScalar(1 / BODY_LEN);

  // the pose the muscles ask for, in body space
  function targetChain(L, li, sim) {
    const isT = L.kind === 'tent', T = sim.tg, n = sim.n;
    const ca = Math.cos(L.ang), sa = Math.sin(L.ang);
    const rootR = isT ? 0.03 : 0.052;   // limbs start INSIDE the head and leave through its tip, so there is no cut-off end to see
    T[0].set(isT ? -0.24 : -0.235, ca * rootR * 1.12 + 0.012, sa * rootR * 0.95);
    const rad = tA.set(0, ca, sa), perp = tB.set(0, -sa, ca), seg = L.len / n, dir = tT;
    for (let i = 1; i <= n; i++) {
      const s = i / n;
      let lat, out;
      if (!isT) {
        // arms (literature: muscular hydrostats held as one cone while swimming; a bend starts at the base and
        // travels to the tip): ONE shared opening wave for all eight, base first, then the tips.
        const o = openAt(Q.cyc - 0.16 * s - 0.035 * Math.cos(L.ang) - 0.012 * sim.ph) * strokeAmp * sim.am;   // base first, dorsal arms a touch ahead of ventral
        const idle = 0.04 + 0.16 * (1 - ss(0.0, 0.3, s));
        out = idle + o * (0.62 * ss(0.02, 0.34, s) - 0.78 * ss(0.4, 1.0, s));
        lat = (0.04 + 0.1 * o) * s * Math.sin(Q.tt * 0.55 * sim.fr - s * 2.4 + strokeSeed * 0.3 + sim.ph);   // nearly the same slow twist; each arm a touch off
      } else {
        // tentacle: leaves the head in a smooth arc (out, then back); beyond that the muscles only hold it, water does the rest
        lat = L.side * 0.04 * ss(0.0, 0.2, s) + sim.cu * ss(0.08, 0.9, s) * Math.sin(Q.tt * 0.23 * sim.fr + sim.ph * 2.0 - s * 1.7);
        out = 0.03 + 0.5 * Math.exp(-s * 16) + 0.5 * sim.cu * ss(0.08, 0.9, s) * Math.sin(Q.tt * 0.17 * sim.fr + sim.ph * 3.0 + 1.0 - s * 1.2);   // its own slow curl, different for each
      }
      const co = Math.cos(out), so = Math.sin(out), cl2 = Math.cos(lat), sl = Math.sin(lat);
      dir.set(-co * cl2, 0, 0).addScaledVector(perp, co * sl).addScaledVector(rad, so).normalize();
      T[i].copy(T[i - 1]).addScaledVector(dir, seg);
    }
    for (let i = 0; i <= n; i++) toH(T[i]);
  }

  // the water's own velocity at a point (holder space)
  const vUpH = new THREE.Vector3(), vSideH = new THREE.Vector3(), vLat = new THREE.Vector3();
  function waterAt(p, lx, rr, out) {
    const t = Q.tt, v = Q.speed * 0.95;
    out.copy(fwdH).multiplyScalar(-v);                                  // it streams back past the swimming body
    out.addScaledVector(fwdH, -Q.jetFlow * 1.1 * Math.exp(-rr * rr / 0.012) * ss(0.1, -0.5, lx));   // the jet from the funnel
    const k = 0.8, a = (0.045 + 0.03 * Q.slack) * curSim.am;                           // slow eddies: nothing is ever quite still
    // the wake: the fin and mantle shed swirls that roll back behind the squid as a travelling side-to-side wave.
    // Trailing limbs ride it: the sway starts at the head and runs down to the tips (the wave plane turns slowly).
    const dd = Math.max(-(lx + 0.3), 0), amp = (0.36 + 0.5 * Q.speed) * (0.25 + 0.75 * ss(0.0, 1.3, dd)) * (0.7 + 0.3 * Q.finAmp);
    const cs = curSim, th = 3.0 * dd * cs.wk - Q.ph * 0.8 * cs.fr + 2.4 * vL.z + cs.ph, gm = 0.35 * Math.sin(t * 0.13 * cs.fr + cs.ph);
    vLat.copy(vUpH).multiplyScalar(Math.cos(gm)).addScaledVector(vSideH, Math.sin(gm));
    out.addScaledVector(vLat, amp * cs.am * Math.sin(th));
    out.addScaledVector(vSideH, 0.35 * amp * Math.cos(th * 0.8 + 1.0));
    out.x += a * (Math.sin(k * p.y + 0.7 * t) + Math.sin(1.7 * k * p.z - 0.5 * t + 1.0));
    out.y += a * (Math.sin(k * p.z + 0.6 * t + 2.0) + Math.sin(1.4 * k * p.x - 0.4 * t));
    out.z += a * (Math.sin(k * p.x + 0.5 * t + 4.0) + Math.sin(1.6 * k * p.y + 0.45 * t + 1.0));
  }

  const devM = Array.from({ length: 25 }, () => new THREE.Vector3()), dsp = Array.from({ length: 46 }, () => new THREE.Vector3());
  function simStep(h) {
    qInv.copy(body.quaternion).invert();
    fwdH.set(1, 0, 0).applyQuaternion(body.quaternion); vUpH.set(0, 1, 0).applyQuaternion(body.quaternion); vSideH.set(0, 0, 1).applyQuaternion(body.quaternion);
    specs.forEach((L, li) => targetChain(L, li, sims[li]));
    // how far the arms as a group are pushed off their muscle pose: they all follow this together
    for (let i = 0; i < 25; i++) devM[i].set(0, 0, 0);
    specs.forEach((L, li) => { if (L.kind !== 'arm') return; const sm = sims[li]; if (!sm.init) return; for (let i = 1; i <= sm.n; i++) devM[i].add(tmp.subVectors(sm.x[i], sm.tg[i])); });
    for (let i = 1; i < 25; i++) devM[i].multiplyScalar(1 / ARMN);
    specs.forEach((L, li) => {
      const sim = sims[li], n = sim.n, X = sim.x, PX = sim.px, T = sim.tg, isT = L.kind === 'tent'; curSim = sim;
      if (!sim.init) { for (let i = 0; i <= n; i++) { X[i].copy(T[i]); PX[i].copy(T[i]); sim.rad[i] = section(L, i / n).r * BODY_LEN; } sim.init = true; }
      const power = isT ? 0 : ss(0.26, 0.36, Q.cyc) * (1 - ss(0.5, 0.62, Q.cyc));   // the closing sweep is the strong part of the stroke
      for (let i = 1; i <= n; i++) {
        const s = i / n, x = X[i];
        toL(x, vL); const rr = Math.hypot(vL.y, vL.z);
        waterAt(x, vL.x, rr, vF);
        vU.subVectors(x, PX[i]).multiplyScalar(1 / h).sub(vF);           // velocity through the water
        vTn.subVectors(X[Math.min(i + 1, n)], X[i - 1]).normalize();
        const along = vU.dot(vTn);
        const cn = (isT ? 1.5 + 1.5 * s + 2.2 * ss(0.84, 0.92, s) : 2.4 + 3.0 * s) * sim.dk, ct = isT ? 0.25 : 0.5;
        const en = Math.exp(-cn * h), et = Math.exp(-ct * h);
        vU.addScaledVector(vTn, -along).multiplyScalar(en).addScaledVector(vTn, along * et);
        PX[i].copy(x);
        x.addScaledVector(vU.add(vF), h);
        const km = isT ? 14 * (1 - ss(0.02, 0.3, s)) + 0.15 : lp(18, 2.4, Math.pow(s, 0.7)) * (1 + 1.2 * power);
        x.lerp(T[i], 1 - Math.exp(-km * h));
        if (!isT) { const c = 1 - Math.exp(-(5 + 5 * (1 - Q.slack)) * h); x.addScaledVector(tmp.subVectors(x, T[i]).sub(devM[i]), -c); }   // the arms move as one bundle
      }
      if (isT) {   // soft filament: no quick wiggles, only long slow bends
        dsp[0].set(0, 0, 0);
        for (let i = 1; i <= n; i++) dsp[i].subVectors(X[i], PX[i]);
        for (let i = 1; i <= n; i++) X[i].copy(PX[i]).addScaledVector(dsp[i], 0.5).addScaledVector(dsp[i - 1], 0.25).addScaledVector(dsp[Math.min(i + 1, n)], 0.25);
      }
      X[0].copy(T[0]); PX[0].copy(T[0]);
    });
    // smoothness first, then fixed length (so a limb can never stretch), then keep out of the head and of each other
    for (let it = 0; it < 8; it++) {
      specs.forEach((L, li) => {
        const sim = sims[li], n = sim.n, X = sim.x, seg = L.len * BODY_LEN / n, isT = L.kind === 'tent';
        if (!isT && it > 3) return;
        // flesh resists sharp kinks: every point is eased toward the midpoint of its neighbours (stable, only long curves survive);
        // the club is a stiffer paddle
        const SC = sim.sc;
        for (let i = 1; i < n; i++) { const kk = isT ? 0.035 + 0.2 * ss(0.72, 0.9, i / n) : 0.05 * (1 - 0.6 * i / n); SC[i].copy(X[i - 1]).add(X[i + 1]).multiplyScalar(0.5).sub(X[i]).multiplyScalar(kk); }
        for (let i = 1; i < n; i++) X[i].add(SC[i]);
        for (let i = 1; i <= n; i++) {
          vD.subVectors(X[i], X[i - 1]); const d = vD.length() || 1e-6, e = (d - seg) / d;
          if (i === 1) X[i].addScaledVector(vD, -e); else { X[i - 1].addScaledVector(vD, e * 0.5); X[i].addScaledVector(vD, -e * 0.5); }
        }
        if (it === 1) for (let i = 3; i <= n; i++) {
          toL(X[i], vL);
          if (vL.x > -0.31 && vL.x < 0.02) {                               // the head
            const rr = Math.hypot(vL.y, vL.z) || 1e-5, need = 0.1 + sim.rad[i] / BODY_LEN;
            if (rr < need) { vL.y *= need / rr; vL.z *= need / rr; toH(X[i].copy(vL)); }
          }
        }
      });
      if (it === 2) for (let a = 0; a < sims.length; a++) for (let b = a + 1; b < sims.length; b++) {
        const A = sims[a], B = sims[b], soft = specs[a].kind === 'arm' && specs[b].kind === 'arm';   // neighbouring arms may rest against each other
        for (let i = 4; i <= A.n; i++) { const xa = A.x[i], ra = A.rad[i];
          for (let j = 4; j <= B.n; j++) {
            const xb = B.x[j], dx = xb.x - xa.x; const need = (ra + B.rad[j]) * (soft ? 0.85 : 1.05); if (dx > need || dx < -need) continue;
            const dy = xb.y - xa.y; if (dy > need || dy < -need) continue;
            const dz = xb.z - xa.z, d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < need * need && d2 > 1e-10) { const d = Math.sqrt(d2), e = (need - d) / d * (soft ? 0.12 : 0.5); xa.x -= dx * e; xa.y -= dy * e; xa.z -= dz * e; xb.x += dx * e; xb.y += dy * e; xb.z += dz * e; }
          } }
      }
    }
    // last word: every segment exactly its length, led from the root
    specs.forEach((L, li) => {
      const sim = sims[li], n = sim.n, X = sim.x, seg = L.len * BODY_LEN / n;
      for (let i = 1; i <= n; i++) { vD.subVectors(X[i], X[i - 1]); const d = vD.length() || 1e-6; X[i].copy(X[i - 1]).addScaledVector(vD, seg / d); }
    });
  }

  // smooth curve through the simulated points, in body space, for the skin
  function cr(a, b, c, d, t) { return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t); }
  function updateLimbs(dt) {
    simAcc = Math.min(simAcc + dt, SIMH * 4);
    while (simAcc >= SIMH * 0.999) { simStep(SIMH); simAcc -= SIMH; }
    qInv.copy(body.quaternion).invert();
    specs.forEach((L, li) => {
      const sim = sims[li], n = sim.n, C = sim.loc, P = chains[li].pts;
      for (let i = 0; i <= n; i++) toL(sim.x[i], C[i]);
      for (let i = 0; i <= L.n; i++) {
        const f = (i / L.n) * n, k = Math.min(Math.floor(f), n - 1), t = f - k;
        const a = C[Math.max(k - 1, 0)], b = C[k], c = C[k + 1], d = C[Math.min(k + 2, n)];
        P[i].set(cr(a.x, b.x, c.x, d.x, t), cr(a.y, b.y, c.y, d.y, t), cr(a.z, b.z, c.z, d.z, t));
      }
      writeTube(li, L, P);
    });
    writeHooks();
    limbs.geo.attributes.position.needsUpdate = true;
    limbs.geo.attributes.normal.needsUpdate = true;
  }

  // limb radius and cross-section along the limb
  function section(L, s) {
    if (L.kind === 'arm') {
      // thick webbed base, holds its width for the first third, then a long taper to a fine point
      const r = L.r0 * Math.pow(Math.max(1 - s, 0), 0.75) * (0.9 + 0.1 * ss(0.0, 0.2, s)) + L.r1;   // round tube: steady taper to a fine tip   // roots tuck into the head, full width just outside it
      return { r, w: 1.0, h: 0.96, club: 0 };
    }
    // tentacle: slightly thicker where it leaves the head, thin stalk, leaf club
    const cu = cl((s - 0.83) / 0.17, 0, 1);
    const club = cu > 0 ? Math.pow(Math.sin(Math.pow(cu, 0.62) * Math.PI), 0.75) : 0;
    let r = L.r1 + (L.r0 - L.r1) * Math.exp(-s * 15) + 0.006 * Math.exp(-s * 70) + (L.kind === 'tent' ? 0.012 * Math.exp(-s * 30) : 0);   // a fleshy cuff that tapers smoothly into the stalk
    r *= 1 - ss(0.95, 1.0, s) * 0.7;
    const teeth = 1 + 0.16 * club * Math.pow(0.5 + 0.5 * Math.sin(s * 900), 3);   // toothed edge
    return { r, w: (1 + club * 5.2) * teeth, h: 1 - club * 0.62, club };
  }

  function writeTube(li, L, P) {
    const start = limbs.rings[li], F = frames[li];
    prevN.set(0, -Math.cos(L.ang), -Math.sin(L.ang));   // inner direction: toward the body axis
    for (let i = 0; i <= L.n; i++) {
      const s = i / L.n;
      const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, L.n)];
      tT.subVectors(b, a).normalize();
      tN.copy(prevN).addScaledVector(tT, -prevN.dot(tT)).normalize();   // parallel transport
      prevN.copy(tN);
      tBn.crossVectors(tT, tN);
      const S = section(L, s), r = S.r, rW = r * S.w, rH = r * S.h;
      const o = i * 14;
      F[o] = P[i].x; F[o + 1] = P[i].y; F[o + 2] = P[i].z;
      F[o + 3] = tT.x; F[o + 4] = tT.y; F[o + 5] = tT.z;
      F[o + 6] = tN.x; F[o + 7] = tN.y; F[o + 8] = tN.z;
      F[o + 9] = tBn.x; F[o + 10] = tBn.y; F[o + 11] = tBn.z;
      F[o + 12] = rW; F[o + 13] = rH;
      for (let j = 0; j <= RAD; j++) {
        const th = (j / RAD) * TAU;  // 0 = inner face
        const c = Math.cos(th), sn = Math.sin(th);
        let ox = c * rH, oy = sn * rW;
        if (L.kind === 'arm') {
          ox *= 1 + 0.05 * Math.pow(Math.max(0, -c), 2);   // a keel along the back
          ox *= 1 - 0.25 * Math.pow(Math.max(0, c), 2);     // flatter oral face
        } else if (S.club > 0) {
          ox *= 1 - 0.3 * S.club * Math.pow(Math.max(0, c), 2);
          ox += -0.25 * rH * S.club * Math.max(0, -c);       // a thin keel on the back of the club
        }
        const k = (start + i * (RAD + 1) + j) * 3;
        LP[k] = P[i].x + tN.x * ox + tBn.x * oy;
        LP[k + 1] = P[i].y + tN.y * ox + tBn.y * oy;
        LP[k + 2] = P[i].z + tN.z * ox + tBn.z * oy;
        tmp.set(0, 0, 0).addScaledVector(tN, c * rW).addScaledVector(tBn, sn * rH).normalize();
        LN[k] = tmp.x; LN[k + 1] = tmp.y; LN[k + 2] = tmp.z;
      }
    }
  }

  // place every hook on its limb: a small pointed blade leaning toward the tip
  const hp = new THREE.Vector3(), ht = new THREE.Vector3(), hn = new THREE.Vector3(), hb = new THREE.Vector3(), hd = new THREE.Vector3(), hv = new THREE.Vector3(), hc = new THREE.Vector3();
  function frameAt(li, sAlong) {
    const L = specs[li], F = frames[li];
    const fi = sAlong * L.n, i0 = Math.min(Math.floor(fi), L.n), i1 = Math.min(i0 + 1, L.n), w = fi - i0, a = i0 * 14, b = i1 * 14;
    const g = (o) => F[a + o] * (1 - w) + F[b + o] * w;
    hp.set(g(0), g(1), g(2)); ht.set(g(3), g(4), g(5)).normalize(); hn.set(g(6), g(7), g(8)).normalize(); hb.set(g(9), g(10), g(11)).normalize();
    return [g(12), g(13)];
  }
  function writeHooks() {
    hookList.forEach((h, k) => {
      const [rW, rH] = frameAt(h.li, h.s);
      let size;
      if (h.arm) {
        hc.copy(hp).addScaledVector(hn, rH * 0.62).addScaledVector(hb, h.side * rW * h.lat);
        hd.copy(hn).addScaledVector(hb, h.side * 0.25).normalize();
        size = rW * 0.42 * h.k * (0.75 + 0.25 * Math.sin(Math.PI * cl(h.s / 0.8, 0, 1)));
      } else if (h.stalk) {
        hc.copy(hp).addScaledVector(hn, rH * 0.75);
        hd.copy(hn);
        size = rW * 0.42;
      } else {
        const cu = (h.s - 0.83) / 0.17, prof = Math.sin(Math.PI * Math.pow(cl(cu, 0, 1), 0.7));
        hc.copy(hp).addScaledVector(hn, rH * 0.55).addScaledVector(hb, h.side * rW * h.lat * 0.92);
        hd.copy(hn).addScaledVector(hb, h.side * h.lat * 0.4).normalize();
        size = (0.0035 + rW * 0.12 * (1.25 - h.lat)) * (0.45 + 0.55 * prof) * h.k;
      }
      hv.crossVectors(hd, ht).normalize();
      const tl = tmp.crossVectors(hv, hd).normalize();
      sBasis.makeBasis(tl, hd, hv);
      sScale.set(size, size * 0.6, size);
      sm4.copy(sBasis).scale(sScale).setPosition(hc);
      suckers.setMatrixAt(k, sm4);
    });
    suckers.instanceMatrix.needsUpdate = true;
    clawList.forEach((h, k) => {
      const [rW, rH] = frameAt(h.li, h.s);
      hc.copy(hp).addScaledVector(hn, rH * (h.swivel ? 0.5 : 0.6)).addScaledVector(hb, h.side * rW * h.lat);
      hd.copy(hn).addScaledVector(hb, h.side * h.lat * 0.3).normalize();
      let size;
      if (h.swivel) { const cu = (h.s - 0.83) / 0.17; size = (0.006 + rW * 0.09) * h.k * (0.6 + 0.4 * Math.sin(Math.PI * cl(cu, 0, 1))); }
      else size = rW * 0.2 * h.k * (0.6 + 0.4 * Math.sin(Math.PI * cl(h.s / 0.9, 0, 1)));
      hv.crossVectors(hd, ht).normalize();
      const tl = tmp.crossVectors(hv, hd).normalize();
      sBasis.makeBasis(tl, hd, hv);
      if (h.swivel) sBasis.multiply(sm4.makeRotationY(1.4 * Math.sin(Q.tt * 0.35 + h.ph)));   // free to turn on its stalk
      sScale.set(size, size, size);
      sm4.copy(sBasis).scale(sScale).setPosition(hc);
      claws.setMatrixAt(k, sm4);
    });
    claws.instanceMatrix.needsUpdate = true;
    writeWeb();
  }
  const wa = new THREE.Vector3(), wb = new THREE.Vector3(), wc = new THREE.Vector3(), wd = new THREE.Vector3(), wq = new THREE.Vector3();
  function writeWeb() {
    // a membrane between each pair of neighbouring arms, deepest at the crown, scalloped at its edge
    const order = armIdx.slice().sort((x, y) => specs[x].ang - specs[y].ang);
    let o = 0;
    order.forEach((ai, pi) => {
      const bi = order[(pi + 1) % order.length];
      for (let i = 0; i <= WK; i++) for (let j = 0; j <= WJ; j++) {
        const v = j / WJ, sc = 0.035 * (1 - 0.55 * Math.sin(Math.PI * v)) * (i / WK);
        const ra = frameAt(ai, sc)[0]; wa.copy(hp);
        const rb = frameAt(bi, sc)[0]; wb.copy(hp);
        wd.subVectors(wb, wa); const dl = wd.length() || 1; wd.multiplyScalar(1 / dl);
        wa.addScaledVector(wd, ra * 0.8); wb.addScaledVector(wd, -rb * 0.8);
        wc.lerpVectors(wa, wb, v);
        wq.set(0, -wc.y, -wc.z); if (wq.lengthSq() > 1e-10) wq.normalize();
        wc.addScaledVector(wq, Math.sin(Math.PI * v) * 0.09 * dl);   // sags in toward the mouth
        webPos[o++] = wc.x; webPos[o++] = wc.y; webPos[o++] = wc.z;
      }
    });
    webGeo.attributes.position.needsUpdate = true;
    webGeo.computeVertexNormals();
  }


  /* one step of the swim */
  function step(dt, ctx) {
    Q.t += dt; Q.modeT += dt;
    Q.tt = (Q.tt || 0) + dt * TEMPO;   // body-rhythm clock: every slow sway, curl and drift runs on it, so a faster swim speeds up the parts too
    const t = Q.tt;
    const wantIdle = ctx.idle > 7;
    if (!wantIdle && Q.mode === 'idle') { Q.mode = 'cruise'; Q.modeT = 0; }
    Q.agit = lp(Q.agit, ctx.agitate || 0, k1(dt, (ctx.agitate || 0) > Q.agit ? 6 : 0.8));

    // one slow stroke: arms open as the mantle fills, then sweep shut as the mantle squeezes, then a long glide.
    // no two strokes are quite alike: each has its own length and strength.
    if (Q.jet >= 1) { Q.jetE = 1; Q.jet = 0; Q.sc = Math.floor(Q.sc) + 0.27; }
    Q.jetE = Math.max(0, Q.jetE - dt * 0.55);
    const before = Math.floor(Q.sc || 0);
    Q.sc = (Q.sc || 0) + dt / (Q.period || 6.5);
    if (Math.floor(Q.sc) !== before) {
      Q.period = 3.8 + Math.random() * 1.8 - Q.agit * 1.1;   // a little quicker strokes
      strokeAmp = 0.7 + Math.random() * 0.4; strokeSeed = Math.random() * TAU;
    }
    Q.cyc = Q.sc % 1;
    Q.ph += dt / 1.8 * TAU * (1 + Q.jetE * 1.2) * (1 + 0.12 * Math.sin(t * 0.23));
    const o = openAt(Q.cyc) * strokeAmp;
    const squeeze = ss(0.28, 0.4, Q.cyc) * (1 - ss(0.46, 0.75, Q.cyc)) * strokeAmp;
    Q.pulse = lp(Q.pulse, Math.max(squeeze * 0.8 + 0.08 * (0.5 + 0.5 * Math.sin(Q.ph)), Q.jetE), k1(dt, 6));
    Q.slack = lp(Q.slack, o, k1(dt, 0.9));
    Q.jetFlow = lp(Q.jetFlow || 0, squeeze + Q.jetE, k1(dt, 5));
    // the body is a mass in water: the jet and the closing arms push it, drag slows it, open arms brake it
    const thrust = 0.22 + squeeze * (1.45 + Q.jetE * 1.8) + Q.agit * 0.2 + 0.03 * Q.finAmp;
    const dragK = 0.42 + 0.5 * o;
    const v0 = Q.speed;
    Q.speed += (thrust - dragK * Q.speed) * dt;
    Q.acc = lp(Q.acc || 0, (Q.speed - v0) / Math.max(dt, 1e-4), k1(dt, 4));
    Q.surge = lp(Q.surge, (Q.speed - 0.42) * 0.22, k1(dt, 2.5));
    Q.finAmp = lp(Q.finAmp, (0.8 + 0.15 * Math.sin(t * 0.31 + 1)) * (1 - Q.jetE * 0.8) * (1 - squeeze * 0.35), k1(dt, 2));

    // body attitude: fin first and upward, held steady with only a slow small sway
    const curious = (ctx.pointerX || 0);
    const yaw0 = Q.yaw, pit0 = Q.pitch;
    Q.yaw = lp(Q.yaw, 0.07 * Math.sin(t * 0.17) + curious * 0.06, k1(dt, 0.8));
    Q.pitch = lp(Q.pitch, 0.05 * Math.sin(t * 0.21 + 1) + (ctx.pointerY || 0) * 0.04 - cl(Q.acc || 0, -1, 1) * 0.07, k1(dt, 1.2));   // it nods a little into each push
    Q.roll = lp(Q.roll, 0.1 * Math.sin(t * 0.15 + 2) - curious * 0.05, k1(dt, 0.7));
    // eyes: small quick glances now and then, on top of following the pointer
    Q.glT = (Q.glT || 0) - dt;
    if (Q.glT <= 0) { Q.glT = 1.2 + Math.random() * 3.2; Q.gx = (Math.random() - 0.5) * 0.5; Q.gy = (Math.random() - 0.5) * 0.35; }
    Q.gx = Q.gx || 0; Q.gy = Q.gy || 0;
    Q.eye.x = lp(Q.eye.x, cl((ctx.pointerX || 0) + Q.gx, -1, 1), k1(dt, 9));
    Q.eye.y = lp(Q.eye.y, cl((ctx.pointerY || 0) + Q.gy, -1, 1), k1(dt, 9));

    // the tail lags behind the head: bend follows turning and acceleration through a soft spring, plus the fin's own sway
    const yv = (Q.yaw - yaw0) / Math.max(dt, 1e-4), pv = (Q.pitch - pit0) / Math.max(dt, 1e-4);
    Q.bz = lp(Q.bz || 0, cl(-yv * 0.5, -0.05, 0.05) + 0.016 * Math.sin(Q.ph * 0.5 - 1.0) * Q.finAmp, k1(dt, 0.4));
    Q.by = lp(Q.by || 0, cl(-pv * 0.5 - (Q.acc || 0) * 0.025, -0.05, 0.05) + 0.01 * Math.sin(Q.ph - 2.0) * Q.finAmp, k1(dt, 0.4));
    uniforms.uBend.value.set(Q.by, Q.bz);
    uniforms.uPulse.value = Q.pulse;
    uniforms.uFlare.value = cl(0.55 + 0.45 * Q.slack - Q.pulse * 0.6, 0, 1);
    uniforms.uEye.value.copy(Q.eye);
  }

  function apply(dt) {
    // base orientation: travel direction up and to the right, back toward the viewer
    eul.set(Q.pitch, Q.yaw, Q.roll, 'YXZ');
    body.quaternion.copy(qBody).multiply(qTmp.setFromEuler(eul));
    // the whole body bobs forward on each push
    body.position.set(Q.surge, 0, 0).applyQuaternion(body.quaternion);
    body.position.x += 0.03 * Math.sin(Q.tt * 0.23) + 0.015 * Math.sin(Q.tt * 0.61 + 1);   // it drifts and bobs with the water
    body.position.y += 0.045 * Math.sin(Q.tt * 0.31 + 1.0) + 0.02 * Math.sin(Q.tt * 0.77);
    body.position.z += 0.03 * Math.sin(Q.tt * 0.19 + 2.0);
    updateFin(Q.tt);
    updateLimbs(dt);
  }

  // travel direction: local +X points up-right, slightly toward the camera; dorsal side faces the viewer
  {
    const fwd = new THREE.Vector3(0.5, 0.86, 0.1).normalize();
    const up = new THREE.Vector3(-0.25, 0.1, 1).normalize();   // dorsal (+Y local) faces the camera
    const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
    up.crossVectors(side, fwd).normalize();
    const m = new THREE.Matrix4().makeBasis(fwd, up, side);
    qBody.setFromRotationMatrix(m);
  }

  // prime so limbs already trail on the first frame
  for (let i = 0; i < 120; i++) { step(1 / 60, { idle: 0, pointerX: 0, pointerY: 0 }); apply(1 / 60); }

  const proj = new THREE.Vector3();
  body.scale.setScalar(BODY_LEN);
  const CENTER = new THREE.Vector3(0.1, 0, 0);   // what the holder keeps on the anchor (local)

  return {
    group: holder,
    state: Q,
    setOrientation(fwd, up) {
      const f = fwd.clone().normalize(), u0 = up.clone().normalize();
      const s = new THREE.Vector3().crossVectors(f, u0).normalize();
      const u = new THREE.Vector3().crossVectors(s, f).normalize();
      qBody.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, u, s));
    },
    /** ctx: { anchor, camera, idle, pointerX, pointerY, pointerPx, pointerPy, pointerSpeed, exit } */
    update(dt, ctx) {
      holder.updateMatrixWorld();
      proj.copy(CENTER).applyMatrix4(body.matrixWorld).project(ctx.camera);
      const sx = (proj.x * 0.5 + 0.5) * innerWidth, sy = (-proj.y * 0.5 + 0.5) * innerHeight;
      const near = Math.max(0, 1 - Math.hypot((ctx.pointerPx ?? -1e4) - sx, (ctx.pointerPy ?? -1e4) - sy) / 320);
      const agitate = cl(((ctx.pointerSpeed || 0) - 1.2) / 3, 0, 1) * near;
      step(dt, { idle: ctx.idle, pointerX: ctx.pointerX, pointerY: ctx.pointerY, agitate });
      apply(dt);
      // keep the body centre on the anchor
      tmp.copy(CENTER).multiplyScalar(BODY_LEN).applyQuaternion(body.quaternion);
      holder.position.copy(ctx.anchor).sub(tmp);
      holder.position.y += (ctx.exit || 0) * (ctx.exit || 0) * 9;
      uniforms.uTorch.value = ENVU.uTorch.value * 1.4 + 0.15;
      tmp.set(0.35 + (ctx.pointerX || 0) * 0.4, 1, 0.5 + (ctx.pointerY || 0) * 0.2).normalize();
      uniforms.uSunD.value.lerp(tmp, k1(dt, 2));
    },
    flow() { return Q.speed; },
    probe() { return { chains: chains.map((c) => c.pts), specs, Q }; },
    dispose() { bodyMesh.geometry.dispose(); eyeMesh.geometry.dispose(); fin.geo.dispose(); limbs.geo.dispose(); suckGeo.dispose(); suckMat.dispose(); clawGeo.dispose(); clawMat.dispose(); webGeo.dispose(); mat.dispose(); finMat.dispose(); },
  };
}
