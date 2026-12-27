// Realistic characters: Mixamo models shrunk by tools/build_character.py, loaded after the page starts.
// Each copy offers the same things as spawnRig() in characters.js, so the zombie logic does not care which kind it has.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, damp, smooth, mood, NOISE } from './util.js';

async function tex(renderer, file, srgb) {
  const r = await fetch('models/' + file); if (!r.ok) throw new Error('missing ' + file);
  const t = new THREE.Texture(await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none' })); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; renderer.initTexture(t); return t;
}
// Photo skin with the hit flash and the burning dissolve the other zombies have. u is shared by all parts of one zombie.
function skinMat(map, normalMap, u, cut) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.68, metalness: 0, alphaTest: cut ? 0.5 : 0, side: cut ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uNight: mood.uNight });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vOP; uniform float uDis,uFlash,uNight; uniform vec3 uLift,uGlow; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb*=uLift; float disN=vn(vOP*9.)*.7+vn(vOP*23.)*.3; if(uDis>0.&&disN<uDis) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float fr=pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.); totalEmissiveRadiance+=diffuseColor.rgb*fr*.25+vec3(1.,.9,.75)*uFlash*(.2+fr)*.7; if(uGlow.r+uGlow.g>0.){ float gv=abs(vn(vOP*7.+3.)-.5); totalEmissiveRadiance+=uGlow*(smoothstep(.09,.0,gv)*smoothstep(.35,.6,vn(vOP*3.1))+fr*.12); }
        if(uDis>0.) totalEmissiveRadiance+=mix(vec3(.35,1.,.75)*4.,vec3(1.,.16,.03)*1.6,uNight)*smoothstep(uDis+.09,uDis,disN);`)
      .replace('#include <opaque_fragment>', `outgoingLight/=1.+uNight*1.5*max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)); // keeps the torch from bleaching pale skin
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'real' + (cut ? 1 : 0); return m;
}
// mats: material name -> [colour file, normal file, see-through]. '' is every other material.
const CAST = {
  yaku: { '': ['yaku_color.jpg', 'yaku_normal.jpg'], yifu: ['yaku_cloth.webp', 'yaku_normal.jpg', true] },
  war: { '': ['war_color.jpg', 'war_normal.jpg'] }, hulk: { '': ['hulk_color.jpg', 'hulk_normal.jpg'] },
  swat: { '': ['swat_color.jpg', 'swat_normal.jpg'], Ch15_body1: ['swat_color2.jpg', 'swat_normal2.jpg'] }
};
// lend: a loaded character whose animations this one borrows. fat widens the hit areas.
export async function loadReal(renderer, name, height, { lend, fat = 1 } = {}) {
  const files = {}, need = (f, srgb) => files[f] ??= tex(renderer, f, srgb), mats = {};
  const job = fetch(`models/${name}.glb`).then(q => { if (!q.ok) throw new Error('missing model ' + name); return q.arrayBuffer(); });
  await Promise.all(Object.entries(CAST[name]).map(async ([k, [c, n, cut]]) => { const [map, normal] = await Promise.all([need(c, true), need(n, false)]); mats[k] = { map, normal, cut }; }));
  const g = await new GLTFLoader().parseAsync(await job, ''), clips = {}; let top = 0, hipY = 1;
  g.scene.updateMatrixWorld(true); g.scene.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); } if (o.name === 'mixamorigHips') hipY = o.getWorldPosition(new THREE.Vector3()).y; });
  for (const c of g.animations) { c.tracks = c.tracks.filter(t => !t.name.endsWith('.scale')); clips[c.name] = c; } // no size changes: a headshot shrinks the head bone
  if (lend) for (const n in lend.clips) { const c = clips[n] = lend.clips[n].clone(); for (const t of c.tracks) if (t.name.endsWith('.position')) t.values = t.name.includes('Hips') ? t.values.map(v => v * hipY / lend.hipY) : t.values; c.tracks = c.tracks.filter(t => !t.name.endsWith('.position') || t.name.includes('Hips')); } // keep this body's own bone lengths
  return { scene: g.scene, clips, k: height / top, mats, hipY, fat };
}

