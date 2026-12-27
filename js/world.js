// The map: sky, ground, grass, trees, buildings and props, plus collision and zombie pathfinding.
import * as THREE from 'three';
import { part, merge, box, rbox, cyl, cap, ball, lathe, cone, torus, extrude, sculpt, paintMat, mood, sr, noise2, smooth, clamp, lerp, NOISE, ROOFS, ROOFED, ROOFFN, setRoofs } from './util.js';

export const ARENA = 46;
// The playable area: the crossroads circle, the motel circle to the south, and the stretch of road between them. Negative inside.
const stationEdge = (x, z) => Math.min(Math.hypot(x, z) - ARENA, Math.hypot(x, z - 76) - 26, Math.max(Math.abs(x) - 10, Math.abs(z - 48) - 8));
// Everything that belongs to one map. The one in play has its lists copied into the arrays below, so the rest of the game never asks which map it is on.
export let map = { id: 'station', edge: stationEdge, rooms: ROOFS.slice(0, 3), roofs: ROOFS, links: [], far: [], grass: [], blocked: new Uint8Array(96 * 152), colliders: [], lamps: [], barrels: [] };
export const maps = { station: map }, edge = (x, z) => map.edge(x, z);
export function use(id) {
  const m = maps[id], L = { colliders, lamps, barrels }; if (m === map) return; for (const k in L) { map[k] = [...L[k]]; L[k].length = 0; L[k].push(...m[k]); }
  if (map.group) map.group.visible = false; map = m; if (m.group) m.group.visible = true; setRoofs(m.roofs); dist.fill(9999); distBig.fill(9999);
}
export const inArena = (x, z, m = 0) => edge(x, z) < -m;
export const inside = (x, z) => map.rooms.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3]);
const DIRS = [new THREE.Vector3(0.62, 0.52, 0.42).normalize(), new THREE.Vector3(-0.42, 0.5, -0.62).normalize()]; // sun, moon
export const SUN = DIRS[0].clone(); // whichever is up
export const lamps = []; // real light positions for the night version: {p, c colour, i intensity, k flicker}
export const wind = { uT: { value: 0 }, uP: { value: new THREE.Vector3() } };
const TAU = Math.PI * 2;

/* ---------- collision ---------- */
export const colliders = []; // {x,z,hx,hz,c,s,y0,y1} rotated boxes or {x,z,r,y0,y1} posts
export function groundAt(x, z, feet, r = 0.25) {
  let y = 0;
  for (const c of colliders) {
    if (c.off || c.y1 > feet + 0.36 || c.y1 <= y || c.y1 > 2.4) continue;
    if (c.r ? Math.hypot(x - c.x, z - c.z) < c.r + r * 0.6 : inBox(c, x, z, r * 0.6)) y = c.y1;
  }
  return y;
}
function inBox(c, x, z, r) {
  const dx = x - c.x, dz = z - c.z;
  return Math.abs(dx * c.c - dz * c.s) < c.hx + r && Math.abs(dx * c.s + dz * c.c) < c.hz + r;
}
export function pushOut(p, r, h = 1.7) {
  for (const c of colliders) {
    if (c.off || p.y >= c.y1 - 0.36 && c.y1 <= 2.4 || p.y + h < c.y0) continue;
    const dx = p.x - c.x, dz = p.z - c.z;
    if (c.r) {
      const d = Math.hypot(dx, dz), m = c.r + r;
      if (d < m && d > 1e-5) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
      continue;
    }
    let lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
    const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz);
    let ex = lx - qx, ez = lz - qz; const d2 = ex * ex + ez * ez;
    if (d2 > r * r) continue;
    if (d2 > 1e-9) { const d = Math.sqrt(d2); lx = qx + ex / d * r; lz = qz + ez / d * r; }
    else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) lx = Math.sign(lx || 1) * (c.hx + r);
    else lz = Math.sign(lz || 1) * (c.hz + r);
    p.x = c.x + lx * c.c + lz * c.s; p.z = c.z - lx * c.s + lz * c.c;
  }
  if (map.clamp) map.clamp(p, r); else if (edge(p.x, p.z) > 0) { // back to the nearest of the three shapes
    const d = Math.hypot(p.x, p.z), e = Math.hypot(p.x, p.z - 76), a = d - ARENA, b = e - 26, k = Math.max(Math.abs(p.x) - 10, Math.abs(p.z - 48) - 8);
    if (k <= a && k <= b) { p.x = clamp(p.x, -10, 10); p.z = clamp(p.z, 40, 56); } else if (a < b) { p.x *= ARENA / d; p.z *= ARENA / d; } else { p.x *= 26 / e; p.z = 76 + (p.z - 76) * 26 / e; }
  }
}
// Ray against the map. Returns {t, n, c}; t is max when nothing was hit.
const hit = { t: 0, n: new THREE.Vector3(), c: null };
export function rayWorld(o, d, max) {
  hit.t = max; hit.c = null;
  if (d.y < -1e-4) { const t = -o.y / d.y; if (t < hit.t && t > 0) { hit.t = t; hit.n.set(0, 1, 0); hit.c = 'ground'; } }
  for (const c of colliders) {
    if (c.off) continue;
    const ox = o.x - c.x, oz = o.z - c.z;
    let lx, lz, dx, dz, hx, hz;
    if (c.r) { lx = ox; lz = oz; dx = d.x; dz = d.z; hx = hz = c.r * 0.9; }
    else { lx = ox * c.c - oz * c.s; lz = ox * c.s + oz * c.c; dx = d.x * c.c - d.z * c.s; dz = d.x * c.s + d.z * c.c; hx = c.hx; hz = c.hz; }
    let t0 = 0, t1 = hit.t, ax = -1, sg = 0, miss = false;
    const O = [lx, o.y - (c.y0 + c.y1) / 2, lz], D = [dx, d.y, dz], H = [hx, (c.y1 - c.y0) / 2, hz];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(D[i]) < 1e-7) { if (Math.abs(O[i]) > H[i]) { miss = true; break; } continue; }
      let a = (-H[i] - O[i]) / D[i], b = (H[i] - O[i]) / D[i], s = -1;
      if (a > b) { const q = a; a = b; b = q; s = 1; }
      if (a > t0) { t0 = a; ax = i; sg = s; }
      if (b < t1) t1 = b;
      if (t0 > t1) { miss = true; break; }
    }
    if (miss || ax < 0) continue;
    hit.t = t0; hit.c = c;
    if (ax === 1) hit.n.set(0, sg, 0);
    else if (c.r) hit.n.set(ax === 0 ? sg : 0, 0, ax === 2 ? sg : 0);
    else { const nx = ax === 0 ? sg : 0, nz = ax === 2 ? sg : 0; hit.n.set(nx * c.c + nz * c.s, 0, -nx * c.s + nz * c.c); }
  }
  return hit;
}

// Is there a clear line from someone standing at p to a body at x, z?
export function sees(p, x, z) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1; return rayWorld(_o.set(p.x, 1.6, p.z), _w.set(dx / d, 0, dz / d), d).t >= d - 0.2; }
// Can an arm reach from a to b at height y, or is there a wall in the way? tall: big furniture counts as well
export function open(ax, az, bx, bz, y, tall = false) {
  for (const c of colliders) {
    if (c.off || c.r || !c.wall && !(tall && c.y1 - c.y0 > 1.5) || y < c.y0 || y > c.y1) continue;
    const ox = ax - c.x, oz = az - c.z, ex = bx - ax, ez = bz - az, O = [ox * c.c - oz * c.s, ox * c.s + oz * c.c], D = [ex * c.c - ez * c.s, ex * c.s + ez * c.c], H = [c.hx, c.hz]; let t0 = 0, t1 = 1;
    for (let i = 0; i < 2 && t0 <= t1; i++) { if (Math.abs(D[i]) < 1e-7) { if (Math.abs(O[i]) > H[i]) t0 = 2; continue; } const p = (-H[i] - O[i]) / D[i], q = (H[i] - O[i]) / D[i]; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
    if (t0 <= t1) return false;
  } return true;
}
export let power = null; export const setPower = f => { power = f; }; // switches the lights on maps that have mains

/* ---------- pathfinding: distance-to-player field on a 1 m grid ---------- */
const N = 96, NZ = 152, HALF = N / 2, dist = new Int16Array(N * NZ), distBig = new Int16Array(N * NZ), queue = new Int32Array(N * NZ * 4); // dist: counts climbing through windows; distBig: only ways a brute fits
export function buildGrid() {
  const blocked = map.blocked;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < N; i++) {
    const x = i - HALF + 0.5, z = j - HALF + 0.5; let b = edge(x, z) > -0.3 ? 1 : 0;
    for (const c of colliders) {
      if (b) break;
      if (c.off || c.y0 > 1.6 || c.y1 < 0.4) continue;
      if (c.r ? Math.hypot(x - c.x, z - c.z) < c.r + 0.42 : inBox(c, x, z, 0.42)) b = 1;
    }
    blocked[j * N + i] = b;
  }
}
const distSmall = dist, cell = (x, z) => clamp(Math.floor(z + HALF), 0, NZ - 1) * N + clamp(Math.floor(x + HALF), 0, N - 1);
export const isBlocked = (x, z) => map.blocked[cell(x, z)] === 1;
// A window something can climb through, from a to b and back
export function link(ax, az, bx, bz, h = 1) { map.links.push({ ax, az, bx, bz, h }, { ax: bx, az: bz, bx: ax, bz: az, h }); }
export function flood(x, z) { spread(x, z, distBig, false); if (map.links.length) spread(x, z, dist, true); else dist.set(distBig); }
function spread(x, z, dist, climb) {
  const blocked = map.blocked, hop = climb ? map.hop ||= new Map(map.links.map(l => [cell(l.bx, l.bz) * 1, l])) : null; dist.fill(9999);
  const s = cell(x, z); let a = 0, b = 0, leak = false; dist[s] = 0; if (!blocked[s]) queue[b++] = s;
  else { // hugging a wall: start from the open squares on this side of it, never the ones behind it
    const L = [], ci = s % N, cj = (s / N) | 0; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) { const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= NZ || blocked[j * N + i]) continue; const X = i + 0.5 - HALF, Z = j + 0.5 - HALF; const l = Math.hypot(X - x, Z - z) || 1; if (!rayWorld(_o.set(x, 0.65, z), _w.set((X - x) / l, 0, (Z - z) / l), l).c) L.push([Math.max(1, Math.round(l)), j * N + i]); }
    L.sort((p, q) => p[0] - q[0]); for (const [d, m] of L) { dist[m] = d; queue[b++] = m; } if (!b) { leak = true; queue[b++] = s; }
  }
  while (a < b) {
    const q = queue[a++], i = q % N, j = (q / N) | 0, d = dist[q] + 1;
    if (climb) { const l = hop.get(q); if (l) { const m = cell(l.ax, l.az); if (dist[m] > d + 4 && b < queue.length) { dist[m] = d + 4; queue[b++] = m; } } }
    for (let k = 0; k < 4; k++) {
      const ni = i + (k === 0) - (k === 1), nj = j + (k === 2) - (k === 3);
      if (ni < 0 || nj < 0 || ni >= N || nj >= NZ) continue;
      const m = nj * N + ni;
      if (dist[m] <= d || blocked[m] && !(leak && blocked[q] && d < 5)) continue;
      if (b >= queue.length) return; dist[m] = d; queue[b++] = m;
    }
  }
}
const _o = new THREE.Vector3(), _w = new THREE.Vector3();
export const reach = (x, z) => distBig[cell(x, z)] < 9000, pathLen = (x, z) => distBig[cell(x, z)];
// Which way to walk. Returns the window to climb through when that is the way on from here.
export function flowDir(x, z, out, big = true) {
  const blocked = map.blocked, dist = big ? distBig : distSmall; if (!big) { const c = cell(x, z); for (const l of map.links) if (cell(l.ax, l.az) === c && dist[cell(l.bx, l.bz)] + 4 < dist[c]) { const far = Math.hypot(l.ax - x, l.az - z) > 0.6; out.set((far ? l.ax : l.bx) - x, 0, (far ? l.az : l.bz) - z).normalize(); return l; } }
  const q = cell(x, z), i = q % N, j = (q / N) | 0; let best = dist[q] >= 9000 || blocked[q] && dist[q] > 1 ? 9999 : dist[q] + 0.01, bi = 0, bj = 0; // a wall square's own distance may have come from the far side
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!di && !dj) continue;
    const ni = i + di, nj = j + dj;
    if (ni < 0 || nj < 0 || ni >= N || nj >= NZ) continue;
    const m = nj * N + ni;
    if (di && dj && (blocked[j * N + ni] || blocked[nj * N + i])) continue;
    const d = dist[m] + (di && dj ? -0.4 : 0);
    if (d >= best || dist[m] >= 9000 || blocked[m] && dist[m] > 1) continue;
    if (blocked[q] || blocked[m]) { const tx = ni + 0.5 - HALF - x, tz = nj + 0.5 - HALF - z, L = Math.hypot(tx, tz) || 1; if (rayWorld(_o.set(x, 0.5, z), _w.set(tx / L, 0, tz / L), L).c) continue; } // pressed against a wall: not through it
    best = d; bi = di; bj = dj;
  }
  if (!bi && !bj && (blocked[q] || dist[q] >= 9000)) { // wedged in a corner: make for the nearest open square in plain view
    let near = 5; for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= N || nj >= NZ || blocked[nj * N + ni] || dist[nj * N + ni] >= 9000) continue; const tx = ni + 0.5 - HALF - x, tz = nj + 0.5 - HALF - z, L = Math.hypot(tx, tz); if (L < 0.3 || L >= near || rayWorld(_o.set(x, 0.5, z), _w.set(tx / L, 0, tz / L), L).c) continue; near = L; bi = di; bj = dj; }
  }
  if (!bi && !bj) return false;
  out.set(i + bi + 0.5 - HALF - x, 0, j + bj + 0.5 - HALF - z).normalize();
  return true;
}

