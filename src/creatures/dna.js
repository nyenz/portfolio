import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// DNA, built from the real structure and drawn as glossy cubes, beads and light dust.
// Real B-DNA (units here are nanometres):
//   - 10.5 base pairs per turn: twist 34.3 degrees per pair, rise 0.332 nm per pair, right-handed
//   - about 2 nm wide; the two backbones are NOT opposite each other, so there is a wide groove (2.2 nm) and a narrow one (1.2 nm)
//   - four bases: A and G are big (two rings), T and C are small (one ring); A pairs with T by 2 bonds, G pairs with C by 3
//   - the backbone is sugar + phosphate, one of each per base; the bases are flat plates stacked 0.33 nm apart
// Copying (replication fork):
//   - helicase, a ring, opens the two strands; each old strand becomes the pattern for a new one
//   - the new strand that grows toward the fork (leading) is made in one piece; the other one (lagging) is made backwards in short pieces
//   - behind the fork there are two complete double helices, each made of one old and one new strand
const NM = 1;
const RISE = 0.332 * NM, TWIST = 0.5986, STRAND_GAP = 2.48, R_SUGAR = 0.62, R_PHOS = 1.0, P_TURN = 0.38;
const BASE_COL = ['#7ff3ff', '#c2a6ff', '#9df5c4', '#ff8b7d'];   // A, T, G, C
const COMP = [1, 0, 3, 2], PURINE = [true, false, true, false], BONDS = [2, 2, 3, 3];
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function createDNA({ N = 56, seed = 7, quality = 'high' } = {}) {
  const R = rng(seed), V = THREE.Vector3, Q = THREE.Quaternion;
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const seq = Array.from({ length: N }, () => Math.floor(R() * 4));

  // ---------------------------------------------------------------- geometry of one base pair, in its own plane (axis = +y)
  const ang = (r, a) => new V(r * Math.cos(a), 0, -r * Math.sin(a));
  const bp = [];
  for (let i = 0; i < N; i++) {
    const th = i * TWIST, aS = th, bS = th + STRAND_GAP;
    const Sa = ang(R_SUGAR, aS), Sb = ang(R_SUGAR, bS), chord = Sb.clone().sub(Sa), c = chord.length(), u = chord.clone().divideScalar(c);
    const v = new V().crossVectors(new V(0, 1, 0), u).normalize();
    const qBase = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, new V(0, 1, 0), v.clone().negate().negate()));
    const m = 0.09, g = 0.07, avail = 1 - 2 * m - g, pur = 0.58 * avail, pyr = avail - pur;
    const slots = {};
    for (const s of ['A', 'B']) {
      const own = s === 'A' ? seq[i] : COMP[seq[i]], isP = PURINE[own];
      const len = (isP ? pur : pyr) * c;
      const from = s === 'A' ? m : 1 - m, dir = s === 'A' ? 1 : -1;
      const centerF = from + dir * (len / c) / 2;
      slots[s] = {
        P: ang(R_PHOS, s === 'A' ? aS + P_TURN : bS - P_TURN),
        S: s === 'A' ? Sa.clone() : Sb.clone(),
        base: Sa.clone().addScaledVector(u, centerF * c),
        baseLen: len, baseW: isP ? 0.5 : 0.4, attach: Sa.clone().addScaledVector(u, from * c),
        edge: Sa.clone().addScaledVector(u, (from + dir * (len / c)) * c),
      };
    }
    const mid = Sa.clone().addScaledVector(u, (m + (slots.A.baseLen / c) + g / 2) * c);   // where the bonds sit
    bp.push({ slots, qBase, mid, v, bonds: BONDS[seq[i]] });
  }

  // ---------------------------------------------------------------- instanced parts
  const cubeMat = new THREE.MeshPhysicalMaterial({ color: '#d9b878', roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1, emissive: '#3a2810', emissiveIntensity: 0.35, envMapIntensity: 1.2 });
  const sugarMat = new THREE.MeshPhysicalMaterial({ color: '#8fd0dc', roughness: 0.2, metalness: 0.15, clearcoat: 1, emissive: '#10404c', emissiveIntensity: 0.7, envMapIntensity: 1.2 });
  const baseMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.2, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 1.3 });
  baseMat.onBeforeCompile = (sh) => {   // each base glows a little in its own colour
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.2;');
  };
  const bondMat = new THREE.MeshBasicMaterial({ color: '#fff3d0', transparent: true, opacity: 0.95, toneMapped: false });
  const linkMat = new THREE.MeshPhysicalMaterial({ color: '#cfe9ee', roughness: 0.3, metalness: 0.2, clearcoat: 0.6, emissive: '#1a3a44', emissiveIntensity: 0.6 });
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); body.add(m); return m; };
  const L = 4;   // layers: 0 = old strand A (daughter 1), 1 = old strand B (daughter 2), 2 = new strand (daughter 1), 3 = new strand (daughter 2)
  const mP = mk(new RoundedBoxGeometry(1, 1, 1, 2, 0.18), cubeMat, N * L);
  const mS = mk(new THREE.IcosahedronGeometry(0.5, 2), sugarMat, N * L);
  const mB = mk(new RoundedBoxGeometry(1, 1, 1, 3, 0.22), baseMat, N * L);
  const mH = mk(new THREE.IcosahedronGeometry(0.5, 1), bondMat, N * 3 * 3);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1); cyl.translate(0, 0.5, 0);
  const mL = mk(cyl, linkMat, N * L * 3);
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) for (let l = 0; l < L; l++) {
    const slot = l === 0 || l === 3 ? 'A' : 'B';
    const t = slot === 'A' ? seq[i] : COMP[seq[i]];
    mB.setColorAt(i * L + l, col.set(BASE_COL[t]));
  }
  mB.instanceColor.needsUpdate = true;

  // light dust that hangs around every part (the particle look), one cloud per bead
  const DK = quality === 'low' ? 0.5 : 1, dP = Math.round(5 * DK), dS = Math.round(3 * DK), dB = Math.round(9 * DK);
  const dustN = N * L * (dP + dS + dB);
  const dPos = new Float32Array(dustN * 3), dOff = new Float32Array(dustN * 3), dCol = new Float32Array(dustN * 3), dSz = new Float32Array(dustN), dOwn = new Int32Array(dustN), dPh = new Float32Array(dustN);
  { let k = 0;
    const put = (own, n, r, color, size) => { for (let j = 0; j < n; j++, k++) { const d = new V(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(r * (0.4 + R() * 0.9)); dOff.set([d.x, d.y, d.z], k * 3); dCol.set([color.r, color.g, color.b], k * 3); dSz[k] = size * (0.6 + R() * 0.8); dOwn[k] = own; dPh[k] = R() * 6.28; } };
    for (let i = 0; i < N; i++) for (let l = 0; l < L; l++) {
      const slot = l === 0 || l === 3 ? 'A' : 'B', t = slot === 'A' ? seq[i] : COMP[seq[i]], base = i * L + l;
      put(base * 3 + 0, dP, 0.2, new THREE.Color('#ffe9b8'), 0.045);
      put(base * 3 + 1, dS, 0.16, new THREE.Color('#8fd0dc'), 0.04);
      put(base * 3 + 2, dB, 0.26, new THREE.Color(BASE_COL[t]), 0.05);
    } }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3).setUsage(THREE.DynamicDrawUsage));
  dGeo.setAttribute('aCol', new THREE.BufferAttribute(dCol, 3)); dGeo.setAttribute('aSz', new THREE.BufferAttribute(dSz, 1));
  dGeo.boundingSphere = new THREE.Sphere(new V(), 60);
  const dMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPx: { value: 800 } },
    vertexShader: 'attribute vec3 aCol; attribute float aSz; uniform float uPx; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.2, aSz * uPx / -mv.z); vC = aCol; }',
    fragmentShader: 'varying vec3 vC; void main(){ vec2 c = gl_PointCoord - .5; float r = length(c); if (r > .5) discard; float a = smoothstep(.5, 0., r); a *= a; gl_FragColor = vec4(vC * a * 0.7, a * .5); }',
  });
  const dust = new THREE.Points(dGeo, dMat); dust.frustumCulled = false; body.add(dust);

  // helicase (the ring at the fork) and the two copying enzymes (polymerases)
  const ringMat = new THREE.MeshPhysicalMaterial({ color: '#ffb36b', emissive: '#ff7a2a', emissiveIntensity: 0.9, roughness: 0.25, clearcoat: 1, transparent: true, opacity: 0.85 });
  const ring = new THREE.Group();
  const nSub = 6;
  for (let k = 0; k < nSub; k++) { const a = (k / nSub) * Math.PI * 2, s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 2), ringMat); s.position.set(Math.cos(a) * 1.75, 0, Math.sin(a) * 1.75); ring.add(s); }
  const tor = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.07, 10, 48), ringMat); tor.rotation.x = Math.PI / 2; ring.add(tor);
  body.add(ring);
  const enzMat = (c) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new THREE.Color(c) }, uTime: { value: 0 } },
    vertexShader: 'varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uC; varying vec3 vN, vV; void main(){ float f = pow(1. - abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(uC * (0.35 + f * 1.4), 0.55 * (0.45 + f)); }' });
  const enzGeo = new THREE.IcosahedronGeometry(1, 4);
  { const p = enzGeo.attributes.position, v = new V(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = Math.sin(v.x * 2.3 + 1) * Math.sin(v.y * 2.1) * Math.sin(v.z * 2.7 + 2); p.setXYZ(i, v.x * (1 + 0.18 * n) * 1.0, v.y * (1 + 0.18 * n) * 0.85, v.z * (1 + 0.18 * n)); } enzGeo.computeVertexNormals(); }
  const polL = new THREE.Mesh(enzGeo, enzMat('#ff9a6a')), polG = new THREE.Mesh(enzGeo, enzMat('#7fb7ff'));
  polL.frustumCulled = polG.frustumCulled = false; body.add(polL, polG);

  // ---------------------------------------------------------------- the copying timeline
  const SPEED = 3.0, F0 = -7, BLOCK = 7, LEAD_LAG = 0.7, PACE = 0.2, FLIGHT = 0.9;
  const tFork = (i) => (i - F0) / SPEED;
  const T2 = (i) => tFork(i) + LEAD_LAG;                                          // leading strand: one piece
  const T1 = (i) => { const k = Math.floor(i / BLOCK), top = Math.min(N - 1, k * BLOCK + BLOCK - 1); return tFork(top) + 0.9 + (top - i) * PACE; };   // lagging strand: pieces, built backwards
  const END = tFork(N + 8) + 4.5;
  const st = { mode: 'copy', now: 0, fade: 1, hold: 0, spin: 0, forkWorld: new V(), forkIndex: 0, dir: Array.from({ length: N * L }, () => new V(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(2.4 + R() * 2)) };
  const yOf = (i) => (i - N / 2) * RISE;
  const D = 2.5, Lb = 3.2;
  const _p = new V(), _q = new Q(), _s = new V(), _m = new THREE.Matrix4(), _a = new V(), _b = new V(), _up = new V(0, 1, 0), _qa = new Q(), _qz = new Q(), _o = new V(), _u2 = new V();
  const inv = new THREE.Matrix4(), ray = new THREE.Ray();
  const world = { P: [], S: [], Bs: [], vis: [] };
  for (let l = 0; l < L; l++) { world.P.push(Array.from({ length: N }, () => new V())); world.S.push(Array.from({ length: N }, () => new V())); world.Bs.push(Array.from({ length: N }, () => new V())); world.vis.push(new Float32Array(N)); }
  const frameQ = new Array(N * 2).fill(0).map(() => new Q());
  const near = (p, ctx) => ctx.rayLocal ? sm(2.4, 0.5, ctx.rayLocal.distanceToPoint(p)) : 0;

  function update(dt, ctx = {}) {
    dt = Math.min(dt, 0.05);
    const copy = st.mode === 'copy';
    if (copy) {
      if (st.now < END) st.now += dt; else { st.hold += dt; if (st.hold > 1.2) { st.fade = Math.max(0, st.fade - dt * 1.8); if (st.fade <= 0) { st.now = 0; st.hold = 0; } } }
      if (st.now < 0.6) st.fade = Math.min(1, st.fade + dt * 1.2);
    } else { st.now = 0; st.fade = Math.min(1, st.fade + dt * 2); st.spin += dt * 0.35; }
    body.rotation.y = copy ? 0 : st.spin;
    const now = st.now, f = copy ? F0 + SPEED * now : -99, fy = yOf(f), fade = st.fade;
    if (ctx.ray) { inv.copy(group.matrixWorld).invert(); ray.copy(ctx.ray).applyMatrix4(inv); ctx.rayLocal = ray; }
    const bodyInv = new THREE.Matrix4().makeRotationY(-body.rotation.y);
    if (ctx.rayLocal) ctx.rayLocal.applyMatrix4(bodyInv);

    // frames: where each base pair of each daughter sits (before the fork they are all the parent helix)
    for (let i = 0; i < N; i++) for (let d = 0; d < 2; d++) {
      const sg = d === 0 ? 1 : -1, s = Math.max(0, fy - yOf(i)), sp = sm(0, 2.2, s);
      const xd = sg * D * (1 - Math.exp(-s / Lb)) * sp, psi = sg * Math.atan((D / Lb) * Math.exp(-s / Lb)) * sp;
      frameQ[i * 2 + d].setFromAxisAngle(new V(0, 0, 1), psi);
      frameQ[i * 2 + d].userData = { xd, psi, c: Math.cos(psi), s: Math.sin(psi) };
    }
    const place = (i, d, loc, out) => { const fd = frameQ[i * 2 + d].userData; return out.set(fd.xd + loc.x * fd.c - loc.y * fd.s, yOf(i) + loc.x * fd.s + loc.y * fd.c, loc.z); };

    let idx = 0;
    for (let i = 0; i < N; i++) {
      const parentBond = copy ? 1 - sm(-0.4, 1.0, f - i) : 1;
      for (let l = 0; l < L; l++) {
        const d = l === 0 || l === 2 ? 0 : 1, slot = l === 0 || l === 3 ? 'A' : 'B', sl = bp[i].slots[slot], isNew = l >= 2;
        let tau = 1;
        if (isNew) { const T = d === 0 ? T1(i) : T2(i); tau = copy ? sm(0, 1, 1 - (T - now) / FLIGHT) : 0; }
        const k = tau * fade, w = world;
        place(i, d, sl.P, w.P[l][i]); place(i, d, sl.S, w.S[l][i]); place(i, d, sl.base, w.Bs[l][i]);
        if (isNew && tau < 1) { const dr = st.dir[i * L + l], e = (1 - tau) * (1 - tau); w.P[l][i].addScaledVector(dr, e); w.S[l][i].addScaledVector(dr, e); w.Bs[l][i].addScaledVector(dr, e); }
        w.vis[l][i] = k;
        const hot = near(w.Bs[l][i], ctx), q = frameQ[i * 2 + d];
        // phosphate: small glossy cube; sugar: bead; base: flat plate
        _q.copy(q).multiply(_qa.setFromEuler(new THREE.Euler(0.4 + i * 0.3, 0.7, 0.2 * l)));
        _s.setScalar(0.25 * k * (1 + 0.5 * near(w.P[l][i], ctx))); _m.compose(w.P[l][i], _q, _s); mP.setMatrixAt(i * L + l, _m);
        _s.setScalar(0.24 * k * (1 + 0.4 * near(w.S[l][i], ctx))); _m.compose(w.S[l][i], new Q(), _s); mS.setMatrixAt(i * L + l, _m);
        _q.copy(q).multiply(bp[i].qBase); _s.set(sl.baseLen * k * (1 + 0.1 * hot), 0.19 * k * (1 + 0.3 * hot), sl.baseW * k * (1 + 0.1 * hot)); _m.compose(w.Bs[l][i], _q, _s); mB.setMatrixAt(i * L + l, _m);
        idx++;
      }
      // hydrogen bonds: 2 for A-T, 3 for G-C; between the old pair ahead of the fork, between old and new behind it
      for (let h = 0; h < 3; h++) for (let b = 0; b < 3; b++) {
        const on = h < bp[i].bonds, kind = b;   // 0 parent, 1 daughter 1, 2 daughter 2
        let vis = 0;
        if (on) { if (kind === 0) vis = parentBond * fade; else { const T = kind === 1 ? T1(i) : T2(i); vis = copy ? sm(0.55, 1, 1 - (T - now) / FLIGHT) * fade : 0; } }
        _a.copy(bp[i].mid).addScaledVector(bp[i].v, (h - (bp[i].bonds - 1) / 2) * 0.17);
        if (kind === 0) place(i, f > i && copy ? 0 : 0, _a, _p); else place(i, kind - 1, _a, _p);
        if (kind === 0 && copy) { const fd = frameQ[i * 2].userData; if (fd.xd !== 0) vis *= 1 - sm(0, 0.6, Math.abs(fd.xd)) ; }
        _s.setScalar(0.1 * vis); _m.compose(_p, new Q(), _s); mH.setMatrixAt((i * 3 + b) * 3 + h, _m);
      }
    }
    // links of the backbone and base stalks
    let li = 0;
    const link = (a, b, r, k) => { _o.subVectors(b, a); const len = _o.length(); if (len < 1e-4 || k < 0.01) { _s.set(0, 0, 0); _m.compose(a, new Q(), _s); } else { _q.setFromUnitVectors(_up, _o.divideScalar(len)); _s.set(r * k, len, r * k); _m.compose(a, _q, _s); } mL.setMatrixAt(li++, _m); };
    for (let l = 0; l < L; l++) for (let i = 0; i < N; i++) {
      const k = world.vis[l][i], kn = i < N - 1 ? Math.min(k, world.vis[l][i + 1]) : 0;
      link(world.P[l][i], world.S[l][i], 0.07, k);
      if (i < N - 1) link(world.S[l][i], world.P[l][i + 1], 0.07, kn); else link(world.S[l][i], world.S[l][i], 0.07, 0);
      const d = l === 0 || l === 2 ? 0 : 1, sl = bp[i].slots[l === 0 || l === 3 ? 'A' : 'B']; place(i, d, sl.attach, _b);
      link(world.S[l][i], _b, 0.05, k);
    }
    for (const m of [mP, mS, mB, mH, mL]) m.instanceMatrix.needsUpdate = true;

    // dust follows its bead; near the pointer it drifts away
    const t = performance.now() * 0.001;
    for (let k = 0; k < dustN; k++) {
      const own = dOwn[k], kind = own % 3, bi = (own - kind) / 3, l = bi % L, i = (bi - l) / L;
      const c = kind === 0 ? world.P[l][i] : kind === 1 ? world.S[l][i] : world.Bs[l][i], vk = world.vis[l][i];
      const w = Math.sin(t * 1.3 + dPh[k]) * 0.5 + 0.5, n = near(c, ctx), push = 1 + n * 1.2;
      dPos[k * 3] = c.x + dOff[k * 3] * vk * push + (w - 0.5) * 0.06; dPos[k * 3 + 1] = c.y + dOff[k * 3 + 1] * vk * push; dPos[k * 3 + 2] = c.z + dOff[k * 3 + 2] * vk * push + (w - 0.5) * 0.06;
    }
    dGeo.attributes.position.needsUpdate = true;
    if (ctx.px) dMat.uniforms.uPx.value = ctx.px;

    // helicase ring sits at the fork; enzymes sit on the new strands
    const fk = Math.min(Math.max(f, 0), N - 1);
    st.forkIndex = f; st.forkWorld.set(0, copy ? fy : 0, 0);
    ring.visible = copy && f > -3 && f < N + 3 && fade > 0.01;
    ring.position.set(0, fy, 0); ring.rotation.y = now * 1.8; ring.scale.setScalar(fade);
    const iLead = Math.round(f - LEAD_LAG * SPEED);
    polG.visible = copy && iLead > 1 && iLead < N && fade > 0.01;
    if (polG.visible) { place(iLead, 1, new V(0, 0, 0), polG.position); polG.position.x += -1.9 * 0.0; polG.scale.set(1.5, 1.3, 1.5).multiplyScalar(fade); polG.position.x -= 0.0; polG.rotation.z = frameQ[iLead * 2 + 1].userData.psi; }
    let iLag = -1;
    for (let k = 0; k * BLOCK < N; k++) { const top = Math.min(N - 1, k * BLOCK + BLOCK - 1), a = T1(top) - FLIGHT * 0.5, b = T1(k * BLOCK) + FLIGHT * 0.5; if (now >= a && now <= b) iLag = Math.max(k * BLOCK, Math.min(top, Math.round(top - (now - T1(top)) / PACE))); }
    polL.visible = copy && iLag >= 0 && fade > 0.01;
    if (polL.visible) { place(iLag, 0, new V(0, 0, 0), polL.position); polL.scale.set(1.5, 1.3, 1.5).multiplyScalar(fade); polL.rotation.z = frameQ[iLag * 2].userData.psi; }
    polL.material.uniforms.uTime.value = polG.material.uniforms.uTime.value = t;
    group.userData.lastMode = st.mode;
  }
  return {
    group, body, state: st, update, N, END,
    setMode(m) { st.mode = m; st.now = 0; st.hold = 0; st.fade = 0; },
    replay() { st.mode = 'copy'; st.now = 0; st.hold = 0; st.fade = 0; },
  };
}