// Hit areas: bone, centre along the bone in cm, radius in metres, damage multiplier, head
const HITS = [['Head', 9, 0.16, 2, true], ['Spine2', 8, 0.24, 1], ['Spine1', 0, 0.21, 1], ['Hips', 0, 0.21, 1], ['LeftUpLeg', 22, 0.13, 0.75], ['RightUpLeg', 22, 0.13, 0.75], ['LeftLeg', 5, 0.13, 0.75], ['RightLeg', 5, 0.13, 0.75], ['LeftLeg', 32, 0.12, 0.75], ['RightLeg', 32, 0.12, 0.75], ['LeftForeArm', 10, 0.1, 0.75], ['RightForeArm', 10, 0.1, 0.75]];
export function realRig(T) {
  const u = { uDis: { value: 0 }, uFlash: { value: 0 }, uLift: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: new THREE.Color(0, 0, 0) } }, body = clone(T.scene), mesh = new THREE.Group(), B = {}, parts = [];
  body.scale.setScalar(T.k); mesh.add(body);
  body.traverse(o => {
    if (o.isBone) B[o.name.replace('mixamorig', '')] = o;
    if (o.isSkinnedMesh) { const m = T.mats[o.material.name] || T.mats['']; o.material = skinMat(m.map, m.normal, u, m.cut); o.receiveShadow = true; parts.push(o); }
  });
  Object.defineProperty(mesh, 'castShadow', { get: () => parts[0].castShadow, set: v => { for (const p of parts) p.castShadow = v; } });
  mesh.updateMatrixWorld(true); for (const p of parts) p.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2).applyMatrix4(p.matrixWorld.clone().invert()); // the mesh has its own scale, so size this in its space or bodies vanish when their feet leave the screen
  B.head = B.Head; B.chest = B.Spine2;
  const mixer = new THREE.AnimationMixer(body), A = {};
  for (const n in T.clips) { const a = A[n] = mixer.clipAction(T.clips[n]); a.play(); a.timeScale = 0; a.setEffectiveWeight(0); a.weight = 0; }
  return { mesh, B, u, mixer, A, hits: T.fat === 1 ? HITS : HITS.map(h => [h[0], h[1], h[2] * (h[4] ? 1.1 : T.fat), h[3], h[4]]), real: true, last: 0, w: { idle: 1 }, phase: 0, hitT: 9, hitWas: 0 };
}