/* ---------- builder ---------- */
const parts = []; let M = new THREE.Matrix4();
const _v = new THREE.Vector3();
function at(x, y, z, ry, fn) {
  const old = M; M = old.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)); fn(); M = old;
}
let TX = -1; // photo texture for whatever is being built now
const add = (g, c, o = {}) => {
  let tex = o.tex ?? (o.glow > 0 || (o.rough ?? 1) < 0.15 ? -1 : TX); const q = part(g, c, { ...o, mat: M });
  if (tex === 3) { q.computeBoundingBox(); const b = q.boundingBox, x = b.max.x - b.min.x, y = b.max.y - b.min.y, z = b.max.z - b.min.z; tex = y >= x && y >= z ? 3 : x >= z ? 5 : 6; }
  q.attributes.tex.array.fill(tex); parts.push(q);
};
const made = (t, fn) => (...a) => { const old = TX; TX = t; fn(...a); TX = old; };
const yaw = () => Math.atan2(M.elements[8], M.elements[10]);
function solid(x, z, hx, hz, y1, y0 = 0) {
  _v.set(x, 0, z).applyMatrix4(M); const a = yaw();
  const c = { x: _v.x, z: _v.z, hx, hz, c: Math.cos(a), s: Math.sin(a), y0: y0 + _v.y, y1: y1 + _v.y };
  colliders.push(c); return c;
}
function post(x, z, r, y1, y0 = 0) { _v.set(x, 0, z).applyMatrix4(M); const c = { x: _v.x, z: _v.z, r, y0: y0 + _v.y, y1: y1 + _v.y }; colliders.push(c); return c; }
function lampAt(x, y, z, c, i, k = '', cone = false) { lamps.push({ p: new THREE.Vector3(x, y, z).applyMatrix4(M), c: new THREE.Color(c), i, k, cone }); }
const tint = (hex, a = 0.1) => new THREE.Color(hex).offsetHSL(sr(-0.012, 0.012), sr(-a, a) * 0.6, sr(-a, a) * 0.5);

const signs = [];
function sign(text, w, h, bg, fg, x, y, z, ry = 0, glow = 1.4) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = fg; g.lineWidth = 14; g.strokeRect(24, 24, c.width - 48, c.height - 48);
  let px = c.height * 0.66; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg;
  do { g.font = `900 ${px}px "Sofia Sans Extra Condensed", "Arial Narrow", Impact, sans-serif`; px *= 0.95; } while (g.measureText(text).width > c.width - 130);
  g.fillText(text, c.width / 2, c.height / 2 + px * 0.04);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: glow * 0.45, roughness: 0.5 }));
  m.applyMatrix4(M.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)));
  signs.push(m);
}

// A wall along local x with holes in it. ops: {a centre, w width, y0, y1}; +z is the outside.
function wallRun(L, h, t, col, ops = [], o = {}) {
  const piece = (x0, x1, y0, y1) => {
    const lw = x1 - x0, hh = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (lw < 0.02 || hh < 0.02) return;
    if (!o.bare) add(box(lw, hh, t), col, { p: [cx, cy, 0], shade: 0.08 }); if (o.inner !== undefined) add(box(lw, hh, 0.03), o.inner, { p: [cx, cy, -t / 2 - 0.015], shade: 0.08, tex: o.itex ?? 1 });
    if (o.band && y0 === 0) { const b = Math.min(o.band[0], hh); add(box(lw, b, 0.05), o.band[1], { p: [cx, b / 2, t / 2 + 0.02] }); } solid(cx, 0, lw / 2, t / 2, y1, y0).wall = true;
  };
  let x = -L / 2; for (const q of [...ops].sort((a, b) => a.a - b.a)) {
    const l = q.a - q.w / 2, r = q.a + q.w / 2, y0 = q.y0 || 0; piece(x, l, 0, h); piece(l, r, 0, y0); piece(l, r, q.y1, h); x = r;
    if (o.frame !== undefined) { for (const s of [l + 0.05, r - 0.05]) add(rbox(0.12, q.y1 - y0, t + 0.12, 0.02), o.frame, { p: [s, (q.y1 + y0) / 2, 0] }); add(rbox(q.w + 0.1, 0.12, t + 0.12, 0.02), o.frame, { p: [q.a, q.y1 - 0.04, 0] }); if (y0) add(rbox(q.w + 0.16, 0.08, t + 0.2, 0.02), o.frame, { p: [q.a, y0 - 0.02, 0] }); }
    if (q.glass) for (let i = 0; i < 9; i++) { const up = i % 2, k = sr(0.15, 0.5), gx = l + 0.12 + (i + 0.5) / 9 * (q.w - 0.24); add(extrude([[-sr(0.08, 0.16), 0], [sr(0.08, 0.16), 0], [sr(-0.1, 0.1), k]], 0.012, 0), 0x6f97a3, { p: [gx, up ? q.y1 - 0.08 : y0, 0], r: [up ? Math.PI : 0, 0, 0], rough: 0.06, metal: 0.3, shade: 0 }); }
  }
  piece(x, L / 2, 0, h);
}
// Four walls round the origin: ops per side in the order front (+z), back, right (+x), left.
function shell(w, d, h, t, col, ops, o) { [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]].forEach(([L, off, rot], i) => at(0, 0, 0, rot, () => at(0, 0, off / 2 - t / 2, 0, () => wallRun(L, h, t, col, ops[i], o)))); }

