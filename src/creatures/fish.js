// The fish: a koi with long flowing fins. Body, fins, eyes and skin are built here in code (no image files).
// Skin pattern (hi = red, sumi = black) and the swim are driven from shader uniforms; `update` is the swim brain.
// Swim facts used (carangiform fish such as carp/koi): body wave length about 1.1 body lengths, amplitude grows with the
// square of the distance from the snout, tail-beat about 0.15 body lengths, speed follows beat frequency, turns are a quick
// C-bend (about 0.09 s) with a turning radius near 0.3 body lengths, and koi swim in bursts with glides between.
import * as THREE from 'three';
const MAX_ANISO = 8;
/* ------------------------------------------------------------------ 1. MATH / NOISE */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(20240917);
const rand = () => rng();
const rr = (a, b) => a + (b - a) * rng();
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DEG = Math.PI / 180;

function hash3i(x, y, z, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(s | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
// 3D value noise in [-1, 1]
function vnoise3(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const h = (a, b, c) => hash3i(xi + a, yi + b, zi + c, s);
  return lerp(
    lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v),
    lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w) * 2 - 1;
}
function fbm3(x, y, z, oct = 4, s = 0) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let o = 0; o < oct; o++) { sum += a * vnoise3(x * f, y * f, z * f, s + o * 17); n += a; a *= 0.5; f *= 2.03; }
  return sum / n;
}
// 2D value noise, periodic with integer period p (for seamless textures)
function vnoise2P(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = fade(x - xi), v = fade(y - yi);
  const X0 = ((xi % p) + p) % p, Y0 = ((yi % p) + p) % p, X1 = (X0 + 1) % p, Y1 = (Y0 + 1) % p;
  return lerp(lerp(hash3i(X0, Y0, 0, s), hash3i(X1, Y0, 0, s), u), lerp(hash3i(X0, Y1, 0, s), hash3i(X1, Y1, 0, s), u), v) * 2 - 1;
}
function fbm2P(x, y, p, oct, s, gain = 0.5) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let o = 0; o < oct; o++) { sum += a * vnoise2P(x * f, y * f, p * f, s + o * 31); n += a; a *= gain; f *= 2; }
  return sum / n;
}
// Periodic Worley noise: writes F1/F2 into WOR
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function canvasTex(cv, srgb = true) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = MAX_ANISO; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function dataTex(data, w, h, srgb) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = MAX_ANISO;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
function heightToNormal(H, w, h, strength) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xl = (x - 1 + w) % w, xr = (x + 1) % w, yd = (y - 1 + h) % h, yu = (y + 1) % h;
    const dx = (H[y * w + xr] - H[y * w + xl]) * 0.5 * strength;
    const dy = (H[yu * w + x] - H[yd * w + x]) * 0.5 * strength;
    let nx = -dx, ny = -dy, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4;
    out[i] = nx * 127.5 + 127.5; out[i + 1] = ny * 127.5 + 127.5; out[i + 2] = nz * 127.5 + 127.5; out[i + 3] = 255;
  }
  return out;
}