const RUN = 3.0, WALK = 0.33, STRIKE = 1.1, SWING = 1.5; // metres a second the clips cover, when the attack lands, seconds of the clip used
// Chooses and blends the clips from the same state poseZombie() reads.
export function poseReal(z) {
  const r = z.rig, A = r.A, D = n => A[n].getClip().duration; let dt = z.t - r.last; r.last = z.t; if (dt < 0 || dt > 0.2) dt = 0;
  const sp = z.spd / z.size, go = smooth(0.08, 0.5, sp), run = smooth(0.7, 1.3, sp), hit = Math.abs(z.hitX) + Math.abs(z.hitZ);
  if (z.state === 'dying') {
    if (z.st <= dt + 1e-4 || !r.dead) { r.dead = z.back > 0 ? 'deathFront' : 'deathBack'; }
    if (z.low) r.dead = 'deathFront'; A[r.dead].time = z.low ? D(r.dead) - 0.01 : Math.min(D(r.dead) - 0.01, 0.25 + z.st * 1.7); // crawlers are down already
  } else r.dead = '';
  r.phase = (r.phase + dt * sp / (RUN * T_RUN(A))) % 1;
  A.run.time = r.phase * D('run'); A.walk.time = (A.walk.time + dt * clamp(sp / WALK, 0.6, 2.4)) % D('walk'); A.idle.time = (z.t + z.seed) % D('idle');
  if (hit > r.hitWas + 0.15) r.hitT = 0; r.hitWas = hit; r.hitT += dt * 1.6; A.hit.time = Math.min(D('hit') - 0.01, 0.12 + r.hitT);
  A.attack.time = clamp(STRIKE + (z.atk - 0.66) * SWING, 0, D('attack') - 0.01);
  const at = z.atk > 0 ? smooth(0, 0.2, z.atk) * (1 - smooth(0.86, 1, z.atk)) : 0, hw = r.hitT < 1 ? 0.75 * smooth(0, 0.06, r.hitT) * (1 - smooth(0.35, 1, r.hitT)) : 0;
  const W = { attack: at, hit: (1 - at) * hw }, rest = 1 - at - W.hit; W.idle = rest * (1 - go); W.walk = rest * go * (1 - run); W.run = rest * go * run;
  const cast = z.cast > 0 ? smooth(0, 0.12, z.cast) * (1 - smooth(0.88, 1, z.cast)) : 0; if (cast) { A.scream.time = 0.3 + z.cast * Math.min(2.2, D('scream') - 0.4); for (const n in W) W[n] *= 1 - cast; W.scream = cast; }
  if (z.hold) { for (const n in W) W[n] = 0; W.bite = 1; A.bite.time = 1.25 + 0.7 + 0.7 * Math.sin(z.t * 4.2); } // teeth in, worrying at it
  if (z.state === 'feed' && A.feed) { for (const n in W) W[n] = 0; W.feed = 1; A.feed.time = z.up ? Math.min(D('feed') - 0.01, 4.4 + z.up * 2.2) : 1.1 + (z.t + z.seed) % 3.2; }
  if (z.state === 'vault') { const k = smooth(0, 0.3, z.vt) * (1 - smooth(0.7, 1, z.vt)); for (const n in W) W[n] *= 1 - k; W.crawl = k; A.crawl.time = (A.crawl.time + dt * 1.2) % D('crawl'); } else if (z.low) { for (const n in W) W[n] = 0; W.crawl = 1; A.crawl.time = (A.crawl.time + dt * Math.max(0.12, sp / 1.42) * D('crawl')) % D('crawl'); }
  for (const n in A) { const goal = r.dead ? (n === r.dead ? 1 : 0) : W[n] || 0; r.w[n] = r.snap ? goal : damp(r.w[n] || 0, goal, r.dead ? 14 : 18, dt); if (r.w[n] < 0.002) r.w[n] = 0; A[n].weight = r.w[n]; }
  r.snap = false; r.mixer.update(0);
}
const T_RUN = A => A.run.getClip().duration;

/* ---------- the player ---------- */
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), S = V(), E = V(), H = V(), d1 = V(), d2 = V(), pv = V(), ax = V(), qa = Q(), qb = Q(), qw = Q(), mt = new THREE.Matrix4();
const turn = (bone, q) => { bone.parent.getWorldQuaternion(qa); bone.quaternion.premultiply(qa).premultiply(q).premultiply(qa.invert()); bone.updateMatrixWorld(true); }; // rotate a bone by a world-space turn
const basis = (f, p) => { const x = f.clone().normalize(), y = p.clone().addScaledVector(x, -p.dot(x)).normalize(); return Q().setFromRotationMatrix(mt.makeBasis(x, y, V().crossVectors(x, y))); };
// How each hand sits on a gun: finger direction and palm direction, in the gun's own space
const GRIPS = { rifle: { Right: basis(new THREE.Vector3(0.15, -0.35, 1), new THREE.Vector3(1, 0.1, 0)), Left: basis(new THREE.Vector3(-0.6, 0.35, 0.75), new THREE.Vector3(-0.35, 1, 0.1)) },
  pistol: { Right: basis(new THREE.Vector3(0.15, -0.35, 1), new THREE.Vector3(1, 0.1, 0)), Left: basis(new THREE.Vector3(-0.45, -0.3, 0.9), new THREE.Vector3(-1, 0.1, -0.4)) },
  axe: { Right: basis(new THREE.Vector3(0.3, -1, 0.25), new THREE.Vector3(1, 0.3, 0)), Left: basis(new THREE.Vector3(-0.3, -1, 0.25), new THREE.Vector3(-1, 0.3, 0)) } };