function windowAt(x, y, z, w, h, ry, lit, boarded) {
  at(x, y, z, ry, () => {
    add(rbox(w + 0.24, h + 0.24, 0.12, 0.03), 0xf4ead8, { p: [0, 0, 0.02] });
    add(box(w, h, 0.06), lit ? 0xffb95a : 0x35566b, { p: [0, 0, 0.07], rough: 0.12, metal: 0.2, glow: lit ? 1.1 : 0, shade: 0.1, top: lit ? 0xffd890 : 0x7fb0c8 });
    add(box(0.06, h, 0.05), 0xf4ead8, { p: [0, 0, 0.1] }); add(box(w, 0.06, 0.05), 0xf4ead8, { p: [0, 0, 0.1] });
    add(rbox(w + 0.4, 0.1, 0.24, 0.03), 0xe5d8c0, { p: [0, -h / 2 - 0.14, 0.08] });
    if (boarded) for (let i = 0; i < 3; i++) {
      const by = (i - 1) * h * 0.32, a = sr(-0.2, 0.2);
      add(rbox(w + 0.4, 0.2, 0.05, 0.02), tint(0x9a6b3f, 0.2), { p: [0, by, 0.15], r: [0, 0, a] });
      for (const s of [-1, 1]) add(cyl(0.02, 0.02, 0.03, 6), 0x3a3a3a, { p: [s * (w / 2 + 0.1), by + s * a * w / 2, 0.18], r: [1.57, 0, 0], metal: 0.8, rough: 0.4 });
    }
  });
}
function roof(w, d, y, rise, over, color) {
  const run = d / 2 + over, ang = Math.atan2(rise, d / 2), len = run / Math.cos(ang), rows = Math.round(len / 0.46), segs = Math.round((w + over * 2) / 0.62), sw = (w + over * 2) / segs;
  for (const s of [-1, 1]) for (let i = 0; i < rows; i++) {
    const f = (i + 0.5) / rows, z = s * run * (1 - f), yy = y - over * Math.tan(ang) + (run * f) * Math.tan(ang) + 0.1;
    for (let k = 0; k < segs; k++) add(box(sw * 0.96, 0.08, len / rows * 1.35), tint(color, 0.16),
      { p: [-w / 2 - over + (k + 0.5) * sw + (i % 2 ? sw * 0.2 : -sw * 0.2), yy + sr(-0.015, 0.02), z], r: [s * (ang - 0.1), sr(-0.03, 0.03), 0], shade: 0.12 });
  }
  add(rbox(w + over * 2 + 0.2, 0.2, 0.34, 0.06), tint(color), { p: [0, y + rise + 0.16, 0], shade: 0.1 });
}
function house(o) {
  const { w, d, h, wall, trim, roofC, rise = 2.4, vertical } = o;
  const top = h + 0.3, open = o.open;
  if (open) { shell(w, d, top, 0.16, wall, open, { inner: 0x8a6a48, itex: 3 }); for (let i = 0; i < 10; i++) add(box(w / 10 - 0.02, 0.1, d - 0.2), tint(0x7d6040, 0.15), { p: [-w / 2 + (i + 0.5) * w / 10, 0.03, 0], shade: 0 }); for (let i = 0; i < 5; i++) add(rbox(0.2, 0.24, d, 0.03), 0x6b4a2e, { p: [-w / 2 + (i + 0.5) * w / 5, top + 0.05, 0] }); }
  else { add(box(w + 0.3, 0.5, d + 0.3), 0x8d8478, { p: [0, 0.2, 0] }); add(box(w - 0.04, h, d - 0.04), wall, { p: [0, h / 2 + 0.3, 0], shade: 0.35 }); }
  if (vertical) for (const [side, [L, rot, off]] of [[w, 0, d / 2], [w, Math.PI, d / 2], [d, Math.PI / 2, w / 2], [d, -Math.PI / 2, w / 2]].entries()) at(0, 0, 0, rot, () => {
    const n = Math.round(L / 0.42); for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * L - L / 2, q = open?.[side].find(q => Math.abs(q.a - x) < q.w / 2 + 0.1), y0 = q ? q.y1 : open ? 0 : 0.3; add(box(L / n * 0.93, top - y0, 0.09), tint(wall, 0.14), { p: [x, (top + y0) / 2, off], shade: q ? 0.1 : 0.4 }); }
  });
  else for (let y = 0.42; y < top; y += 0.27) {
    const c = tint(wall, 0.07);
    for (const s of [-1, 1]) { add(box(w + 0.02, 0.25, 0.07), c, { p: [0, y, s * d / 2], r: [s * 0.12, 0, 0], shade: 0.3 }); add(box(0.07, 0.25, d + 0.02), c, { p: [s * w / 2, y, 0], r: [0, 0, -s * 0.12], shade: 0.3 }); }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(rbox(0.28, h, 0.28, 0.04), trim, { p: [sx * w / 2, h / 2 + 0.3, sz * d / 2] });
  for (const s of [-1, 1]) {
    add(extrude([[-d / 2, 0], [d / 2, 0], [0, rise]], 0.12, 0), wall, { p: [s * (w / 2 - 0.04), top, 0], r: [0, Math.PI / 2, 0], shade: 0.1 });
    const a = Math.atan2(rise, d / 2), l = Math.hypot(rise, d / 2) + 0.5;
    for (const q of [-1, 1]) add(rbox(0.14, 0.28, l, 0.03), trim, { p: [s * (w / 2 + 0.42), top + rise / 2 - 0.1, q * (d / 4 + 0.1)], r: [q * a, 0, 0] });
  }
  roof(w, d, top, rise, 0.45, roofC);
  if (open) solid(0, 0, w / 2 + 0.12, d / 2 + 0.12, top + rise, top); else solid(0, 0, w / 2 + 0.12, d / 2 + 0.12, top + rise);
}
function door(x, z, ry, c) {
  at(x, 0.35, z, ry, () => {
    add(rbox(1.5, 2.45, 0.14, 0.03), 0xf4ead8, { p: [0, 1.2, 0.02] }); add(rbox(1.15, 2.2, 0.12, 0.03), c, { p: [0, 1.1, 0.09] });
    for (const y of [0.6, 1.55]) add(rbox(0.8, 0.7, 0.05, 0.03), tint(c, 0.2), { p: [0, y, 0.15] });
    add(ball(0.06, 10), 0xe3b34a, { p: [0.43, 1.05, 0.2], metal: 0.9, rough: 0.25 });
  });
}
function crate(x, z, s = 1.1, ry = 0, y = 0) {
  at(x, y, z, ry, () => {
    add(box(s * 0.94, s * 0.94, s * 0.94), 0x9c6a38, { p: [0, s / 2, 0] });
    for (let i = 0; i < 4; i++) for (const q of [-1, 1]) {
      add(box(s * 0.92, s * 0.21, 0.04), tint(0xb98246, 0.18), { p: [0, s * (0.14 + i * 0.24), q * s * 0.475] });
      add(box(0.04, s * 0.21, s * 0.92), tint(0xb98246, 0.18), { p: [q * s * 0.475, s * (0.14 + i * 0.24), 0] });
      add(box(s * 0.94, 0.04, s * 0.2), tint(0xc08d50, 0.15), { p: [0, s * 0.98, s * (-0.36 + i * 0.24)], shade: 0 });
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) add(rbox(0.13, s, 0.13, 0.03), 0x7c5128, { p: [a * s * 0.46, s / 2, b * s * 0.46] });
    for (const a of [-1, 1]) for (const yy of [0.06, s - 0.06]) { add(rbox(s, 0.13, 0.1, 0.03), 0x7c5128, { p: [0, yy, a * s * 0.48] }); add(rbox(0.1, 0.13, s, 0.03), 0x7c5128, { p: [a * s * 0.48, yy, 0] }); }
    solid(0, 0, s / 2, s / 2, s);
  });
}
function wheel(x, y, z, r = 0.36) {
  add(torus(r - 0.1, 0.12, 18), 0x1d1d20, { p: [x, y, z], rough: 0.95 });
  add(cyl(r - 0.1, r - 0.1, 0.16, 16), 0xb9bcc2, { p: [x, y, z], r: [1.57, 0, 0], metal: 0.8, rough: 0.35 });
  for (let i = 0; i < 5; i++) add(box(0.05, r * 1.2, 0.18), 0x55585f, { p: [x, y, z], r: [0, 0, i * Math.PI / 5], metal: 0.6, rough: 0.4 });
}
// A smooth skin over cross-sections. rows: arrays of [x, y, z] of equal length. keep(i, j) picks which patches to make
function skin(rows, keep = () => true) {
  const n = rows[0].length, p = rows.flat(2), ix = []; for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) if (keep(i, j)) { const a = i * n + j, b = a + n; ix.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); return g;
}
const along = (L, x) => { let i = 1; while (i < L.length - 1 && L[i][0] < x) i++; const [a, b] = [L[i - 1], L[i]], k = clamp((x - a[0]) / (b[0] - a[0]), 0, 1); return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k); };
function car(x, z, ry, c, o = {}) {
  at(x, 0, z, ry, () => {
    const van = o.van, W = 1.55, paint = { rough: 0.26, metal: 0.3, shade: 0.12 }, ax = [-1.4, 1.42], hw = 0.9;
    const topL = van ? [[-2.3, 1.02], [-2.2, 1.2], [1.2, 1.2], [1.75, 1.12], [2.2, 1.0], [2.34, 0.82]] : [[-2.34, 0.8], [-2.2, 0.95], [-1.5, 1.0], [1.05, 1.0], [2.0, 0.9], [2.34, 0.74]], wide = [[-2.34, 0.78], [-1.95, 0.88], [0, hw], [1.9, 0.87], [2.34, 0.76]];
    const low = q => { let y = Math.abs(q) > 2.1 ? 0.42 : 0.3; for (const a of ax) { const d = 0.47 * 0.47 - (q - a) ** 2; if (d > 0) y = Math.max(y, 0.35 + Math.sqrt(d)); } return y; }, rows = [];
    for (let i = 0; i <= 64; i++) { const q = -2.34 + i * 4.68 / 64, t = along(topL, q), w = along(wide, q), b = low(q), mid = Math.max(b + 0.02, 0.66), sh = Math.max(mid + 0.03, t - 0.13), half = [[w * 0.95, b], [w * 0.99, (b + mid) / 2], [w, mid], [w * 0.985, sh], [w * 0.95, t - 0.055], [w * 0.89, t - 0.015], [w * 0.6, t + 0.012], [0, t + 0.028]]; rows.push([...half.map(([a, y]) => [q, y, a]), ...half.slice(0, -1).reverse().map(([a, y]) => [q, y, -a])]); }
    add(skin(rows), c, paint); for (const s of [0, 64]) { const r = rows[s], g = new THREE.BufferGeometry(), v = [], m = [r[0][0] + (s ? 0.05 : -0.05), 0.62, 0]; for (let j = 0; j < r.length; j++) { const a = r[j], b = r[(j + 1) % r.length]; v.push(...m, ...(s ? [...b, ...a] : [...a, ...b])); } g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2)); add(g, c, paint); }
    add(box(4.2, 0.3, 1.2), 0x141517, { p: [0, 0.42, 0], shade: 0, tex: -1 }); for (const a of ax) add(cyl(0.45, 0.45, 1.62, 18), 0x101113, { p: [a, 0.4, 0], r: [1.57, 0, 0], shade: 0, tex: -1 });
    // cabin: one dark glass skin, with the roof and pillars laid just over it
    const B = van ? 1.16 : 0.97, x0 = van ? -2.2 : -1.72, x1 = van ? 1.62 : 1.2, roof = van ? [[x0, B], [x0 + 0.16, 2.02], [-1.2, 2.1], [0.4, 2.1], [0.85, 2.02], [x1, B]] : [[x0, B], [-0.98, 1.46], [-0.45, 1.53], [0.1, 1.52], [0.42, 1.45], [x1, B]];
    const cab = e => { const R = []; for (let i = 0; i <= 40; i++) { const k = i / 40, q = x0 + (x1 - x0) * k, t = Math.max(B, van || true ? lin(roof, q) : 0) + e, u = clamp((t - B) / 0.55, 0, 1), wb = 0.79 + e, wt = lerpN(wb, van ? 0.72 : 0.63, clamp((t - B) / (van ? 0.95 : 0.56), 0, 1)) + e, half = [[wb, B - 0.03], [lerpN(wb, wt, 0.35), lerpN(B, t, 0.33)], [lerpN(wb, wt, 0.7), lerpN(B, t, 0.68)], [wt, lerpN(B, t, 0.9)], [wt - 0.035 * u, t - 0.012 * u], [wt - 0.12 * u, t + 0.012 * u], [wt * 0.45, t + 0.03 * u], [0, t + 0.036 * u]]; R.push([...half.map(([a, y]) => [q, y, a]), ...half.slice(0, -1).reverse().map(([a, y]) => [q, y, -a])]); } return R; };
    const xs = i => x0 + (x1 - x0) * (i + 0.5) / 40, flat = van ? [x0 + 0.1, 0.82] : [-0.98, 0.4], posts = van ? [[-2.2, -0.62], [0.42, 0.52]] : [[-0.42, -0.32]]; add(skin(cab(0)), 0x1b2a32, { rough: 0.06, metal: 0.55, shade: 0, tex: -1 });
    add(skin(cab(0.014), (i, j) => { const q = xs(i), k = Math.min(j, 13 - j); if (k === 3 || k === 4) return true; if (k > 4) return q > flat[0] && q < flat[1]; return posts.some(([a, b]) => q > a && q < b) || !van && q < -1.42; }), c, paint);
    for (const s of [-1, 1]) {
      const zz = s * (W / 2 + 0.02); for (const wx of ax) if (!(o.flat && wx > 0 && s > 0)) wheel(wx, 0.36, zz + s * 0.05);
      for (const [dx, h] of van ? [[-0.55, 0.8], [0.5, 0.8], [1.35, 0.5]] : [[-0.98, 0.42], [-0.36, 0.58], [0.72, 0.58]]) add(box(0.012, h, 0.012), 0x0d0e10, { p: [dx, (van ? 1.15 : 0.95) - h / 2, s * 0.893], tex: -1, shade: 0 });
      for (const dx of van ? [0.35] : [-0.5, 0.5]) add(rbox(0.17, 0.035, 0.035, 0.012), 0xb9bec4, { p: [dx, 0.8, s * 0.905], metal: 0.9, rough: 0.25 }); add(rbox(3.5, 0.05, 0.03, 0.012), 0x2a2b2e, { p: [0, 0.6, s * 0.905], s: [0.52, 1, 1], tex: -1 });
      add(rbox(0.12, 0.13, 0.19, 0.04, 2), c, { p: [van ? 1.2 : 0.82, van ? 1.32 : 1.07, s * 0.94], ...paint }); add(box(0.01, 0.1, 0.15), 0x8fa6b2, { p: [(van ? 1.2 : 0.82) - 0.064, van ? 1.32 : 1.07, s * 0.94], metal: 0.9, rough: 0.08, tex: -1 });
      add(rbox(0.1, 0.16, 0.36, 0.04, 2), 0xfff0c0, { p: [2.34, 0.66, s * 0.55], glow: o.lights ? 5 : 0.3, rough: 0.15, tex: -1 }); add(rbox(0.09, 0.14, 0.38, 0.04, 2), 0xc9281f, { p: [-2.35, 0.72, s * 0.54], glow: o.lights ? 2.5 : 0.2, rough: 0.15, tex: -1 });
    }
    for (const s of [-1, 1]) { add(rbox(0.15, 0.17, W + 0.2, 0.06, 3), 0xb4b8be, { p: [s * 2.4, 0.45, 0], metal: 0.85, rough: 0.28 }); add(box(0.012, 0.11, 0.42), 0xe6e3d2, { p: [s * 2.482, 0.45, 0], tex: -1 }); }
    for (let i = 0; i < 4; i++) add(rbox(0.05, 0.022, 0.66, 0.008), 0x17181a, { p: [2.375, 0.58 + i * 0.045, 0], metal: 0.6, rough: 0.35, tex: -1 }); const ry1 = van ? 2.16 : 1.58;
    if (o.police) { add(rbox(0.3, 0.14, 0.5, 0.05, 2), 0xff3b30, { p: [-0.3, 1.66, -0.32], glow: 3 }); add(rbox(0.3, 0.14, 0.5, 0.05, 2), 0x2f7bff, { p: [-0.3, 1.66, 0.32], glow: 3 }); for (const s of [-1, 1]) add(rbox(1.75, 0.3, 0.02, 0.006), 0x23272b, { p: [0, 0.74, s * 0.9] }); }
    if (o.rack) { for (const q of [-0.8, 0.15]) add(rbox(0.05, 0.07, 1.3, 0.02), 0x333338, { p: [q, ry1 + 0.02, 0] }); add(rbox(1, 0.32, 0.72, 0.1, 2), 0xb5532d, { p: [-0.35, ry1 + 0.22, 0.12] }); add(cap(0.15, 0.85), 0x4f7a4b, { p: [-0.35, ry1 + 0.19, -0.4], r: [0, 0, 1.57] }); }
    solid(0, 0, 2.35, 0.95, van ? 1.2 : 1.0); solid(van ? -0.4 : -0.3, 0, van ? 1.75 : 1.2, 0.8, van ? 2.14 : 1.56);
  });
}
const lerpN = (a, b, k) => a + (b - a) * k, lin = (L, x) => { let i = 1; while (i < L.length - 1 && L[i][0] < x) i++; const [a, b] = [L[i - 1], L[i]]; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };
function lamp(x, z, ry) {
  at(x, 0, z, ry, () => {
    add(lathe([[0.24, 0], [0.24, 0.12], [0.13, 0.3], [0.09, 0.6], [0.075, 5], [0.05, 5.1], [0, 5.12]], 10), 0x3c4a50, { metal: 0.5, rough: 0.45 });
    add(cap(0.05, 1.5, 8), 0x3c4a50, { p: [0.7, 5.1, 0], r: [0, 0, 1.4], metal: 0.5, rough: 0.45 });
    add(rbox(0.75, 0.16, 0.34, 0.06, 2), 0x3c4a50, { p: [1.5, 5.22, 0], metal: 0.5, rough: 0.45 }); add(rbox(0.6, 0.06, 0.26, 0.02), 0xffe2a0, { p: [1.5, 5.12, 0], glow: 5 });
    post(0, 0, 0.18, 5); lampAt(1.5, 4.9, 0, 0xffb066, 75, lamps.length === 10 ? 'bad' : '', true);
  });
}
function fence(x0, z0, x1, z1, style = 'picket') {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / (style === 'picket' ? 0.3 : 2.1)));
  at((x0 + x1) / 2, 0, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0), () => {
    if (style === 'picket') {
      for (let i = 0; i <= n; i++) { const h = 0.95 + sr(-0.05, 0.05); add(extrude([[-0.075, 0], [0.075, 0], [0.075, h], [0, h + 0.1], [-0.075, h]], 0.04, 0), 0xf3ede0, { p: [-L / 2 + i * L / n, 0.05, 0.05], r: [0, 0, sr(-0.05, 0.05)], shade: 0.4 }); }
      for (const y of [0.35, 0.8]) add(rbox(L, 0.09, 0.05, 0.01), 0xe2dac8, { p: [0, y, 0] });
      solid(0, 0, L / 2, 0.1, 1.05);
    } else {
      for (let i = 0; i <= n; i++) add(cyl(0.09, 0.12, 1.4, 8), tint(0x85603a, 0.15), { p: [-L / 2 + i * L / n, 0.65, 0], r: [sr(-0.06, 0.06), 0, sr(-0.06, 0.06)] });
      for (const y of [0.5, 1.05]) for (let i = 0; i < n; i++) add(rbox(L / n + 0.15, 0.15, 0.07, 0.03), tint(0xa07a4d, 0.18), { p: [-L / 2 + (i + 0.5) * L / n, y, 0.1], r: [0, 0, sr(-0.05, 0.05)] });
      solid(0, 0, L / 2, 0.14, 1.2);
    }
  });
}
function barrier(x, z, ry) {
  at(x, 0, z, ry, () => {
    add(extrude([[-0.4, 0], [0.4, 0], [0.38, 0.16], [0.17, 0.42], [0.12, 0.95], [-0.12, 0.95], [-0.17, 0.42], [-0.38, 0.16]], 2.2, 0.03), 0xc3bbae, { r: [0, 1.57, 0], rough: 0.95 });
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) add(box(0.26, 0.2, 0.02), i % 2 ? 0xf3efe6 : 0xef6a26, { p: [-0.8 + i * 0.53, 0.72, s * 0.175], r: [s * -0.08, 0, 0.0] });
    solid(0, 0, 1.12, 0.35, 0.97);
  });
}
function sandbags(x, z, ry, n = 5) {
  at(x, 0, z, ry, () => {
    for (let r = 0; r < 3; r++) for (let i = 0; i < n - (r % 2); i++) add(cap(0.17, 0.42, 10), tint(0xb8a06c, 0.16), { p: [(i - (n - 1) / 2 + (r % 2) * 0.5) * 0.66, 0.16 + r * 0.27, sr(-0.04, 0.04)], r: [0, sr(-0.1, 0.1), 1.57], s: [0.85, 1, 1.35], shade: 0.35 });
    solid(0, 0, n * 0.33, 0.3, 0.85);
  });
}
function rock(x, z, s, c = 0x8f8a86) {
  const g = sculpt(new THREE.IcosahedronGeometry(1, 2), v => { const k = 0.72 + 0.5 * noise2(v.x * 1.7 + x * 3.1 + 9, v.y * 1.7 + v.z * 2.3 + z); v.multiplyScalar(k); v.y = v.y * 0.85; });
  add(g, tint(c, 0.12), { p: [x, s * 0.32, z], s: [s, s * sr(0.8, 1.3), s], r: [0, sr(0, 6), 0], rough: 0.95, shade: 0.4, top: 0xb9b08f });
  if (s > 0.6) post(x, z, s * 0.82, s * 1.1);
}
function pumpkin(x, z, s, y = 0) {
  const g = sculpt(ball(0.4, 26), v => { const a = Math.atan2(v.x, v.z), k = 0.88 + 0.13 * Math.abs(Math.cos(a * 4)); v.x *= k; v.z *= k; v.y *= 0.78; });
  at(x, y, z, sr(0, 6), () => {
    add(g, 0xf07a1c, { p: [0, 0.29 * s, 0], s, shade: 0.4, rough: 0.5 }); add(cyl(0.03, 0.06, 0.2, 7), 0x4f7a2f, { p: [0, 0.65 * s, 0], s, r: [0.2, 0, 0.2] });
    for (const q of [-1, 1]) add(cone(0.09, 0.05, 3), 0xffd34a, { p: [q * 0.14 * s, 0.37 * s, 0.355 * s], r: [1.45, 0, 0], s, glow: 4 });
    add(rbox(0.3, 0.07, 0.05, 0.02), 0xffd34a, { p: [0, 0.2 * s, 0.355 * s], s, glow: 4 });
  });
}
function grave(x, z, k) {
  at(x, 0, z, sr(-0.15, 0.15), () => {
    if (k % 3) add(extrude([[-0.38, 0], [0.38, 0], [0.38, 0.75], [0.27, 0.98], [0, 1.08], [-0.27, 0.98], [-0.38, 0.75]], 0.16, 0.03), tint(0x9aa0a3, 0.12), { r: [sr(-0.12, 0.12), 0, sr(-0.08, 0.08)], shade: 0.45, rough: 0.95 });
    else { add(rbox(0.2, 1.4, 0.2, 0.03), 0xa7abad, { p: [0, 0.7, 0] }); add(rbox(0.8, 0.2, 0.2, 0.03), 0xa7abad, { p: [0, 1.02, 0] }); }
    add(sculpt(ball(0.6, 14), v => { v.y *= 0.3; v.z *= 1.6; }), 0x6b4a2f, { p: [0, 0, 1.05], rough: 1 });
    solid(0, 0, 0.45, 0.15, 1.1);
  });
}

