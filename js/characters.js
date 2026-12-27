// Hero, zombies and guns. Each character is one skinned mesh, painted and rigged in code.
import * as THREE from 'three';
import { part, merge, box, rbox, cyl, cap, ball, lathe, cone, torus, extrude, sculpt, paintMat, smooth, clamp, noise2 } from './util.js';

// Models face +Z, so their own right hand is on -X. [name, parent, x, y, z] in metres from the parent.
const BONES = [['hips', -1, 0, 0.93, 0], ['spine', 0, 0, 0.12, 0], ['chest', 1, 0, 0.2, 0], ['head', 2, 0, 0.29, 0.01], ['jaw', 3, 0, 0.07, 0.03],
  ['armL', 2, 0.225, 0.16, 0], ['foreL', 5, 0, -0.27, 0], ['handL', 6, 0, -0.26, 0], ['armR', 2, -0.225, 0.16, 0], ['foreR', 8, 0, -0.27, 0], ['handR', 9, 0, -0.26, 0],
  ['legL', 0, 0.105, -0.03, 0], ['shinL', 11, 0, -0.42, 0], ['footL', 12, 0, -0.41, 0], ['legR', 0, -0.105, -0.03, 0], ['shinR', 14, 0, -0.42, 0], ['footR', 15, 0, -0.41, 0]];
const I = {}; BONES.forEach((b, i) => I[b[0]] = i);
const BP = BONES.map(() => new THREE.Vector3()); BONES.forEach((b, i) => { BP[i].set(b[2], b[3], b[4]); if (b[1] >= 0) BP[i].add(BP[b[1]]); });
const UP = 0.27, LO = 0.26;

class Model {
  constructor() { this.g = []; }
  // Rigid part, in the bone's own space
  on(bone, geo, color, o = {}) { const i = I[bone]; return this.skin(part(geo, color, o).translate(BP[i].x, BP[i].y, BP[i].z), () => [i, 1, i, 0]); }
  both(bone, make, color, o = {}) { // mirrored to L and R
    for (const s of [1, -1]) this.on(bone + (s > 0 ? 'L' : 'R'), make(), color, { ...o, p: [(o.p?.[0] || 0) * s, o.p?.[1] || 0, o.p?.[2] || 0], r: [o.r?.[0] || 0, (o.r?.[1] || 0) * s, (o.r?.[2] || 0) * s] });
  }
  // Limb with a soft bend at the middle joint. pts are [radius, y] from bottom to top, y from the upper bone
  limb(a, b, pts, color, o = {}) {
    const p = BP[I[a]], j = BP[I[b]].y, w = o.w ?? 0.06, ia = I[a], ib = I[b];
    const g = part(o.sculpt ? sculpt(lathe(pts, 14), o.sculpt) : lathe(pts, 14), color, { ...o, p: [0, 0, 0] }).translate(p.x, p.y, p.z);
    return this.skin(g, (x, y) => { const t = smooth(j - w, j + w, y); return [ia, t, ib, 1 - t]; });
  }
  torso(geo, color, o = {}) {
    return this.skin(part(geo, color, o), (x, y) => y < 1.05 ? [I.spine, smooth(0.93, 1.03, y), I.hips, 1 - smooth(0.93, 1.03, y)] : [I.chest, smooth(1.08, 1.24, y), I.spine, 1 - smooth(1.08, 1.24, y)]);
  }
  skin(g, fn) {
    const p = g.attributes.position, n = p.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const [a, wa, b, wb] = fn(p.getX(i), p.getY(i), p.getZ(i)); si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = wa; sw[i * 4 + 1] = wb; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); this.g.push(g); return this;
  }
  build() { return merge(this.g); }
}
export function spawnRig(geo, mat) {
  const bones = BONES.map(b => { const o = new THREE.Bone(); o.name = b[0]; o.position.set(b[2], b[3], b[4]); return o; });
  BONES.forEach((b, i) => { if (b[1] >= 0) bones[b[1]].add(bones[i]); });
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7); mesh.castShadow = mesh.receiveShadow = true;
  const B = {}; bones.forEach(b => B[b.name] = b);
  return { mesh, B, bones };
}
const headShape = (jaw = 0.72, brow = 0) => sculpt(ball(0.135, 30), v => {
  const y = v.y / 0.135; v.y *= 1.2; v.z *= 1.06;
  if (y < 0) { const k = 1 - (1 - jaw) * Math.pow(-y, 1.4); v.x *= k; if (v.z > 0) v.z *= 1 - 0.12 * -y; else v.z *= 1 - 0.35 * -y; }
  if (v.z > 0.05) { const e = Math.exp(-((Math.abs(v.x) - 0.05) ** 2 + (v.y - 0.012) ** 2) / 0.0009); v.z -= e * (0.022 + brow); v.z += Math.exp(-((v.y - 0.05) ** 2) / 0.0006) * 0.008; }
});
const torsoShape = (w, c, sh, dz = 0.7, belly = 0) => sculpt(lathe([[0, 0.86], [w * 0.95, 0.87], [w, 0.96], [w * 0.98, 1.04], [c * 0.95, 1.18], [c, 1.3], [sh, 1.4], [sh * 0.72, 1.455], [0.085, 1.49], [0.07, 1.54]], 22), v => {
  v.z *= dz; if (v.y > 1.1 && v.y < 1.42 && v.z > 0) v.z += 0.02 * Math.exp(-((Math.abs(v.x) - 0.09) ** 2) / 0.004); if (belly && v.z > 0) v.z += belly * Math.exp(-((v.y - 1.05) ** 2) / 0.014) * Math.max(0, 1 - Math.abs(v.x) * 3);
});
function hand(m, side, c, claws) {
  const s = side === 'L' ? 1 : -1, b = 'hand' + side;
  m.on(b, rbox(0.055, 0.1, 0.095, 0.025, 2), c, { p: [0, -0.05, 0] });
  for (let i = 0; i < 4; i++) {
    const z = 0.036 - i * 0.024;
    if (claws) { m.on(b, cap(0.0125, 0.055, 6), c, { p: [-s * 0.005, -0.12, z * 1.25], r: [-z * 5, 0, -s * 0.2] }); m.on(b, cap(0.011, 0.045, 6), c, { p: [-s * 0.026, -0.17, z * 1.5], r: [-z * 5, 0, -s * 0.55] }); m.on(b, cone(0.009, 0.05, 5), 0x2c2a22, { p: [-s * 0.05, -0.205, z * 1.6], r: [Math.PI, 0, s * 0.8] }); }
    else { m.on(b, cap(0.0135, 0.035, 6), c, { p: [-s * 0.008, -0.108, z], r: [0, 0, -s * 0.35] }); m.on(b, cap(0.0125, 0.032, 6), c, { p: [-s * 0.04, -0.115, z], r: [0, 0, -s * 1.7] }); }
  }
  m.on(b, cap(0.015, 0.045, 6), c, { p: [-s * 0.02, -0.055, 0.06], r: [-0.6, 0, -s * 0.5] });
}
function boots(m, c, sole, lace) {
  m.both('foot', () => sculpt(rbox(0.115, 0.11, 0.28, 0.045, 3), v => { if (v.z > 0.04) v.y -= (v.z - 0.04) * 0.3 * (v.y > 0 ? 1 : 0); }), c, { p: [0, -0.005, 0.05], rough: 0.65 });
  m.both('foot', () => rbox(0.13, 0.035, 0.31, 0.015, 2), sole, { p: [0, -0.055, 0.052], rough: 0.9 });
  m.both('shin', () => lathe([[0.066, -0.4], [0.07, -0.33], [0.076, -0.26], [0.07, -0.24]], 14), c, { rough: 0.65 });
  for (let i = 0; i < 3; i++) m.both('foot', () => rbox(0.07, 0.01, 0.012, 0.004), lace, { p: [0, 0.05 - i * 0.012, 0.055 + i * 0.03] });
}
const LEG = (k = 1) => [[0.05 * k, -0.76], [0.058 * k, -0.72], [0.068 * k, -0.6], [0.066 * k, -0.48], [0.07 * k, -0.42], [0.082 * k, -0.3], [0.098 * k, -0.12], [0.102 * k, 0], [0.07 * k, 0.07]];
const ARM = (k = 1) => [[0.031 * k, -0.52], [0.036 * k, -0.46], [0.047 * k, -0.36], [0.043 * k, -0.28], [0.05 * k, -0.2], [0.058 * k, -0.09], [0.066 * k, 0], [0.045 * k, 0.06], [0, 0.075]];