export function realHero(T) {
  const r = realRig(T); r.mesh.updateMatrixWorld(true); r.rest = {};
  for (const s of ['Left', 'Right']) r.rest[s] = basis(new THREE.Vector3(s === 'Left' ? 1 : -1, 0, 0), new THREE.Vector3(0, -1, 0)).invert().multiply(r.B[s + 'Hand'].getWorldQuaternion(Q()));
  r.base = ['Spine', 'Spine1', 'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'].map(n => [r.B[n], r.B[n].quaternion.clone()]);
  r.w = { idle: 1 }; return r;
}
function reach(B, side, target, pole) { // two-bone reach in world space
  const up = B[side + 'Arm'], lo = B[side + 'ForeArm'], ha = B[side + 'Hand']; up.getWorldPosition(S); lo.getWorldPosition(E); ha.getWorldPosition(H);
  const a = S.distanceTo(E), b = E.distanceTo(H); d1.subVectors(target, S); const L = clamp(d1.length(), Math.abs(a - b) + 0.01, a + b - 0.003); d1.normalize();
  const x = (a * a - b * b + L * L) / (2 * L), h = Math.sqrt(Math.max(0, a * a - x * x)); pv.copy(pole).addScaledVector(d1, -pole.dot(d1)).normalize();
  d2.copy(d1).multiplyScalar(x).addScaledVector(pv, h).normalize(); turn(up, qb.setFromUnitVectors(E.sub(S).normalize(), d2));
  lo.getWorldPosition(E); ha.getWorldPosition(H); d2.copy(S).addScaledVector(d1, L).sub(E).normalize(); turn(lo, qb.setFromUnitVectors(H.sub(E).normalize(), d2));
}
// o: { dt, ph, v, fx, fz, run, pitch, ground, dead, gun, right, left, hold, time }. right and left are world positions for the wrists; hold is how firmly the left hand grips the gun
export function poseHero(r, o) {
  const { A, B, w } = r, D = n => A[n].getClip().duration, go = smooth(0.3, 2.2, o.v), sum = Math.abs(o.fx) + Math.abs(o.fz) || 1, F = Math.max(0, o.fz) / sum, W = {};
  const on = o.dead ? 0 : 1, air = o.ground ? 0 : 1, m = go * (1 - air);
  W.sprint = m * F * o.run; W.runF = m * F * (1 - o.run); W.runB = m * Math.max(0, -o.fz) / sum; W.runR = m * Math.max(0, o.fx) / sum; W.runL = m * Math.max(0, -o.fx) / sum; W.jump = air; W.idle = Math.max(0, 1 - air - m);
  const ph = (((o.ph / (Math.PI * 2)) % 1) + 1) % 1; for (const n of ['runF', 'runB', 'runL', 'runR', 'sprint']) A[n].time = ph * D(n);
  A.idle.time = o.time % D('idle'); A.jump.time = o.time % D('jump'); A.deathBack.time = Math.min(D('deathBack') - 0.01, o.dead * 1.25);
  for (const n in A) { w[n] = damp(w[n] || 0, on ? W[n] || 0 : n === 'deathBack' ? 1 : 0, 14, o.dt); if (w[n] < 0.002) w[n] = 0; A[n].weight = w[n]; }
  for (const [b, q] of r.base) b.quaternion.copy(q); // the mixer only rewrites bones whose clip value changed, so undo last frame's aiming first or it adds up
  r.mixer.update(0); for (const [b, q] of r.base) q.copy(b.quaternion); r.mesh.updateWorldMatrix(true, true); if (o.dead) return;
  r.mesh.getWorldQuaternion(qw); ax.set(1, 0, 0).applyQuaternion(qw); const p = clamp(o.pitch, -0.9, 0.9);
  for (const [b, k] of [['Spine', 0.2], ['Spine1', 0.25], ['Spine2', 0.25], ['Head', 0.25]]) turn(B[b], qb.setFromAxisAngle(ax, -p * k));
  o.gun.getWorldQuaternion(qw); const pole = new THREE.Vector3();
  for (const [s, t, x] of [['Right', o.right, -0.75], ['Left', o.left, 0.7]]) {
    reach(B, s, t, pole.set(x, -0.8, -0.25).applyQuaternion(r.mesh.getWorldQuaternion(qa)));
    const h = B[s + 'Hand'], k = s === 'Left' ? o.hold : 1; h.getWorldQuaternion(qa); const goal = qw.clone().multiply(GRIPS[o.gun.userData.hands || 'rifle'][s]).multiply(r.rest[s]); qa.slerp(goal, k); h.parent.getWorldQuaternion(qb); h.quaternion.copy(qb.invert().multiply(qa)); h.updateMatrixWorld(true);
  }
}