/* ---------- layout ---------- */
const onRoad = (x, z, m = 0) => Math.abs(z) < 5.4 + m && Math.abs(x) < 200 || Math.abs(x) < 4.6 + m && z > 0 && z < 200;
const pads = [[19, -19, 13.5, 12], [-9, 76, 4.6, 13.5], [13, 76, 5.6, 8.6]]; // concrete forecourt: x, z, half sizes
const onPad = (x, z, m = 0) => pads.some(p => Math.abs(x - p[0]) < p[2] + m && Math.abs(z - p[1]) < p[3] + m);
const height = (x, z) => { const r = ARENA + edge(x, z); return smooth(49, 80, r) * (7 + 8 * noise2(x * 0.045 + 3, z * 0.045)) + (r < 49 ? 0 : noise2(x * 0.2, z * 0.2) * 0.8 * smooth(49, 54, r)); };
function groundCol(x, z, c) {
  const a = noise2(x * 0.09 + 5, z * 0.09), b = noise2(x * 0.45, z * 0.45 + 9);
  c.setHex(0x4f8f32).lerp(new THREE.Color(0x97b13f), a * 0.8).lerp(new THREE.Color(0x3a7a35), b * 0.45);
  const path = Math.max(smooth(1.7, 0.6, Math.abs(x + 20 + noise2(z, 1) * 0.8)) * (z < -4 && z > -13 ? 1 : 0), smooth(2, 0.8, Math.abs(x + 21 + noise2(z, 3) * 0.8)) * (z > 4 && z < 17 ? 1 : 0));
  const edge = onRoad(x, z, 1.6) || onPad(x, z, 1.2) ? 0.75 : onRoad(x, z, 2.8) ? 0.3 : 0;
  c.lerp(new THREE.Color(0xa8824f), Math.max(edge, path, smooth(0.72, 0.86, noise2(x * 0.16 + 40, z * 0.16)) * 0.8));
}