export function heroGeo() {
  const m = new Model(), skin = 0xc98a62, jacket = 0xf08a24, vest = 0x2b3238, pants = 0x3c5166, hair = 0x3a2418, strap = 0x8a6a42;
  m.torso(torsoShape(0.148, 0.205, 0.17), jacket, { shade: 0.25 });
  m.torso(sculpt(lathe([[0.158, 1.0], [0.168, 1.03], [0.205, 1.16], [0.222, 1.3], [0.19, 1.385], [0.15, 1.41]], 22), v => { v.z *= 0.76; }), vest, { rough: 0.7, shade: 0.2 });
  for (const s of [-1, 1]) {
    m.torso(rbox(0.05, 0.16, 0.22, 0.02, 2), vest, { p: [s * 0.115, 1.42, 0], r: [0, 0, s * -0.25] }); m.torso(rbox(0.092, 0.11, 0.05, 0.018, 2), strap, { p: [s * 0.075, 1.12, 0.155], r: [-0.1, s * 0.2, 0] }); m.torso(rbox(0.096, 0.035, 0.055, 0.012), 0x6b5030, { p: [s * 0.075, 1.17, 0.16], r: [-0.1, s * 0.2, 0] });
  }
  m.torso(rbox(0.09, 0.05, 0.03, 0.01), 0xf5d13c, { p: [0.08, 1.3, 0.175], glow: 0.2 }); m.torso(rbox(0.05, 0.1, 0.035, 0.012, 2), 0x16181b, { p: [-0.1, 1.31, 0.17] }); m.torso(cap(0.006, 0.1, 6), 0x16181b, { p: [-0.115, 1.41, 0.165] });
  // backpack and bedroll
  m.torso(rbox(0.29, 0.34, 0.15, 0.055, 3), 0x3f7f78, { p: [0, 1.24, -0.215], rough: 0.85 }); m.torso(rbox(0.3, 0.13, 0.17, 0.05, 3), 0x4e978f, { p: [0, 1.39, -0.21] }); m.torso(rbox(0.21, 0.14, 0.06, 0.025, 2), 0x356b65, { p: [0, 1.17, -0.3] });
  for (const s of [-1, 1]) { m.torso(rbox(0.025, 0.24, 0.012, 0.004), strap, { p: [s * 0.075, 1.34, -0.302] }); m.torso(rbox(0.034, 0.026, 0.02, 0.005), 0xd8b04a, { p: [s * 0.075, 1.29, -0.31], metal: 0.9, rough: 0.3 }); m.torso(cap(0.035, 0.12), 0x9fb7bd, { p: [s * 0.175, 1.18, -0.2], metal: 0.4, rough: 0.35 }); }
  m.torso(cap(0.068, 0.3, 14), 0xd9483b, { p: [0, 1.5, -0.2], r: [0, 0, 1.57], shade: 0.3 }); for (const s of [-1, 1]) m.torso(torus(0.07, 0.011, 16), strap, { p: [s * 0.1, 1.5, -0.2], r: [0, 1.57, 0] });
  m.on('hips', sculpt(lathe([[0, -0.13], [0.1, -0.12], [0.158, -0.03], [0.155, 0.05], [0.15, 0.09]], 20), v => { v.z *= 0.8; }), pants);
  m.on('hips', sculpt(torus(0.153, 0.02, 22).rotateX(1.57), v => { v.z *= 0.8; v.y *= 1.3; }), 0x5b3a20, { p: [0, 0.07, 0] }); m.on('hips', rbox(0.06, 0.05, 0.02, 0.008), 0xd8b04a, { p: [0, 0.07, 0.135], metal: 0.9, rough: 0.3 });
  m.on('hips', rbox(0.06, 0.1, 0.1, 0.02, 2), strap, { p: [0.17, 0.02, 0.02] }); for (const x of [-0.08, -0.135]) m.on('hips', ball(0.034, 12), 0x55703c, { p: [x, 0.02, 0.13], rough: 0.5 });
  m.limb('legL', 'shinL', LEG(1.08), pants); m.limb('legR', 'shinR', LEG(1.08), pants);
  m.both('leg', () => rbox(0.05, 0.15, 0.13, 0.02, 2), 0x34475a, { p: [0.085, -0.2, 0] });
  m.both('shin', () => sculpt(rbox(0.12, 0.15, 0.06, 0.028, 3), v => { v.z -= v.x * v.x * 5; }), 0x23272b, { p: [0, 0.0, 0.062], rough: 0.5 });
  boots(m, 0x6b4529, 0x26211d, 0xe8d9b8);
  m.limb('armL', 'foreL', ARM(1.16).map(p => [p[0] + (p[1] < -0.3 ? 0.004 : 0.002), p[1]]), jacket); m.limb('armR', 'foreR', ARM(1.16).map(p => [p[0] + (p[1] < -0.3 ? 0.004 : 0.002), p[1]]), jacket);
  m.both('fore', () => cyl(0.05, 0.044, 0.045, 14), vest, { p: [0, -0.215, 0] }); m.both('arm', () => sculpt(ball(0.078, 14), v => { v.y *= 0.9; }), 0xf7a04a, { p: [0.01, -0.005, 0] }); m.on('armL', rbox(0.012, 0.07, 0.07, 0.004), 0xf5efe0, { p: [0.078, -0.1, 0] });
  hand(m, 'L', 0x33373c); hand(m, 'R', 0x33373c);
  // head
  m.on('chest', cyl(0.056, 0.066, 0.14, 14), skin, { p: [0, 0.255, 0.005] }); m.on('chest', sculpt(torus(0.082, 0.034, 18).rotateX(1.57), v => { v.y += v.z * -0.3; }), 0xd9483b, { p: [0, 0.225, 0.01], shade: 0.35 }); m.on('chest', cone(0.075, 0.13, 4), 0xd9483b, { p: [0, 0.165, 0.115], r: [3.35, 0, 0] });
  m.on('head', headShape(0.78), skin, { p: [0, 0.14, 0], shade: 0.18, rough: 0.6 });
  for (const s of [-1, 1]) {
    m.on('head', ball(0.024, 14), 0xffffff, { p: [s * 0.05, 0.152, 0.112], s: [1.15, 0.85, 0.6], shade: 0, rough: 0.2 }); m.on('head', ball(0.0125, 10), 0x2f6fa8, { p: [s * 0.048, 0.152, 0.125], s: [1, 1, 0.5], shade: 0, rough: 0.1 }); m.on('head', ball(0.0065, 8), 0x0c0c10, { p: [s * 0.048, 0.152, 0.131], s: [1, 1, 0.5], shade: 0, rough: 0.05 });
    m.on('head', rbox(0.055, 0.015, 0.022, 0.006, 2), hair, { p: [s * 0.052, 0.19, 0.128], r: [0, s * 0.3, s * -0.12] }); m.on('head', ball(0.03, 12), skin, { p: [s * 0.134, 0.14, -0.005], s: [0.45, 1.1, 0.8] });
  }
  m.on('head', sculpt(cone(0.024, 0.062, 8), v => { if (v.z < 0) v.z *= 0.2; }), 0xd39670, { p: [0, 0.128, 0.128], r: [-0.12, 0, 0] }); m.on('head', rbox(0.06, 0.014, 0.012, 0.005, 2), 0x9a5244, { p: [0, 0.066, 0.12] });
  m.on('head', sculpt(ball(0.139, 26), v => { v.y *= 1.19; if (v.z > 0.045 && v.y < 0.075 || v.y < -0.06) v.multiplyScalar(0.8); }), hair, { p: [0, 0.147, -0.006], rough: 0.9 });
  for (let i = 0; i < 16; i++) { const a = -0.9 + (i % 4) * 0.6, k = (i / 4) | 0; m.on('head', sculpt(ball(0.045, 9), v => { v.z *= 1.9; v.y *= 0.65; }), i % 3 ? hair : 0x50341f, { p: [Math.sin(a) * 0.09, 0.285 - k * 0.028 - Math.abs(a) * 0.025, 0.075 - k * 0.055], r: [-0.45 + k * 0.4, a * 0.6, 0] }); }
  // headset
  m.on('head', torus(0.152, 0.011, 20, Math.PI), 0x1d2024, { p: [0, 0.16, -0.01], s: [1, 1.12, 1] }); for (const s of [-1, 1]) { m.on('head', cyl(0.043, 0.043, 0.035, 16), 0x1d2024, { p: [s * 0.15, 0.14, -0.01], r: [0, 0, 1.57] }); m.on('head', cyl(0.025, 0.025, 0.04, 12), 0x39e0c8, { p: [s * 0.15, 0.14, -0.01], r: [0, 0, 1.57], glow: 0.8 }); }
  m.on('head', cap(0.005, 0.11, 6), 0x1d2024, { p: [0.12, 0.085, 0.065], r: [1.1, -0.5, 0] }); m.on('head', ball(0.012, 8), 0x1d2024, { p: [0.082, 0.063, 0.122] });
  return m.build();
}