const KOI_N = 1;
function mergeGeos(geos) {
  let nv = 0, ni = 0; const hasColor = geos.some((g) => g.attributes.color), hasBox = geos.some((g) => g.attributes.aBox);
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const col = hasColor ? new Float32Array(nv * 3).fill(1) : null, idx = new Uint32Array(ni);
  const box = hasBox ? new Float32Array(nv * 3) : null, half = hasBox ? new Float32Array(nv * 4) : null;
  let vo = 0, io = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array.subarray(0, n * 3), vo * 3);
    nor.set(g.attributes.normal.array.subarray(0, n * 3), vo * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, n * 2), vo * 2);
    if (col && g.attributes.color) col.set(g.attributes.color.array.subarray(0, n * 3), vo * 3);
    if (box && g.attributes.aBox) { box.set(g.attributes.aBox.array.subarray(0, n * 3), vo * 3); half.set(g.attributes.aHalf.array.subarray(0, n * 4), vo * 4); }
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io++] = a[i] + vo; }
    else for (let i = 0; i < n; i++) idx[io++] = i + vo;
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (box) { out.setAttribute('aBox', new THREE.BufferAttribute(box, 3)); out.setAttribute('aHalf', new THREE.BufferAttribute(half, 4)); }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}
/* ------------------------------------------------------------------ 11. KOI */
// Body outline (s = 0 nose .. 1 tail base; body length = 1 unit). Proportions follow a mature Sanke / Kohaku:
// deep rounded back, broad shoulders, blunt head with a protrusible mouth.
const KOI_TOP = [[0, 0.006], [0.015, 0.025], [0.05, 0.053], [0.1, 0.076], [0.17, 0.095], [0.26, 0.117], [0.36, 0.126], [0.48, 0.117], [0.62, 0.091], [0.76, 0.062], [0.9, 0.039], [1.0, 0.032]];
const KOI_BOT = [[0, -0.006], [0.015, -0.021], [0.05, -0.043], [0.1, -0.058], [0.17, -0.07], [0.28, -0.087], [0.42, -0.093], [0.56, -0.083], [0.7, -0.061], [0.84, -0.039], [1.0, -0.028]];
const KOI_W = [[0, 0.007], [0.015, 0.03], [0.05, 0.06], [0.1, 0.077], [0.17, 0.087], [0.27, 0.098], [0.37, 0.1], [0.5, 0.087], [0.64, 0.063], [0.78, 0.038], [0.91, 0.021], [1.0, 0.013]];
function crInterp(tab, s) {
  let i = 0; while (i < tab.length - 2 && tab[i + 1][0] < s) i++;
  const p0 = tab[Math.max(0, i - 1)], p1 = tab[i], p2 = tab[i + 1], p3 = tab[Math.min(tab.length - 1, i + 2)];
  const t = clamp((s - p1[0]) / (p2[0] - p1[0]), 0, 1);
  const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0] || 1) * (p2[0] - p1[0]), m2 = (p3[1] - p1[1]) / (p3[0] - p1[0] || 1) * (p2[0] - p1[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}
const KOI_EYE = { s: 0.088, y: 0.014, r: 0.0175 };
function koiSection(s, th) {
  const bulk = smoothstep(0.03, 0.16, s) * (1 - 0.5 * smoothstep(0.7, 1.0, s));   // mature, broad-shouldered body
  const top = crInterp(KOI_TOP, s) * (1 + 0.06 * bulk), bot = crInterp(KOI_BOT, s) * (1 + 0.06 * bulk), w = crInterp(KOI_W, s) * (1 + 0.2 * bulk);
  const yc = (top + bot) / 2, at = top - yc, ab = yc - bot, c = Math.cos(th), sn = Math.sin(th);
  let y = yc + (c > 0 ? at * Math.pow(c, 0.92) : -ab * Math.pow(-c, 0.88));
  let z = w * Math.sign(sn) * Math.pow(Math.abs(sn), 0.9);
  // operculum: the gill cover stands a little proud with a crisp posterior edge
  const op = smoothstep(0.1, 0.2, s) * (1 - smoothstep(0.2, 0.215, s)) * smoothstep(0.55, 0.0, c);
  // eye bulge
  const eb = Math.exp(-(((s - KOI_EYE.s) / 0.028) ** 2) - (((c - 0.35) / 0.35) ** 2)) * Math.abs(sn);
  const k = 1 + 0.03 * op + 0.1 * eb;
  return [(y - yc) * k + yc, z * k];
}
function koiBodyGeo() {
  const NS = 104, NR = 56, pos = [], uv = [], lip = [], idx = [];
  const mouthY = -0.004, mouthR = 0.021;
  const ring = (fn) => { for (let j = 0; j <= NR; j++) fn(j, (j / NR) * Math.PI * 2); };
  // ring 0: lip ring (open-state positions, collapsed in the shader when the mouth is shut)
  ring((j, th) => { pos.push(0.5, mouthY + Math.cos(th) * mouthR * 0.9, Math.sin(th) * mouthR); uv.push(0, j / NR); lip.push(1); });
  for (let i = 1; i <= NS; i++) {
    const s = 0.012 + 0.988 * Math.pow((i - 1) / (NS - 1), 1.12);
    ring((j, th) => { const [y, z] = koiSection(s, th); pos.push(0.5 - s, y, z); uv.push(s, j / NR); lip.push(i === 1 ? 0.5 : 0); });
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
    const a = i * (NR + 1) + j, b = a + NR + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  // mouth interior: a recessed throat cone behind the lips
  const inner = pos.length / 3;
  ring((j, th) => { pos.push(0.5 - 0.02, mouthY + Math.cos(th) * mouthR * 0.55, Math.sin(th) * mouthR * 0.6); uv.push(0.005, j / NR); lip.push(2); });
  const throat = pos.length / 3; pos.push(0.5 - 0.04, mouthY, 0); uv.push(0.01, 0.5); lip.push(2);
  for (let j = 0; j < NR; j++) { idx.push(j, inner + j, j + 1, j + 1, inner + j, inner + j + 1); idx.push(inner + j, throat, inner + j + 1); }
  // tail cap
  const cap = pos.length / 3, last = NS * (NR + 1); pos.push(-0.5, (crInterp(KOI_TOP, 1) + crInterp(KOI_BOT, 1)) / 2, 0); uv.push(1, 0.5); lip.push(0);
  for (let j = 0; j < NR; j++) idx.push(last + j, last + j + 1, cap);
  // two pairs of barbels at the corners of the mouth (they ride forward with the lips)
  for (const side of [1, -1]) for (const [len, off, r0] of [[0.028, 0.0, 0.0024], [0.016, 0.012, 0.0017]]) {
    const base = pos.length / 3, segs = 7, rad = 6;
    for (let a = 0; a <= segs; a++) {
      const t = a / segs, cx = 0.5 - 0.008 - off - t * len * 0.55, cy = mouthY - 0.008 - t * len * 0.72, cz = side * (0.013 + t * len * 0.35), r = r0 * (1 - t * 0.75);
      for (let b = 0; b <= rad; b++) { const an = (b / rad) * Math.PI * 2; pos.push(cx + Math.cos(an) * r, cy, cz + Math.sin(an) * r); uv.push(0.02, 0.5); lip.push(0.5); }
    }
    for (let a = 0; a < segs; a++) for (let b = 0; b < rad; b++) { const p = base + a * (rad + 1) + b, q = p + rad + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
  }
  for (let k = 0; k < idx.length; k += 3) { const tmp = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = tmp; }   // outward-facing winding
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aLip', new THREE.Float32BufferAttribute(lip, 1));
  g.setIndex(idx); g.computeVertexNormals();
  // stitch the dorsal seam (first/last vertex of every ring share a position)
  const n = g.attributes.normal;
  for (let i = 0; i <= NS; i++) {
    const a = i * (NR + 1), b = a + NR;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
// Fins: aFin = (type, distance from root 0..1, across -1..1, -), aPivot = root pivot.
// types: 0 dorsal, 1 pectoral L, 2 pectoral R, 3 pelvic L, 4 pelvic R, 5 anal, 6 caudal
function koiFinGeo() {
  const pos = [], uv = [], fin = [], piv = [], idx = [];
  const grid = (nu, nv, fn, type, pivot) => {
    const b = pos.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, p = fn(u, v);
      pos.push(p[0], p[1], p[2]); uv.push(u, v); fin.push(type, u, v * 2 - 1, 0); piv.push(...pivot);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, c = a + nv + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  };
  const top = (s) => crInterp(KOI_TOP, s), bot = (s) => crInterp(KOI_BOT, s), wid = (s) => crInterp(KOI_W, s);
  // dorsal: long, rising steeply at the front and tapering back
  grid(10, 30, (u, v) => {
    const s = lerp(0.37, 0.76, v), h = 0.078 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.5)), 0.75) * (1.2 - 0.55 * v);
    return [0.5 - s - u * 0.045 * (0.3 + v), top(s) - 0.004 + u * h, 0];
  }, 0, [0, 0, 0]);
  // caudal: broad forked tail with rounded lobes
  grid(14, 30, (u, v) => {
    const w = v * 2 - 1, aw = Math.abs(w);
    const L = (0.15 + 0.11 * Math.pow(aw, 1.3) - 0.045 * (1 - aw)) * (1 - 0.22 * Math.pow(aw, 8));
    const half = 0.026 + 0.17 * Math.pow(u, 0.85);
    return [-0.485 - L * u, w * half + 0.004, 0];
  }, 6, [-0.485, 0, 0]);
  // anal fin
  grid(6, 10, (u, v) => { const s = lerp(0.74, 0.86, v); return [0.5 - s - u * 0.03, bot(s) + 0.003 - u * 0.05 * Math.sin(Math.PI * Math.pow(v, 0.6)), 0]; }, 5, [0, 0, 0]);
  // paired fins: large fan pectorals behind the gill covers, smaller pelvics
  for (const side of [1, -1]) {
    for (const [s, L, W, type] of [[0.225, 0.2, 0.08, side > 0 ? 1 : 2], [0.5, 0.108, 0.042, side > 0 ? 3 : 4]]) {
      const pv = [0.5 - s, bot(s) * 0.62 + (type > 2 ? 0.004 : 0), side * wid(s) * (type > 2 ? 0.55 : 0.72)];
      const D1 = new THREE.Vector3(-0.55, -0.24, side * 0.8).normalize();
      const D2 = new THREE.Vector3(1, 0, 0).addScaledVector(D1, -D1.x).normalize();
      grid(10, 14, (u, v) => {
        // a rounded fan: rays radiate from a narrow base and end on a convex, scalloped margin (never a square tip)
        const w = v * 2 - 1, Leff = L * (0.48 + 0.52 * Math.sqrt(Math.max(0, 1 - w * w))) * (1 + 0.14 * w) * (1 + 0.015 * Math.sin(v * 40.0));
        const across = w * (0.005 + W * 0.92 * Math.pow(u, 0.95) * (1 - 0.15 * smoothstep(0.85, 1, u)));
        return [pv[0] + D1.x * Leff * u + D2.x * across, pv[1] + D1.y * Leff * u + D2.y * across, pv[2] + D1.z * Leff * u + D2.z * across];
      }, type, pv);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 4));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(piv, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function koiEyeGeo() {
  const geos = [];
  for (const side of [1, -1]) {
    const [yb, zb] = koiSection(KOI_EYE.s, Math.PI / 2 - 0.42);
    const g = new THREE.SphereGeometry(KOI_EYE.r, 28, 20);
    g.rotateX(side > 0 ? Math.PI / 2 : -Math.PI / 2);          // pole (iris) faces outward
    const c = [0.5 - KOI_EYE.s, yb + 0.002, side * (Math.abs(zb) - KOI_EYE.r * 0.45)];
    g.translate(c[0], c[1], c[2]);
    const n = g.attributes.position.count, cc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cc.set(c, i * 3);
    g.setAttribute('aEyeC', new THREE.BufferAttribute(cc, 3));
    geos.push(g);
  }
  const m = mergeGeos(geos);
  const cc = new Float32Array(m.attributes.position.count * 3); let o = 0;
  for (const g of geos) { cc.set(g.attributes.aEyeC.array, o); o += g.attributes.aEyeC.array.length; }
  m.setAttribute('aEyeC', new THREE.BufferAttribute(cc, 3));
  return m;
}


function scaleTexture() {
  const N = 512, cols = 8, rows = 8, H = new Float32Array(N * N), ID = new Float32Array(N * N), RIM = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = (x / N) * cols, fy = (y / N) * rows;
    let bestC = 1e9, h = 0, id = 0, rim = 0;
    for (let r = Math.floor(fy) - 1; r <= Math.floor(fy) + 1; r++) {
      const off = (((r % 2) + 2) % 2) * 0.5;
      for (let c = Math.floor(fx - off) - 1; c <= Math.floor(fx - off) + 1; c++) {
        const cx = c + off + 0.5, cy = r + 0.5, dx = (fx - cx) / 0.95, dy = (fy - cy) / 0.78, d = Math.hypot(dx, dy);
        if (d < 1 && cx < bestC) {                         // the most anterior covering scale is on top
          bestC = cx;
          const wc = ((c % cols) + cols) % cols, wr = ((r % rows) + rows) % rows;
          id = hash3i(wc, wr, 5, 9);
          const post = smoothstep(-0.3, 0.9, dx);          // exposed posterior field lifts toward the free edge
          h = 0.25 + 0.6 * post - 0.55 * smoothstep(0.86, 1.0, d) + 0.025 * Math.sin(d * 34) * post + (id - 0.5) * 0.12 * dy;
          rim = smoothstep(0.62, 0.97, d) * smoothstep(-0.2, 0.35, dx);
        }
      }
    }
    H[y * N + x] = h; ID[y * N + x] = id; RIM[y * N + x] = rim;
  }
  const nrm = heightToNormal(H, N, N, 5.5);
  for (let i = 0; i < N * N; i++) { nrm[i * 4 + 2] = ID[i] * 255; nrm[i * 4 + 3] = RIM[i] * 255; }
  return dataTex(nrm, N, N, false);
}
const SUN = new THREE.Vector3(3, 5, 6).normalize();
const U = { uSun: { value: SUN } };
function patch(m, o) {
  m.customProgramCacheKey = () => o.key;
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, o.uniforms || {}); sh.uniforms.uSunDir = U.uSun;
    const rp = (s, a, b) => s.replace(a, () => b);
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = rp(vs, '#include <common>', '#include <common>\n' + (o.vsPars || ''));
    vs = rp(vs, '#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (o.vsNormal || ''));
    vs = rp(vs, '#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vsBegin || ''));
    fs = rp(fs, '#include <common>', '#include <common>\nuniform vec3 uSunDir;\n' + (o.fsPars || ''));
    fs = rp(fs, '#include <map_fragment>', '#include <map_fragment>\n' + (o.fsMap || ''));
    if (o.fsNormal) fs = rp(fs, '#include <normal_fragment_maps>', o.fsNormal);
    fs = rp(fs, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.fsRough || ''));
    fs = rp(fs, '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (o.fsMetal || ''));
    fs = rp(fs, '#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + (o.fsPre || ''));
    fs = rp(fs, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + (o.fsPost || ''));
    sh.vertexShader = vs; sh.fragmentShader = fs; };
  return m;
}
const physical = (p, o) => patch(new THREE.MeshPhysicalMaterial(Object.assign({ envMapIntensity: 0.85 }, p)), o);


/* ============ TEXTURES ============ */
// R/B = 1, G = ray mask, A = opacity: fine rays forking toward a frayed margin
function finTexture() {
  const W = 512, H = 512, cv = makeCanvas(W, H), g = cv.getContext('2d'), img = g.createImageData(W, H), d = img.data, N = 40;
  const cell = (k) => Math.abs(k - Math.floor(k) - .5);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v0 = y / H, v = v0 + .003 * Math.sin(u * 26 + v0 * 60), w0 = .16 - .07 * u;
    const r1 = 1 - smoothstep(.02, w0, cell(v * N));
    const r2 = (1 - smoothstep(.02, w0 * .9, cell(v * N + .5))) * smoothstep(.4, .6, u);
    const r3 = (1 - smoothstep(.02, w0 * .8, cell(v * N * 2 + .25))) * smoothstep(.72, .88, u) * .7;
    const ray = Math.max(r1, r2 * .85, r3) * (.8 + .2 * Math.pow(Math.sin(u * 80 + Math.floor(v * N) * 1.7), 2));
    const fray = smoothstep(1, .84, u + .05 * (hash3i(y >> 1, 1, 1, 3) - .5));
    const a = clamp((.5 + .16 * fbm2P(u * 6, v0 * 12, 6, 3, 7) + .42 * ray) * fray * (.6 + .4 * smoothstep(0, .1, u)), 0, 1), i = (y * W + x) * 4;
    d[i] = d[i + 2] = 255; d[i + 1] = ray * 255; d[i + 3] = a * 255;
  }
  g.putImageData(img, 0, 0); return canvasTex(cv, false);
}
function eyeTexture() {   // top rows = outward pole: black pupil, teal iris, gold ring, dark limbus
  const cv = makeCanvas(256, 128), g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  [[0, '#020308'], [.15, '#04050a'], [.19, '#12303f'], [.25, '#2c7f92'], [.31, '#d9b25a'], [.35, '#4a3a2c'], [.4, '#c9c6f0'], [.6, '#a9a4e0'], [1, '#9a98d8']].forEach(([o, c]) => gr.addColorStop(o, c));
  g.fillStyle = gr; g.fillRect(0, 0, 256, 128); return canvasTex(cv, true);
}


/* koi vertex shaders (verbatim; per-fish attributes became shared uniforms) */
const KOI_VS_PARS = /* glsl */`
uniform float uPh, uAmp, uBend, uPl, uPr, uSpread, uMouth, uGill, uEyeY, uEyeP;
varying vec3 vWp;
varying vec2 vBodyUv;
varying float vFishIdx;
varying float vMouthIn;
varying float vFinEdge;
varying float vFinType;
// lateral spine offset: travelling wave whose amplitude grows toward the tail + C-bend curvature in turns
float koiA(float s){ return uAmp * (0.05 + 0.95 * s * s); }
float koiLat(float s){ return koiA(s) * sin(s * 5.7 - uPh) + uBend * (s - 0.3) * (s - 0.3); }
float koiLatD(float s){
  float A = koiA(s), dA = uAmp * 1.9 * s;
  return dA * sin(s * 5.7 - uPh) + A * 5.7 * cos(s * 5.7 - uPh) + 2.0 * uBend * (s - 0.3);
}
vec3 rotY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
vec3 rotX(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z); }
vec3 rotZ(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z); }
#ifdef KOI_BODY
  attribute float aLip;
#endif
#ifdef KOI_FIN
  attribute vec4 aFin;
  attribute vec3 aPivot;
  uniform float uDorsalFold[${KOI_N}];
  uniform float uFinLong[${KOI_N}];     // butterfly (hirenaga) koi: long, flowing fins
#endif
#ifdef KOI_EYE
  attribute vec3 aEyeC;
#endif
`;
const KOI_VS_NORMAL = /* glsl */`
float kS = 0.5 - position.x;
#ifdef KOI_EYE
  kS = 0.5 - aEyeC.x;
  float eSide = sign(aEyeC.z);
  objectNormal = rotX(rotY(objectNormal, uEyeY * eSide), uEyeP * eSide);
#endif
float kSlope = -koiLatD(kS);
objectNormal = normalize(vec3(objectNormal.x - kSlope * objectNormal.z, objectNormal.y, objectNormal.z));
vBodyUv = uv; vFishIdx = 0.0; vMouthIn = 0.0; vFinEdge = 0.0; vFinType = -1.0;
#ifdef KOI_BODY
  vMouthIn = step(1.5, aLip);
#endif
#ifdef KOI_FIN
  vFinEdge = aFin.y; vFinType = aFin.x;
#endif
`;
const KOI_VS_BEGIN = /* glsl */`
{
  vec3 p = transformed;
  #ifdef KOI_BODY
    float s0 = 0.5 - position.x, open = uMouth;
    if (aLip > 0.25) {                      // protrusible mouth: the lips open into an 'O' and extend forward
      vec2 mc = vec2(-0.004, 0.0);
      if (aLip > 0.75) p.yz = mc + (p.yz - mc) * open;
      else p.yz = mc + (p.yz - mc) * (1.0 + 0.3 * open);          // lips roll outward
      p.x += 0.022 * open * (aLip > 0.75 ? 1.0 : 0.6);
    }
    float gill = exp(-pow((s0 - 0.19) / 0.03, 2.0)) * step(p.y, 0.035);
    p.yz *= 1.0 + gill * 0.03 * (0.5 + 0.5 * sin(uGill));        // gill covers breathe
    float gm = smoothstep(0.08, 0.35, s0) * (1.0 - smoothstep(0.72, 1.0, s0));
    p.yz *= mix(1.0, 1.0, gm);                                   // girth varies fish to fish
  #endif
  #ifdef KOI_EYE
    float es = sign(aEyeC.z);
    p = aEyeC + rotX(rotY(p - aEyeC, uEyeY * es), uEyeP * es);  // eyes swivel in their sockets
  #endif
  #ifdef KOI_FIN
    vec3 q = p - aPivot;
    float t = aFin.x, fl = uFinLong[int(0.0 + 0.5)], fu = aFin.y;
    if (t > 0.5 && t < 4.5) q *= 1.0 + fl * (t < 2.5 ? 0.95 : 0.8) * fu;             // long flowing paired fins
    else if (t > 5.5) { q.x *= 1.0 + fl * 1.0 * fu; q.y *= 1.0 + fl * 0.75 * fu; }      // long veil tail
    else if (t < 0.5) { q.y += fl * 0.05 * fu; q.x -= fl * 0.035 * fu * (0.4 + aFin.z * 0.3 + 0.3); }
    else { q.y -= fl * 0.035 * fu; q.x -= fl * 0.03 * fu; }
    if (t > 0.5 && t < 4.5) {                                         // paired fins: fold back when fast, flare and scull when slow
      float side = (t < 1.5 || (t > 2.5 && t < 3.5)) ? 1.0 : -1.0;
      bool pect = t < 2.5;
      float ph = side > 0.0 ? uPl : uPr;
      float spread = uSpread;
      q = rotY(q, -side * (1.0 - spread) * (pect ? 1.05 : 0.6));
      float flap = side * ((0.32 * sin(ph) * (0.35 + 0.65 * spread)) - 0.12) * (0.35 + 0.65 * aFin.y);
      q = rotX(q, flap);
      q.y += sin(ph * 1.3 + aFin.z * 2.5) * (0.004 + fl * 0.012 * fu) * aFin.y;          // membrane ripple (long fins billow)
    } else if (t > 5.5) {                                             // caudal: secondary wave lags the body
      q.z += sin(uPh - 1.1 - aFin.y * 2.4) * (uAmp * 0.45 + 0.004) * aFin.y;
      q.z += sin(uPh * 0.5 + aFin.z * 3.0) * 0.004 * aFin.y;
      q.z += sin(uPh - 1.8 - fu * 3.2) * fl * (uAmp * 0.5 + 0.012) * fu * fu;          // veil tail trails and billows
    } else {                                                          // dorsal / anal flutter
      q.z += sin(uPh * 0.9 - aFin.z * 5.0) * 0.007 * aFin.y;
      if (t < 0.5) { float fold = uDorsalFold[int(0.0 + 0.5)]; q.x -= aFin.y * 0.075 * fold; q.y -= aFin.y * 0.062 * fold; }   // laid flat when stroked
    }
    p = aPivot + q;
  #endif
  p.z += koiLat(0.5 - p.x);
  transformed = p;
  vWp = (modelMatrix * vec4(p, 1.0)).xyz;
}
`;

const FS_PARS = `
uniform vec3 uC0, uC1, uC2, uCBelly, uCSheen, uF0, uF1, uF2, uHi, uSumi;
uniform float uHiCov, uSumiCov, uSeed, uTc;
varying vec3 vWp;
// caustics: the bright web of light that sunlight makes through moving water; it slides over the fish
float caus(vec2 p, float t){
  vec2 q = p * 1.5; float s = 0.;
  for (int n = 0; n < 2; n++) {
    float k = float(n) + 1.;
    q += vec2(sin(q.y * .8 + t * .5 * k), cos(q.x * .8 - t * .42 * k)) * .6;
    s += smoothstep(.5, 1., .5 + .5 * sin(q.x * 1.25 + k) * sin(q.y * 1.25));
  }
  return clamp(s * .55, 0., 1.);
}
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
float f2(vec2 p){ return .5 * n2(p) + .25 * n2(p * 2.03 + 7.1) + .125 * n2(p * 4.07 + 3.3) + .0625 * n2(p * 8.1 + 1.7); }
varying vec2 vBodyUv; varying float vFinEdge, vMouthIn;`;
// Skin: head -> mid -> rear colour blend, pale belly, soft scale relief, pearly sheen per scale.
const BODY_MAP = `
float bs = vBodyUv.x, cth = cos(vBodyUv.y * 6.2831853);
vec4 sc = texture2D(normalMap, vNormalMapUv);
float scaleOn = smoothstep(.06, .2, bs) * (1. - smoothstep(.96, 1., bs));
vec3 col = mix(uC0, uC1, smoothstep(.05, .33, bs));
col = mix(col, uC2, smoothstep(.4, .95, bs));
// koi pattern: soft-edged red (hi) and black (sumi) patches on a pale body, mostly on the back, edges stepped by the scales
{
  float dors = smoothstep(-.6, .45, cth), edge = (sc.a - .5) * .09 * scaleOn;
  vec2 pu = vec2(bs * 4.2 + uSeed, cth * 1.5 + uSeed * 1.7);
  pu += .7 * vec2(f2(pu * 1.2 + 3.), f2(pu * 1.2 + 9.)) - .35;
  float pf = f2(pu * .85);
  float hv = pf + .3 * dors + edge, hthr = mix(.98, .42, uHiCov);
  float hiM = smoothstep(hthr, hthr + .035, hv) * smoothstep(.03, .08, bs) * (1. - smoothstep(.86, .96, bs));
  vec2 pv = vec2(bs * 7. - uSeed * 1.3, cth * 2.4 + uSeed);
  pv += .5 * vec2(f2(pv + 5.), f2(pv + 11.)) - .25;
  float sv = f2(pv * .9) + .2 * dors + edge * .8, sthr = mix(1.05, .62, uSumiCov);
  float suM = smoothstep(sthr, sthr + .03, sv) * smoothstep(.17, .24, bs) * (1. - smoothstep(.7, .8, bs));
  vec3 hic = uHi * (.9 + .22 * f2(pu * 3.)) ;
  col = mix(col, hic, hiM);
  col = mix(col, uSumi * (.7 + .3 * f2(pv * 4.)), suM * .97);
}
col = mix(col, uCBelly, smoothstep(-.1, -.9, cth) * .75);
col *= 1. - .22 * smoothstep(.4, 1., cth);
col = mix(col, uCSheen, sc.b * .28 * scaleOn);
col *= 1. + sc.a * scaleOn * .35;
col *= 1. - (1. - sc.a) * .1 * scaleOn;
col += .05 * (1. - smoothstep(0., .012, abs(bs - (.2 - .02 * cth)))) * (1. - cth);   // soft gill-cover edge
col = mix(col, vec3(.9, .55, .7), (1. - smoothstep(0., .02, bs)) * .5);              // lips
col = mix(col, vec3(.42, .14, .2), vMouthIn);
diffuseColor.rgb = col;`;
const BODY_NORMAL = `
{
  vec2 nxy = (sc.xy * 2. - 1.) * normalScale * scaleOn;
  normal = normalize(tbn * vec3(nxy, sqrt(max(0., 1. - dot(nxy, nxy)))));
}`;
const BODY_POST = `
{
  vec3 Lv = normalize((viewMatrix * vec4(uSunDir, 0.)).xyz);
  float nl = dot(geometryNormal, Lv), wrapL = max(0., (nl + .55) / 1.55) - max(0., nl);
  reflectedLight.directDiffuse += diffuseColor.rgb * directLight.color * wrapL * .35 * vec3(.85, .8, 1.);
  float fr = pow(1. - clamp(dot(geometryNormal, normalize(vViewPosition)), 0., 1.), 3.);
  reflectedLight.indirectSpecular += mix(uCSheen, uC1, .5) * fr * .3;                 // colour-shift toward the silhouette
  vec3 upV = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
  float cw = 0.35 + 0.65 * max(dot(geometryNormal, upV), 0.);
  float cs = caus(vWp.xz * 1.5 + vWp.y * .25, uTc * .5) * cw;
  reflectedLight.directDiffuse += diffuseColor.rgb * cs * 1.1 * vec3(.9, 1., 1.);
  reflectedLight.indirectSpecular += cs * vec3(.55, .75, .8) * .12;
}`;
const FIN_MAP = `
vec4 ft = texture2D(map, vMapUv); float fu = vFinEdge;
vec3 fc = mix(uF0, uF1, smoothstep(0., .55, fu));
fc = mix(fc, uF2, smoothstep(.55, 1., fu));
fc = mix(fc * 1.08 + .04, fc * .72, ft.g * .9);
fc *= 1. + .5 * caus(vWp.xz * 1.5 + vWp.y * .25, uTc * .5);                                        // darker rays, lighter membrane
diffuseColor.rgb = fc;
diffuseColor.a = opacity * ft.a * (1. - .25 * smoothstep(.55, 1., fu));`;


/* ============ BUILD ============ */
// colourways (head / mid / rear body, belly, sheen, then fin root -> mid -> margin, red, black, how much red, how much black)
export const KOI_PAL = {
  kohaku: { c0: '#d9d4ca', c1: '#d6d1c7', c2: '#dad5cb', belly: '#f1eee8', sheen: '#ffe2cf', f0: '#ef6a2a', f1: '#f2d8c4', f2: '#ece8e1', hi: '#bf200a', sumi: '#141416', hiCov: 0.86, sumiCov: 0.0 },
  sanke:  { c0: '#d9d4ca', c1: '#d6d1c7', c2: '#dad5cb', belly: '#f1eee8', sheen: '#ffe2cf', f0: '#ee6428', f1: '#f0dccb', f2: '#ece8e1', hi: '#c4240b', sumi: '#121214', hiCov: 0.78, sumiCov: 0.88 },
  showa:  { c0: '#e5e0d8', c1: '#e3ded6', c2: '#e6e1d9', belly: '#ebe7e0', sheen: '#ffd9c0', f0: '#26262a', f1: '#cfc9c2', f2: '#e6e1d9', hi: '#b81e08', sumi: '#0f0f11', hiCov: 0.7, sumiCov: 0.88 },
};
// betta colourways (no koi patches): the body is one flowing colour, the long fins carry the show
Object.assign(KOI_PAL, {
  ember: { c0: '#f05a5a', c1: '#d8264a', c2: '#9a1a48', belly: '#f59aa0', sheen: '#ffb070', f0: '#c8142f', f1: '#f0503a', f2: '#ffd9c2', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1 },
  opal:  { c0: '#2fc4c8', c1: '#5b8cf0', c2: '#a27ef0', belly: '#c3b4f7', sheen: '#8fe6f0', f0: '#4a62f0', f1: '#9a86f6', f2: '#e2defc', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1 },
});
// glow-fish colourways: a dark body, pale translucent fins; `glow` is the colour of the light that runs along the filaments
Object.assign(KOI_PAL, {
  lume:  { c0: '#12303f', c1: '#1b4b66', c2: '#1d6a86', belly: '#6fb8c8', sheen: '#6ff0ff', f0: '#1c5f7a', f1: '#3aa0c0', f2: '#a9e8f2', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1, glow: '#3ff0ff' },
  viola: { c0: '#2a1840', c1: '#4a2a78', c2: '#7b3fa8', belly: '#c88fd8', sheen: '#ff8ff0', f0: '#5a2a8a', f1: '#a45ad0', f2: '#f0c8f8', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1, glow: '#ff5cf0' },
  aurum: { c0: '#3a2a12', c1: '#7a5418', c2: '#c08a22', belly: '#f0cf80', sheen: '#fff0a0', f0: '#9a6a14', f1: '#e0aa30', f2: '#fff0c0', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1, glow: '#ffc040' },
  jade:  { c0: '#0f3a2c', c1: '#1b6b4c', c2: '#2fa070', belly: '#9fe0c0', sheen: '#a0ffd0', f0: '#1f7a56', f1: '#52c890', f2: '#d0f8e4', hi: '#000000', sumi: '#000000', hiCov: -1, sumiCov: -1, glow: '#58ffa8' },
});
// how each kind swims: speed range (BL/s), beat frequency = f0 + f1 * speed (Hz), tail-beat size, body proportions, fin length mode
const KINDS = {
  koi:   { v: [0.55, 0.95], f0: 1.2, f1: 2.0, amp: 0.07, fin: 0.6, scale: [1, 1, 1], glide: [0.7, 1.7], swimT: [3, 6], pect: 1 },
  // betta: a small slow swimmer that hovers and sculls with its paired fins; the huge veil tail and dorsal billow behind it
  betta: { v: [0.22, 0.45], f0: 0.7, f1: 1.6, amp: 0.045, fin: 2.4, scale: [0.72, 0.9, 0.9], glide: [1.2, 2.8], swimT: [2, 4], pect: 1.6 },
  // glow fish: a calm, slender swimmer; the show is its filaments (gourami-style feelers, a chin barbel with a light bulb, long trailing threads)
  glow: { v: [0.28, 0.5], f0: 0.8, f1: 1.8, amp: 0.05, fin: 0.15, scale: [0.82, 0.85, 0.85], glide: [1.2, 2.6], swimT: [2.5, 5], pect: 1.2, fil: true },
};

// ------------------------------------------------------------------ filaments
// Real fish carry thin sensory and lure filaments. Three kinds here:
//  - feelers: the pelvic fins of gouramis are thread-like and sweep forward to touch things when the fish is slow, trail back when it is fast
//  - barbel: dragonfish carry a chin filament that ends in a glowing bulb (bioluminescence) that hangs and sways
//  - trails / dorsal thread: very long thin rays (threadfin style) that stream behind the fish and billow
// Each filament is a chain of points that follows a "target pose" with springs and water drag, so it lags, swings and settles like the real thing.
// Light runs along each one as pulses (photophores firing); it brightens when the pointer is near and flashes when the fish is startled.
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const FIL_VS = `
attribute float aU, aSide, aId, aW; attribute vec3 aTan;
uniform float uPxW;
varying float vU, vSide, vId, vDist;
void main(){
  vec3 wp = position, toCam = cameraPosition - wp; float dist = length(toCam);
  vec3 side = normalize(cross(aTan, toCam) + 1e-6);
  float w = max(aW, dist * uPxW * 0.9);
  wp += side * aSide * w;
  vU = aU; vSide = aSide * (aW > 0.0 ? 1.0 : 1.0); vId = aId; vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const FIL_FS = `
uniform vec3 uGlow, uBase; uniform float uTime, uZap, uAwake, uSeed;
varying float vU, vSide, vId, vDist;
float h11(float x){ return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
void main(){
  float aa = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
  float sd = h11(vId * 7.13 + uSeed);
  float sp = (0.30 + 0.25 * sd) * (1.0 + 1.6 * uAwake + 2.2 * uZap);
  float pulse = 0.0;
  for (int k = 0; k < 2; k++) { float d = vU - fract(uTime * sp + sd * 5.0 + float(k) * 0.53); pulse += exp(-d * d * 520.0); }
  float tick = floor(uTime * 16.0 + sd * 40.0);
  float spark = step(0.93 - 0.2 * uAwake - 0.4 * uZap, h11(tick + vId * 3.7)) * exp(-pow((vU - h11(tick * 1.7 + vId)) * 34.0, 2.0));
  float tip = exp(-pow((1.0 - vU) * 11.0, 2.0)) * (0.65 + 0.35 * sin(uTime * 2.6 + sd * 6.28));
  float core = 1.0 - smoothstep(0.0, 0.7, abs(vSide));
  vec3 col = uBase * (0.28 + 0.5 * (1.0 - vU)) + uGlow * (pulse * 1.5 + spark * 3.2 + tip * 2.6 + 0.12 * (0.4 + uAwake)) * (0.55 + 0.45 * core);
  col += uGlow * uZap * (0.9 + 2.0 * pulse) * (1.0 - vU * 0.5);
  float fade = exp(-max(vDist - 7.0, 0.0) * 0.1);
  gl_FragColor = vec4(col * aa * fade, aa * fade);
}`;
function makeFilaments(fish, SH, size, seed, glowHex, st) {
  const V = THREE.Vector3, rnd = mulberry(Math.floor(seed * 1000) + 17), ra = (a, b) => a + rnd() * (b - a), N = 16;
  // each fish gets its own set: how many, how long, where
  const F = [];
  for (const sd of [-1, 1]) F.push({ kind: 'feel', s: 0.33, y: -0.09, z: sd * 0.045, side: sd, len: ra(0.45, 0.85), r: 0.0042, k: 34, c: 3.6, w: ra(0.9, 1.5), ph: rnd() * 6, wave: 0.07, reach: true, flow: 0.5 });
  if (rnd() < 0.85) F.push({ kind: 'barbel', s: 0.025, y: -0.035, z: 0, side: 0, len: ra(0.22, 0.4), r: 0.0062, k: 40, c: 4.2, w: ra(1.0, 1.8), ph: rnd() * 6, wave: 0.1, reach: true, flow: 0.45, bulb: ra(3.2, 5) });
  if (rnd() < 0.5) for (const sd of [-1, 1]) F.push({ kind: 'whisk', s: 0.045, y: -0.025, z: sd * 0.03, side: sd, len: ra(0.13, 0.22), r: 0.0026, k: 46, c: 4, w: ra(1.4, 2.4), ph: rnd() * 6, wave: 0.14, reach: true, flow: 0.4 });
  const nt = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < nt; i++) { const sd = i % 2 ? 1 : -1; F.push({ kind: 'trail', s: 0.985, y: ra(-0.035, 0.035), z: sd * ra(0.0, 0.02), side: sd, len: ra(0.7, 1.4), r: 0.0030, k: 20, c: 3.0, w: ra(0.7, 1.3), ph: rnd() * 6, wave: 0.2, reach: false, flow: 0.95 }); }
  if (rnd() < 0.65) F.push({ kind: 'dorsal', s: 0.36, y: 0.125, z: 0, side: 0, len: ra(0.6, 1.0), r: 0.0034, k: 26, c: 3.2, w: ra(0.8, 1.2), ph: rnd() * 6, wave: 0.16, reach: false, flow: 0.9 });
  const nF = F.length, vN = nF * N * 2;
  const pos = new Float32Array(vN * 3), tan = new Float32Array(vN * 3), aU = new Float32Array(vN), aSide = new Float32Array(vN), aId = new Float32Array(vN), aW = new Float32Array(vN), idx = [];
  F.forEach((f, fi) => {
    f.seg = f.len * size / (N - 1); f.p = []; f.v = []; f.init = false;
    for (let i = 0; i < N; i++) {
      f.p.push(new V()); f.v.push(new V());
      const u = i / (N - 1); let r = f.r * size * (1 - 0.72 * Math.pow(u, 0.8));
      if (f.bulb) r += f.r * size * f.bulb * Math.pow(Math.max(0, Math.sin(Math.min(1, Math.max(0, (u - 0.86) / 0.14)) * Math.PI * 0.95)), 0.8);
      for (let sd = 0; sd < 2; sd++) { const k = (fi * N + i) * 2 + sd; aU[k] = u; aSide[k] = sd ? 1 : -1; aId[k] = fi + 1; aW[k] = r; }
      if (i < N - 1) { const a = (fi * N + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  const ap = new THREE.BufferAttribute(pos, 3); ap.setUsage(THREE.DynamicDrawUsage);
  const at = new THREE.BufferAttribute(tan, 3); at.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', ap); g.setAttribute('aTan', at); g.setAttribute('aU', new THREE.BufferAttribute(aU, 1)); g.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
  g.setAttribute('aId', new THREE.BufferAttribute(aId, 1)); g.setAttribute('aW', new THREE.BufferAttribute(aW, 1)); g.setIndex(idx);
  const glow = new THREE.Color(glowHex);
  const mat = new THREE.ShaderMaterial({
    vertexShader: FIL_VS, fragmentShader: FIL_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uGlow: { value: glow }, uBase: { value: glow.clone().lerp(new THREE.Color(0xffffff), 0.3).multiplyScalar(0.5) }, uTime: { value: 0 }, uZap: { value: 0 }, uAwake: { value: 0 }, uSeed: { value: seed }, uPxW: { value: 0.003 } },
  });
  mat.userData.dofDepth = true;
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.matrixAutoUpdate = false;
  mesh.onBeforeRender = (renderer, scene, camera) => {   // world size of one pixel at distance 1, for the minimum line width
    const rt = renderer.getRenderTarget(), h = rt ? rt.height : renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    mat.uniforms.uPxW.value = 2 / (camera.projectionMatrix.elements[5] * h);
  };
  fish.add(mesh);

  const q = fish.quaternion, prev = new V(), has = { v: false }, fv = new V(), flow = new V(), rootW = new V(), dir = new V(), T = new V(), tmp = new V(), sideW = new V(), upW = new V(), restL = new V(), toL = new V();
  let time = 0, zap = 0, awake = 0;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function step(dt, ctx) {
    time += dt; dt = Math.min(dt, 1 / 30);
    fish.updateMatrixWorld(true);
    mesh.matrix.copy(fish.matrixWorld).invert(); mesh.matrixWorld.identity();   // the filaments live in world space
    if (!has.v) { prev.copy(st.pos); has.v = true; }
    fv.subVectors(st.pos, prev).divideScalar(Math.max(dt, 1e-4)); prev.copy(st.pos);
    const spd = fv.length() / size, flowK = Math.min(1, spd / 0.45);
    if (spd > 0.02) flow.copy(fv).normalize().negate(); else flow.set(0, 0, 0);
    const slow = 1 - Math.min(1, st.v / 0.5);
    // the pointer: near and slow -> filaments reach for it and glow brighter; fast or startled -> a flash of light and they stream back
    let near = 0, reach = 0; const lure = ctx && ctx.lure;
    if (lure) {
      const dl = Math.hypot(lure.x - st.pos.x, lure.z - st.pos.z), sp = (ctx.lureSpeed || 0);
      near = sm(size * 3.6, size * 0.4, dl);
      reach = near * (1 - sm(0.6, 1.6, sp));
      if (dl < size * 2.6 && sp > 1.4) zap = 1;
    }
    if (st.startle > 0) zap = 1;
    zap = Math.max(0, zap - dt * 1.3); awake += (near - awake) * (1 - Math.exp(-dt * 3));
    mat.uniforms.uTime.value = time; mat.uniforms.uZap.value = zap; mat.uniforms.uAwake.value = awake;
    sideW.set(0, 0, 1).applyQuaternion(q); upW.set(0, 1, 0).applyQuaternion(q);
    const lateral = (s) => { const a = SH.uAmp.value * (0.05 + 0.95 * s * s); return a * Math.sin(s * 5.7 - SH.uPh.value) + SH.uBend.value * (s - 0.3) * (s - 0.3); };
    F.forEach((f, fi) => {
      rootW.set(0.5 - f.s + 0.13, f.y, f.z + lateral(f.s)); fish.localToWorld(rootW);
      // rest direction in the fish's frame
      if (f.kind === 'feel') restL.set(0.15 + 0.75 * slow, -0.55, f.side * (0.35 + 0.35 * slow)).add(tmp.set(0.35 * slow * Math.sin(time * f.w * 0.8 + f.ph), 0, f.side * 0.3 * Math.sin(time * f.w + f.ph) * slow));
      else if (f.kind === 'barbel') restL.set(-0.1 + 0.25 * slow, -1, 0);
      else if (f.kind === 'whisk') restL.set(0.4 + 0.5 * slow, -0.6, f.side * 0.8);
      else if (f.kind === 'dorsal') restL.set(-0.75, 0.55, 0);
      else restL.set(-1, f.y * 4 + 0.05 * Math.sin(time * 0.5 + f.ph), f.side * 0.28);
      restL.normalize();
      const restW = tmp.copy(restL).applyQuaternion(q).clone();
      // target pose: starts along the rest direction and, further out, bends toward the water flow; reaches toward the pointer when curious
      if (!f.init) { f.init = true; for (let i = 0; i < N; i++) { f.p[i].copy(rootW).addScaledVector(restW, i * f.seg); f.v[i].set(0, 0, 0); } }
      T.copy(rootW); dir.copy(restW);
      const toLure = lure ? toL.set(lure.x - rootW.x, lure.y - rootW.y, lure.z - rootW.z).normalize() : null;
      const old = [];
      for (let i = 0; i < N; i++) old.push(f.p[i].clone());
      f.p[0].copy(rootW); f.v[0].set(0, 0, 0);
      for (let i = 1; i < N; i++) {
        const u = i / (N - 1);
        dir.copy(restW);
        if (flow.lengthSq() > 0) dir.lerp(flow, Math.min(1, f.flow * flowK * (0.15 + 0.85 * u) + zap * 0.7 * u));
        if (f.reach && toLure && reach > 0.02) dir.lerp(toLure, Math.min(1, reach * 0.9 * sm(0.05, 0.9, u)));
        if (zap > 0.02) dir.addScaledVector(sideW, f.side * 0.5 * zap * u);   // a startled fish flares its filaments
        dir.normalize();
        T.addScaledVector(dir, f.seg);
        const A = f.wave * f.len * size * Math.pow(u, 1.25), ph = time * f.w * 2.2 - i * 0.55 + f.ph;
        tmp.copy(T).addScaledVector(sideW, A * Math.sin(ph)).addScaledVector(upW, A * 0.6 * Math.sin(ph * 0.83 + 1.7));
        const p = f.p[i], v = f.v[i], k = f.k * (1 - 0.82 * u);
        v.addScaledVector(tmp.sub(p), k * dt); v.multiplyScalar(Math.exp(-f.c * 1.9 * Math.sqrt(k) * dt));   // damped about right, so no sawtooth shaking
        p.addScaledVector(v, dt);
      }
      for (let i = 1; i < N; i++) {   // keep the segment lengths: follow the leader
        const a = f.p[i - 1], b = f.p[i]; tmp.subVectors(b, a); const l = tmp.length() || 1e-6; b.copy(a).addScaledVector(tmp, f.seg / l);
        f.v[i].subVectors(b, old[i]).divideScalar(dt); if (f.v[i].lengthSq() > 144) f.v[i].setLength(12);
      }
      for (let pass = 0; pass < 2; pass++) {   // smooth the chain a little, then restore the lengths
        for (let i = 1; i < N - 1; i++) { tmp.addVectors(f.p[i - 1], f.p[i + 1]).multiplyScalar(0.5); f.p[i].lerp(tmp, 0.3); }
        for (let i = 1; i < N; i++) { const a = f.p[i - 1], b = f.p[i]; tmp.subVectors(b, a); const l = tmp.length() || 1e-6; b.copy(a).addScaledVector(tmp, f.seg / l); }
      }
      for (let i = 0; i < N; i++) {
        const p = f.p[i], nx = f.p[Math.min(N - 1, i + 1)], pv = f.p[Math.max(0, i - 1)]; tmp.subVectors(nx, pv).normalize();
        for (let sd = 0; sd < 2; sd++) { const k = ((fi * N + i) * 2 + sd) * 3; pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z; tan[k] = tmp.x; tan[k + 1] = tmp.y; tan[k + 2] = tmp.z; }
      }
    });
    ap.needsUpdate = true; at.needsUpdate = true;
  }
  return { mesh, step, count: nF };
}
export function createFish({ palette = 'sanke', type = 'koi', seed = 2.3, size = 2.6 } = {}) {
  const K = KINDS[type] || KINDS.koi;
const SH = { uTc: { value: 0 }, uPh: { value: 0 }, uAmp: { value: .03 }, uBend: { value: 0 }, uPl: { value: 0 }, uPr: { value: 1.5 }, uSpread: { value: .7 }, uMouth: { value: 0 }, uGill: { value: 0 }, uEyeY: { value: 0 }, uEyeP: { value: 0 } };
const C3 = () => ({ value: new THREE.Color() });
const PAINT = { uHi: C3(), uSumi: C3(), uHiCov: { value: 0.5 }, uSumiCov: { value: 0.3 }, uSeed: { value: 0 }, uC0: C3(), uC1: C3(), uC2: C3(), uCBelly: C3(), uCSheen: C3(), uF0: C3(), uF1: C3(), uF2: C3() };
const shared = Object.assign({ uDorsalFold: { value: [0] }, uFinLong: { value: [K.fin] } }, SH, PAINT);   // uFinLong = the koi code's long flowing-fin mode
const fish = new THREE.Group(), rig = new THREE.Group();
rig.position.x = .13; fish.add(rig);                 // rig offset: rotate about the visual centre, fins included

const tScale = scaleTexture(); tScale.repeat.set(4.6, 2.4);
const bodyMat = physical({ normalMap: tScale, normalScale: new THREE.Vector2(.55, .55), roughness: .3, metalness: .2, clearcoat: .9, clearcoatRoughness: .1, sheen: .5, sheenRoughness: .35, sheenColor: new THREE.Color(0xd6ccff), iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [220, 560], envMapIntensity: 1 }, {
  key: 'b-body', uniforms: shared, vsPars: '#define KOI_BODY\n' + KOI_VS_PARS, vsNormal: KOI_VS_NORMAL, vsBegin: KOI_VS_BEGIN, fsPars: FS_PARS, fsMap: BODY_MAP, fsNormal: BODY_NORMAL,
  fsRough: 'roughnessFactor = roughnessFactor * (1. + (1. - sc.a) * .1 * scaleOn);', fsMetal: 'metalnessFactor = .25 + .2 * sc.a * scaleOn;', fsPost: BODY_POST });
const finMat = physical({ map: finTexture(), transparent: true, opacity: .95, side: THREE.DoubleSide, roughness: .35, depthWrite: false, sheen: .7, sheenRoughness: .35, sheenColor: new THREE.Color(0xffffff), iridescence: .5, envMapIntensity: .9 }, {
  key: 'b-fin', uniforms: shared, vsPars: '#define KOI_FIN\n' + KOI_VS_PARS, vsNormal: KOI_VS_NORMAL, vsBegin: KOI_VS_BEGIN, fsPars: FS_PARS, fsMap: FIN_MAP, fsRough: 'roughnessFactor = .3;' });
const eyeMat = physical({ map: eyeTexture(), roughness: .15, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.4 }, { key: 'b-eye', uniforms: shared, vsPars: '#define KOI_EYE\n' + KOI_VS_PARS, vsNormal: KOI_VS_NORMAL, vsBegin: KOI_VS_BEGIN, fsPars: FS_PARS });
const fins = new THREE.Mesh(koiFinGeo(), finMat); fins.renderOrder = 2;
for (const m of [new THREE.Mesh(koiBodyGeo(), bodyMat), fins, new THREE.Mesh(koiEyeGeo(), eyeMat)]) { m.frustumCulled = false; rig.add(m); }
  const P0 = KOI_PAL[palette] || KOI_PAL.sanke;
  for (const [u, k] of [['uC0', 'c0'], ['uC1', 'c1'], ['uC2', 'c2'], ['uCBelly', 'belly'], ['uCSheen', 'sheen'], ['uF0', 'f0'], ['uF1', 'f1'], ['uF2', 'f2'], ['uHi', 'hi'], ['uSumi', 'sumi']]) PAINT[u].value.set(P0[k]);
  PAINT.uHiCov.value = P0.hiCov; PAINT.uSumiCov.value = P0.sumiCov; PAINT.uSeed.value = seed;
  fish.scale.set(size * K.scale[0], size * K.scale[1], size * K.scale[2]);

  // ---------------------------------------------------------------- swim brain
  // Units: positions in world units; speeds in body lengths per second (BL/s), BL = `size`.
  const V = THREE.Vector3, rs = (a, b) => a + Math.random() * (b - a);
  const st = {
    pos: new V(), yaw: Math.PI * 0.5, pitch: 0, roll: 0, yawRate: 0, v: 0.5, beat: 0, mode: 'swim', modeT: rs(3, 5),
    gate: 1, bend: 0, wp: new V(), wpT: 0, t: 0, glideAmp: 0, eyeT: 1, eyeY: 0, eyeP: 0, mouthT: 2, hold: 0,
  };
  const pickWaypoint = (anchor, reach) => {
    // mostly straight on with a gentle drift to one side; near the edge of the water it picks a point back inside instead
    const out = Math.hypot(st.pos.x - anchor.x, st.pos.z - anchor.z) / reach;
    let phi = rs(-0.8, 0.8), D = rs(3.5, 7);
    if (Math.random() < 0.1) phi = (Math.random() < 0.5 ? -1 : 1) * rs(1.2, 2.4);   // now and then a real change of mind
    st.wp.set(st.pos.x + Math.cos(st.yaw + phi) * D, anchor.y + rs(-0.7, 0.7), st.pos.z - Math.sin(st.yaw + phi) * D);
    if (out > 0.75 || Math.hypot(st.wp.x - anchor.x, st.wp.z - anchor.z) > reach) {
      const a = Math.random() * 6.28; st.wp.set(anchor.x + Math.cos(a) * reach * 0.35, anchor.y + rs(-0.7, 0.7), anchor.z + Math.sin(a) * reach * 0.35);
    }
    st.wpT = rs(6, 11);
  };
  const lp = (a, b, k) => a + (b - a) * k;
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  function update(dt, ctx = {}) {
    const anchor = ctx.anchor || st.pos, reach = ctx.reach || 8;
    st.t += dt; dt = Math.min(dt, 0.05); SH.uTc.value += dt;
    st.cool = Math.max(0, (st.cool || 0) - dt);
    if (!st.wpInit) { st.pos.copy(anchor).add(new V(-reach * 0.6, 0, reach * 0.2)); pickWaypoint(anchor, reach); st.wpInit = true; }
    st.wpT -= dt; st.modeT -= dt;
    const toW = new V().subVectors(st.wp, st.pos), dist = Math.hypot(toW.x, toW.z);
    if (st.curious > 0 && ctx.lure) {   // curious: follow the pointer slowly, then hover close to it
      st.wp.set(ctx.lure.x, anchor.y, ctx.lure.z);
      const dl = Math.hypot(ctx.lure.x - st.pos.x, ctx.lure.z - st.pos.z);
      st.mode = 'swim'; st.modeT = Math.max(st.modeT, 0.6); st.vT = dl < size * 1.6 ? 0.1 : 0.45;
    } else if (dist < size * 0.7 || st.wpT < 0) pickWaypoint(anchor, reach);
    // the pointer: a slow pointer nearby makes it curious (it comes over and hovers); a fast one startles it (C-start away)
    if (ctx.lure && st.cool <= 0) {
      const dl = Math.hypot(ctx.lure.x - st.pos.x, ctx.lure.z - st.pos.z), sp = ctx.lureSpeed || 0;
      if (dl < size * 2.2 && sp > 1.4) {
        const away = Math.atan2(-(st.pos.z - ctx.lure.z), st.pos.x - ctx.lure.x);   // heading that points away from the pointer
        st.wp.set(st.pos.x + Math.cos(away) * 6, st.pos.y, st.pos.z - Math.sin(away) * 6); st.wpT = 5;
        st.mode = 'swim'; st.modeT = rs(2, 3); st.vT = 1.25; st.v = Math.max(st.v, 0.9); st.cool = 4; st.startle = 0.5;
      } else if (dl < size * 3.2 && dl > size * 0.9 && sp < 0.5 && Math.random() < dt * 0.6) {
        st.wp.set(ctx.lure.x, anchor.y, ctx.lure.z); st.wpT = 4; st.vT = 0.45; st.cool = 2.5; st.curious = 4;
      }
    }
    st.startle = Math.max(0, (st.startle || 0) - dt); st.curious = Math.max(0, (st.curious || 0) - dt);
    // soft wall: far from the anchor, aim back at it
    const off = Math.hypot(st.pos.x - anchor.x, st.pos.z - anchor.z);
    if (off > reach * 1.25) { st.wp.copy(anchor); st.wpT = 5; }

    // ---- swim / glide cycle (koi swim in bursts with coasting in between)
    if (st.modeT < 0) {
      if (st.mode === 'swim') { st.mode = 'glide'; st.modeT = rs(K.glide[0], K.glide[1]); }
      else { st.mode = 'swim'; st.modeT = rs(K.swimT[0], K.swimT[1]); st.vT = rs(K.v[0], K.v[1]); }
    }
    st.vT = st.vT || 0.7;
    const swimming = st.mode === 'swim';
    st.gate = lp(st.gate, swimming ? 1 : 0, 1 - Math.exp(-dt * (swimming ? 3.5 : 2.2)));   // tail-beat strength fades in and out
    const f = K.f0 + K.f1 * st.v;                                                   // beat frequency (Hz) grows with speed
    st.beat += dt * f * st.gate;
    // speed: thrust from the beat, drag always; a small surge twice per beat
    const thrust = swimming ? st.vT : 0;
    st.v += (thrust - st.v) * (1 - Math.exp(-dt * (swimming ? 0.9 : 0.55)));
    const surge = 1 + 0.12 * st.gate * Math.cos(2 * st.beat * Math.PI * 2);

    // ---- steering: head leads, turn is a quick bend; max rate set by turn radius ~0.3 BL
    const want = Math.atan2(-toW.z, toW.x);                                        // yaw that points +x of the fish at the waypoint
    const err = wrap(want - st.yaw);
    const vmax = Math.max(st.v, type === 'betta' ? 0.6 : 0.25);   // a betta can turn almost on the spot
    const wMax = Math.min(2.2, vmax / 0.3 * 0.9);                                 // rad/s, v / radius
    // small corrections are slow and soft; only a big change of heading uses the quick C-bend turn
    const big = Math.abs(err) > 1.1 || st.startle > 0;
    const target = Math.max(-wMax, Math.min(wMax, err * (big || st.startle > 0 ? 2.6 : 0.55))) * (0.35 + 0.65 * Math.min(1, st.v / 0.4)) * (big || st.startle > 0 ? 1 : 0.55);
    st.yawRate = lp(st.yawRate, target, 1 - Math.exp(-dt * (Math.abs(target) > Math.abs(st.yawRate) ? 7 : 2.5)));   // fast attack, slow release
    const wob = 0.07 * st.gate * Math.sin(st.beat * Math.PI * 2 + 0.6);           // head swings against the tail
    st.yaw += st.yawRate * dt;

    // ---- depth: gentle climbs and dives toward the waypoint height
    const dy = st.wp.y - st.pos.y;
    const vy = Math.max(-0.25, Math.min(0.25, dy * 0.3)) * Math.min(1, st.v);
    st.pitch = lp(st.pitch, Math.atan2(vy, Math.max(st.v, 0.2)) * 0.9, 1 - Math.exp(-dt * 2));
    const sp = st.v * size * surge;
    const yw = st.yaw + wob;
    st.pos.x += Math.cos(st.yaw) * sp * dt; st.pos.z -= Math.sin(st.yaw) * sp * dt; st.pos.y += vy * size * dt;

    // ---- body: wave, bend, fins
    const amp = 0.012 + K.amp * st.gate * (0.85 + 0.3 * Math.min(1, st.v));          // tail-beat about 0.15 BL peak to peak when swimming
    SH.uAmp.value = amp;
    SH.uPh.value += dt * Math.PI * 2 * f * (0.15 + 0.85 * st.gate);                 // wave speed follows beat; a slow ripple in glides
    const bendT = -Math.max(-0.3, Math.min(0.3, st.yawRate * 0.15));                // C-bend toward the inside of the turn
    st.bend = lp(st.bend, bendT, 1 - Math.exp(-dt * (Math.abs(bendT) > Math.abs(st.bend) ? 12 : 3)));
    SH.uBend.value = st.bend + 0.02 * Math.sin(st.t * 0.45);
    // paired fins: flared and sculling when slow, folded back when fast; the inside fin opens in a turn
    const slow = 1 - Math.min(1, st.v / (type === 'betta' ? 0.6 : 0.8));
    SH.uSpread.value = lp(SH.uSpread.value, 0.35 + 0.6 * slow + 0.2 * Math.min(1, Math.abs(st.yawRate)), 1 - Math.exp(-dt * 3));
    const fl = (3.2 + 2.2 * slow) * (type === 'betta' ? 0.8 : 1);
    SH.uPl.value += dt * (fl + 1.2 * Math.max(0, -st.yawRate)); SH.uPr.value += dt * (fl + 1.2 * Math.max(0, st.yawRate));
    shared.uDorsalFold.value[0] = lp(shared.uDorsalFold.value[0], Math.min(1, st.v / 1.1) * 0.7, 1 - Math.exp(-dt * 2));
    // breathing: gills pump all the time, the mouth opens now and then
    SH.uGill.value += dt * 8.5;
    st.mouthT -= dt; if (st.mouthT < 0) { st.mouthT = rs(1.4, 3.6); st.hold = 0.42; }
    st.hold = Math.max(0, st.hold - dt);
    SH.uMouth.value = lp(SH.uMouth.value, st.hold > 0 ? 0.5 : 0.04, 1 - Math.exp(-dt * 9));
    st.eyeT -= dt; if (st.eyeT < 0) { st.eyeT = rs(0.7, 3); st.eyeY = rs(-0.22, 0.22) + st.yawRate * -0.25; st.eyeP = rs(-0.12, 0.15); }
    const ke = 1 - Math.exp(-dt * 10);
    SH.uEyeY.value = lp(SH.uEyeY.value, st.eyeY, ke); SH.uEyeP.value = lp(SH.uEyeP.value, st.eyeP, ke);

    // ---- place the whole fish (model nose points to +x of its own frame)
    st.roll = lp(st.roll, -st.yawRate * 0.16, 1 - Math.exp(-dt * 4));
    fish.position.copy(st.pos);
    fish.rotation.set(st.roll, yw + Math.PI * 0 , st.pitch, 'YZX');
    if (filaments) filaments.step(dt, ctx);
  }
  const filaments = K.fil ? makeFilaments(fish, SH, size, seed, P0.glow || '#7ff', st) : null;
  finMat.userData.dofDepth = true;   // transparent fins still count as solid in the focus pass
  return { group: fish, rig, SH, shared, size, state: st, update, filaments };
}