export const barrels = [];
// what each prop is made of
house = made(3, house); door = made(3, door); crate = made(3, crate); fence = made(3, fence); windowAt = made(3, windowAt); lamp = made(2, lamp); car = made(2, car); wheel = made(-1, wheel); barrier = made(1, barrier); rock = made(1, rock); grave = made(1, grave); sandbags = made(-1, sandbags); pumpkin = made(-1, pumpkin);
function layout() {
  lampAt(13.5, 3.3, -14.6, 0xe8f4ff, 24); lampAt(20.5, 3.3, -14.6, 0xe8f4ff, 24, 'bad'); lampAt(17, 2.3, -21.4, 0xffc37a, 24); lampAt(-20, 2.7, -14.2, 0xffa050, 26); lampAt(-26.3, 2.6, 2, 0xff2a20, 40, 'police'); lampAt(-22, 4.2, 17, 0xffa050, 26); lampAt(6.6, 5.4, -7.6, 0xff7050, 18); lampAt(14.6, 3.1, -26.4, 0xeaf4ff, 11); lampAt(20.5, 3.1, -26.4, 0xeaf4ff, 9, 'bad');
  // roads
  TX = 0;
  const asphalt = 0x55565f, line = 0xf4d469;
  add(box(190, 0.12, 9), asphalt, { p: [0, -0.02, 0], shade: 0, rough: 0.92 }); add(box(8, 0.12, 95), asphalt, { p: [0, -0.024, 51], shade: 0, rough: 0.92 });
  for (let x = -92; x < 92; x += 4) if (Math.abs(x) > 4) add(box(2.1, 0.02, 0.18), line, { p: [x, 0.045, 0], shade: 0, rough: 0.8 });
  for (let z = 8; z < 95; z += 4) add(box(0.18, 0.02, 2.1), line, { p: [0, 0.045, z], shade: 0, rough: 0.8 });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) add(box(0.5, 0.02, 2), 0xe9e6dd, { p: [s * 0 + -2.9 + i * 1.16, 0.047, 6.2], shade: 0 });
  for (let i = 0; i < 26; i++) add(cyl(sr(0.3, 1.1), sr(0.3, 1.1), 0.01, 9), 0x43444c, { p: [sr(-44, 44), 0.043, sr(-3.8, 3.8)], s: [1, 1, sr(0.5, 1)], shade: 0, rough: 0.8 });
  TX = 1;
  for (let x = -94; x < 94; x += 2) for (const s of [-1, 1]) if (!(s > 0 && Math.abs(x) < 6)) add(rbox(1.96, 0.24, 0.42, 0.06), tint(0xc8c1b3, 0.05), { p: [x, 0.02, s * 4.7] });
  for (let z = 6; z < 95; z += 2) for (const s of [-1, 1]) add(rbox(0.42, 0.24, 1.96, 0.06), tint(0xc8c1b3, 0.05), { p: [s * 4.2, 0.02, z] });

  // gas station
  for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) add(rbox(2.96, 0.14, 2.96, 0.03), tint(0xb7b1a6, 0.05), { p: [7 + i * 3, 0.0, -29.5 + j * 3], shade: 0, rough: 0.93 });
  at(19, 0, -27, 0, () => {
    const wins = [0, 1, 2, 3].map(i => ({ a: -6.1 + i * 2.9, w: 2.36, y0: 1, y1: 2.95, glass: true }));
    shell(16, 7, 3.6, 0.2, 0xf1e6cf, [[...wins, { a: 5.2, w: 2.2, y1: 2.85 }], [], [], [{ a: -1.5, w: 2.2, y1: 2.6 }]], { inner: 0xd9d2bd, frame: 0xc3cacc, band: [0.75, 0x1f8f94] });
    add(rbox(16.8, 0.8, 7.8, 0.12, 2), 0xe2452f, { p: [0, 4.0, 0], shade: 0.15 }); add(box(15.7, 0.05, 6.7), 0xd8d4c8, { p: [0, 3.57, 0], shade: 0 }); for (const s of [-1, 1]) { add(rbox(16.9, 0.16, 0.2, 0.05), 0xfff4da, { p: [0, 3.62, s * 3.85], glow: 0.6 }); add(rbox(0.2, 0.16, 7.9, 0.05), 0xfff4da, { p: [s * 8.35, 3.62, 0], glow: 0.6 }); }
    shopInside();
    for (let i = 0; i < 16; i++) add(box(1.01, 0.07, 1.5), i % 2 ? 0xfff6e6 : 0xe2452f, { p: [-7.5 + i, 3.18, 4.15], r: [0.34, 0, 0], shade: 0 });
    add(rbox(7.6, 1.5, 0.3, 0.08, 2), 0x14484c, { p: [-2.4, 5.2, 3.2] }); sign('LAST STOP', 7.3, 1.25, '#14484c', '#ffe08a', -2.4, 5.2, 3.37, 0, 2.4);
    add(rbox(1.8, 1, 1.5, 0.08), 0xaeb4b8, { p: [4.5, 4.8, -1], metal: 0.6, rough: 0.5 }); add(cyl(0.3, 0.3, 1.2, 12), 0x9da3a7, { p: [6.4, 4.8, -1.5], metal: 0.6 });
    solid(0, 0, 8.3, 3.8, 4.4, 3.6); solid(-7.2, 4.4, 0.55, 0.5, 1.9);
    add(rbox(1.1, 1.9, 0.9, 0.08, 2), 0xd8343a, { p: [-7.2, 1.0, 4.4] }); add(rbox(0.7, 1.2, 0.06, 0.02), 0xbfeaff, { p: [-7.32, 1.15, 4.86], glow: 1.3 });
    solid(7.4, 4.3, 0.7, 0.45, 1.1); add(rbox(1.4, 1.0, 0.85, 0.06, 2), 0xe9eef0, { p: [7.4, 0.56, 4.3], rough: 0.4 }); add(rbox(1.2, 0.3, 0.04, 0.02), 0x2f7fd0, { p: [7.4, 0.7, 4.74] }); sign('ICE', 0.9, 0.28, '#2f7fd0', '#ffffff', 7.4, 0.7, 4.77, 0, 0.8);
  });
  at(17, 0, -14.6, 0, () => { TX = 2; // canopy
    add(rbox(13, 0.85, 7, 0.12, 2), 0xfff1d8, { p: [0, 5.1, 0], shade: 0.12 }); add(rbox(13.1, 0.3, 7.1, 0.05), 0xe2452f, { p: [0, 5.2, 0] }); add(rbox(13.1, 0.12, 7.1, 0.04), 0x1f8f94, { p: [0, 4.9, 0] });
    for (const x of [-4, 0, 4]) for (const z of [-1.8, 1.8]) add(rbox(1.5, 0.08, 0.7, 0.03), 0xfff0c8, { p: [x, 4.65, z], glow: 3 });
    sign('GAS · SNACKS · ICE', 6.5, 0.62, '#fff1d8', '#c7331f', 0, 5.12, 3.58, 0, 0.9);
    for (const x of [-3.6, 3.6]) {
      add(rbox(4.2, 0.24, 1.5, 0.08), 0xd5cdbd, { p: [x, 0.16, 0] }); solid(x, 0, 2.1, 0.75, 0.28);
      for (const q of [-1.7, 1.7]) { add(rbox(0.36, 4.6, 0.36, 0.06), 0xf6f0e2, { p: [x + q, 2.4, 0] }); add(rbox(0.4, 0.8, 0.4, 0.05), 0xe2452f, { p: [x + q, 0.7, 0] }); post(x + q, 0, 0.28, 4.7); }
      for (const q of [-0.55, 0.55]) {
        add(rbox(0.75, 1.55, 0.55, 0.08, 2), 0xe2452f, { p: [x + q, 1.05, 0], rough: 0.4 }); add(rbox(0.8, 0.34, 0.6, 0.08, 2), 0xfff1d8, { p: [x + q, 1.92, 0], rough: 0.4 });
        for (const s of [-1, 1]) { add(rbox(0.5, 0.3, 0.04, 0.02), 0x9bf2d2, { p: [x + q, 1.42, s * 0.28], glow: 1.2 }); add(rbox(0.12, 0.3, 0.12, 0.03), 0x222226, { p: [x + q + 0.2, 0.98, s * 0.33] }); add(torus(0.22, 0.025, 12, 3.6), 0x222226, { p: [x + q + 0.05, 0.72, s * 0.32], r: [0, 0, 2.8] }); }
      }
      solid(x, 0, 0.98, 0.35, 2.1);
    }
  });
  at(6.2, 0, -8.6, 0.25, () => { TX = 2; // roadside price sign
    add(rbox(0.32, 6.4, 0.32, 0.05), 0xe9e2d2, { p: [-1, 3.2, 0] }); add(rbox(0.32, 6.4, 0.32, 0.05), 0xe9e2d2, { p: [1, 3.2, 0] });
    add(rbox(3, 1.5, 0.4, 0.12, 2), 0xe2452f, { p: [0, 6.4, 0] }); add(rbox(2.6, 1.5, 0.34, 0.08, 2), 0x1b2b30, { p: [0, 4.75, 0] });
    for (const r of [0, Math.PI]) { const z = r ? -0.21 : 0.21; sign('LAST STOP', 2.7, 1.2, '#e2452f', '#fff3d6', 0, 6.4, z, r, 1.5); sign('BRAINS 6.66', 2.4, 0.6, '#1b2b30', '#7dffb0', 0, 5.08, z * 0.86, r, 2.2); sign('NO GAS', 2.4, 0.55, '#1b2b30', '#ffb347', 0, 4.42, z * 0.86, r, 2); }
    post(-1, 0, 0.25, 6); post(1, 0, 0.25, 6);
  });

  // blue house with porch
  TX = 3;
  at(-21, 0, -20.5, 0, () => {
    house({ w: 11, d: 8, h: 3.6, wall: 0x6aa6c9, trim: 0xf6efe0, roofC: 0x8a4038, rise: 3 });
    door(0.9, 4.08, 0, 0xd9532f); windowAt(-3, 2.1, 4.02, 1.6, 1.5, 0, true, true); windowAt(4, 2.1, 4.02, 1.3, 1.5, 0, false, false);
    windowAt(5.56, 2.1, 0, 1.6, 1.5, 1.57, true, false); windowAt(-5.56, 2.1, 0.5, 1.6, 1.5, -1.57, false, true); windowAt(0, 2.1, -4.02, 1.6, 1.5, Math.PI, true, true);
    windowAt(5.56, 4.9, 0, 0.9, 1, 1.57, true, false);
    add(rbox(11.2, 0.32, 2.4, 0.05), 0xb48b5c, { p: [0, 0.18, 5.2] }); solid(0, 5.2, 5.6, 1.2, 0.34);
    for (let i = 0; i < 18; i++) add(box(0.58, 0.05, 2.4), tint(0xc39a68, 0.12), { p: [-5.25 + i * 0.618, 0.36, 5.2], shade: 0 });
    for (const x of [-5.3, -1.6, 2.6, 5.3]) { add(rbox(0.2, 2.9, 0.2, 0.03), 0xf6efe0, { p: [x, 1.75, 6.2] }); post(x, 6.2, 0.14, 3); }
    for (let i = 0; i < 5; i++) for (let k = 0; k < 19; k++) add(box(0.6, 0.07, 0.72), tint(0x8a4038, 0.16), { p: [-5.55 + k * 0.617, 3.2 + i * 0.16, 6.4 - i * 0.5], r: [0.2, 0, 0], shade: 0.1 });
    add(rbox(1, 2.8, 1, 0.05), 0xa85a45, { p: [-3.6, 6.6, -1.6] }); add(rbox(1.2, 0.2, 1.2, 0.04), 0x8b8078, { p: [-3.6, 8, -1.6] });
    add(rbox(0.1, 0.5, 1.3, 0.03), 0x8c5e36, { p: [-3.9, 1.1, 5], r: [0, 1.57, 0.2] }); add(rbox(1.3, 0.1, 0.6, 0.03), 0x8c5e36, { p: [-3.9, 0.78, 5.3] });
    pumpkin(2, 6.1, 1, 0.38); pumpkin(-1, 6, 0.75, 0.38);
  });
  fence(-29, -9, -21.6, -9); fence(-18.4, -9, -11, -9); fence(-11, -9, -11, -17); fence(-29, -9, -29, -16);

  // red barn
  at(-22, 0, 23, Math.PI, () => {
    house({ w: 12, d: 9, h: 4.4, wall: 0xb8392b, trim: 0xf6efe0, roofC: 0x55616b, rise: 3.4, vertical: true, open: [[{ a: 0, w: 3, y1: 3.4 }], [{ a: 2, w: 2.2, y1: 2.7 }], [], []] }); barnInside();
    at(0, 0.3, 4.6, 0, () => {
      for (const s of [-1, 1]) {
        const X = s * 2.42; add(rbox(1.75, 3.2, 0.12, 0.03), 0xa22f23, { p: [X, 1.6, 0.02] }); // slid open
        for (const y of [0.12, 1.6, 3.08]) add(rbox(1.75, 0.2, 0.1, 0.02), 0xf6efe0, { p: [X, y, 0.1] });
        for (const q of [-1, 1]) add(rbox(0.2, 3.2, 0.1, 0.02), 0xf6efe0, { p: [X + q * 0.8, 1.6, 0.1] });
        for (const y of [0.85, 2.35]) for (const q of [-1, 1]) add(rbox(0.16, 2.0, 0.07, 0.02), 0xf6efe0, { p: [X, y, 0.1], r: [0, 0, q * 0.8] });
      } add(rbox(7.2, 0.14, 0.12, 0.02), 0x3a3e42, { p: [0, 3.3, 0.06] });
    });
    windowAt(-4.7, 2.3, 4.56, 0.9, 1.2, 0, true, true); windowAt(4.7, 2.3, 4.56, 0.9, 1.2, 0, false, true); windowAt(6.06, 2.3, 0, 1.4, 1.3, 1.57, true, false);
  });
  for (const [x, z, r] of [[-13.2, 18, 0.3], [-13, 20, 1.2], [-30.5, 17, 0.7]]) at(x, 0, z, r, () => { TX = -1; // hay bales
    add(cyl(0.85, 0.85, 1.3, 22), 0xd9ab48, { p: [0, 0.85, 0], r: [1.57, 0, 0], rough: 1 }); for (const s of [-1, 1]) for (const q of [0.25, 0.45, 0.66]) add(torus(q, 0.03, 18), 0xb98a32, { p: [0, 0.85, s * 0.65] }); solid(0, 0, 0.85, 0.68, 1.65);
  });
  at(-29, 0, 27, 0, () => { TX = 2; // silo
    add(cyl(2, 2, 8, 24), 0xc4ccd0, { p: [0, 4, 0], metal: 0.55, rough: 0.45 }); for (let i = 0; i < 9; i++) add(torus(2.02, 0.05, 28), 0x9aa4a9, { p: [0, 0.4 + i * 0.92, 0], r: [1.57, 0, 0], metal: 0.6, rough: 0.4 });
    add(new THREE.SphereGeometry(2.05, 22, 8, 0, TAU, 0, 1.57), 0xb8392b, { p: [0, 8, 0], s: [1, 0.7, 1], rough: 0.5 }); post(0, 0, 2.05, 8);
  });
  fence(-34, 10, -24, 9, 'rail'); fence(-18, 9, -8, 10, 'rail'); fence(-8, 10, -8, 27, 'rail');

  // graveyard and water tower
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i * 7 + j * 3) % 5) grave(15 + i * 3.6 + sr(-0.4, 0.4), 13 + j * 4 + sr(-0.3, 0.3), i * 3 + j);
  fence(11, 9.5, 18, 9.5, 'rail'); fence(22, 9.5, 31, 9.5, 'rail'); fence(11, 9.5, 11, 28, 'rail');
  at(33, 0, 21, 0.4, () => { TX = 2;
    for (const a of [-1, 1]) for (const b of [-1, 1]) { add(cyl(0.16, 0.2, 9.4, 10), 0x77858c, { p: [a * 2.05, 4.6, b * 2.05], r: [-b * 0.09, 0, a * 0.09], metal: 0.5, rough: 0.5 }); post(a * 2.45, b * 2.45, 0.28, 6); }
    for (const y of [3, 6]) for (let i = 0; i < 4; i++) at(0, 0, 0, i * 1.5708, () => { const w = 4.9 - y * 0.18; add(cyl(0.08, 0.08, w, 8), 0x77858c, { p: [0, y, w / 2], r: [0, 0, 1.57], metal: 0.5 }); add(cyl(0.05, 0.05, w * 1.15, 6), 0x77858c, { p: [0, y - 1.4, w / 2 + 0.1], r: [0, 0, 1.03], metal: 0.5 }); });
    add(cyl(3, 3, 0.2, 28), 0x67757c, { p: [0, 9.2, 0], metal: 0.4 }); add(torus(2.95, 0.05, 30), 0x67757c, { p: [0, 10.1, 0], r: [1.57, 0, 0] });
    add(lathe([[0, 9.2], [2.1, 9.4], [2.45, 10.2], [2.5, 13], [2.55, 13.1], [2.5, 13.2]], 28), 0x2f9ba0, { rough: 0.45, metal: 0.2 }); add(cyl(2.53, 2.53, 0.5, 28), 0xfff1d8, { p: [0, 11.7, 0] }); add(cone(2.8, 1.7, 28), 0xe2452f, { p: [0, 14, 0], rough: 0.5 });
  });

  // street clutter
  TX = 2;
  car(-10, -2.3, 0.18, 0x2d8f86, { rack: true, lights: true }); car(9.5, 2.2, 2.8, 0xf0b429, { flat: true }); car(-26, 2, 3.0, 0xf2efe8, { police: true, lights: true });
  car(28, -2, 0.5, 0xc2412d, { van: true }); car(1.6, 24, 1.35, 0x5b6fb5); car(23, -20.4, 1.45, 0x7ea844, { rack: true });
  barrier(-4.5, -3.2, 0.2); barrier(-2, -3.7, 0.05); barrier(4.2, 9.5, 1.2); barrier(-3, 15, 0.1); barrier(15.5, 3.6, -0.2); barrier(-17, -3.4, 0.1); barrier(36, 1, 1.4); barrier(-37, -1.5, 1.7);
  sandbags(3.6, -5.8, 0.1); sandbags(-6.5, 6.8, 0.5); sandbags(20, 6.6, -0.1); sandbags(-15, -7, 0);
  crate(6.8, -5.9, 1.1, 0.2); crate(7.9, -6.4, 0.9, 0.6); crate(-7.6, -6.9, 1.2, 0.3); crate(-9, -7.2, 0.95, 1.1); crate(-7.8, -7, 0.75, 0.8, 1.2);
  crate(9.2, -24, 1.2, 0.1); crate(9.1, -25.5, 1.2, 0); crate(9.2, -24.7, 1, 0.5, 1.2); crate(-13, 25, 1.2, 0.2); crate(-13.2, 26.6, 1, 0.6); crate(28.5, -13, 1.15, 0.3); crate(7.6, 12.4, 1, 0.5); crate(24, 7.6, 1.1, 0.2);
  at(29.6, 0, -24.5, -1.57, () => { add(extrude([[-1.4, 0.15], [1.4, 0.15], [1.55, 1.35], [-1.55, 1.35]], 1.4, 0.05), 0x2f7a55, { rough: 0.6, metal: 0.2 }); for (const x of [-1, -0.35, 0.35, 1]) add(rbox(0.1, 1.05, 1.6, 0.03), 0x27684a, { p: [x, 0.75, 0] }); add(rbox(3.2, 0.1, 1.6, 0.04), 0x25302c, { p: [0, 1.45, -0.05], r: [-0.06, 0, 0] }); solid(0, 0, 1.6, 0.85, 1.5); });
  TX = -1;
  for (const [x, z, n] of [[10.2, -10.4, 3], [26.5, -9.5, 4], [-31, 13, 2]]) for (let i = 0; i < n; i++) { add(torus(0.33, 0.15, 18), 0x232327, { p: [x + sr(-0.05, 0.05), 0.15 + i * 0.28, z], r: [1.57, 0, 0], rough: 0.95 }); if (!i) post(x, z, 0.46, n * 0.28); }
  lamp(-14, -5.6, -1.57); lamp(14.5, 5.8, 1.57); lamp(5.2, 17, Math.PI); lamp(-33, 5.8, 1.57); lamp(33, -5.8, -1.57); lamp(-5.2, 34, 0);
  for (const [x, z, s] of [[-17, -10, 0.9], [-24, -10, 0.7], [12, 11, 1.1], [30, 12, 0.9], [-9, 12, 0.8], [6, 7.6, 0.8]]) pumpkin(x, z, s);
  for (const [x, z, s] of [[-35, -8, 1.6], [-37, 14, 1.3], [36, 9, 1.4], [10, 35, 1.7], [-10, 36, 1.4], [4, -31, 1.8], [-5, -27, 1.1], [37, -14, 1.5], [-9, -20, 0.8], [26, 36, 1.2]]) rock(x, z, s);
  for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, r = 49.5 + sr(-0.6, 2), x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(z) < 6 || Math.abs(x) < 13 && z > 0) continue; rock(x, z, sr(2.2, 4), 0x99877a); }
  for (const x of [-46, 46]) for (const z of [-3.1, 0, 3.1]) barrier(x, z, 1.57); for (const x of [-2.6, 0.2, 2.8]) barrier(x, 101.6, 0); motelArea();
  for (const [x, z] of [[-4, -8.5], [13, 5.7], [-12, 9], [24, -7], [-25, -6.5], [6, 21], [12.3, -19], [-6.2, 68], [7.5, 66], [5.5, 88]]) barrels.push({ x, z, col: post(x, z, 0.36, 1.05), hp: 60 });
  for (let i = 1; i < 4; i++) link(12.9 + i * 2.9, -22.3, 12.9 + i * 2.9, -24.7); for (const a of [-6.2, -1.4, 11]) link(-12.6, 76 - a, -15, 76 - a); // broken windows
  wear();
}
function shopInside() {
  const cols = [0xe2452f, 0xf5c542, 0x46a35b, 0x3d7fc1, 0xf2f2ee, 0xd06a9a, 0x8a5a34];
  for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) add(box(1.28, 0.05, 1.3), tint((i + j) % 2 ? 0xc9c4b6 : 0x7d8a88, 0.06), { p: [-7.15 + i * 1.3, 0.07, -2.62 + j * 1.31], shade: 0, rough: 0.5 });
  for (const [x, n] of [[-3.9, 5], [1.7, 5]]) { // shelving
    add(rbox(3.3, 1.75, 0.08, 0.02), 0x9aa3a6, { p: [x, 0.95, 0], tex: 2 }); for (const y of [0.18, 0.72, 1.24]) add(rbox(3.3, 0.05, 0.8, 0.02), 0xb4bbbd, { p: [x, y, 0], tex: 2 }); for (const s of [-1, 1]) add(rbox(0.06, 1.8, 0.8, 0.02), 0x8b9497, { p: [x + s * 1.65, 0.97, 0], tex: 2 });
    for (const y of [0.2, 0.745, 1.265]) for (const s of [-1, 1]) for (let k = 0; k < 11; k++) if (sr() < 0.62) { const h = sr(0.14, 0.34), t = sr() < 0.4, c = tint(cols[(sr() * 7) | 0], 0.15), p = [x - 1.45 + k * 0.29, y + h / 2 + 0.01, s * sr(0.18, 0.28)]; add(t ? cyl(0.07, 0.07, h, 10) : box(sr(0.13, 0.23), h, 0.12), c, { p, r: [0, sr(-0.3, 0.3), 0], tex: -1, rough: 0.5 }); }
    solid(x, 0, 1.68, 0.4, 1.8);
  }
  for (let i = 0; i < 5; i++) { const x = -6.4 + i * 1.75, on = i !== 1 && i !== 4; add(rbox(1.7, 2.3, 0.7, 0.03), 0x4a5458, { p: [x, 1.2, -2.93], tex: 2 }); add(box(1.46, 1.9, 0.06), on ? 0xcfeaf2 : 0x22303a, { p: [x, 1.25, -2.6], glow: on ? 0.55 : 0, rough: 0.1, shade: 0 }); for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) if (sr() < 0.7) add(cyl(0.06, 0.07, 0.34, 8), cols[(r * 2 + i + k) % 7], { p: [x - 0.58 + k * 0.23, 0.62 + r * 0.6, -2.54], tex: -1, glow: on ? 0.12 : 0 }); add(cap(0.02, 0.8, 6), 0xd8dcde, { p: [x + 0.64, 1.25, -2.52], metal: 0.9, rough: 0.25 }); } solid(-2.9, -2.93, 4.4, 0.42, 2.4);
  add(rbox(0.8, 1.05, 2.8, 0.04), 0x7a5a3c, { p: [6.9, 0.55, -1.4], tex: 3 }); add(rbox(0.95, 0.08, 2.95, 0.03), 0x33383b, { p: [6.9, 1.1, -1.4], rough: 0.3 }); add(rbox(0.42, 0.3, 0.46, 0.04), 0x24282b, { p: [6.9, 1.3, -1.0] }); add(rbox(0.05, 0.3, 0.38, 0.02), 0x9bf2d2, { p: [6.68, 1.5, -1.0], glow: 0.7 }); solid(6.9, -1.4, 0.45, 1.45, 1.14);
  for (const x of [-4.5, 0.2, 5]) add(rbox(1.7, 0.06, 0.28, 0.02), 0xf2f7ff, { p: [x, 3.52, 0.6], glow: x > 4 ? 0.2 : 2.4 });
  for (let i = 0; i < 46; i++) { const x = sr(-7.4, 6), z = sr(-2.3, 3.1); if (Math.abs(z) < 0.5) continue; add(sr() < 0.5 ? box(sr(0.12, 0.3), 0.01, sr(0.12, 0.24)) : cyl(0.05, 0.05, 0.13, 8), sr() < 0.5 ? 0xd8d3c4 : cols[i % 7], { p: [x, 0.115, z], r: [sr() < 0.5 ? 0 : 1.57, sr(0, 3), 0].map((v, k) => k === 0 && i % 2 ? 0 : v), tex: -1 }); }
}
function barnInside() {
  const bale = (x, z, y = 0, r = 0) => at(x, y, z, r, () => { add(rbox(1.3, 0.62, 0.72, 0.08, 2), tint(0xc79a42, 0.12), { p: [0, 0.33, 0], tex: -1, rough: 1 }); for (const s of [-0.35, 0.35]) add(box(0.03, 0.64, 0.74), 0x7a5a24, { p: [s, 0.33, 0], tex: -1 }); });
  bale(-4.9, -3.6); bale(-4.9, -2.8); bale(-4.9, -3.2, 0.62, 0.1); bale(-4.8, -1.9, 0, 0.3); solid(-4.9, -2.8, 0.7, 1.35, 1.2);
  add(rbox(0.9, 0.09, 3, 0.02), 0x8d6a42, { p: [5.2, 0.95, 0.4] }); for (const z of [-0.9, 1.7]) for (const x of [4.9, 5.5]) add(rbox(0.1, 0.92, 0.1, 0.02), 0x6b4a2e, { p: [x, 0.47, z] }); add(rbox(0.06, 1.3, 3, 0.02), 0x74583a, { p: [5.72, 1.9, 0.4] }); for (let i = 0; i < 6; i++) add(rbox(0.04, sr(0.3, 0.6), 0.07, 0.015), i % 2 ? 0x8f979b : 0x9a5a30, { p: [5.66, 1.9, -0.7 + i * 0.44], tex: 2 }); add(rbox(0.34, 0.22, 0.5, 0.04), 0xb8392b, { p: [5.2, 1.11, 1.2], tex: 2 }); solid(5.2, 0.4, 0.5, 1.55, 1);
  crate(4.9, -3.5, 1.05, 0.15); crate(3.7, -3.8, 0.8, 0.5); for (const [x, z] of [[-4.9, 1.5], [-4.9, 3.3]]) add(cyl(0.3, 0.3, 0.9, 18), 0x3e6a7d, { p: [x, 0.5, z], tex: 2 }); solid(-4.9, 2.4, 0.4, 1.3, 1);
  for (let i = 0; i < 60; i++) add(box(sr(0.2, 0.5), 0.012, 0.02), 0xc79a42, { p: [sr(-4, 4), 0.09, sr(-4, 4)], r: [0, sr(0, 3), 0], tex: -1 });
  add(cyl(0.015, 0.015, 1.3, 6), 0x222222, { p: [0, 4.1, 0] }); add(cone(0.28, 0.24, 16), 0x3d4a44, { p: [0, 3.5, 0], tex: 2 }); add(ball(0.09, 10), 0xffd9a0, { p: [0, 3.38, 0], glow: 5 }); lampAt(0, 3.1, 0, 0xffb46a, 30);
}
// The Pinewood Motel, south along the road
function motelArea() {
  TX = 0; add(box(9, 0.12, 27), 0x4c4d55, { p: [-8.6, -0.026, 76], shade: 0, rough: 0.92 }); for (let i = 0; i < 9; i++) add(box(4.4, 0.02, 0.12), 0xd9d5c8, { p: [-10.4, 0.044, 65 + i * 2.8], shade: 0 });
  at(-17, 0, 76, Math.PI / 2, () => { TX = 1;
    const W = 24, D = 6.4, H = 3.2, win = a => ({ a, w: 1.3, y0: 1, y1: 2.5, glass: true }), dr = a => ({ a, w: 1.7, y1: 2.5 });
    shell(W, D, H, 0.18, 0xcbb794, [[dr(-4.5), win(-6.2), dr(0.5), win(-1.4), dr(9.5), win(11)], [], [], []], { inner: 0x8f9c8a, frame: 0x5a4030, band: [0.8, 0x6e4630] });
    for (const [x, ops] of [[-7.2, []], [-2.4, [{ a: 0.5, w: 1.7, y1: 2.4 }]], [2.4, []], [7.2, []]]) at(x, 0, 0, Math.PI / 2, () => wallRun(D - 0.3, H, 0.14, 0x8f9c8a, ops));
    add(rbox(W + 0.8, 0.3, D + 0.8, 0.06), 0x4a3a30, { p: [0, 3.36, 0] }); add(rbox(W + 0.8, 0.16, 1.9, 0.04), 0x5d4a3c, { p: [0, 3.2, 4.3], tex: 5 }); add(rbox(W + 0.9, 0.34, 0.12, 0.03), 0x1f7f7c, { p: [0, 3.25, 5.27], tex: 2 }); solid(0, 0, W / 2 + 0.4, D / 2 + 0.4, 3.6, H);
    add(box(W, 0.14, 1.7), 0xa9a498, { p: [0, 0.0, 4.1], shade: 0 }); for (let i = 0; i < 9; i++) { const x = -11.8 + i * 2.95; add(rbox(0.13, 3.1, 0.13, 0.02), 0xd9d2c2, { p: [x, 1.6, 5.1], tex: 3 }); post(x, 5.1, 0.1, 3.1); }
    for (let i = 0; i < 20; i++) add(box(1.18, 0.05, D - 0.4), tint(i > 15 ? 0x6d7a7c : 0x6b3f36, 0.06), { p: [-11.4 + i * 1.2, 0.05, 0], shade: 0, tex: -1, rough: 1 }); add(box(W - 0.4, 0.04, D - 0.4), 0xcfc8b8, { p: [0, H - 0.04, 0], shade: 0 });
    for (const [x, n] of [[-9.6, '105'], [4.8, '102']]) { door(x + 0.5, 3.2, 0, 0x2f6f73); at(x - 1.2, 0, 3.22, 0, () => windowAt(0, 1.75, 0, 1.3, 1.4, 0, n === '102', n === '105')); }
    sign('OFFICE', 1.5, 0.4, '#123c40', '#ffe08a', 9.5, 2.85, 3.34, 0, 2);
    for (const [x, s] of [[-6.1, 1], [-0.1, 1]]) { // beds and furniture
      add(rbox(1.7, 0.34, 2.1, 0.05), 0x5a4030, { p: [x, 0.25, -1.95], tex: 3 }); add(rbox(1.62, 0.26, 2.02, 0.1, 2), 0xb9b09a, { p: [x, 0.52, -1.95], tex: -1 }); add(rbox(1.68, 0.12, 1.3, 0.05, 2), s && x < -3 ? 0x7d2f2a : 0x35566b, { p: [x, 0.62, -1.55], r: [0, 0.06, 0], tex: -1 }); for (const q of [-0.4, 0.4]) add(rbox(0.62, 0.16, 0.38, 0.07, 2), 0xd9d3c4, { p: [x + q, 0.72, -2.65], tex: -1 }); add(rbox(1.8, 1.1, 0.1, 0.03), 0x5a4030, { p: [x, 0.6, -3.0], tex: 3 }); solid(x, -1.95, 0.86, 1.08, 0.66);
      add(rbox(0.5, 0.55, 0.45, 0.03), 0x5a4030, { p: [x + 1.25, 0.3, -2.75], tex: 3 }); add(cyl(0.05, 0.09, 0.3, 10), 0x8a7a5a, { p: [x + 1.25, 0.72, -2.75] }); add(cyl(0.12, 0.19, 0.24, 14), 0xffd9a0, { p: [x + 1.25, 0.96, -2.75], glow: x < -3 ? 2.2 : 0.05 });
      add(rbox(1.2, 0.6, 0.45, 0.03), 0x6b4d38, { p: [x + 0.9, 0.35, 2.75], tex: 5 }); add(rbox(0.75, 0.55, 0.4, 0.04), 0x1c1f22, { p: [x + 0.9, 0.95, 2.72] }); add(rbox(0.6, 0.42, 0.03, 0.02), x > -3 ? 0x9fc4d8 : 0x11161a, { p: [x + 0.9, 0.97, 2.5], glow: x > -3 ? 0.9 : 0, rough: 0.1 });
    }
    add(rbox(2.2, 1.05, 0.6, 0.04), 0x6b4d38, { p: [10.2, 0.55, -1], tex: 5 }); add(rbox(2.3, 0.07, 0.75, 0.03), 0x2c2f31, { p: [10.2, 1.1, -1], rough: 0.3 }); solid(10.2, -1, 1.1, 0.35, 1.14); add(rbox(2, 1, 0.05, 0.02), 0x4e3826, { p: [9.6, 1.9, -3.0], tex: 5 }); for (let i = 0; i < 10; i++) add(rbox(0.04, 0.12, 0.03, 0.01), 0xd8b45a, { p: [8.8 + (i % 5) * 0.4, 1.7 + (i > 4) * 0.4, -2.95], metal: 0.9, rough: 0.3 });
    lampAt(-5, 1.6, -2.2, 0xffb46a, 16); lampAt(0.9, 1.5, 1.6, 0x9fc8ff, 11); lampAt(9.6, 2.7, 0.4, 0xe8f4ff, 17); add(rbox(1.3, 0.06, 0.26, 0.02), 0xf2f7ff, { p: [9.6, 3.1, 0.4], glow: 2.4 });
  });
  at(-6.6, 0, 60.5, 0.5, () => { TX = 2; for (const x of [-1.7, 1.7]) { add(rbox(0.22, 5.6, 0.22, 0.04), 0xb9b2a4, { p: [x, 2.8, 0] }); post(x, 0, 0.2, 5.6); } add(rbox(4.4, 1.9, 0.34, 0.1, 2), 0x14383c, { p: [0, 5, 0] }); add(rbox(2.6, 0.75, 0.28, 0.06, 2), 0x1b1f22, { p: [0, 3.55, 0] }); for (const r of [0, Math.PI]) { sign('PINEWOOD MOTEL', 4.1, 1.4, '#14383c', '#ff9ab0', 0, 5, r ? -0.18 : 0.18, r, 2.2); sign('NO VACANCY', 2.4, 0.58, '#1b1f22', '#ff5a45', 0, 3.55, r ? -0.15 : 0.15, r, 2.2); } }); lampAt(-6.2, 4.4, 61.6, 0xff6a80, 26);
  at(13, 0, 76, 0, () => { TX = 1; // the pool, half drained
    add(box(11, 0.13, 17), 0xb0aa9c, { p: [0, 0.0, 0], shade: 0 }); add(box(6, 0.02, 11), 0x16313a, { p: [0, 0.085, 0], shade: 0, rough: 0.05, metal: 0.3, tex: -1 });
    for (const s of [-1, 1]) { add(rbox(0.5, 0.32, 12, 0.08, 2), 0x9fb9bd, { p: [s * 3.2, 0.16, 0] }); solid(s * 3.2, 0, 0.25, 6, 0.32); add(rbox(6.9, 0.32, 0.5, 0.08, 2), 0x9fb9bd, { p: [0, 0.16, s * 5.75] }); solid(0, s * 5.75, 3.45, 0.25, 0.32); }
    TX = -1; for (const [x, z, r] of [[4.6, -4, 0.2], [4.6, -1.5, -0.1], [4.7, 3, 0.9]]) at(x, 0, z, r, () => { add(rbox(0.65, 0.07, 1.3, 0.03), 0xd8d3c4, { p: [0, 0.36, 0.3] }); add(rbox(0.65, 0.07, 0.8, 0.03), 0xd8d3c4, { p: [0, 0.62, -0.6], r: [0.75, 0, 0] }); for (const a of [-0.28, 0.28]) for (const b of [-0.3, 0.8]) add(cyl(0.02, 0.02, 0.36, 6), 0x9aa0a4, { p: [a, 0.18, b] }); }); TX = 1;
  });
  for (const [x, z, r, c] of [[17, 60.5, 0.5, 0xd8d2c0], [16.5, 91, -0.55, 0x9db3a6]]) at(x, 0, z, r, () => { TX = 2; // caravans
    add(rbox(6.4, 2.2, 2.4, 0.3, 3), c, { p: [0, 1.6, 0], rough: 0.5 }); add(rbox(6.44, 0.4, 2.44, 0.1, 2), 0xa8583a, { p: [0, 1.15, 0] }); add(rbox(0.8, 1.7, 0.06, 0.02), 0x7a4a38, { p: [1.6, 1.4, 1.21] }); for (const q of [-1.6, 0.1]) add(rbox(1, 0.7, 0.06, 0.03), 0xffc070, { p: [q, 1.95, 1.21], glow: q > 0 ? 0.9 : 0.05, rough: 0.1 }); for (const s of [-1, 1]) wheel(0.2, 0.36, s * 1.02); add(rbox(1.5, 0.1, 0.1, 0.02), 0x3a3e42, { p: [-3.8, 0.5, 0] }); solid(0, 0, 3.2, 1.2, 2.7);
  });
  TX = 2; car(-9.5, 70.6, 0.05, 0x7d3a34, { rack: true }); car(-9.8, 84.2, 3.05, 0x8a9298, { lights: true }); car(3, 94, 1.9, 0x4a5a48, { van: true }); car(-1.6, 57, 1.2, 0xb0a890, { flat: true });
  barrier(4.6, 49, 1.3); barrier(-3.6, 50.5, 0.4); sandbags(3.8, 63, 0.2); sandbags(-4.6, 90, -0.3); crate(7.2, 84, 1.1, 0.3); crate(8.3, 84.6, 0.85, 0.9); crate(-12.4, 91.2, 1.1, 0.2); crate(8.4, 57, 1, 0.5);
  lamp(5.2, 54, Math.PI); lamp(-5, 78, 0); lamp(5.2, 87, Math.PI); fence(8, 66, 19, 66, 'rail'); fence(8, 86, 19, 87, 'rail');
  for (let i = 0; i < 30; i++) { const a = i / 30 * TAU, r = 30 + sr(-0.5, 1.5), x = Math.cos(a) * r, z = 76 + Math.sin(a) * r; if (edge(x, z) < 2.4 || Math.abs(x) < 6) continue; rock(x, z, sr(2.2, 3.8), 0x99877a); } for (const s of [-1, 1]) rock(s * 13.6, 49, 3, 0x99877a);
}
// Things that make it look lived in, then left: power lines, litter, cracks and stains
function wear() {
  TX = 3; const top = [], pole = (x, z, r) => at(x, 0, z, r, () => { add(cyl(0.11, 0.16, 8.4, 10), 0x5d4a3a, { p: [0, 4.2, 0], r: [sr(-0.02, 0.02), 0, sr(-0.03, 0.03)] }); add(rbox(2.2, 0.14, 0.14, 0.02), 0x5d4a3a, { p: [0, 7.6, 0] }); add(cyl(0.2, 0.2, 0.6, 12), 0x6d767a, { p: [0.35, 6.7, 0.1], tex: 2 }); for (const q of [-0.95, 0, 0.95]) add(cyl(0.04, 0.05, 0.16, 8), 0x3f5a52, { p: [q, 7.76, 0], tex: -1 }); post(0, 0, 0.2, 8); });
  const wires = (a, b) => { for (const q of [-0.95, 0, 0.95]) for (let i = 0; i < 6; i++) { const P = t => new THREE.Vector3(lerp(a[0], b[0], t) + q * Math.cos(a[2]), 7.84 - 3.2 * t * (1 - t), lerp(a[1], b[1], t) - q * Math.sin(a[2])), u = P(i / 6), v = P((i + 1) / 6), g = cyl(0.018, 0.018, u.distanceTo(v), 4); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().sub(u).normalize())); add(g, 0x15171a, { p: u.add(v).multiplyScalar(0.5).toArray(), tex: -1, shade: 0 }); } };
  const E = [[-44, -6.6, 1.571], [-18, -6.6, 1.571], [9.6, -6.7, 1.571], [37, -6.6, 1.571]], S = [[-6, 27, 0], [-6, 44.5, 0], [6.6, 62, 0], [6.6, 80, 0], [6.6, 98, 0]]; for (const L of [E, S]) { L.forEach(p => pole(...p)); for (let i = 1; i < L.length; i++) wires(L[i - 1], L[i]); }
  TX = -1; const litter = [0xcfc8b6, 0xa8a294, 0x8c4a30, 0x9a7a3a, 0x6d5a34, 0x7a3a24]; for (let i = 0; i < 520; i++) { const s = i % 3 ? 1 : -1, road = i % 2, x = road ? sr(-44, 44) : s * sr(2.4, 4), z = road ? s * sr(2.6, 4.4) : sr(6, 98), c = litter[(sr() * 6) | 0], leaf = sr() < 0.7; add(box(leaf ? sr(0.05, 0.11) : sr(0.14, 0.3), 0.008, leaf ? sr(0.04, 0.09) : sr(0.1, 0.22)), c, { p: [x, 0.055, z], r: [sr(-0.12, 0.12), sr(0, 3), sr(-0.12, 0.12)], shade: 0, rough: 0.9 }); }
  for (let i = 0; i < 60; i++) { let x = i % 2 ? sr(-42, 42) : sr(-3.2, 3.2), z = i % 2 ? sr(-3.8, 3.8) : sr(7, 96), a = sr(0, TAU); for (let k = 0; k < 7; k++) { const l = sr(0.25, 0.6), nx = x + Math.cos(a) * l, nz = z + Math.sin(a) * l; add(box(l * 1.05, 0.005, sr(0.02, 0.05)), 0x1b1b1f, { p: [(x + nx) / 2, 0.0425, (z + nz) / 2], r: [0, -a, 0], shade: 0, rough: 1 }); x = nx; z = nz; a += sr(-0.7, 0.7); if (Math.abs(z) > 4.3 && i % 2 || Math.abs(x) > 3.8 && !(i % 2)) break; } }
  for (let i = 0; i < 16; i++) add(cyl(1, 1, 0.004, 18), i % 3 ? 0x2c1512 : 0x1c1c20, { p: [i % 2 ? sr(-30, 30) : sr(-3, 3), 0.0415, i % 2 ? sr(-3.4, 3.4) : sr(8, 90)], s: [sr(0.4, 1.2), 1, sr(0.3, 0.9)], r: [0, sr(0, 3), 0], shade: 0, rough: 0.35 });
  for (const [x, z, r] of [[-20, 1.6, 0.06], [13, -1.8, -0.1], [1.6, 40, 1.5], [-1.4, 72, 1.62]]) at(x, 0, z, r, () => { for (const s of [-0.75, 0.75]) add(box(7, 0.004, 0.2), 0x1a1a1d, { p: [0, 0.043, s], shade: 0, rough: 0.6 }); });
}
const pick6 = k => [0xe2452f, 0xf5c542, 0x46a35b, 0x3d7fc1, 0xf2f2ee, 0xe07fb0][k % 6];