export const TYPES = {
  walker: { hp: 100, speed: 2.1, dmg: 12, reach: 1.45, scale: 1.0, score: 100, eye: 0xffd23a, wind: 0.42 },
  runner: { hp: 65, speed: 5.0, dmg: 9, reach: 1.4, scale: 0.95, score: 150, eye: 0xff4a2a, wind: 0.26 },
  brute: { hp: 620, speed: 2.5, dmg: 34, reach: 2.3, scale: 1.55, score: 500, eye: 0xc45cff, wind: 0.62, heavy: true },
  // base: which code-made body stands in until the realistic one has loaded
  crawler: { base: 'runner', hp: 50, speed: 3.0, dmg: 7, reach: 1.35, scale: 0.98, score: 150, wind: 0.34 },
  spitter: { base: 'walker', hp: 110, speed: 2.5, dmg: 10, reach: 1.45, scale: 1.02, score: 250, wind: 0.42 },
  exploder: { base: 'brute', hp: 150, speed: 3.7, dmg: 0, reach: 0.5, scale: 1.08, score: 250, wind: 0.42 },
  boss: { base: 'brute', hp: 2800, speed: 2.6, dmg: 26, reach: 3.3, scale: 2.25, score: 5000, wind: 0.7, heavy: true, boss: true, name: 'the Titan', tip: 'Dodge its charge. Aim for the head.' },
  matron: { base: 'runner', hp: 2300, speed: 3.5, dmg: 20, reach: 2.4, scale: 1.62, score: 5000, wind: 0.45, heavy: true, boss: true, name: 'the Matron', tip: 'Her scream calls others. Move when she crouches.' },
  bloater: { base: 'brute', hp: 3100, speed: 2.0, dmg: 24, reach: 2.8, scale: 1.75, score: 5000, wind: 0.7, heavy: true, boss: true, name: 'the Bloater', tip: 'Stay out of the acid, and keep back when it falls.' }
};
export function zombieGeo(type, v = 0) {
  const m = new Model(), W = type === 'walker', R = type === 'runner', Z = type === 'brute';
  const skin = Z ? 0x7d6fa3 : R ? 0x9bb08a : [0x7fa566, 0x8fae7a][v % 2], dark = Z ? 0x4a3d6b : 0x50693f, flesh = 0xa8323c, bone = 0xeadfc4;
  const shirt = Z ? 0xd8762a : R ? 0x8a2f3a : [0xe9dfc6, 0x4f78a8][v % 2], pants = Z ? 0x39424e : R ? 0x2f343c : [0x4b5f86, 0x6b5138][v % 2], eye = TYPES[type].eye, k = Z ? 1.45 : R ? 0.88 : 1;
  m.torso(torsoShape(Z ? 0.2 : R ? 0.12 : 0.145, Z ? 0.265 : R ? 0.17 : 0.195, Z ? 0.23 : 0.165, Z ? 0.82 : 0.68, Z ? 0.1 : W ? 0.03 : 0), skin, { shade: 0.35, rough: 0.6 });
  // torn shirt with ragged hem
  const c = Z ? 0.278 : R ? 0.182 : 0.206, w = Z ? 0.225 : R ? 0.137 : 0.16;
  m.torso(sculpt(lathe([[w, 1.0], [w * 1.02, 1.05], [c * 0.96, 1.18], [c, 1.3], [c * 0.86, 1.395], [c * 0.5, 1.46]], 26), q => {
    const a = Math.atan2(q.x, q.z); if (q.y < 1.01) q.y += 0.07 * noise2(a * 3.5 + 9 + v * 4, 1) - 0.055; q.z *= Z ? 0.84 : 0.72;
    if (Z && q.z > 0) q.z += 0.1 * Math.exp(-((q.y - 1.05) ** 2) / 0.014) * Math.max(0, 1 - Math.abs(q.x) * 3); if (!Z && q.z > 0) q.z += 0.02 * Math.exp(-((Math.abs(q.x) - 0.09) ** 2) / 0.004);
  }), shirt, { shade: 0.45, rough: 0.92 });
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + v, l = 0.05 + 0.05 * noise2(i * 3.3, v); m.torso(cone(0.045 * k, l * 2, 3), shirt, { p: [Math.sin(a) * w * 1.02, 0.985 - l * 0.4, Math.cos(a) * w * (Z ? 0.86 : 0.74)], r: [Math.PI, a, 0], shade: 0.5, top: new THREE.Color(shirt).multiplyScalar(0.55) }); }
  if (!R) { // chest wound with ribs showing
    const s = v % 2 ? -1 : 1, x = s * 0.09 * k, y = 1.19, z = Z ? 0.245 : 0.142;
    m.torso(ball(0.066, 14), 0x5a1420, { p: [x, y, z - 0.028], s: [1.1 * k, 1.15, 0.6], rough: 0.25 }); for (let i = 0; i < 3; i++) m.torso(torus(0.06 * k, 0.0095, 10, 2.6), bone, { p: [x, y - 0.045 + i * 0.04, z - 0.046], r: [1.57, 0, -2.88], rough: 0.5 });
  } else { // hoodie
    m.torso(sculpt(torus(0.095, 0.045, 18).rotateX(1.57), q => { if (q.z < 0) { q.z *= 1.5; q.y -= 0.02; } }), shirt, { p: [0, 1.45, -0.02], shade: 0.4 }); m.torso(rbox(0.17, 0.08, 0.03, 0.014, 2), 0x6e2530, { p: [0, 1.08, 0.112] }); for (const s of [-1, 1]) m.torso(cap(0.006, 0.12, 6), 0xeee4d2, { p: [s * 0.035, 1.34, 0.147] }); m.torso(rbox(0.26, 0.05, 0.01, 0.004), 0xe9dfc6, { p: [0, 1.25, 0.146] });
  }
  if (Z) { // hi-vis strips, spikes of bone, a road sign for armour
    for (const s of [-1, 1]) { m.torso(rbox(0.05, 0.36, 0.02, 0.008), 0xe8ff5a, { p: [s * 0.15, 1.22, 0.235], r: [0.1, 0, 0], glow: 0.35 }); for (let i = 0; i < 3; i++) m.torso(cone(0.035, 0.16, 7), bone, { p: [s * (0.1 + i * 0.05), 1.47 - i * 0.035, -0.1], r: [-0.7, 0, -s * (0.3 + i * 0.3)] }); }
    m.torso(cyl(0.2, 0.2, 0.02, 8), 0xd62d20, { p: [0, 1.25, -0.235], r: [1.57, 0.39, 0], rough: 0.4, metal: 0.3 }); m.torso(cyl(0.215, 0.215, 0.012, 8), 0xf5f5f0, { p: [0, 1.25, -0.23], r: [1.57, 0.39, 0] }); m.torso(rbox(0.24, 0.05, 0.012, 0.004), 0xf5f5f0, { p: [0, 1.25, -0.25] });
  }
  if (W && v % 2 === 0) { m.torso(rbox(0.045, 0.24, 0.014, 0.005), 0xb3322b, { p: [0.012, 1.3, 0.158], r: [-0.06, 0, 0.12] }); m.torso(rbox(0.04, 0.035, 0.022, 0.008), 0x93261f, { p: [0, 1.425, 0.125] }); }
  m.on('hips', sculpt(lathe([[0, -0.13], [0.1 * k, -0.12], [0.155 * k, -0.03], [0.15 * k, 0.05], [0.142 * k, 0.08]], 18), q => { q.z *= Z ? 0.86 : 0.78; }), pants, { shade: 0.3 }); m.on('hips', sculpt(torus(0.146 * k, 0.017, 20).rotateX(1.57), q => { q.z *= Z ? 0.86 : 0.78; q.y *= 1.4; }), 0x3a2616, { p: [0, 0.065, 0] });
  const rag = q => { if (q.y < -0.7) { const a = Math.atan2(q.x, q.z); q.y += 0.12 * noise2(a * 2 + 5, v + 2); } };
  for (const s of ['L', 'R']) { m.limb('leg' + s, 'shin' + s, LEG(0.82 * k), skin, { shade: 0.4 }); m.limb('leg' + s, 'shin' + s, LEG(k * 1.03).slice(1).map((p, i) => i ? p : [p[0] * 1.15, p[1]]), pants, { sculpt: rag, shade: 0.5 }); }
  m.on('shinL', ball(0.05 * k, 10), skin, { p: [0, 0.01, 0.036 * k], s: [1, 1.2, 0.8] }); m.on('shinL', ball(0.026 * k, 8), flesh, { p: [0, 0.01, 0.068 * k], s: [1, 1, 0.5], rough: 0.3 });
  if (R) { boots(m, 0xe6e2d6, 0xd9433a, 0x2a2a2a); } else { boots(m, Z ? 0x8a5a2a : 0x35302c, 0x1c1a18, 0x777060); }
  for (const s of ['L', 'R']) m.limb('arm' + s, 'fore' + s, ARM(k * (Z ? 1.12 : 0.98)), skin, { shade: 0.35, rough: 0.6 });
  const slv = [[0.062 * k, -0.17], [0.066 * k, -0.1], [0.074 * k, 0], [0.05 * k, 0.07], [0, 0.085]], jag = q => { if (q.y < -0.15) q.y += 0.07 * noise2(Math.atan2(q.x, q.z) * 3, v + 7) - 0.03; };
  if (R) for (const s of ['L', 'R']) m.limb('arm' + s, 'fore' + s, ARM(k * 1.2).slice(s === 'L' ? 2 : 1), shirt, { shade: 0.35 }); else for (const s of Z ? [] : ['L', 'R']) m.limb('arm' + s, 'fore' + s, slv, shirt, { sculpt: jag, shade: 0.5 });
  if (Z) for (const s of [1, -1]) { m.on(s > 0 ? 'armL' : 'armR', ball(0.115, 16), skin, { p: [s * 0.03, -0.01, 0] }); m.on(s > 0 ? 'foreL' : 'foreR', torus(0.066, 0.018, 14), 0x8b9298, { p: [0, -0.2, 0], r: [1.57, 0, 0], metal: 0.85, rough: 0.35 }); }
  m.on('foreR', cap(0.013 * k, 0.12), bone, { p: [0, -0.12, 0.033 * k] }); m.on('foreR', sculpt(ball(0.034 * k, 10), q => { q.y *= 2.2; }), flesh, { p: [0, -0.12, 0.018 * k], rough: 0.25 });
  hand(m, 'L', dark, true); hand(m, 'R', dark, true);
  // head: sunken sockets, glowing eyes, hinged jaw with teeth
  m.on('chest', cyl(0.05 * k, 0.062 * k, 0.15, 12), skin, { p: [0, 0.25, 0.005] });
  const hs = Z ? 0.95 : 1.04, H = (g, c2, o = {}) => m.on('head', g, c2, { ...o, p: (o.p || [0, 0, 0]).map(q => q * hs), s: (Array.isArray(o.s) ? o.s : [o.s || 1, o.s || 1, o.s || 1]).map(q => q * hs) });
  H(sculpt(headShape(0.7, 0.012), q => { if (q.y < -0.055 && q.z > 0.0) q.y = -0.055 - (q.y + 0.055) * 0.05; }), skin, { p: [0, 0.145, 0], shade: 0.3, rough: 0.55 });
  for (const s of [-1, 1]) {
    H(ball(0.034, 14), 0x1c1a14, { p: [s * 0.052, 0.155, 0.098], s: [1.15, 1, 0.6], shade: 0 }); H(ball(0.0195, 12), eye, { p: [s * 0.052, 0.155, 0.113], s: [1, 0.85, 0.6], shade: 0, glow: 1.7 });
    H(rbox(0.066, 0.022, 0.035, 0.01, 2), dark, { p: [s * 0.055, 0.19, 0.117], r: [0, s * 0.35, s * 0.42] }); H(sculpt(ball(0.032, 10), q => { q.y *= 1.35; if (q.y > 0.02) q.x *= 0.6; }), skin, { p: [s * 0.137, 0.145, -0.01], s: [0.4, 1, 0.8] }); H(ball(0.03, 10), skin, { p: [s * 0.075, 0.105, 0.085], s: [1, 0.6, 0.8] });
  }
  for (const s of [-1, 1]) H(ball(0.01, 8), 0x1a1410, { p: [s * 0.011, 0.118, 0.132], s: [0.8, 1.4, 0.6], shade: 0 });
  H(rbox(0.1, 0.03, 0.05, 0.012, 2), flesh, { p: [0, 0.088, 0.085], rough: 0.3 }); for (let i = 0; i < 6; i++) H(rbox(0.013, 0.026 + (i % 3) * 0.004, 0.012, 0.004), bone, { p: [-0.036 + i * 0.0145, 0.072, 0.11 - Math.abs(i - 2.5) * 0.004], r: [0, 0, (i % 2 - 0.5) * 0.2], rough: 0.4 });
  const J = (g, c2, o = {}) => m.on('jaw', g, c2, o), jw = Z ? 1.3 : 1;
  J(sculpt(rbox(0.13 * jw, 0.045, 0.12, 0.022, 3), q => { if (q.z > 0) q.x *= 1 - q.z * 5; }), skin, { p: [0, -0.04, 0.05], shade: 0.35 }); J(rbox(0.085 * jw, 0.02, 0.08, 0.008), 0x5a1420, { p: [0, -0.017, 0.05] }); for (let i = 0; i < 6; i++) J(rbox(0.012, 0.024, 0.012, 0.004), bone, { p: [(-0.034 + i * 0.0136) * jw, -0.01, 0.098 - Math.abs(i - 2.5) * 0.006], r: [0, 0, (i % 2 - 0.5) * -0.25] });
  if (Z) for (const s of [-1, 1]) J(cone(0.018, 0.1, 7), bone, { p: [s * 0.06, 0.02, 0.09], r: [0.15, 0, -s * 0.2] });
  if (W) { // open skull and wild hair
    H(sculpt(ball(0.068, 18), q => { const n = noise2(q.x * 70 + 9, q.z * 70 + q.y * 40); q.multiplyScalar(0.93 + n * 0.16); }), 0xe0708a, { p: [0.05, 0.265, 0.0], rough: 0.25, shade: 0.35 }); H(torus(0.062, 0.013, 14), dark, { p: [0.05, 0.268, 0.0], r: [1.35, 0.35, 0] });
    for (let i = 0; i < 13; i++) { const a = i * 0.55 + 1.6; H(cone(0.03, 0.13, 5), v % 2 ? 0x3b2a20 : 0x8d8778, { p: [Math.sin(a) * 0.1 - 0.02, 0.25 - (i % 3) * 0.03, Math.cos(a) * 0.09 - 0.045], r: [Math.cos(a) * 1.5 - 0.5, 0, -Math.sin(a) * 1.7] }); }
  } else if (R) { H(sculpt(ball(0.158, 24), q => { q.y *= 1.16; if (q.z > 0.055) { q.z = 0.055; } if (q.y < -0.1) q.y = -0.1; }), shirt, { p: [0, 0.15, -0.022], shade: 0.45, rough: 0.95 }); H(sculpt(torus(0.137, 0.022, 22), q => { q.y *= 1.15; }), 0x6e2530, { p: [0, 0.15, 0.036] }); }
  else { // hard hat
    H(sculpt(ball(0.152, 24), q => { q.y = Math.max(q.y, 0) * 1.05; }), 0xf5c12e, { p: [0, 0.2, -0.005], rough: 0.35, shade: 0.15 }); H(cyl(0.185, 0.19, 0.016, 24), 0xf5c12e, { p: [0, 0.202, 0.018], rough: 0.35, shade: 0 }); H(rbox(0.035, 0.03, 0.27, 0.012, 2), 0xe0a81c, { p: [0, 0.352, -0.005], r: [0, 0, 0] }); H(cyl(0.032, 0.036, 0.03, 12), 0xfff2c0, { p: [0, 0.255, 0.14], r: [1.4, 0, 0], glow: 1.2 });
  }
  return m.build();
}

