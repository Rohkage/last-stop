// Lockers to search: a different ten of these spots are stocked each run.
import * as THREE from 'three';
import * as W from './world.js';
import { SITES } from './maps.js';
import { part, merge, rbox, cyl, rnd } from './util.js';
import { shuffle } from './meta.js';

export function makeLoot({ scene, P, G, keys, mat, sfx, feed, drop, addScrap }) {
  const m = { metal: 0.55, rough: 0.5, tex: 2 }, baseG = merge([part(rbox(0.95, 0.42, 0.55, 0.04, 2), 0x4d5a3c, { p: [0, 0.25, 0], ...m }), ...[-0.32, 0.32].map(x => part(rbox(0.07, 0.46, 0.58, 0.02), 0x2c3326, { p: [x, 0.25, 0], ...m })), part(rbox(0.3, 0.1, 0.02, 0.01), 0xf0c040, { p: [0, 0.27, 0.285], glow: 0.5 })]), lidG = merge([part(rbox(0.97, 0.13, 0.57, 0.04, 2), 0x57654a, { p: [0, 0.06, 0.275], ...m }), part(cyl(0.02, 0.02, 0.3, 8), 0x20251c, { p: [0, 0.15, 0.275], r: [0, 0, 1.57], ...m })]);
  const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc94a).multiplyScalar(0.5), transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), glowG = new THREE.CylinderGeometry(0.3, 0.42, 1.1, 18, 1, true).translate(0, 1, 0);
  const all = SITES.station.loot.map(() => { const g = new THREE.Group(), lid = new THREE.Group(), a = new THREE.Mesh(baseG, mat), b = new THREE.Mesh(lidG, mat), h = new THREE.Mesh(glowG, glowM); lid.position.set(0, 0.46, -0.275); lid.add(b); a.castShadow = b.castShadow = a.receiveShadow = b.receiveShadow = true; g.add(a, lid, h); g.visible = false; scene.add(g); return { g, lid, h, on: false, full: false, t: 0 }; });
  let prog = 0, cur = null; const L = { all, prompt: '', get prog() { return prog; } };
  L.stock = (first = false) => { if (first) SITES[W.map.id].loot.forEach(([x, z, r], i) => { all[i].g.position.set(x, W.groundAt(x, z, 0.5) || 0.06, z); all[i].g.rotation.y = r; }); shuffle(all).forEach((c, i) => { if (first) { c.on = i < 10; c.t = 0; } if (c.on) c.full = true; c.g.visible = c.on; c.h.visible = c.full; }); };
  L.near = () => { let b = null, bd = 1.7; for (const c of all) if (c.on && c.full) { const d = Math.hypot(c.g.position.x - P.pos.x, c.g.position.z - P.pos.z); if (d < bd && W.open(P.pos.x, P.pos.z, c.g.position.x, c.g.position.z, P.pos.y + 0.5)) { bd = d; b = c; } } return b; };
  L.step = (dt, busy) => {
    const c = busy || P.dead || G.esc ? null : L.near(); if (c !== cur) { cur = c; prog = 0; } L.prompt = c ? 'search' : '';
    if (c && keys.has('KeyE')) { const o = prog; prog += dt / 0.8; if (Math.floor(o * 3) !== Math.floor(prog * 3)) sfx('click'); if (prog >= 1) open(c); } else prog = Math.max(0, prog - dt * 2);
    for (const q of all) if (q.on) { q.t += ((q.full ? 0 : 1) - q.t) * Math.min(1, dt * 7); q.lid.rotation.x = -1.9 * q.t; }
  };
  function open(c) {
    c.full = false; c.h.visible = false; prog = 0; cur = null; sfx('pickup'); addScrap(Math.round(rnd(12, 26)), 'found'); const p = c.g.position, dx = P.pos.x - p.x, dz = P.pos.z - p.z, l = Math.hypot(dx, dz) || 1, need = P.hp < P.maxHp * 0.6 ? 'med' : P.shield < 50 ? 'shield' : 'ammo', u = Math.random(); if (u < 0.3) { const n = 1 + (Math.random() < 0.4); P.nades = Math.min(12, P.nades + n); feed(`+${n} grenade${n > 1 ? 's' : ''}`); }
    drop(new THREE.Vector3(p.x + dx / l * 0.7, 0, p.z + dz / l * 0.7), need);
  }
  return L;
}