/* ---------- foliage ---------- */
function swayMat(side) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, wind);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; uniform vec3 uP; attribute vec3 surf;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec4 wp=vec4(position,1.);
          #ifdef USE_INSTANCING
          wp=instanceMatrix*wp;
          #endif
          float w=sin(uT*1.7+wp.x*.45+wp.z*.3)+.5*sin(uT*3.9+wp.x*1.3+wp.y*2.);
          vec3 off=vec3(w*.06,abs(w)*-.01,w*.035)*surf.x;
          vec2 dd=wp.xz-uP.xz; float dl=length(dd);
          off.xz+=dd/max(dl,.01)*smoothstep(.95,.1,dl)*surf.y*.4*step(uP.y,.6); off.y-=smoothstep(.95,.1,dl)*surf.y*.18*step(uP.y,.6);
          #ifdef USE_INSTANCING
          off=off*mat3(instanceMatrix)/dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz);
          #endif
          transformed+=off; }`);
    // light both faces the same, so leaves and blades stay soft
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
  };
  return m;
}
// Two cut-outs side by side: a leafy twig and a pine branch, plus a solid corner for bark. Brightness only; each tree brings its own colour.
function leafTex() {
  const S = 512, c = document.createElement('canvas'); c.width = S * 2; c.height = S; const g = c.getContext('2d'), grey = v => `rgb(${v},${v},${v})`; let q = 7; const r = (a = 1, b) => { q = (q * 16807) % 2147483647; const k = q / 2147483647; return b === undefined ? k * a : a + k * (b - a); };
  const leaf = (x, y, a, l, v) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = grey(v); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(l * 0.25, -l * 0.42, l * 0.7, -l * 0.34, l, 0); g.bezierCurveTo(l * 0.7, l * 0.34, l * 0.25, l * 0.42, 0, 0); g.fill(); g.strokeStyle = grey(v * 0.72); g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(l * 0.9, 0); g.stroke(); g.restore(); };
  g.lineCap = 'round'; for (let k = 0; k < 9; k++) { const a = -Math.PI / 2 + (k - 4) * 0.36, L = r(150, 215), x1 = 256 + Math.cos(a) * L, y1 = 300 + Math.sin(a) * L * 1.05; g.strokeStyle = grey(70); g.lineWidth = 5; g.beginPath(); g.moveTo(256, 470); g.quadraticCurveTo(256, 330, x1, y1); g.stroke(); }
  for (let k = 0; k < 150; k++) { const a = r(6.283), d = Math.sqrt(r()) * 185, x = 256 + Math.cos(a) * d, y = 262 + Math.sin(a) * d; leaf(x, y, a + r(-0.9, 0.9), r(38, 62), 110 + (k / 150) * 120 + r(-18, 18)); }
  g.strokeStyle = grey(80); g.lineWidth = 9; g.beginPath(); g.moveTo(768, 508); g.lineTo(768, 40); g.stroke(); for (let k = 0; k < 620; k++) { const y = r(24, 490), s = r() < 0.5 ? -1 : 1, W = (40 + (y - 24) * 0.42) * r(0.75, 1), v = r(100, 235); g.strokeStyle = grey(v); g.lineWidth = r(3, 5); g.beginPath(); g.moveTo(768 + s * W * r(0, 0.55), y); g.lineTo(768 + s * W, y - W * r(0.25, 0.6)); g.stroke(); }
  g.fillStyle = '#fff'; g.fillRect(0, S - 26, 26, 26); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}
function leafMat(m) { // the brightness is divided by the coverage, so edges do not go dark, and far cards keep their leaves
  m.map = leafTex(); m.alphaTest = 0.42; const f = m.onBeforeCompile; m.onBeforeCompile = s => { f(s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 lt=texture2D(map,vMapUv); float ld=max(0.,log2(length(fwidth(vMapUv*vec2(1024.,512.))))); diffuseColor.a=lt.a*(1.+ld*.35); diffuseColor.rgb*=lt.r/max(lt.a,.02);'); }; return m;
}
function treeGeo(kind, near) { // 0 green, 1 autumn, 2 pine. Near trees get more branches and cards than distant ones
  const G = [], bark = kind === 2 ? 0x6b5142 : 0x64503f, h = kind === 2 ? 6.4 : 3.1, V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
  G.push(part(sculpt(lathe(kind === 2 ? [[0.42, -0.4], [0.27, 0.2], [0.2, 1.2], [0.13, 3.6], [0.02, h + 0.6]] : [[0.56, -0.4], [0.36, 0.15], [0.25, 0.9], [0.2, 2], [0.15, h], [0.05, h + 1.6]], near ? 12 : 7), v => { v.x += Math.sin(v.y * 0.9) * (kind === 2 ? 0.05 : 0.16); const a = Math.atan2(v.x, v.z); if (v.y < 0.4) { v.x *= 1 + 0.25 * Math.sin(a * 5); v.z *= 1 + 0.25 * Math.sin(a * 5); } }), bark, { rough: 0.95, shade: 0.4 }));
  const cols = [[0x3d6b2c, 0xa6c95a], [0xa8441f, 0xf0a840], [0x24513c, 0x6a9c66]][kind], c0 = new THREE.Color(cols[0]), c1 = new THREE.Color(cols[1]), c = new THREE.Color(), pos = [], nor = [], col = [], sf = [], uv = [];
  // p: foot of the card, u: the way it grows, r: its right hand side
  const card = (p, u, r, l, wd, n, f, u0) => { const q = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].map(([a, b]) => p.clone().addScaledVector(r, a * wd).addScaledVector(u, b * l)); c.copy(c0).lerp(c1, clamp(f + sr(-0.2, 0.2), 0, 1)); for (const i of [0, 1, 2, 0, 2, 3]) { const m = q[i].clone().sub(p).multiplyScalar(0.35).add(n).normalize(), k = i < 2 ? 0.7 : 1; pos.push(...q[i].toArray()); nor.push(m.x, m.y, m.z); col.push(c.r * k, c.g * k, c.b * k); sf.push(1, 0, 0); uv.push(u0 + (i === 0 || i === 3 ? 0.004 : 0.496), i < 2 ? 0.06 : 0.998); } };
  if (kind === 2) for (let l = 0; l < (near ? 15 : 9); l++) { const k = l / (near ? 15 : 9), y = 1.1 + k * 5.5, r = 2.25 * (1 - k * 0.88), n = near ? 9 - (k * 4 | 0) : 6; for (let i = 0; i < n; i++) { const a = (i + (l % 2) * 0.5) / n * TAU + sr(-0.2, 0.2), d = V(Math.cos(a), sr(-0.42, -0.2) + k * 0.6, Math.sin(a)).normalize(), R = V(-Math.sin(a), sr(-0.3, 0.3), Math.cos(a)).normalize(); card(V(Math.cos(a) * 0.05, y, Math.sin(a) * 0.05), d, R, r * sr(0.88, 1.1), r * 0.85, V(d.x * 0.6, 0.9, d.z * 0.6), 0.2 + k * 0.5, 0.5); } }
  else {
    const mid = V(0, h + 0.9, 0), tips = [], limb = (a, b, r0, r1) => { const d = b.clone().sub(a), L = d.length(), g = cyl(r1, r0, L, near ? 7 : 4).toNonIndexed(); g.translate(0, L / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(a.x, a.y, a.z); G.push(part(g, bark, { rough: 0.95, shade: 0.2 })); };
    for (let i = 0; i < 8; i++) { const a = i * 2.4 + sr(-0.3, 0.3), y = 1.75 + i * 0.27, r = sr(1.15, 1.75) * (1 - i * 0.05), A = V(Math.sin(y * 0.9) * 0.16, y, 0), B = V(Math.cos(a) * r, y + sr(0.75, 1.35), Math.sin(a) * r); limb(A, B, 0.085, 0.035); tips.push(B); for (let k = 0; k < 2; k++) { const C = B.clone().lerp(A, 0.35).add(V(sr(-0.8, 0.8), sr(0.4, 1.0), sr(-0.8, 0.8))); if (near) limb(B.clone().lerp(A, 0.45), C, 0.04, 0.015); tips.push(C); } } tips.push(V(0.1, h + 1.7, 0), V(-0.4, h + 1.3, 0.4), V(0.5, h + 1.2, -0.3));
    for (const t of tips) for (let k = 0; k < (near ? 8 : 3); k++) { const d = V(sr(-1, 1), sr(-0.45, 1), sr(-1, 1)).normalize().addScaledVector(t.clone().sub(mid).normalize(), 0.6).normalize(), R = V(sr(-1, 1), sr(-1, 1), sr(-1, 1)).cross(d).normalize(), l = sr(0.95, 1.4) * (near ? 1 : 1.5), p = t.clone().addScaledVector(d, -0.25 * l), n = t.clone().add(d).sub(mid).normalize(); card(p, d, R, l, l, n, clamp(0.35 + n.y * 0.35 + (t.y - h) * 0.12, 0, 1), 0); }
  }
  for (const q of G) q.attributes.surf.array.fill(0);
  const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', pos], ['normal', nor], ['color', col], ['surf', sf]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('tex', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(-1), 1));
  const out = merge([...G, g]), N = out.attributes.position.count, U = new Float32Array(N * 2).fill(0.012), k0 = N * 2 - uv.length; U.set(uv, k0); out.setAttribute('uv', new THREE.BufferAttribute(U, 2)); return out;
}
function foliage(scene) {
  const spots = [[], [], []], put = (k, x, z, s) => spots[k].push([x, height(x, z) - 0.05, z, s]);
  for (const [k, x, z, s] of [[1, -12.5, -13, 1.05], [0, -32, -12, 1.2], [1, -30, -27, 1.15], [0, -11, -28, 1.1], [0, 8, 14, 1], [1, 13.5, 31, 1.2], [0, 28, 28, 1.1], [1, 21, 24.5, 0.9], [0, -16, 13, 1], [1, -34, 21, 1.2], [0, -11, 32, 1.1], [2, 34, -24, 1.2], [2, 4.5, -23, 1.1], [2, 37, 14.5, 1], [2, -38, 6.8, 1.1], [1, 34, -9.5, 0.95], [2, -4, -36, 1.2], [0, 2.5, -14, 0.9], [2, 11, 48, 1.1], [1, -9, 53.5, 1], [2, -20, 60, 1.2], [0, 20, 69, 1], [1, 11, 95, 1.1], [2, -21, 91.5, 1.1], [2, 22, 82, 1.2], [0, -9.5, 95.5, 1]]) { put(k, x, z, s); colliders.push({ x, z, r: 0.34 * s, y0: 0, y1: 5 }); }
  for (let i = 0, k = 0; i < 1200 && k < 250; i++) { const a = sr(0, TAU), m = sr() < 0.38, r = (m ? 32 : 52) + Math.pow(sr(), 1.3) * 34, x = Math.cos(a) * r, z = Math.sin(a) * r + (m ? 76 : 0); if (edge(x, z) > 6 && !onRoad(x, z, 3)) k++, put(sr() < 0.45 ? 2 : sr() < 0.55 ? 0 : 1, x, z, sr(1.1, 1.9)); }
  const mat = leafMat(swayMat(THREE.DoubleSide)), o = new THREE.Object3D();
  const geos = [true, false].map(n => [0, 1, 2].map(k => treeGeo(k, n))), near = t => edge(t[0], t[2]) < 8; // only trees inside the map cast shadows
  for (const inside of [true, false]) spots.forEach((all, k) => {
    const list = all.filter(t => near(t) === inside), im = new THREE.InstancedMesh(geos[inside ? 0 : 1][k], mat, list.length), c = new THREE.Color();
    list.forEach(([x, y, z, s], i) => { o.position.set(x, y, z); o.rotation.set(0, sr(0, TAU), 0); o.scale.set(s, s * sr(0.9, 1.15), s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setHSL(0, 0, sr(0.8, 1))); });
    im.castShadow = im.receiveShadow = inside; scene.add(im);
  });
  // grass, split into tiles so off-screen tiles are skipped
  const p = [], n = [], cc = [], sf = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + 0.3, x = Math.cos(a) * 0.13 * (i ? 1 : 0), z = Math.sin(a) * 0.13 * (i ? 1 : 0), h = 0.24 + 0.09 * ((i * 7) % 4), w = 0.02, lx = Math.cos(a) * 0.12, lz = Math.sin(a) * 0.12, tx = -Math.sin(a) * w, tz = Math.cos(a) * w;
    const A = [x - tx, 0, z - tz], B = [x + tx, 0, z + tz], C = [x + lx * 0.35 - tx * 0.8, h * 0.6, z + lz * 0.35 - tz * 0.8], D = [x + lx * 0.35 + tx * 0.8, h * 0.6, z + lz * 0.35 + tz * 0.8], E = [x + lx, h, z + lz];
    for (const v of [A, B, D, A, D, C, C, D, E]) { p.push(...v); n.push(lx * 1.2, 1, lz * 1.2); const f = 0.62 + v[1] * 1.5; cc.push(f, f, f * 0.85); sf.push(v[1] * 2.6, v[1] * 2.6, 0); }
  }
  const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', p], ['normal', n], ['color', cc], ['surf', sf]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); g.normalizeNormals();
  const T = 7, S = 100 / T, gm = swayMat(THREE.DoubleSide), c = new THREE.Color(), grass = [];
  for (let a = 0; a < T; a++) for (let b = 0; b < 11; b++) {
    const list = [];
    for (let i = 0; i < 620; i++) { const x = -50 + (a + sr()) * S, z = -50 + (b + sr()) * S; if (edge(x, z) > 5 || inside(x, z) || onRoad(x, z, 0.1) || onPad(x, z, 0.3) || noise2(x * 0.16 + 40, z * 0.16) > 0.8 || colliders.some(k => k.y0 < 0.5 && (k.r ? Math.hypot(x - k.x, z - k.z) < k.r * 0.8 : inBox(k, x, z, 0)))) continue; list.push([x, z]); }
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(g, gm, list.length);
    list.forEach(([x, z], i) => { o.position.set(x, height(x, z), z); o.rotation.set(0, sr(0, TAU), 0); const s = sr(0.75, 1.5); o.scale.set(s * 1.25, s, s * 1.25); o.updateMatrix(); im.setMatrixAt(i, o.matrix); groundCol(x, z, c); c.multiplyScalar(1.2).offsetHSL(sr(-0.02, 0.02), 0.03, sr(-0.02, 0.05)); im.setColorAt(i, c); });
    im.receiveShadow = true; scene.add(im); grass.push(im);
  }
  return grass;
}

/* ---------- sky ---------- */
function sky(sun) {
  return new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uS: { value: SUN }, uNight: mood.uNight, uBolt: mood.uBolt, uT: wind.uT, uK: { value: sun } },
    vertexShader: 'varying vec3 vD; void main(){vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vD; uniform vec3 uS; uniform float uT,uK,uNight,uBolt;${NOISE}
      float fb(vec3 p){return vn(p)*.5+vn(p*2.1)*.27+vn(p*4.3)*.15+vn(p*8.7)*.08;}
      vec3 night(vec3 d,float h,float s){
        vec3 c=mix(vec3(.0085,.0135,.021),vec3(.0022,.0045,.012),smoothstep(0.,.55,h));
        vec3 q=d*170., id=floor(q); float r=h3(id*.731+4.); vec3 f=fract(q)-.5; c+=vec3(.7,.8,1.)*step(.9965,r)*smoothstep(.32,.0,length(f))*smoothstep(.05,.3,h)*uK*.8;
        float m=smoothstep(.9989,.9992,s); c+=uK*m*vec3(1.5,1.6,1.7)*(.55+.6*vn(d*60.)); c+=vec3(.10,.14,.20)*pow(s,24.)*.5+vec3(.2,.26,.34)*pow(s,350.);
        if(d.y>.01){ vec2 v=d.xz/(d.y+.2); float n=fb(vec3(v*1.3+uT*.012,uT*.01)); float a=smoothstep(.40,.64,n)*smoothstep(.01,.12,d.y); c=mix(c,vec3(.007,.0105,.017)+vec3(.13,.17,.23)*pow(s,9.)*(1.2-n)+uBolt*vec3(.32,.40,.56)*n*(1.3-h),a*.93); }
        return c; }
      void main(){ vec3 d=normalize(vD); float h=max(d.y,0.), s=max(dot(d,uS),0.);
        if(uNight>.5) gl_FragColor=vec4(night(d,h,s),1.); else {
        vec3 c=mix(vec3(1.,.55,.30),vec3(.36,.52,.80),smoothstep(0.,.32,h)); c=mix(c,vec3(.07,.19,.50),smoothstep(.22,.95,h));
        c+=vec3(1.,.42,.12)*pow(s,5.)*.35;
        if(d.y>.015){ vec2 q=d.xz/(d.y+.16); vec3 p=vec3(q*1.15+uT*.004,uT*.006); float n=fb(p), n2=fb(p+vec3(uS.xz*.22,0.));
          float a=smoothstep(.50,.66,n)*smoothstep(.015,.14,d.y); float lit=clamp((n-n2)*5.+.55,0.,1.);
          c=mix(c,mix(vec3(.50,.36,.52),vec3(1.25,.90,.66),lit)+pow(s,8.)*.5,a*.88); }
        c+=uK*(vec3(1.,.8,.5)*6.*smoothstep(.9988,.9994,s)+vec3(1.,.6,.3)*pow(s,120.)*.8);
        if(d.y<0.) c=mix(c,vec3(.34,.30,.20),smoothstep(0.,-.12,d.y));
        gl_FragColor=vec4(c,1.); }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
}

// Soft glowing cone along +Z, for light seen in mist
export const hazeCone = (r, l) => new THREE.CylinderGeometry(r, 0.06, l, 28, 1, true).translate(0, l / 2, 0).rotateX(Math.PI / 2);
export const hazeMat = (c, k) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new THREE.Color(c) }, uK: { value: k } },
  vertexShader: 'varying vec2 vU; varying vec3 vN,vP; void main(){ vU=uv; vN=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); vP=p.xyz; gl_Position=projectionMatrix*p; }',
  fragmentShader: 'uniform vec3 uC; uniform float uK; varying vec2 vU; varying vec3 vN,vP; void main(){ float f=clamp(abs(dot(vN,vP))/max(1e-5,length(vN)*length(vP)),0.,1.); float a=pow(f,2.2)*pow(clamp(1.-vU.y,0.,1.),1.7)*smoothstep(0.,.05,vU.y)*smoothstep(.4,1.6,length(vP)); gl_FragColor=vec4(uC*a*uK,1.); }' });

// Joins everything built so far into the current map's group, in blocks, so the camera and flashlight only draw what they can see
function bake(mat) {
  const tiles = {}, root = map.group; for (const g of parts) { g.computeBoundingSphere(); const s = g.boundingSphere, k = s.radius > 20 ? 'big' : Math.floor(s.center.x / 20) + ',' + Math.floor(s.center.z / 20); (tiles[k] ||= []).push(g); }
  for (const k in tiles) { const st = new THREE.Mesh(merge(tiles[k]), mat); st.castShadow = k !== 'big'; st.receiveShadow = true; root.add(st); if (k !== 'big') map.far.push(st); }
  for (const m of signs) root.add(m); parts.length = signs.length = 0;
}
function barrelMeshes(mat) {
  const bg = merge([part(lathe([[0, 0], [0.33, 0], [0.34, 0.04], [0.32, 0.07], [0.32, 0.34], [0.35, 0.37], [0.32, 0.4], [0.32, 0.68], [0.35, 0.71], [0.32, 0.74], [0.32, 1.0], [0.34, 1.03], [0.31, 1.06], [0.3, 1.02], [0, 1.02]], 20), 0xd2281e, { rough: 0.4, metal: 0.3, tex: 2 }), part(cyl(0.325, 0.325, 0.18, 20), 0xffd23c, { p: [0, 0.54, 0], shade: 0 }), part(cyl(0.05, 0.05, 0.05, 8), 0x444448, { p: [0.15, 1.04, 0] })]);
  for (const b of barrels) { b.mesh = new THREE.Mesh(bg, mat); b.mesh.position.set(b.x, 0, b.z); b.mesh.castShadow = b.mesh.receiveShadow = true; map.group.add(b.mesh); }
}
const balls = L => { for (const q of L) { if (q.isInstancedMesh) q.computeBoundingSphere(); else q.geometry.computeBoundingSphere(); q.userData.ball = q.isInstancedMesh ? q.boundingSphere : q.geometry.boundingSphere; } };
// What the other map files build with
export const kit = { add, at, solid, post, lampAt, sign, wallRun, tint, bake, barrelMeshes, balls, tex: t => { TX = t; }, yaw, get crate() { return crate; }, get sandbags() { return sandbags; }, get barrier() { return barrier; }, get car() { return car; } };

export function buildWorld(scene, renderer) {
  scene.fog = new THREE.FogExp2(0xd99a78, 0.0088);
  const s = sky(1); s.frustumCulled = false; s.renderOrder = -1; scene.add(s);
  const env = new THREE.Scene(); env.add(sky(0)); const pm = new THREE.PMREMGenerator(renderer), envs = [0, 1].map(n => { mood.uNight.value = n; SUN.copy(DIRS[n]); return pm.fromScene(env, 0.03, 1, 1000).texture; }); mood.uNight.value = 0; SUN.copy(DIRS[0]); scene.environment = envs[0];
  const sun = new THREE.DirectionalLight(0xffc98c, 4.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 }); sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0004;
  const hemi = new THREE.HemisphereLight(); scene.add(sun, sun.target, hemi);

  const top = scene; scene = map.group = new THREE.Group(); top.add(scene); layout();
  const mat = paintMat({ wet: 1 });
  bake(mat);

  // terrain
  const g = new THREE.PlaneGeometry(260, 336, 200, 258).rotateX(-Math.PI / 2).translate(0, 0, 38), p = g.attributes.position, c = new THREE.Color(), col = new Float32Array(p.count * 3), sf = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, onRoad(x, z, 2.5) && edge(x, z) > 2 ? -0.1 : height(x, z) - 0.02); groundCol(x, z, c); col.set([c.r, c.g, c.b], i * 3); sf[i * 3 + 1] = 0.96; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('surf', new THREE.BufferAttribute(sf, 3)); g.setAttribute('tex', new THREE.BufferAttribute(new Float32Array(p.count).fill(4), 1)); g.computeVertexNormals();
  const t = new THREE.Mesh(g, paintMat({ rim: 0, bump: 0.03, freq: 0.8, wet: 0.45 })); t.receiveShadow = true; scene.add(t);

  const hills = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  // far mountains in two hazy layers
  for (const [r, h, c1, c2] of [[190, 42, 0x7a6a80, 0xb98a86], [250, 70, 0xa08aa0, 0xe0a898]]) {
    const pos = [], cl = [], a = new THREE.Color(c1), b = new THREE.Color(c2), n = 90;
    for (let i = 0; i < n; i++) { const q = k => { const t = k % n, x = Math.cos(t / n * TAU) * r, z = Math.sin(t / n * TAU) * r; return [x, h * (0.25 + 0.55 * noise2(t * 0.31 + r, 2) + 0.35 * noise2(t * 0.9, r)), z]; }, A = q(i), B = q(i + 1); for (const [v, k] of [[A, 1], [[A[0], -8, A[2]], 0], [B, 1], [B, 1], [[A[0], -8, A[2]], 0], [[B[0], -8, B[2]], 0]]) { pos.push(...v); const m = k ? a : b; cl.push(m.r, m.g, m.b); } }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    scene.add(new THREE.Mesh(mg, hills));
  }
  const grass = map.grass = foliage(scene);

  barrelMeshes(mat); // separate, because they explode
  buildGrid();

  // night extras: hazy cones under the lamps and falling rain
  const extras = new THREE.Group(), cones = new THREE.Group(); extras.visible = cones.visible = false; top.add(extras); scene.add(cones);
  const cm = hazeMat(0xffb066, 0.075), cg = hazeCone(2.6, 5); for (const l of lamps) if (l.cone) { const m = new THREE.Mesh(cg, l.k ? cm.clone() : cm); m.position.copy(l.p); m.rotation.x = Math.PI / 2; m.renderOrder = 4; l.mesh = l.k ? m : null; cones.add(m); }
  const n = 2600, rp = new Float32Array(n * 6), re = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const x = sr(0, 26), y = sr(0, 13), z = sr(0, 26); rp.set([x, y, z, x, y, z], i * 6); re[i * 2 + 1] = 1; }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('end', new THREE.BufferAttribute(re, 1));
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: mood.uTime, uRoof: mood.uRoof }, vertexShader: `${ROOFFN} attribute float end; uniform float uTime; varying float vA; void main(){ vec3 c=cameraPosition, p=position; p.y-=uTime*15.; p.x+=uTime*1.2; p=mod(p-c,vec3(26.,13.,26.))+c-vec3(13.,6.,13.); p.y+=end*.42; p.x-=end*.034; float d=length(p.xz-c.xz); vA=(.25+.75*end)*smoothstep(13.,7.,d)*smoothstep(.6,2.,d)*step(.05,p.y)*(1.-${ROOFED('p.xz')}*step(p.y,4.6)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(vec3(.42,.52,.62)*vA*.20,1.); }' })); rain.frustumCulled = false; rain.renderOrder = 6; extras.add(rain);

  function setMood(night) {
    const n = night ? 1 : 0; mood.uNight.value = n; SUN.copy(DIRS[n]); top.environment = envs[n]; top.environmentIntensity = night ? map.env ?? 1.5 : 0.55; extras.visible = cones.visible = night;
    top.fog.color.setHex(night ? map.fog?.[0] ?? 0x151d26 : 0xd99a78); top.fog.density = night ? map.fog?.[1] ?? 0.021 : 0.0088; hills.color.setRGB(...(night ? [0.012, 0.018, 0.03] : [1, 1, 1]));
    sun.color.setHex(night ? 0x8fb2ff : 0xffc98c); sun.intensity = night ? 0.85 : 4.2; sun.shadow.autoUpdate = !night; hemi.color.setHex(night ? 0x46689c : 0x9fc4ff); hemi.groundColor.setHex(night ? 0x1a1a18 : 0x6a5a30); hemi.intensity = night ? map.hemi ?? 0.42 : 0.9;
  }
  balls([...map.far, ...grass]);
  function cull(p, night) { // what the fog hides anyway is not drawn
    for (const q of map.far) { const b = q.userData.ball; q.visible = Math.hypot(b.center.x - p.x, b.center.z - p.z) - b.radius < (night ? 78 : 130); }
    for (const q of map.grass) { const b = q.userData.ball; q.visible = Math.hypot(b.center.x - p.x, b.center.z - p.z) - b.radius < (night ? 52 : 70); }
  }
  return { sun, grass, sky: s, mat, setMood, cull };
}