/* ---------- guns: origin at the grip, barrel along +Z ---------- */
export const SIGHT = 0.183; // height of the red dot sight's centre above the gun's origin
export function makeGuns(mat) {
  const mk = l => { const q = new THREE.Mesh(merge(l), mat); q.castShadow = true; return q; };
  const M = { metal: 0.75, rough: 0.38 }, blk = 0x2b2e33, tan = 0xc79a5b, P = part;
  const ar = new THREE.Group(), L = [];
  L.push(P(rbox(0.052, 0.085, 0.27, 0.014, 2), tan, { p: [0, 0.055, 0.075], rough: 0.5 }), P(rbox(0.046, 0.03, 0.4, 0.008), blk, { p: [0, 0.108, 0.15], ...M }));
  for (let i = 0; i < 13; i++) L.push(P(box(0.034, 0.012, 0.014), 0x3c4046, { p: [0, 0.126, -0.03 + i * 0.03], ...M }));
  L.push(P(rbox(0.056, 0.066, 0.25, 0.02, 2), blk, { p: [0, 0.06, 0.32], ...M })); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) L.push(P(rbox(0.006, 0.02, 0.036, 0.003), 0x0c0d0f, { p: [s * 0.028, 0.066, 0.235 + i * 0.054] }));
  L.push(P(cyl(0.011, 0.011, 0.2, 12), 0x43474d, { p: [0, 0.066, 0.53], r: [1.57, 0, 0], ...M }), P(cyl(0.02, 0.018, 0.075, 12), blk, { p: [0, 0.066, 0.635], r: [1.57, 0, 0], ...M }));
  L.push(P(rbox(0.036, 0.1, 0.048, 0.014, 2), blk, { p: [0, -0.02, -0.008], r: [0.3, 0, 0] }), P(torus(0.03, 0.006, 12, 3.3), blk, { p: [0, 0.012, 0.055], r: [0, 1.57, 0], s: [1, 1, 1] }), P(cyl(0.016, 0.016, 0.14, 12), blk, { p: [0, 0.065, -0.12], r: [1.57, 0, 0], ...M }), P(extrude([[0, 0.09], [0.15, 0.095], [0.15, -0.04], [0.11, -0.04], [0.06, 0.03], [0, 0.03]], 0.035, 0.008), tan, { p: [0, 0, -0.13], r: [0, 1.57, 0], rough: 0.5 }), P(rbox(0.05, 0.15, 0.022, 0.01, 2), 0x1b1c1f, { p: [0, 0.028, -0.295] }));
  L.push(P(rbox(0.044, 0.016, 0.09, 0.006), blk, { p: [0, 0.137, 0.075], ...M }), P(lathe([[0.032, -0.022], [0.0358, -0.024], [0.0365, -0.018], [0.0355, 0], [0.0365, 0.018], [0.0358, 0.024], [0.032, 0.022], [0.032, -0.022]], 40), blk, { p: [0, SIGHT, 0.077], r: [1.57, 0, 0], shade: 0, ...M }), P(rbox(0.022, 0.026, 0.05, 0.005), blk, { p: [0, 0.146, 0.077], ...M }), P(cyl(0.011, 0.011, 0.014, 12), 0x3c4046, { p: [0.04, SIGHT, 0.077], r: [0, 0, 1.57], ...M }));
  L.push(P(rbox(0.012, 0.03, 0.09, 0.004), 0xe8552a, { p: [0.03, 0.06, 0.05], glow: 0.15 }), P(rbox(0.03, 0.08, 0.034, 0.012, 2), blk, { p: [0, -0.005, 0.33] }));
  const mag = []; for (let i = 0; i < 4; i++) mag.push(P(rbox(0.032, 0.05, 0.066, 0.008), i === 3 ? tan : 0x33373d, { p: [0, -0.005 - i * 0.042, 0.115 + i * i * 0.004], r: [-i * 0.09, 0, 0], metal: 0.4, rough: 0.5 }));
  ar.add(mk(L)); ar.userData = { move: mk(mag), muzzle: new THREE.Vector3(0, 0.066, 0.69), fore: new THREE.Vector3(0.012, 0.0, 0.33), grip: new THREE.Vector3(-0.012, -0.005, -0.012) }; ar.add(ar.userData.move);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0322, 36), new THREE.MeshBasicMaterial({ color: 0x3a8fa8, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide })); lens.position.set(0, SIGHT, 0.097); ar.add(lens);

  const sg = new THREE.Group(), S = [], wood = 0x8a4a22;
  S.push(P(rbox(0.054, 0.085, 0.24, 0.018, 2), 0x34383e, { p: [0, 0.05, 0.07], ...M }), P(cyl(0.018, 0.018, 0.5, 14), 0x3c4046, { p: [0, 0.082, 0.42], r: [1.57, 0, 0], ...M }), P(cyl(0.015, 0.015, 0.42, 12), 0x3c4046, { p: [0, 0.045, 0.38], r: [1.57, 0, 0], ...M }), P(torus(0.02, 0.006, 12), blk, { p: [0, 0.082, 0.655], ...M }), P(ball(0.007, 8), 0xffd84a, { p: [0, 0.107, 0.65], glow: 2 }), P(rbox(0.03, 0.055, 0.02, 0.008), blk, { p: [0, 0.064, 0.57], ...M }));
  S.push(P(extrude([[0, 0.09], [0.06, 0.07], [0.27, 0.075], [0.28, -0.065], [0.24, -0.06], [0.1, 0.0], [0.04, -0.075], [0, -0.05]], 0.03, 0.012), wood, { p: [0, 0, 0.0], r: [0, 1.57, 0], rough: 0.4 }), P(rbox(0.056, 0.15, 0.02, 0.01, 2), 0x1b1c1f, { p: [0, 0.005, -0.295] }), P(torus(0.03, 0.006, 12, 3.3), blk, { p: [0, 0.006, 0.05], r: [0, 1.57, 0] }));
  for (let i = 0; i < 5; i++) S.push(P(cyl(0.011, 0.011, 0.05, 10), 0xd23a2c, { p: [0.036, 0.055, -0.005 + i * 0.032], rough: 0.5 }), P(cyl(0.0115, 0.0115, 0.014, 10), 0xe0b040, { p: [0.036, 0.028, -0.005 + i * 0.032], metal: 0.9, rough: 0.3 }));
  const pump = [P(rbox(0.056, 0.05, 0.17, 0.022, 3), wood, { p: [0, 0.042, 0.36], rough: 0.45 })]; for (let i = 0; i < 6; i++) pump.push(P(rbox(0.06, 0.034, 0.008, 0.003), 0x5d2f14, { p: [0, 0.04, 0.3 + i * 0.024] }));
  sg.add(mk(S)); sg.userData = { move: mk(pump), muzzle: new THREE.Vector3(0, 0.082, 0.7), fore: new THREE.Vector3(0.01, 0.0, 0.36), grip: new THREE.Vector3(-0.012, -0.005, -0.03) }; sg.add(sg.userData.move);
  ar.userData.sight = SIGHT; sg.userData.sight = 0.124;

  const pi = new THREE.Group(), K = [P(rbox(0.032, 0.036, 0.205, 0.007, 2), 0x3a3e44, { p: [0, 0.074, 0.055], ...M }), P(rbox(0.028, 0.026, 0.18, 0.006), blk, { p: [0, 0.045, 0.05], rough: 0.55 }), P(cyl(0.009, 0.009, 0.03, 12), 0x55595f, { p: [0, 0.076, 0.165], r: [1.57, 0, 0], ...M }), P(rbox(0.031, 0.105, 0.05, 0.012, 2), 0x1d1f22, { p: [0, -0.008, -0.022], r: [0.24, 0, 0], rough: 0.8 }), P(torus(0.021, 0.005, 12, 3.3), blk, { p: [0, 0.03, 0.045], r: [0, 1.57, 0] }), P(rbox(0.005, 0.012, 0.008, 0.001), 0x9aff70, { p: [0, 0.097, 0.145], glow: 2 })];
  for (const s of [-1, 1]) { K.push(P(rbox(0.008, 0.012, 0.01, 0.001), 0x15171a, { p: [s * 0.0095, 0.097, -0.035] })); for (let i = 0; i < 5; i++) K.push(P(box(0.002, 0.026, 0.004), 0x15171a, { p: [s * 0.0165, 0.076, -0.03 + i * 0.009] })); }
  pi.add(mk(K)); pi.userData = { move: mk([P(rbox(0.022, 0.1, 0.034, 0.005), 0x55595f, { p: [0, -0.02, -0.026], r: [0.24, 0, 0], ...M })]), muzzle: new THREE.Vector3(0, 0.076, 0.18), fore: new THREE.Vector3(0.012, -0.02, 0.0), grip: new THREE.Vector3(-0.012, -0.005, -0.02), sight: 0.102, hands: 'pistol', z: 0.12, pic: [9, 0.05] }; pi.add(pi.userData.move);

  const sm = new THREE.Group(), U = [P(rbox(0.05, 0.075, 0.27, 0.014, 2), 0x33383e, { p: [0, 0.055, 0.075], ...M }), P(rbox(0.044, 0.02, 0.27, 0.006), blk, { p: [0, 0.1, 0.075], ...M }), P(cyl(0.021, 0.021, 0.17, 16), 0x202327, { p: [0, 0.06, 0.29], r: [1.57, 0, 0], ...M }), P(rbox(0.036, 0.1, 0.046, 0.013, 2), blk, { p: [0, -0.02, -0.01], r: [0.24, 0, 0] }), P(torus(0.027, 0.006, 12, 3.3), blk, { p: [0, 0.012, 0.05], r: [0, 1.57, 0] }), P(rbox(0.028, 0.085, 0.032, 0.012, 2), blk, { p: [0, -0.01, 0.19] }), P(rbox(0.006, 0.03, 0.08, 0.003), 0x2f9fb8, { p: [0.027, 0.055, 0.03], glow: 0.2 }), P(rbox(0.04, 0.09, 0.016, 0.006), blk, { p: [0, 0.04, -0.235] })];
  for (const s of [-1, 1]) U.push(P(cyl(0.006, 0.006, 0.18, 8), 0x55595f, { p: [s * 0.018, 0.068, -0.145], r: [1.57, 0, 0], ...M })); for (let i = 0; i < 9; i++) U.push(P(box(0.034, 0.01, 0.012), 0x3c4046, { p: [0, 0.114, -0.04 + i * 0.028], ...M }));
  U.push(P(lathe([[0.03, -0.02], [0.034, -0.021], [0.0345, 0], [0.034, 0.021], [0.03, 0.02], [0.03, -0.02]], 40), blk, { p: [0, 0.165, 0.06], r: [1.57, 0, 0], shade: 0, ...M }), P(rbox(0.024, 0.018, 0.045, 0.004), blk, { p: [0, 0.126, 0.06], ...M }));
  sm.add(mk(U)); sm.userData = { move: mk([P(rbox(0.026, 0.2, 0.042, 0.007), 0x43484f, { p: [0, -0.075, 0.105], r: [-0.08, 0, 0], ...M })]), muzzle: new THREE.Vector3(0, 0.06, 0.38), fore: new THREE.Vector3(0.012, -0.01, 0.2), grip: new THREE.Vector3(-0.012, -0.005, -0.014), sight: 0.165, pic: [17, 0.07] }; sm.add(sm.userData.move);

  const sn = new THREE.Group(), od = 0x55603f, N = [P(rbox(0.05, 0.06, 0.3, 0.014, 2), 0x34383e, { p: [0, 0.066, 0.09], ...M }), P(rbox(0.052, 0.05, 0.42, 0.018, 2), od, { p: [0, 0.03, 0.24], rough: 0.7 }), P(cyl(0.013, 0.016, 0.52, 14), 0x3c4046, { p: [0, 0.074, 0.62], r: [1.57, 0, 0], ...M }), P(rbox(0.036, 0.036, 0.08, 0.008), blk, { p: [0, 0.074, 0.9], ...M }), P(rbox(0.036, 0.1, 0.048, 0.014, 2), od, { p: [0, -0.02, -0.01], r: [0.3, 0, 0], rough: 0.7 }), P(extrude([[0, 0.085], [0.2, 0.1], [0.2, -0.05], [0.13, -0.045], [0.06, 0.02], [0, 0.02]], 0.038, 0.008), od, { p: [0, 0, -0.08], r: [0, 1.57, 0], rough: 0.7 }), P(rbox(0.05, 0.16, 0.022, 0.01, 2), 0x1b1c1f, { p: [0, 0.025, -0.295] }), P(torus(0.03, 0.006, 12, 3.3), blk, { p: [0, 0.012, 0.055], r: [0, 1.57, 0] }), P(cyl(0.017, 0.017, 0.3, 18), blk, { p: [0, 0.148, 0.09], r: [1.57, 0, 0], ...M }), P(cyl(0.029, 0.02, 0.09, 20), blk, { p: [0, 0.148, 0.265], r: [1.57, 0, 0], ...M }), P(cyl(0.02, 0.025, 0.06, 20), blk, { p: [0, 0.148, -0.075], r: [1.57, 0, 0], ...M }), P(cyl(0.0265, 0.0265, 0.004, 20), 0x3a6fa8, { p: [0, 0.148, 0.31], r: [1.57, 0, 0], rough: 0.05, metal: 0.4 }), P(cyl(0.013, 0.013, 0.03, 12), 0x3c4046, { p: [0, 0.174, 0.09], ...M }), P(cyl(0.006, 0.006, 0.07, 8), 0x8a9097, { p: [-0.05, 0.062, 0.0], r: [0, 0, 1.1], ...M }), P(ball(0.012, 10), 0x8a9097, { p: [-0.082, 0.046, 0.0], ...M })];
  for (const z of [0.0, 0.18]) N.push(P(rbox(0.03, 0.05, 0.022, 0.005), blk, { p: [0, 0.12, z], ...M })); for (const s of [-1, 1]) N.push(P(cyl(0.007, 0.007, 0.24, 8), 0x3a3e44, { p: [s * 0.022, 0.0, 0.4], r: [1.5, 0, 0], ...M }));
  sn.add(mk(N)); sn.userData = { move: mk([P(rbox(0.034, 0.075, 0.075, 0.008), 0x2a2d31, { p: [0, -0.015, 0.125], ...M })]), muzzle: new THREE.Vector3(0, 0.074, 0.95), fore: new THREE.Vector3(0.012, 0.0, 0.3), grip: new THREE.Vector3(-0.012, -0.005, -0.012), sight: 0.148, pic: [26, 0.3] }; sn.add(sn.userData.move);
  return [ar, sg, pi, sm, sn];
}

