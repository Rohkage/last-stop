// The upgrades that change how you fight: fire, lightning, a turret, a thrown axe, slowed time, a second chance.
import * as THREE from 'three';
import * as W from './world.js';
import { part, merge, rbox, cyl, ball, clamp, damp, rnd, angDiff } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), a = V(), b = V(), c = V();
function turretGeo() {
  const m = { metal: 0.6, rough: 0.45, tex: 2 }, legs = [part(cyl(0.05, 0.06, 0.34, 12), 0x3a3f3c, { p: [0, 0.6, 0], ...m })], g = 0x55624a;
  for (let i = 0; i < 3; i++) { const q = i * 2.094 + 0.52; legs.push(part(cyl(0.022, 0.028, 0.72, 8), 0x3a3f3c, { p: [Math.sin(q) * 0.21, 0.3, Math.cos(q) * 0.21], r: [-0.62 * Math.cos(q), 0, 0.62 * Math.sin(q)], ...m }), part(rbox(0.11, 0.03, 0.11, 0.01), 0x23262a, { p: [Math.sin(q) * 0.42, 0.02, Math.cos(q) * 0.42] })); }
  const head = [part(rbox(0.26, 0.24, 0.46, 0.04, 2), g, { ...m }), part(rbox(0.16, 0.2, 0.24, 0.02), 0x3c4636, { p: [-0.21, -0.03, 0.02], ...m }), part(rbox(0.08, 0.07, 0.1, 0.02), 0x1b1e20, { p: [0.05, 0.16, 0.08] }), part(ball(0.022, 10), 0xff3020, { p: [0.05, 0.16, 0.14], glow: 3 }), part(cyl(0.05, 0.05, 0.1, 12), 0x23262a, { p: [0, 0.0, 0.27], r: [1.57, 0, 0], ...m })];
  for (const x of [-0.045, 0.045]) head.push(part(cyl(0.02, 0.022, 0.42, 10), 0x1d2022, { p: [x, 0, 0.42], r: [1.57, 0, 0], ...m })); return { legs: merge(legs), head: merge(head) };
}
export function makePowers({ scene, P, G, zs, mat, axeGeo, fwd, camPos, sfx, sfxAt, hurtZ, killZ, tracer, explode, burst, fire, flame, spark, smoke, feed, banner, mark, addScrap }) {
  const F = { turrets: [], slow: 1 }, tg = turretGeo(); let zap = 0, slowT = 0, saved = false, axe = null;
  // lightning: jagged lines that live for a moment
  const bolts = Array.from({ length: 8 }, () => { const l = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(30), 3)), new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 3.2, 6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); l.visible = false; l.frustumCulled = false; scene.add(l); return { l, t: 0 }; }); let bi = 0;
  function bolt(p, q) { for (let k = 0; k < 2; k++) { const o = bolts[bi++ % 8], at = o.l.geometry.attributes.position; for (let i = 0; i < 10; i++) { const j = i && i < 9 ? 0.16 : 0; at.setXYZ(i, p.x + (q.x - p.x) * i / 9 + rnd(-j, j), p.y + (q.y - p.y) * i / 9 + rnd(-j, j), p.z + (q.z - p.z) * i / 9 + rnd(-j, j)); } at.needsUpdate = true; o.t = 0.14; o.l.visible = true; } }
  const chest = z => V(z.pos.x, (z.gy || 0) + (z.low ? 0.4 : 1.15) * z.size, z.pos.z), alive = z => z.state !== 'dying' && z.state !== 'rise';
  // after a bullet has landed
  F.hit = (z, p, dir) => {
    if (P.up.burn && alive(z)) { if (!z.burn) sfxAt('sizzle', z.pos, 0.6); z.burn = 3; }
    if (P.up.zap && ++zap % 5 === 0) { let from = p.clone(); const seen = new Set([z]); for (let n = 0; n < 3; n++) { let best = null, bd = 6.5; for (const q of zs) if (alive(q) && !seen.has(q)) { const d = chest(q).distanceTo(from); if (d < bd) { bd = d; best = q; } } if (!best) break; seen.add(best); const to = chest(best); bolt(from, to); burst(fire, to, 8, spark, 0.05, 3, 0.3); hurtZ(best, 45 * P.up.dmg, false, to, a.subVectors(to, from).normalize().clone(), 'Zapped'); best.stagger = 0.7; from = to; } if (seen.size > 1) sfxAt('sizzle', p, 1.2); }
  };
  F.kill = head => { if (P.up.dead && head) { slowT = 1.1; } };
  // Turret
  F.place = () => {
    if (P.dead || G.state !== 'play') return; if (!P.turrets) { if (P.up.sentry) feed('No turret left'); return; } const x = P.pos.x + fwd.x * 1.3, z = P.pos.z + fwd.z * 1.3; if (W.isBlocked(x, z) || W.sees(P.pos, x, z) === false) { feed('No room for a turret here'); sfx('empty'); return; }
    P.turrets--; const g = new THREE.Group(), l = new THREE.Mesh(tg.legs, mat), h = new THREE.Mesh(tg.head, mat); h.position.y = 0.86; l.castShadow = h.castShadow = true; g.add(l, h); g.position.set(x, W.groundAt(x, z, 0.5), z); h.rotation.y = Math.atan2(fwd.x, fwd.z); scene.add(g); F.turrets.push({ g, h, t: 40, n: 220, cd: 0.6, z: null, look: 0 }); sfx('start');
  };
  function turret(q, dt) {
    q.t -= dt; q.cd -= dt; const p = q.g.position; if ((q.look -= dt) < 0) { q.look = 0.25; q.z = null; let bd = 17; for (const z of zs) { if (!alive(z)) continue; const d = Math.hypot(z.pos.x - p.x, z.pos.z - p.z); if (d < bd && W.sees(p, z.pos.x, z.pos.z)) { bd = d; q.z = z; } } }
    if (q.z && alive(q.z)) { const to = chest(q.z), dx = to.x - p.x, dz = to.z - p.z, want = Math.atan2(dx, dz), off = angDiff(q.h.rotation.y, want); q.h.rotation.y += clamp(off, -5 * dt, 5 * dt); q.h.rotation.x = damp(q.h.rotation.x, -Math.atan2(to.y - p.y - 0.86, Math.hypot(dx, dz)), 9, dt); q.h.rotation.order = 'YXZ'; if (Math.abs(off) < 0.12 && q.cd < 0) { q.cd = 0.11; q.n--; const m = q.h.localToWorld(V(0, 0, 0.62)); tracer(m, to); burst(fire, m, 3, flame, 0.12, 0.8, 0.07); sfxAt('sentry', p); hurtZ(q.z, 15 * P.up.dmg, false, to, V(dx, 0, dz).normalize(), 'Turret'); } } else q.h.rotation.y += Math.sin(G.time * 0.9) * dt * 0.7;
    if (q.n <= 0 || q.t <= 0) { burst(smoke[0], a.copy(p).setY(p.y + 0.9), 10, smoke[1], 0.3, 1, 1, { up: 1, grow: 1, a: 0.5 }); scene.remove(q.g); return true; } return false;
  }
  // Thrown axe: out, through everything, and back to your hand
  F.hurl = () => {
    if (!P.up.hurl || axe || P.dead) return false; if (zs.some(z => alive(z) && Math.hypot(z.pos.x - P.pos.x, z.pos.z - P.pos.z) < 2.4 + z.size * 0.3)) return false; // close enough to swing
    const m = new THREE.Mesh(axeGeo, mat), h = new THREE.Group(); m.castShadow = true; h.add(m); h.position.set(P.pos.x, P.pos.y + 1.45, P.pos.z).addScaledVector(fwd, 0.6); scene.add(h); axe = { h, m, v: fwd.clone().multiplyScalar(24), t: 0, back: false, hit: new Set() }; sfx('swing', 1, 0); P.throwT = 0.35; return true;
  };
  F.axeOut = () => !!axe;
  function fly(dt) {
    const q = axe, p = q.h.position; q.t += dt; if (!q.back) { const L = q.v.length() * dt, h = W.rayWorld(p, a.copy(q.v).normalize(), L + 0.2); if (h.t < L + 0.2 || q.t > 0.75) { q.back = true; q.hit.clear(); if (h.t < L + 0.2) sfxAt('axe', p, 0.5); } } else { b.set(P.pos.x, P.pos.y + 1.3, P.pos.z).sub(p); const d = b.length(); if (d < 0.8 || q.t > 4 || P.dead) { scene.remove(q.h); axe = null; sfx('magIn'); return; } q.v.lerp(b.multiplyScalar(26 / d), 1 - Math.exp(-9 * dt)); }
    p.addScaledVector(q.v, dt); q.h.rotation.y = Math.atan2(q.v.x, q.v.z); q.m.rotation.x += dt * 24;
    for (const z of [...zs]) if (alive(z) && !q.hit.has(z)) { const o = chest(z); if (Math.hypot(o.x - p.x, o.z - p.z) < 0.35 + 0.35 * z.size && Math.abs(o.y - p.y) < 1.1 * z.size) { q.hit.add(z); hurtZ(z, 120 * P.up.axe * (G.mod.axe ? 3 : 1), false, o, c.copy(q.v).setY(0).normalize().clone(), 'Axe throw'); sfxAt('axe', p); } }
  }
  // Called when a hit would have killed you. True if it does not after all
  F.save = () => { if (!P.up.wind || saved) return false; saved = true; P.up.wind = false; P.windUsed = true; P.hp = P.maxHp * 0.6; P.shield = 50; slowT = 1.6; banner('Not yet', 'Second wind used'); explode(V(P.pos.x, 0.9, P.pos.z), 7, 160, 0.8, 0); return true; };
  F.bomblets = p => { for (let i = 0; i < 5; i++) { const q = i * 1.257 + rnd(-0.3, 0.3), r = rnd(2.2, 3.6), o = V(p.x + Math.cos(q) * r, 0.4, p.z + Math.sin(q) * r); G.later.push([0.22 + i * 0.09, () => explode(o, 3, 110, 0.55, 14)]); } };
  F.wave = () => { if (P.up.sentry) P.turrets = Math.min(3, P.turrets + 1); };
  F.time = dt => { slowT -= dt; F.slow = damp(F.slow, slowT > 0 && G.state === 'play' ? 0.35 : 1, slowT > 0 ? 18 : 6, dt); return F.slow; };
  F.step = dt => {
    for (const o of bolts) if (o.l.visible && (o.t -= dt) < 0) o.l.visible = false; if (axe) fly(dt); for (let i = F.turrets.length - 1; i >= 0; i--) if (turret(F.turrets[i], dt)) F.turrets.splice(i, 1);
    for (const z of [...zs]) if (z.burn > 0 && z.state !== 'dying') { z.burn -= dt; z.hp -= (z.T.boss ? 40 : 24) * P.up.dmg * dt; if (Math.random() < dt * 28) { const h = chest(z); burst(fire, a.set(h.x + rnd(-0.22, 0.22), h.y + rnd(-0.6, 0.5), h.z + rnd(-0.22, 0.22)), 1, flame, 0.42, 0.4, 0.45, { g: -2.5 }); } if (z.hp <= 0) killZ(z, false, a.set(Math.sin(z.face), 0, Math.cos(z.face)).negate().clone(), 'Burned'); }
  };
  F.clear = () => { for (const q of F.turrets) scene.remove(q.g); F.turrets.length = 0; if (axe) { scene.remove(axe.h); axe = null; } for (const o of bolts) o.l.visible = false; saved = false; slowT = 0; F.slow = 1; zap = 0; };
  return F;
}