/* ---------- animation ---------- */
const V = () => new THREE.Vector3(), a1 = V(), a2 = V(), a3 = V(), a4 = V(), DOWN = new THREE.Vector3(0, -1, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
// Bend one arm so the hand reaches a world point
export function reachArm(rig, side, target, pole) {
  const up = rig.B['arm' + side], lo = rig.B['fore' + side];
  const t = rig.B.chest.worldToLocal(a1.copy(target)).sub(up.position), L = clamp(t.length(), 0.1, UP + LO - 0.004); t.normalize();
  const x = (UP * UP - LO * LO + L * L) / (2 * L), h = Math.sqrt(Math.max(0, UP * UP - x * x));
  a2.copy(pole).addScaledVector(t, -pole.dot(t)).normalize(); a3.copy(t).multiplyScalar(x).addScaledVector(a2, h); // elbow
  a4.copy(t).multiplyScalar(L).sub(a3).normalize();
  up.quaternion.setFromUnitVectors(DOWN, a3.normalize()); q1.copy(up.quaternion).invert(); q2.setFromUnitVectors(DOWN, a4); lo.quaternion.copy(q1).multiply(q2);
}
export function legs(B, ph, amp, knee, lean = 0) {
  for (const [s, o] of [['L', 0], ['R', Math.PI]]) {
    const a = Math.sin(ph + o), c = Math.cos(ph + o), th = -a * amp - amp * 0.18 - lean, k = 0.12 + knee * Math.max(0, c) + amp * 0.15;
    B['leg' + s].rotation.x = th; B['shin' + s].rotation.x = k; B['foot' + s].rotation.x = -(th + k) * 0.55 + Math.max(0, -c) * amp * 0.2;
  }
}
// z: {type, t, ph, spd, atk 0..1, hitX, hitZ, seed, dying, fall}
export function poseZombie(z) {
  const B = z.rig.B, t = z.t, R = z.type === 'runner', Z = z.type === 'brute', sw = Math.sin(z.ph), n = Math.sin(t * 1.3 + z.seed), m = clamp(z.spd / (R ? 4 : 1.6), 0, 1);
  legs(B, z.ph, (R ? 0.85 : 0.42) * m + 0.03, (R ? 1.35 : 0.6) * m + 0.05);
  if (!R) { B.legR.rotation.x *= 0.6; B.shinR.rotation.x *= 0.5; B.legR.rotation.z = -0.08; B.legL.rotation.z = 0.06; }
  B.hips.position.y = 0.93 - (R ? 0.09 : 0.05) * m - 0.02 + Math.abs(sw) * 0.035 * m; B.hips.rotation.set(0, sw * 0.12 * m, sw * (R ? 0.04 : 0.09) * m);
  const at = z.atk, wind = smooth(0, 0.55, at) * (1 - smooth(0.6, 0.75, at)), slam = smooth(0.58, 0.74, at) * (1 - smooth(0.85, 1, at));
  B.spine.rotation.set((R ? 0.38 : 0.2) + n * 0.04 - wind * 0.35 + slam * 0.45 + z.hitX * 0.5, sw * -0.12, n * 0.07 + z.hitZ * 0.4);
  B.chest.rotation.set((R ? 0.3 : 0.18) - wind * 0.3 + slam * 0.35 + z.hitX * 0.5, sw * -0.15 * m, sw * -0.06 + z.hitZ * 0.4);
  B.head.rotation.set((R ? -0.55 : -0.28) + Math.sin(t * 2.1 + z.seed) * 0.07 - z.hitX * 0.7, Math.sin(t * 0.9 + z.seed * 2) * 0.16, (R ? 0 : 0.2 * Math.sign(n)) * Math.abs(n) + z.hitZ);
  B.jaw.rotation.x = 0.22 + 0.14 * Math.sin(t * 3 + z.seed) + (wind + slam) * 0.4;
  for (const [s, k, o] of [['L', 1, 0], ['R', -1, 2]]) {
    const up = B['arm' + s], lo = B['fore' + s], sway = Math.sin(t * 2.2 + o + z.seed) * 0.12;
    if (R) { up.rotation.set(-0.5 + sw * k * 0.9 * m - wind * 2 - slam * 1.1, 0, k * (0.25 + wind * 0.3)); lo.rotation.set(-1.15 + slam * 0.8, 0, 0); }
    else { const f = Z ? 0.55 : 1.25; up.rotation.set(-f - sway - (s === 'R' ? 0.18 : 0) + sw * k * (Z ? 0.45 : 0.1) * m - wind * (Z ? 2.2 : 1.1) - slam * (Z ? 0.7 : 0.1), 0, k * (0.1 + (Z ? 0.25 : 0) + wind * 0.25)); lo.rotation.set(-(Z ? 0.75 : 0.4) + sway - wind * 0.5 + slam * 0.5, 0, 0); }
    B['hand' + s].rotation.x = 0.35 + sway - slam * 0.6;
  }
  if (z.fall > 0) { // limbs go loose while the body tips over
    const f = smooth(0, 1, z.fall); B.head.rotation.x = -0.5 * f; B.spine.rotation.x *= 1 - f; B.chest.rotation.x *= 1 - f; B.jaw.rotation.x = 0.6;
    for (const [s, k] of [['L', 1], ['R', -1]]) { B['arm' + s].rotation.set(-0.5 * (1 - f) - 0.4 * f, 0, k * 1.15 * f); B['fore' + s].rotation.x = -0.35; B['leg' + s].rotation.set(-0.3 * f * (k > 0 ? 1 : 0.2), 0, k * 0.18 * f); B['shin' + s].rotation.x = 0.55 * f * (k > 0 ? 1 : 0.4); }
  }
}
// Fire axe: the handle runs along +Z from the right hand, blade edge down
export function makeAxe(mat) {
  const g = new THREE.Group(), m = new THREE.Mesh(merge([part(cyl(0.014, 0.017, 0.74, 12), 0xa8743c, { p: [0, 0, 0.25], r: [1.57, 0, 0], rough: 0.6 }), part(rbox(0.036, 0.036, 0.13, 0.01, 2), 0x1d1f22, { p: [0, 0, -0.06], rough: 0.8 }), part(rbox(0.034, 0.09, 0.075, 0.008, 2), 0xb3221a, { p: [0, -0.012, 0.585], metal: 0.4, rough: 0.4 }), part(extrude([[-0.035, 0], [0.035, 0], [0.085, -0.12], [0.04, -0.135], [-0.04, -0.135], [-0.085, -0.12]], 0.014, 0.004), 0xb3221a, { p: [0, -0.05, 0.585], r: [0, -1.57, 0], metal: 0.4, rough: 0.4 }), part(rbox(0.008, 0.028, 0.165, 0.003), 0xd5d9de, { p: [0, -0.182, 0.585], metal: 0.9, rough: 0.2 }), part(cone(0.02, 0.1, 8), 0xb3221a, { p: [0, 0.075, 0.585], metal: 0.4, rough: 0.4 })]), mat);
  m.castShadow = true; g.add(m); g.userData = { move: new THREE.Object3D(), muzzle: new THREE.Vector3(0, 0, 0.6), fore: new THREE.Vector3(0, 0, 0.2), grip: new THREE.Vector3(0, 0, 0), hands: 'axe', z: 0 }; g.visible = false; return g;
}
