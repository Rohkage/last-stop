// Last Stop: game loop, player, zombies, waves, effects and HUD.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { clamp, lerp, damp, smooth, angDiff, rnd, pick, part, merge, rbox, cyl, ball, cap, torus, paintMat, mood, loadPhotos } from './util.js';
import * as W from './world.js';
import { heroGeo, zombieGeo, spawnRig, makeGuns, makeAxe, reachArm, legs, poseZombie as poseMade, TYPES } from './characters.js';
import { loadReal, realRig, poseReal, realHero, poseHero } from './real.js';
import { initAudio, sfx, sfxAt, listen, bounce, voices, setMuted, setVolume, setHeat, setRain, audioState, loop } from './audio.js';
import { makeMission } from './mission.js';
import { SITES } from './maps.js';
import { buildHospital } from './hospital.js';
import { makeLoot } from './loot.js';
import { makePowers } from './powers.js';
import { store, LEVELS, daily, perk, scrap, earn } from './meta.js';
import { makeMenu } from './menu.js';
import { makeInput, onBinds, label } from './binds.js';

const $ = id => document.getElementById(id), V3 = (x, y, z) => new THREE.Vector3(x, y, z), UPV = V3(0, 1, 0);
await Promise.race([document.fonts.load('900 40px "Sofia Sans Extra Condensed"').catch(() => 0), new Promise(r => setTimeout(r, 2500))]);

/* ---------- renderer ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(68, 1, 0.08, 900);
const world = W.buildWorld(scene, renderer);
buildHospital(scene, world.mat);
const charMat = (gore = 0) => paintMat({ rim: 0.3, freq: 2.2, bump: 0.006, grime: gore ? 0.6 : 0.3, gore, seed: rnd(0, 40) });
let night = store.get('time', 'night') !== 'day', site = SITES.station;

const gradeDef = {
  uniforms: { tDiffuse: { value: null }, uLow: { value: 0 }, uNight: mood.uNight, uTime: mood.uTime }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uLow,uNight,uTime; varying vec2 vUv; void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; float l=dot(c,vec3(.3,.59,.11));
    c=mix(vec3(l),c,1.16-uLow*.7); c=mix(c,c*c*(3.-2.*c),.22); vec2 q=vUv-.5; c*=1.-dot(q,q)*(.62+.6*uNight);
    if(uNight>.5){ c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,.80); c+=vec3(.0,.006,.014)*(1.-l); float g=fract(sin(dot(gl_FragCoord.xy+fract(uTime*7.)*91.,vec2(12.9898,78.233)))*43758.5453); c+=(g-.5)*.045; } gl_FragColor=vec4(c,1.);}`
};
let composer, bloom, grade, Q = 2;
function setQuality(q) {
  Q = q; const w = innerWidth, h = innerHeight, pr = q === 2 ? Math.min(devicePixelRatio, 1.5) : q === 1 ? Math.min(devicePixelRatio, 1) : 0.75;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); bloom.dispose(); composer = null; }
  if (q > 0) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: q === 2 ? 4 : 2 })); composer.setPixelRatio(pr); composer.setSize(w, h);
    bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.65, night ? 0.95 : 1.35); grade = new ShaderPass(gradeDef);
    composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(grade);
  }
  const sm = q === 2 ? 2048 : 1024; if (world.sun.shadow.mapSize.x !== sm) { world.sun.shadow.mapSize.set(sm, sm); world.sun.shadow.map?.dispose(); world.sun.shadow.map = null; }
  for (const g of world.grass) { g.userData.n ??= g.count; g.count = Math.floor(g.userData.n * [0.3, 0.7, 1][q]); }
}
let autoQ = true;
addEventListener('resize', () => setQuality(Q));

/* ---------- hero ---------- */
const hero = spawnRig(heroGeo(), charMat()); hero.mesh.rotation.order = 'YXZ'; hero.mesh.scale.setScalar(1.02); scene.add(hero.mesh);
const gripR = V3(0, 0, 0), HANDS = { rifle: [V3(-0.03, 0.02, -0.1), V3(0.05, -0.05, -0.1)], pistol: [V3(-0.03, 0.02, -0.1), V3(0.05, -0.005, -0.09)], axe: [V3(-0.03, 0.08, -0.02), V3(0.03, 0.08, -0.02)] }; // wrist positions of the realistic player, from the gun's grip and handguard
const pivot = new THREE.Group(); pivot.position.set(0, 1.4, 0.02); hero.mesh.add(pivot);
const gunMat = paintMat({ rim: 0.15, freq: 3, bump: 0.004 }), guns = makeGuns(gunMat); guns.forEach(g => pivot.add(g)); const axe = makeAxe(gunMat); pivot.add(axe);
// First-person copies used while aiming: they hang off the camera with the sight on the centre of the screen
const vm = makeGuns(gunMat), vmRoot = new THREE.Group(); {
  vmRoot.rotation.y = Math.PI; cam.add(vmRoot); scene.add(cam); vmRoot.visible = false; const glove = 0x26282a, skin = 0x5b5748, cuff = 0x1f2122; // camouflage sleeves, to match the soldier
  vm.forEach((g, i) => { const f = g.userData.fore, r = g.userData.grip, more = g.userData.hands === 'pistol' ? 0.45 : 0, slv = (rad, len, p, ro) => part(cap(rad, len + more, 14), skin, { p: V3(...p).addScaledVector(V3(0, 1, 0).applyEuler(new THREE.Euler(...ro)), -more / 2).toArray(), r: ro }), A = [part(ball(0.05, 16), glove, { p: [f.x + 0.004, -0.004, f.z], s: [0.95, 0.72, 1.5] }), slv(0.036, 0.26, [f.x + 0.10, -0.115, f.z - 0.15], [1.0, 0, -0.62]), part(cyl(0.042, 0.04, 0.05, 14), cuff, { p: [f.x + 0.035, -0.045, f.z - 0.055], r: [1.0, 0, -0.62] }), part(ball(0.045, 16), glove, { p: [r.x, -0.035, r.z - 0.005], s: [0.9, 1.15, 1] }), slv(0.038, 0.24, [r.x - 0.05, -0.15, r.z - 0.13], [0.9, 0, 0.3])]; for (let k = 0; k < 4; k++) A.push(part(cap(0.0125, 0.03, 8), glove, { p: [f.x - 0.034, 0.018, f.z - 0.045 + k * 0.028], r: [0, 0, 0.35] })); g.add(new THREE.Mesh(merge(A), gunMat)); vmRoot.add(g); });
  vmRoot.traverse(q => { if (q.isMesh) { q.castShadow = false; q.frustumCulled = false; q.onBeforeRender = r => r.getContext().depthRange(0, 0.08); q.onAfterRender = r => r.getContext().depthRange(0, 1); } }); // always drawn in front of walls
}
const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0011, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.35, 0.15), depthTest: false, depthWrite: false, transparent: true, toneMapped: false })), halo = new THREE.Mesh(new THREE.CircleGeometry(0.0026, 24), new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.16, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending })); dot.renderOrder = 21; halo.renderOrder = 20; dot.position.z = halo.position.z = -0.3; dot.visible = halo.visible = false; cam.add(dot, halo);
for (const [i, g] of guns.entries()) { // slot pictures
  const s = new THREE.Scene(), pc = g.userData.pic || [22, 0.17], c = new THREE.PerspectiveCamera(pc[0], 2, 0.1, 9), l = new THREE.DirectionalLight(0xffffff, 4); s.environment = scene.environment; l.position.set(-2, 3, 1); s.add(l, g); c.position.set(-2.6, 0.55, 0.75); c.lookAt(0, 0.04, pc[1]);
  renderer.setSize(512, 256, false); renderer.setClearColor(0, 0); renderer.render(s, c);
  { const k = document.createElement('canvas'), x = k.getContext('2d', { willReadFrequently: true }), W0 = renderer.domElement.width, H0 = renderer.domElement.height; k.width = W0; k.height = H0; x.drawImage(renderer.domElement, 0, 0); const d = x.getImageData(0, 0, W0, H0).data; let a = W0, b = 0, t = H0, u = 0; for (let y = 0; y < H0; y++) for (let q = 0; q < W0; q++) if (d[(y * W0 + q) * 4 + 3] > 40) { a = Math.min(a, q); b = Math.max(b, q); t = Math.min(t, y); u = Math.max(u, y); } // trim to the gun itself
    const w = b - a + 1, h = u - t + 1, o = document.createElement('canvas'), z = o.getContext('2d'); o.width = w; o.height = h; z.drawImage(k, a, t, w, h, 0, 0, w, h); const im = $('s' + i).querySelector('img'); im.src = o.toDataURL(); im.style.setProperty('--w', [1, 1.02, 0.42, 0.7, 1.2][i]); } pivot.add(g);
}
setQuality(store.get('qual', 'auto') === 'auto' ? 2 : +store.get('qual', 2));

// res: spare rounds at the start; head: headshot multiplier; fall: [close bonus, metres over which damage fades, least]; k*: recoil of the gun in the hands; v*: the same in first person
const GUNS = [
  { name: 'Rifle', snd: 'ar', dmg: 34, rate: 0.105, mag: 30, res: Infinity, reload: 1.75, spread: 0.012, kick: 0.011, auto: true, pellets: 1, range: 120, head: 2, bloom: 0.13, cool: 1, gap: 7, shake: 0.09, flash: 1, light: 6, kz: 0.045, kr: 0.03, kd: 20, vz: -0.2, vk: 0.018, vr: 0.006, fov: 48, dot: true },
  { name: 'Shotgun', snd: 'shotgun', dmg: 19, rate: 0.85, mag: 6, res: 24, reload: 2.1, spread: 0.05, kick: 0.05, pellets: 9, range: 45, head: 2, fall: [1.25, 20, 0.25], bloom: 0.6, cool: 1.2, gap: 20, shake: 0.3, flash: 1.7, light: 14, kz: 0.09, kr: 0.16, kd: 9, vz: -0.24, vk: 0.05, vr: 0.05, fov: 54, pump: true },
  { name: 'Pistol', snd: 'pistol', dmg: 40, rate: 0.17, mag: 12, res: Infinity, reload: 1.1, spread: 0.01, kick: 0.02, pellets: 1, range: 80, head: 3, bloom: 0.2, cool: 1.6, gap: 6, shake: 0.1, flash: 0.8, light: 5, kz: 0.03, kr: 0.2, kd: 14, vz: -0.42, vk: 0.02, vr: 0.07, fov: 54, move: 1.1 },
  { name: 'SMG', snd: 'smg', dmg: 24, rate: 0.062, mag: 40, res: 160, reload: 1.45, spread: 0.02, kick: 0.007, auto: true, pellets: 1, range: 70, head: 2, fall: [1.4, 30, 0.45], bloom: 0.075, cool: 1.1, gap: 9, shake: 0.07, flash: 0.75, light: 5, kz: 0.03, kr: 0.02, kd: 24, vz: -0.22, vk: 0.012, vr: 0.005, fov: 52, move: 1.05, dot: true },
  { name: 'Sniper', snd: 'sniper', dmg: 260, rate: 1.2, mag: 5, res: 20, reload: 2.4, spread: 0.045, ads: 0.01, kick: 0.05, pellets: 1, range: 160, head: 3, pierce: true, bloom: 0.5, cool: 1.2, gap: 26, shake: 0.35, flash: 1.8, light: 14, kz: 0.1, kr: 0.12, kd: 7, vz: -0.2, vk: 0.05, vr: 0.04, fov: 17, scope: true, sens: 0.2, move: 0.93 }
];
const P = { pos: V3(0, 0, 8), vel: V3(0, 0, 0), yaw: 0, pitch: 0 };
function resetPlayer() {
  Object.assign(P, { yaw: site.face || 0, pitch: -0.03, hp: 100, shield: 50, maxHp: 100, gun: 0, mag: GUNS.map(g => g.mag), res: GUNS.map(g => g.res), own: [true, true, true, false, false], mel: 0, nades: 3, cd: 0, reload: 0, bloom: 0, recoil: 0, gunKick: 0, ph: 0, ads: 0, run: 0, ground: true, swap: 0, throwT: 0, hurtT: 0, legYaw: 0, shake: 0, body: Math.PI, dead: 0, empty: 0, lean: 0,
    up: { dmg: 1, rate: 1, mag: 1, speed: 1, leech: 0, boom: false, reload: 1, nade: 1, axe: 1, choke: 1, pistol: 1, burn: false, zap: false, sentry: false, hurl: false, dead: false, wind: false, cluster: false }, turrets: 0, windUsed: false });
  for (const [i, k] of [[3, 'smg'], [4, 'sniper']]) if (perk(k)) P.own[i] = true; P.up.gun = GUNS.map((_, i) => 1 + 0.06 * perk('g' + i)); P.up.mag = 1 + 0.08 * perk('mag'); P.mag = GUNS.map(g => Math.round(g.mag * P.up.mag)); P.up.axe = 1 + 0.2 * perk('axe'); P.hp = P.maxHp = 100 + 8 * perk('body'); P.shield = Math.min(100, 50 + 15 * perk('vest')); P.nades = 3 + perk('nade'); // what earlier runs paid for
  P.pos.set(...site.start); P.vel.set(0, 0, 0); hero.mesh.rotation.x = 0; hero.mesh.visible = true;
}
resetPlayer();
const magSize = i => Math.round(GUNS[i].mag * P.up.mag);

/* ---------- effects ---------- */
function points(max, additive) {
  const g = new THREE.BufferGeometry(), a = { position: new Float32Array(max * 3), color: new Float32Array(max * 4), size: new Float32Array(max) };
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3)); g.setAttribute('color', new THREE.BufferAttribute(a.color, 4)); g.setAttribute('size', new THREE.BufferAttribute(a.size, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uH: { value: 900 }, uNight: mood.uNight }, vertexColors: true,
    vertexShader: 'attribute float size; uniform float uH; varying vec4 vC; void main(){vC=color; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=min(size*uH*projectionMatrix[1][1]*.5/max(.2,-p.z),420.); gl_Position=projectionMatrix*p;}'.replace('vC=color', 'vC=vec4(color)'),
    fragmentShader: `varying vec4 vC; uniform float uNight; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=${additive ? 'pow(max(0.,1.-d),1.6)' : 'smoothstep(1.,.25,d)'}*vC.a; if(a<.01) discard; float s=${additive ? '1.' : '.72+.4*smoothstep(.9,.0,length(gl_PointCoord-vec2(.38,.3)))'}; gl_FragColor=vec4(vC.rgb*s${additive ? '' : '*(1.-.80*uNight)'},a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
  const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 5; scene.add(o); const list = [];
  return {
    list, add(p, v, c, size, life, grav = 0, grow = 0, drag = 0, alpha = 1) { if (list.length < max) list.push({ p: p.clone(), v: v.clone(), c, size, life, t: 0, grav, grow, drag, alpha }); },
    update(dt) {
      m.uniforms.uH.value = renderer.domElement.height; let n = 0;
      for (let i = list.length - 1; i >= 0; i--) { const q = list[i]; q.t += dt; if (q.t >= q.life) { list[i] = list[list.length - 1]; list.pop(); continue; } q.v.y -= q.grav * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt); if (q.p.y < 0.03) { q.p.y = 0.03; q.v.set(q.v.x * 0.4, -q.v.y * 0.3, q.v.z * 0.4); } }
      for (const q of list) { const f = q.t / q.life; a.position.set([q.p.x, q.p.y, q.p.z], n * 3); a.color.set([q.c.r, q.c.g, q.c.b, (f < 0.1 && q.grow ? f * 10 : 1 - f * f) * q.alpha], n * 4); a.size[n++] = q.size * (1 + q.grow * f); }
      g.setDrawRange(0, n); for (const k in g.attributes) g.attributes[k].needsUpdate = true;
    }
  };
}
const fire_ = points(500, true), puff = points(500, false), C = h => new THREE.Color(h);
const cGoo = C(0x6fc22e), cGoo2 = C(0x3f8a24), cDust = C(0xa98b62), cSmoke = C(0x5c5450), cSpark = C(0xffb340).multiplyScalar(4), cFlame = C(0xff5a10).multiplyScalar(1.1), cHot = C(0xffa030).multiplyScalar(1.1), cGrey = C(0xb9b3aa), cAcid = C(0x8dff3a);
const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _o = V3();
const rv = s => _a.set(rnd(-s, s), rnd(-s, s), rnd(-s, s));
function burst(sys, p, n, col, size, speed, life, o = {}) { for (let i = 0; i < n; i++) { rv(speed); if (o.n) _a.addScaledVector(o.n, speed * (o.k ?? 1)); if (o.up) _a.y += rnd(0, o.up); sys.add(p, _a, Array.isArray(col) ? pick(col) : col, size * rnd(0.6, 1.4), life * rnd(0.6, 1.2), o.g ?? 0, o.grow ?? 0, o.drag ?? 0, o.a ?? 1); } }

const glowMat = c => new THREE.MeshBasicMaterial({ color: C(c[0]).multiplyScalar(c[1]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const tracers = Array.from({ length: 24 }, () => { const m = new THREE.Mesh(cyl(0.012, 0.022, 1, 6).rotateX(Math.PI / 2), glowMat([0xffd27a, 5])); m.visible = false; m.frustumCulled = false; scene.add(m); return m; }); let trI = 0;
function tracer(a, b) { const m = tracers[trI++ % 24], L = a.distanceTo(b); if (L < 1) return; Object.assign(m.userData, { a: a.clone(), d: b.clone().sub(a).normalize(), L, t: 0 }); m.visible = true; }
const flash = new THREE.Group(); for (let i = 0; i < 4; i++) { const s = new THREE.Shape(); s.moveTo(0, -0.035); s.quadraticCurveTo(0.12, -0.05, i ? 0.3 : 0.42, 0); s.quadraticCurveTo(0.12, 0.05, 0, 0.035); const m = new THREE.Mesh(new THREE.ShapeGeometry(s), glowMat([0xffb84a, 5])); m.rotation.set(i * Math.PI / 4, -Math.PI / 2, 0); flash.add(m); } flash.visible = false; scene.add(flash);
const light = new THREE.PointLight(0xffa04a, 0, 16, 1.6); scene.add(light); let lightT = 0;
const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; for (let i = 0; i < n; i++) m.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); scene.add(m); return m; };
const shells = inst(part(cyl(0.007, 0.007, 0.035, 8), 0xe8b040, { metal: 0.9, rough: 0.25, shade: 0 }), gunMat, 40), shellD = []; let shI = 0;
const decals = inst(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4d8f26, roughness: 0.15, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }), 60); decals.receiveShadow = true; let deI = 0;
const holes = inst(new THREE.CircleGeometry(0.035, 8), new THREE.MeshBasicMaterial({ color: 0x15120f, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false }), 80); let hoI = 0;
const O3 = new THREE.Object3D(); const put = (m, i) => { O3.updateMatrix(); m.setMatrixAt(i, O3.matrix); m.instanceMatrix.needsUpdate = true; };
function splat(p) { for (let i = 0; i < 4; i++) { O3.position.set(p.x + rnd(-0.6, 0.6), 0.062 + (deI % 20) * 0.0006, p.z + rnd(-0.6, 0.6)); O3.rotation.set(0, rnd(0, 6), 0); O3.scale.set(rnd(0.12, 0.5), 1, rnd(0.12, 0.45)); put(decals, deI++ % 60); } }
const ring = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat([0xffa850, 1.2])); ring.visible = false; scene.add(ring);

/* ---------- night lighting: flashlight, plus five lights shared by the nearest lamps ---------- */
const torch = new THREE.SpotLight(0xfff1d6, 0, 46, 0.42, 0.6, 1); torch.castShadow = true; torch.shadow.mapSize.set(1024, 1024); torch.shadow.camera.near = 0.45; torch.shadow.camera.far = 34; torch.shadow.bias = -0.0006; torch.shadow.normalBias = 0.03; torch.shadow.radius = 3; scene.add(torch, torch.target);
const beam = new THREE.Mesh(W.hazeCone(5.2, 14), W.hazeMat(0xfff1d6, 0.05)); beam.renderOrder = 4; scene.add(beam);
const lampPool = Array.from({ length: 5 }, () => { const l = new THREE.PointLight(0xffffff, 0, 24, 1.8); scene.add(l); return l; }), aimAt = V3(0, 1, -10), tv = V3(0, 0, 0);
let torchOn = true, tick = 0;
function setTime(n) { n ||= !!W.map.night; night = n; world.setMood(n); setRain(n); torch.visible = torch.castShadow = beam.visible = n; renderer.toneMappingExposure = n ? 1.55 : 1.2; for (const l of lampPool) l.visible = n; const g = n ? [0xb01818, 0x7a0d0d] : [0x6fc22e, 0x3f8a24]; cGoo.setHex(g[0]); cGoo2.setHex(g[1]); decals.material.color.setHex(n ? 0x4a0606 : 0x4d8f26); setQuality(Q); }
// Lightning: two soft pulses in the clouds (one slow glow when the system asks for less motion), with thunder following after a delay that depends on how far off it was
const still_ = matchMedia('(prefers-reduced-motion: reduce)'), calm = { matches: false }, setCalm = () => { const m = store.get('motion', 'auto'); calm.matches = m === 'auto' ? still_.matches : m === 'less'; document.documentElement.classList.toggle('calm', calm.matches); }; still_.addEventListener('change', setCalm); setCalm(); const bolt = { next: 9, t: 9, k: 0 };
function storm(dt) {
  if (G.state !== 'pause' && (bolt.next -= dt) < 0) { bolt.next = rnd(28, 60); bolt.t = 0; bolt.k = rnd(0.35, 1); const k = bolt.k; if (G.state === 'play') G.later.push([3.6 - 3 * k, () => sfx('thunder', k)]); }
  bolt.t += dt; const f = calm.matches && !bolt.full ? bolt.k * 0.45 * Math.max(0, Math.sin(Math.min(bolt.t / 1.6, 1) * Math.PI)) : bolt.k * (Math.exp(-bolt.t * 9) * 0.7 + (bolt.t > 0.22 ? Math.exp(-(bolt.t - 0.22) * 4) : 0)); mood.uBolt.value = f; world.sun.intensity = 0.85 + f * 6;
}
function nightLights(dt) {
  mood.uTime.value += dt; if (tick % 6 === 0) world.cull(cam.position, night); if (!night) { tick++; return; } const title = G.state === 'menu', t = mood.uTime.value; storm(dt); if (tick++ % 3 === 0) world.sun.shadow.needsUpdate = true;
  const flick = Math.sin(t * 31) + Math.sin(t * 17.3) + Math.sin(t * 3.1) > 1.1 ? 0.12 : 1, L = W.lamps; for (const l of L) { l.d = l.p.distanceTo(bench.on ? bench.at : P.pos); if (l.mesh) l.mesh.material.uniforms.uK.value = 0.075 * flick; } L.sort((a, b) => a.d - b.d); const edge = L[5].d;
  lampPool.forEach((q, i) => { const l = L[i]; q.position.copy(l.p); q.color.copy(l.c); q.intensity = l.i * smooth(edge, edge - 5, l.d) * (l.k === 'bad' ? flick : l.k === 'police' ? (t * 2 % 1 < 0.5 ? 1 : 0.05) : 1); if (l.k === 'police' && t % 1 > 0.5) q.color.setHex(0x2050ff); });
  if (bench.on) { const q = lampPool[4]; q.position.set(-25.2, 2.6, 21.6); q.color.setHex(0xffd9ae); q.intensity = 9; } else if (title) { const q = lampPool[4]; q.position.set(P.pos.x - 1.5, 2.5, P.pos.z + 2.3); q.color.setHex(0xffcf9c); q.intensity = 36; } else if (G.state === 'pause') { const q = lampPool[4]; _a.copy(cam.position).sub(P.pos); q.position.set(P.pos.x + _a.x * 0.6 + _a.z * 0.35, P.pos.y + 2.5, P.pos.z + _a.z * 0.6 - _a.x * 0.35); q.color.setHex(0xffd3a6); q.intensity = 40 * smooth(0, 0.9, pauseT); }
  const g = guns[P.gun]; g.localToWorld(torch.position.set(0, 0.03, 0.5)); if (P.fp) torch.position.copy(cam.position).addScaledVector(fwd, 0.62).setY(cam.position.y + fwd.y * 0.62 - 0.12); if (title) g.localToWorld(tv.set(0, 0.03, 12)); else tv.copy(aimAt).lerp(g.localToWorld(_a.set(0, 0.03, 10)), Math.max(P.run, P.reload > 0 ? 0.25 : 0)); torch.target.position.copy(tv);
  const on = torchOn && !bench.on && !G.esc && !P.dead && G.state !== 'over'; torch.intensity = on ? 42 * lerp(0.12, 1, smooth(0.4, 4, aimAt.distanceTo(torch.position))) : 0; beam.material.uniforms.uK.value = on ? 0.05 : 0; beam.position.copy(torch.position); beam.quaternion.setFromUnitVectors(_b.set(0, 0, 1), tv.sub(torch.position).normalize());
}

/* ---------- camera and aim helpers ---------- */
const fwd = V3(0, 0, -1), aimP = V3(0, 0, 0), camPos = V3(0, 2, 12), muzzle = V3(0, 0, 0);
function look() { fwd.set(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch)); }
const at3 = (n, p, k = 1, ...r) => sfxAt(n, p, k, ...r);
const roofed = () => W.inside(P.pos.x, P.pos.z) || site.roofed(P.pos.x, P.pos.z, P.pos.y);
const hardGround = () => W.inside(P.pos.x, P.pos.z) || site.hard(P.pos.x, P.pos.z, P.pos.y);

/* ---------- zombies ---------- */
const zs = [], pool = Object.fromEntries(Object.keys(TYPES).map(t => [t, []])), geos = { walker: [zombieGeo('walker', 0), zombieGeo('walker', 1)], runner: [zombieGeo('runner', 0)], brute: [zombieGeo('brute', 0)] };
let made = 0; const REAL = {}, poseZombie = z => z.rig.real ? poseReal(z) : poseMade(z);
const LOOK = { spitter: [[0.6, 1.15, 0.5], [0.07, 0.6, 0.05]], exploder: [[1.25, 0.8, 0.55], [2.6, 0.75, 0.08]], boss: [[0.85, 0.5, 0.5], [0.6, 0.02, 0.015]], matron: [[1.15, 1.1, 1.05], [0.75, 0.05, 0.12]], bloater: [[0.75, 1.0, 0.45], [0.28, 1.3, 0.05]], crawler: [[0.75, 0.8, 0.95], [0, 0, 0]] }; // skin tint, and the colour glowing through the veins
function dress(z, T) { const rig = realRig(T), k = rnd(0.8, 1.2), L = LOOK[z.type] || [[1, 1, 1], [0, 0, 0]]; rig.u.uLift.value.setRGB(L[0][0] * k * rnd(0.92, 1.08), L[0][1] * k, L[0][2] * k * rnd(0.9, 1.08)); rig.u.uGlow.value.setRGB(...L[1]); // no two quite alike
  rig.mesh.rotation.order = 'YXZ'; rig.mesh.visible = false; scene.add(rig.mesh); return Object.assign(z, { rig, mat: null, u: rig.u }); }
function newZ(type) { if (REAL[type]) return dress({ type, id: made++, dir: V3(0, 0, 1), pos: V3(0, 0, 0), push: V3(0, 0, 0) }, REAL[type]); const mat = charMat(1), rig = spawnRig(pick(geos[TYPES[type].base || type]), mat); rig.mesh.rotation.order = 'YXZ'; rig.mesh.visible = false; scene.add(rig.mesh); return { type, rig, mat, u: mat.userData.u, id: made++, dir: V3(0, 0, 1), pos: V3(0, 0, 0), push: V3(0, 0, 0) }; }
for (const [t, n] of [['walker', 12], ['runner', 8], ['brute', 3], ['crawler', 4], ['spitter', 3], ['exploder', 3]]) for (let i = 0; i < n; i++) pool[t].push(newZ(t));
function spawnZ(type, x, z) {
  const q = pool[type].pop() || newZ(type), T = TYPES[type], k = (1 + (G.wave - 1) * 0.1) * G.D.hp;
  Object.assign(q, { hp: T.hp * k, max: T.hp * k, T, state: 'rise', t: rnd(0, 9), st: 0, ph: rnd(0, 6), spd: 0, atk: 0, did: false, hitX: 0, hitZ: 0, seed: rnd(0, 9), fall: 0, los: false, losT: rnd(0, 0.3), speed: T.speed * (site.indoor ? 0.9 : 1) * rnd(0.85, 1.15) * Math.min(1.35, 1 + G.wave * 0.02) * G.D.speed * (G.mod.fast ? 1.18 : 1), nest: false, gy: 0, size: T.scale * rnd(0.95, 1.06), groan: rnd(1, 6), face: Math.atan2(P.pos.x - x, P.pos.z - z), popped: false, low: type === 'crawler', legs: 0, hold: false, side: Math.random() < (type === 'runner' ? 0.85 : 0.45) ? (Math.random() < 0.5 ? -1 : 1) : 0, dodge: rnd(1, 4), leap: 0, jam: 0, slow: 0, stun: 0, chg: 0, call: undefined, vt: 0, up: 0, burn: 0, cast: 0, wait: rnd(1, 2.5), fuse: 0, chg: 0, idle: 0 });
  if (site.indoor && G.state === 'play') { q.state = q.rig.real && !q.low ? 'feed' : 'chase'; q.up = q.state === 'feed' ? 0.001 : 0; }
  q.pos.set(x, 0, z); q.push.set(0, 0, 0); q.u.uDis.value = 0; q.u.uFlash.value = 0; q.rig.B.head.scale.setScalar(1); q.rig.mesh.scale.setScalar(q.size); q.rig.mesh.castShadow = true; q.rig.mesh.visible = true; q.rig.mesh.rotation.set(0, q.face, 0); q.rig.mesh.position.set(x, q.state === 'rise' ? -2 * q.size : 0, z); if (q.rig.real) { q.rig.snap = true; q.rig.last = q.t; q.rig.hitT = 9; q.rig.hitWas = 0; q.rig.dead = ''; } zs.push(q); return q;
}
function spawnSpot() {
  look(); let best = null; if (site.wall && P.pos.z > site.wall.z0) return null; // the roof: they climb up instead
  for (let i = 0; i < (site.indoor ? 90 : 40); i++) { const a = rnd(0, 6.283), r = site.indoor ? rnd(9, 26) : rnd(15, 30), x = P.pos.x + Math.cos(a) * r, z = P.pos.z + Math.sin(a) * r; if (!W.inArena(x, z, 2) || !site.indoor && W.inside(x, z) || W.isBlocked(x, z) || !W.reach(x, z)) continue; if (site.indoor) { if (W.pathLen(x, z) < 13 || W.pathLen(x, z) > 48 || W.sees(P.pos, x, z)) continue; return [x, z]; } best = [x, z]; if (Math.cos(a) * fwd.x + Math.sin(a) * fwd.z < 0.55 || r > 24) return best; }
  return best;
}
// On the roof they come over the edge
function climb(z) { const s = Math.floor(rnd(0, 4)), u = rnd(-0.85, 0.85), [ax, az, bx, bz] = s < 2 ? [s ? 17.9 : -17.9, 76 + u * 18, s ? 16 : -16, 76 + u * 18] : [u * 17, s === 2 ? 57.1 : 94.9, u * 17, s === 2 ? 59 : 93]; if (W.isBlocked(bx, bz) || Math.hypot(bx - P.pos.x, bz - P.pos.z) < 5) return climb(z); z.pos.set(ax, 0, az); vault(z, ax, az, bx, bz, 1, -2); }
const onRoof = () => !!site.wall && P.pos.z > site.wall.z0;
function arrive(type) { if (onRoof()) { const z = spawnZ(type, 0, 60); climb(z); return z; } const s = spawnSpot(); return s ? spawnZ(type, ...s) : null; }
const SPH = [['head', 0.15, 0.175, 2, true], ['chest', 0.08, 0.27, 1], ['spine', 0.02, 0.23, 1], ['hips', -0.04, 0.22, 1], ['shinL', 0, 0.14, 0.75], ['shinR', 0, 0.14, 0.75], ['footL', 0.05, 0.13, 0.75], ['footR', 0.05, 0.13, 0.75], ['foreL', -0.08, 0.1, 0.75], ['foreR', -0.08, 0.1, 0.75]];
function rayZ(o, d, max, skip) {
  let best = null;
  for (const z of zs) {
    if (skip?.has(z) || z.state === 'dying' || z.state === 'rise' && z.st < 0.35) continue; const s = z.size; _b.copy(z.pos).sub(o); _b.y += z.low ? 0.4 * s : s; const tc = _b.dot(d); if (tc < -2 || _b.lengthSq() - tc * tc > 2.6 * s * s) continue;
    for (const [bn, oy, r, mul, hd] of z.rig.hits || SPH) { _b.set(0, oy, 0).applyMatrix4(z.rig.B[bn].matrixWorld).sub(o); const k = _b.dot(d), h2 = r * r * s * s - (_b.lengthSq() - k * k); if (h2 < 0) continue; const t = k - Math.sqrt(h2); if (t > 0 && t < max && (!best || t < best.t - (hd ? 0.12 : 0))) best = { z, t, mul, hd: !!hd, leg: /Leg|shin|foot/.test(bn) }; }
  }
  return best;
}
function hurtZ(z, dmg, head, p, dir, how = '') {
  if (z.state === 'dying') return; if (how === 'Axe' && z.hold) letGo(true); z.hp -= dmg; z.u.uFlash.value = 0.55; const f = clamp(dmg / 60, 0.3, 1.4) / z.T.scale ** 2, rel = angDiff(z.face, Math.atan2(dir.x, dir.z)); z.hitX = clamp(z.hitX + Math.cos(rel) * f * 0.7, -1, 1); z.hitZ = clamp(z.hitZ - Math.sin(rel) * f * 0.7, -1, 1); z.push.addScaledVector(_c.set(dir.x, 0, dir.z), f * 2.2); if (!z.T.heavy && dmg > 30) z.atk = z.atk > 0.55 ? z.atk : 0;
  burst(puff, p, 5, [cGoo, cGoo2], 0.085, 1.6, 0.5, { g: 9, n: _c.copy(dir).negate(), k: 0.8 }); at3(head ? 'headpop' : 'splat', p, 0.8); num(p, Math.round(dmg), head); mark(head, z.hp <= 0); if (z.hp <= 0) killZ(z, head, dir, how);
}
function killZ(z, head, dir, how) {
  z.state = 'dying'; z.st = 0; z.atk = 0; z.burn = 0; z.back = Math.cos(angDiff(z.face, Math.atan2(dir.x, dir.z))) < 0.3 ? -1 : 1; z.push.addScaledVector(_c.set(dir.x, 0, dir.z), how === 'Blown up' ? 7 : 2.5); if (how === 'Blown up') z.vy = rnd(2, 5); else z.vy = 0;
  if (head && !how) { z.popped = true; z.rig.B.head.getWorldPosition(_o); burst(puff, _o, 22, [cGoo, cGoo2, C(0xe0708a)], 0.12, 3, 0.8, { g: 10, up: 3 }); z.rig.B.head.scale.setScalar(0.001); }
  splat(z.pos); sfx('kill'); at3('die', z.pos, 1, z.type);
  addScrap(z.T.boss ? 60 : z.T.heavy ? 5 : 1); G.kills++; G.comboT = 3.2; G.combo++; const pts = Math.round(z.T.score * (head ? 1.5 : 1) * Math.min(4, 1 + (G.combo - 1) * 0.1)); G.score += pts; kill(pts, how || (head ? 'Headshot' : z.type[0].toUpperCase() + z.type.slice(1))); powers.kill(head); if (z.type === 'exploder') G.later.push([0.12, () => burstZ(z)]);
  if (P.up.leech && !P.dead) P.hp = Math.min(P.maxHp, P.hp + P.up.leech);
  if (z.T.boss) { for (const [i, k] of ['med', 'shield', 'ammo'].entries()) drop(_o.set(z.pos.x + i - 1, 0, z.pos.z + 0.5), k); banner(`${z.T.name[4].toUpperCase()}${z.T.name.slice(5)} down`, '+5,000 points'); if (z.type === 'matron') lightsBack(); if (z.type === 'bloater') G.later.push([0.9, () => { explode(z.pos.clone().setY(1), 6, 200, 0.7, 30); for (let i = 0; i < 7; i++) puddle(z.pos.x + Math.cos(i * 0.9) * (i ? 2.3 : 0), z.pos.z + Math.sin(i * 0.9) * (i ? 2.3 : 0), 7); }]); } else if (z.T.heavy || Math.random() < 0.2) drop(z.pos); if (head && P.up.boom && !how) { const p = z.pos.clone().setY(1); G.later.push([0.06, () => explode(p, 3, 90, 0.5)]); }
}
const flow = V3(0, 0, 0);
// Grabs: one at a time. It holds you still and bites until you shake it off, kill it or hit it with the axe
let grabAt = 0; const GRAB = { z: null, k: 0, t: 0, was: false };
function seize(z) { GRAB.z = z; GRAB.k = 0; GRAB.t = 0; z.hold = true; z.atk = 0; P.reload = 0; P.shake = Math.max(P.shake, 0.5); at3('attack', z.pos, 1.5, z.type); sfx('hurt'); }
function letGo(shove) { const z = GRAB.z; if (!z) return; GRAB.z = null; z.hold = false; grabAt = G.time + rnd(9, 14) / G.D.cap; if (shove && z.state === 'chase') { const d = Math.atan2(z.pos.x - P.pos.x, z.pos.z - P.pos.z); z.push.set(Math.sin(d) * 9, 0, Math.cos(d) * 9); z.hitX = 1; z.stagger = 1.1; sfx('swing', 1, 0); at3('axe', z.pos, 0.6); } }
function grabbed(dt) { // called every step while something has hold of you
  const z = GRAB.z; if (!z) return; if (z.state !== 'chase' || !zs.includes(z) || P.dead || G.esc) return letGo(false); const e = keys.has('KeyE'); if (e && !GRAB.was) { GRAB.k += 0.17; P.shake = Math.max(P.shake, 0.3); sfx('jump'); } GRAB.was = e; GRAB.k = Math.max(0, GRAB.k - dt * 0.22);
  if ((GRAB.t -= dt) < 0) { GRAB.t = 0.55; hurtP(5, z.pos); at3('splat', z.pos, 0.6); } if (GRAB.k >= 1) letGo(true);
}
// Climbing through a window, or over the edge of a roof
function vault(z, ax, az, bx, bz, h, y0 = 0) { Object.assign(z, { state: 'vault', vt: 0, va: [ax, y0, az], vb: [bx, 0, bz], vh: h, atk: 0 }); z.face = Math.atan2(bx - ax, bz - az); z.push.set(0, 0, 0); }
function vaulting(z, dt) {
  const o = z.vt; z.vt = Math.min(1, z.vt + dt / (z.type === 'runner' ? 0.75 : 1.15)); const t = z.vt, m = z.rig.mesh, [ax, ay, az] = z.va, [bx, , bz] = z.vb, k = smooth(0.1, 0.9, t); if (o < 0.35 && t >= 0.35) at3('swing', z.pos, 0.7);
  z.pos.set(lerp(ax, bx, k), 0, lerp(az, bz, k)); z.gy = t < 0.5 ? lerp(ay, z.vh, smooth(0, 0.45, t)) : z.vh * (1 - smooth(0.6, 1, t)); m.position.set(z.pos.x, z.gy, z.pos.z); m.rotation.set(0, z.face, 0); poseZombie(z); m.updateMatrixWorld(true); if (t >= 1) { z.state = 'chase'; z.gy = 0; z.dir.set(Math.sin(z.face), 0, Math.cos(z.face)); }
}
function cripple(z) { if (z.low || z.T.heavy || z.state !== 'chase' || !z.rig.real || z.type === 'exploder' || z.type === 'spitter') return; z.low = true; z.atk = 0; z.speed = rnd(1.5, 2.1); feed('Legs gone'); } // enough leg damage leaves it crawling
function burstZ(z) { const p = z.pos.clone().setY(0.9); z.rig.mesh.visible = false; z.st = 9; burst(puff, p, 26, [cGoo, cGoo2], 0.2, 6, 0.9, { g: 12, up: 4 }); splat(p); explode(p, 4.2, 150, 0.75, 28, 1); }
const dirOf = (z, i) => { const x = P.pos.x - z.pos.x, y = P.pos.z - z.pos.z, l = Math.hypot(x, y) || 1; return (i ? y : x) / l; };
// What the special zombies do on top of chasing. Returns the speed to move at.
let dark = 0; const lightsBack = () => { if (dark > 0) { dark = 0; if (M.power) W.power?.(true); } };
const THINK = {
  matron(z, d, v, dt) { // screams for help and puts the lights out; crouches, then leaps
    if (z.stun > 0) { z.stun -= dt; return 0; }
    if (z.cast > 0) { const o = z.cast; z.cast += dt / 1.7; if (o < 0.35 && z.cast >= 0.35) { P.shake = Math.max(P.shake, 0.6); for (let i = 0; i < 3 && zs.length < 24; i++) arrive('crawler'); if (site.indoor && M.power) { dark = 7; W.power(false); } } if (z.cast >= 1) z.cast = 0; return 0; }
    if (z.leap > 0) {
      z.leap -= dt; z.face = z.face0; const air = z.leap < 0.8 && z.leap > 0.15; if (z.leap <= 0) { z.stun = 0.9; P.shake = Math.max(P.shake, 0.5); at3('stomp', z.pos, 1.3); burst(puff, _o.copy(z.pos).setY(0.1), 14, cDust, 0.4, 3, 0.9, { up: 1.5, g: 3, grow: 1 }); if (z.open && d < 3 && P.pos.y < 1) hurtP(12, z.pos); }
      if (air && z.open && d < 1.9 && !z.did && P.pos.y < 2) { z.did = true; hurtP(22, z.pos); P.vel.x += Math.sin(z.face) * 10; P.vel.z += Math.cos(z.face) * 10; } return air ? 12.5 : 0;
    }
    if (z.los && z.atk <= 0 && !P.dead) { z.wait -= dt; z.call = (z.call ?? 3) - dt; if (z.call < 0) { z.call = rnd(13, 18); z.cast = 0.01; at3('scream', z.pos); return 0; } if (z.wait < 0 && d > 4.5 && d < 11) { z.wait = rnd(3.5, 6); z.leap = 1.3; z.did = false; z.face0 = z.face; at3('attack', z.pos, 1.6, 'matron'); } } return v;
  },
  bloater(z, d, v, dt) { // slow, and covers the floor in acid
    if (z.cast > 0) { const o = z.cast; z.cast += dt / 1.8; for (const [k, a] of [[0.35, 0], [0.45, -0.22], [0.55, 0.22], [0.65, -0.42], [0.75, 0.42]]) if (o < k && z.cast >= k) spit(z, a); if (z.cast >= 1) z.cast = 0; return 0; }
    if ((z.call = (z.call ?? 2) - dt) < 0) { z.call = 1.5; if (z.spd > 0.5) puddle(z.pos.x, z.pos.z, 4); } if (z.los && d > 3.5 && d < 17 && z.atk <= 0 && (z.wait -= dt) < 0 && !P.dead) { z.wait = rnd(3.5, 5.5); z.cast = 0.01; at3('growl', z.pos, 1.5, 'bloater'); } return v;
  },
  runner(z, d, v, dt) { // sidesteps when you line it up, and throws itself at you from a few metres off
    if (z.low) return v; const fx = -dirOf(z, 0), fz = -dirOf(z, 1);
    if (z.leap > 0) { z.leap -= dt; if (z.open && d < 1.5 && !z.did && P.pos.y < 1.6) { z.did = true; hurtP(z.T.dmg * 1.3, z.pos); P.vel.x += fx * -5; P.vel.z += fz * -5; } return z.leap > 0.55 ? 0 : z.leap > 0.1 ? 11 : 1; }
    if ((z.dodge -= dt) < 0 && z.los && !P.dead) {
      if (d > 3 && d < 5.5) { z.leap = 0.85; z.did = false; z.dodge = rnd(3, 6); at3('attack', z.pos, 1.2, 'runner'); }
      else if (d > 7 && d < 26 && fwd.x * fx + fwd.z * fz > 0.995) { const s = Math.random() < 0.5 ? -1 : 1; z.push.set(-fz * s * 9, 0, fx * s * 9); z.dodge = rnd(1.4, 3); } else z.dodge = 0.12;
    } return v;
  },
  walker(z, d, v) { // now and then one gets its arms round you
    if (z.stagger > 0) return 0; if (!z.low && z.rig.real && z.atk > 0.45 && z.atk < 0.6 && !z.did && z.open && d < 1.7 && !GRAB.z && G.time > grabAt && P.ground && P.pos.y < 0.5 && !P.dead && G.wave > 0 && P.mel <= 0) { z.did = true; if (Math.random() < 0.4) seize(z); else grabAt = G.time + 1.5; } return v;
  },
  spitter(z, d, v, dt) {
    if (z.cast > 0) { const o = z.cast; z.cast += dt / 1.15; if (o < 0.5 && z.cast >= 0.5) spit(z); if (z.cast >= 1) z.cast = 0; return 0; }
    if (z.los && d < 13 && d > 2.6 && (z.wait -= dt) < 0 && !P.dead && G.time > spitAt) { spitAt = G.time + 1.3; z.cast = 0.01; z.wait = rnd(3.2, 5); at3('growl', z.pos, 1, 'spitter'); }
    return z.los && d < 9 && d > 2.6 ? 0 : v;
  },
  exploder(z, d, v, dt) {
    if (z.rig.real) z.u.uGlow.value.setRGB(2.6, 0.75, 0.08).multiplyScalar(z.fuse ? 2 + 2 * Math.sin(z.fuse * 40) : 0.7 + 0.4 * Math.sin(z.t * 5)); else if (z.fuse) z.u.uFlash.value = 0.5 + 0.5 * Math.sin(z.fuse * 40);
    if (z.fuse) { if ((z.fuse += dt / 0.8) >= 1) { z.state = 'dying'; z.st = 0; z.vy = 0; z.back = 1; burstZ(z); } return v * 0.35; }
    if (z.open && d < 2.5 && P.pos.y < 2.7 && !P.dead) { z.fuse = 0.01; at3('fuse', z.pos); } return v;
  },
  boss(z, d, v, dt) { // roar, then charge in a straight line; hitting a wall leaves it stunned
    if (z.cast > 0) { z.cast += dt / 1.25; z.face0 = z.face; if (z.cast >= 1) { z.cast = 0; z.chg = 0.01; } return 0; }
    if (z.chg > 0) {
      z.chg += dt; z.face = z.face0; const hit = z.open && Math.hypot(P.pos.x - z.pos.x, P.pos.z - z.pos.z) < 2.5; if (Math.random() < 0.5) burst(puff, _o.copy(z.pos).setY(0.1), 1, cDust, 0.4, 1.5, 0.8, { up: 2, g: 3, grow: 1 });
      if (hit && P.pos.y < 2) { hurtP(24, z.pos); P.vel.x += Math.sin(z.face) * 15; P.vel.z += Math.cos(z.face) * 15; P.vel.y = 3; P.ground = false; } const wall = z.chg > 0.4 && z.spd < 3; if (wall) { P.shake = Math.max(P.shake, 0.6); at3('stomp', z.pos, 1.6); z.stun = 1.6; } if (hit || wall || z.chg > 1.5) z.chg = 0; return 10.5;
    }
    if (z.stun > 0) { z.stun -= dt; return 0; }
    if (z.los && d > 5 && d < 24 && z.atk <= 0 && (z.wait -= dt) < 0 && !P.dead) { z.cast = 0.01; z.wait = rnd(5, 8); at3('roar', z.pos); P.shake = Math.max(P.shake, 0.4); } return v;
  }
};
// Acid: globs in flight, and the pools they leave
const UP3 = V3(0, 1, 0), globG = new THREE.SphereGeometry(0.15, 14, 10), globM = new THREE.MeshBasicMaterial({ color: C(0x7dff2a).multiplyScalar(1.6) }), globs = []; let burnT = 0, spitAt = 0; const pools = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, uniforms: { uT: mood.uTime, uK: { value: 0 } }, vertexShader: 'varying vec2 q; void main(){ q=position.xz/1.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 q; uniform float uT,uK; void main(){ float a=atan(q.y,q.x), r=length(q)*(1.+.12*sin(a*5.+1.)+.07*sin(a*9.)); float b=.5+.5*sin(q.x*14.+uT*3.)*sin(q.y*13.-uT*2.4); gl_FragColor=vec4(mix(vec3(.10,.32,.02),vec3(.45,1.,.12),b*b),smoothstep(1.,.8,r)*uK*.8); }' })); m.visible = false; m.renderOrder = 3; scene.add(m); return { m, t: 0 }; }); let poI = 0;
function puddle(x, z, t) { const o = pools[poI++ % 16]; o.t = t; burnT = Math.max(burnT, 0.6); o.m.visible = true; o.m.position.set(x, W.groundAt(x, z, 0.4) + 0.075, z); o.m.rotation.y = rnd(0, 6); }
function spit(z, side = 0) { z.rig.B.head.getWorldPosition(_o); const T = clamp(z.pos.distanceTo(P.pos) / 11, 0.45, 1.25), m = new THREE.Mesh(globG, globM); m.position.copy(_o); m.frustumCulled = false; scene.add(m); const v = V3(P.pos.x + P.vel.x * T * 0.55, P.pos.y + 1, P.pos.z + P.vel.z * T * 0.55).sub(_o).divideScalar(T); v.y += 6 * T; if (side) v.applyAxisAngle(UP3, side); globs.push({ m, v, t: 0 }); at3('spit', z.pos); }
function acid(dt) {
  burnT -= dt;
  for (let i = globs.length - 1; i >= 0; i--) {
    const q = globs[i], L = q.v.length() * dt, h = W.rayWorld(q.m.position, _b.copy(q.v).normalize(), L + 0.05); q.t += dt; q.v.y -= 12 * dt; q.m.position.addScaledVector(q.v, dt); if (Math.random() < 0.5) puff.add(q.m.position, _a.set(0, 0, 0), cAcid, 0.1, 0.4, 4);
    const p = q.m.position, me = !P.dead && Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < 0.55 && p.y > P.pos.y && p.y < P.pos.y + 1.9, gy = W.groundAt(p.x, p.z, p.y + 0.3), down = p.y < gy + 0.1; if (!me && !down && !(h.c && h.t <= L + 0.05) && q.t < 4) continue;
    if (me) hurtP(8, _o.copy(p).addScaledVector(q.v, -0.2)); burst(puff, p, 12, cAcid, 0.12, 2.5, 0.6, { g: 10, up: 2 }); at3('sizzle', p); scene.remove(q.m); globs.splice(i, 1);
    if (me || down) { const o = pools[poI++ % 16]; o.t = 4; burnT = Math.max(burnT, 0.6); o.m.visible = true; o.m.position.set(p.x, W.groundAt(p.x, p.z, p.y + 0.3) + 0.075, p.z); o.m.rotation.y = rnd(0, 6); }
  }
  for (const o of pools) if (o.m.visible) { o.t -= dt; o.m.material.uniforms.uK.value = clamp(o.t, 0, 1); if (o.t <= 0) { o.m.visible = false; continue; } if (Math.hypot(P.pos.x - o.m.position.x, P.pos.z - o.m.position.z) < 1.45 && P.pos.y < o.m.position.y + 0.4 && burnT < 0) { burnT = 0.5; hurtP(3, o.m.position); } }
}
function wipeAcid() { for (const q of globs) scene.remove(q.m); globs.length = 0; for (const o of pools) o.m.visible = false; }
function spawnBoss(which) {
  const L = site.bosses, type = which || (M.on ? L[Math.random() < 0.65 ? 0 : 1] : [...L, L[0] === 'boss' ? 'matron' : 'boss'][(G.wave / 5 - 1 | 0) % 3]), z = arrive(type) || spawnZ(type, ...site.start.filter((_, i) => i !== 1)); at3('roar', z.pos); banner(cap1(z.T.name), z.T.tip); return z;
}
function updateZ(z, dt) {
  const m = z.rig.mesh, T = z.T; z.t += dt; z.st += dt; z.u.uFlash.value = Math.max(0, z.u.uFlash.value - dt * 5); z.hitX = damp(z.hitX, 0, 8, dt); z.hitZ = damp(z.hitZ, 0, 8, dt);
  if (z.state === 'dying') {
    z.vy -= 14 * dt; z.pos.y = Math.max(0, z.pos.y + z.vy * dt); if (z.pos.y === 0) z.vy = 0; z.pos.addScaledVector(z.push, dt); z.push.multiplyScalar(Math.exp(-4 * dt)); W.pushOut(z.pos, 0.3); z.fall = Math.min(1, z.st / 0.5); const f = z.fall * z.fall;
    poseZombie(z); if (z.type === 'exploder' && z.st > 8) { m.visible = false; return true; } const rl = z.rig.real, lie = rl ? 2.6 : 1.1; m.rotation.set(rl ? 0 : z.back * f * 1.5, z.face, 0); m.position.copy(z.pos); m.position.y += z.gy; if (!rl) m.position.y += Math.sin(f * 1.57) * 0.16 * z.size; if (z.st > lie) { m.castShadow = false; z.u.uDis.value = clamp(z.st - lie, 0, 1); } if (z.st > lie + 1) { m.visible = false; return true; } return false;
  }
  if (z.state === 'rise') {
    const f = clamp(z.st / 1.3, 0, 1); m.position.set(z.pos.x + rnd(-0.015, 0.015), -1.9 * z.size * (1 - smooth(0, 1, f)), z.pos.z); if (Math.random() < 0.5) burst(puff, _o.set(z.pos.x + rnd(-0.4, 0.4), 0.05, z.pos.z + rnd(-0.4, 0.4)), 2, cDust, 0.16, 0.9, 0.7, { g: 6, up: 3 }); z.spd = 0; poseZombie(z); if (f >= 1) z.state = 'chase'; m.updateMatrixWorld(true); return false;
  }
  if (z.state === 'vault') { vaulting(z, dt); return false; }
  if (z.state === 'feed') { // on its knees over somebody, until it notices you
    if (!z.up && (Math.hypot(P.pos.x - z.pos.x, P.pos.z - z.pos.z) < 8 || z.hp < z.max)) { z.up = 0.001; at3('growl', z.pos, 1, z.type); } if (z.up && (z.up += dt / 0.9) >= 1) z.state = 'chase'; z.spd = 0; m.position.set(z.pos.x, 0, z.pos.z); m.rotation.set(0, z.face, 0); poseZombie(z); m.updateMatrixWorld(true); return false;
  }
  const dx = P.pos.x - z.pos.x, dz = P.pos.z - z.pos.z, d = Math.hypot(dx, dz) || 1, reach = T.reach * (z.size / T.scale) + (P.pos.y > 0.6 && W.groundAt(P.pos.x, P.pos.z, P.pos.y + 0.1) > 0.6 ? 0.5 : 0); // standing on something: it leans in, so the middle of a wide roof unit is not safe
  z.losT -= dt; if (z.losT <= 0) { z.losT = 0.3; _o.set(z.pos.x, 0.65, z.pos.z); const h = W.rayWorld(_o, _b.set(dx / d, 0, dz / d), d); z.los = h.t >= d - 0.3; }
  z.open = d > 6 || W.open(z.pos.x, z.pos.z, P.pos.x, P.pos.z, z.low && P.pos.y < 0.5 ? 0.6 : P.pos.y + 1.5, true); // nothing solid between it and you
  if (z.hold) { z.pos.set(P.pos.x - dx / d * 1.12, 0, P.pos.z - dz / d * 1.12); z.face = Math.atan2(dx, dz); z.spd = 0; poseZombie(z); m.position.set(z.pos.x, P.pos.y, z.pos.z); m.rotation.set(0, z.face, 0); m.updateMatrixWorld(true); return false; }
  z.jam = Math.max(0, z.jam - dt); if (z.los && d > 2.2 && z.spd < 0.4 && !z.atk && !z.cast && !(z.stun > 0) && !z.stagger && !z.leap) { if ((z.slow += dt) > 0.7) { z.slow = 0; z.jam = 3; } } else z.slow = 0; // it can see you through a gap it does not fit through: walk round
  const direct = z.los && !z.jam, way = direct ? null : W.flowDir(z.pos.x, z.pos.z, flow, !!T.heavy || z.low || z.type === 'exploder'); if (direct || !way) flow.set(dx / d, 0, dz / d);
  if (way && way.bx !== undefined && Math.hypot(way.ax - z.pos.x, way.az - z.pos.z) < 0.9 && z.atk <= 0) { const by = zs.some(o => o.state === 'vault' && Math.hypot(o.vb[0] - way.bx, o.vb[2] - way.bz) < 1.5); if (!by) { vault(z, z.pos.x, z.pos.z, way.bx, way.bz, way.h); return false; } }
  if (direct && z.side && d > 4.5 && d < 24 && !T.heavy && !z.fuse) { // spread out and come from the sides instead of in a line
    const k = z.side * smooth(4.5, 9, d) * (z.type === 'runner' ? 1.0 : 0.7), fx = (dx - dz * k) / d, fz = (dz + dx * k) / d, l = Math.hypot(fx, fz); if (W.isBlocked(z.pos.x + fx / l * 1.6, z.pos.z + fz / l * 1.6) || !W.inArena(z.pos.x + fx * 2, z.pos.z + fz * 2, 1)) z.side *= -1; else flow.set(fx / l, 0, fz / l);
  }
  z.dir.lerp(flow, 1 - Math.exp(-7 * dt)); if (z.open && (z.atk > 0 || d < reach * 1.4)) z.dir.set(dx / d, 0, dz / d);
  z.face += clamp(angDiff(z.face, Math.atan2(z.dir.x, z.dir.z)), -7 * dt, 7 * dt);
  z.stagger = Math.max(0, (z.stagger || 0) - dt); let v = z.speed * (z.atk > 0 ? 0.25 : 1) * (z.type === 'walker' && !z.low ? (z.rig.real ? 0.75 : 0.75 + 0.35 * Math.sin(z.ph * 2)) : 1) * (1 - clamp(Math.abs(z.hitX) + Math.abs(z.hitZ), 0, 0.8)); if (d < reach * 0.72 && z.open || P.dead) v = 0; if (THINK[z.type]) { v = THINK[z.type](z, d, v, dt); if (z.state === 'dying') return false; }
  _c.set(Math.sin(z.face) * v, 0, Math.cos(z.face) * v);
  for (const o of zs) if (o !== z && o.state !== 'dying') { const ex = z.pos.x - o.pos.x, ez = z.pos.z - o.pos.z, r = 0.42 * (z.size + o.size), e = Math.hypot(ex, ez); if (e < r && e > 1e-4) { const k = (r - e) / r * 5 * (o.size / z.size); _c.x += ex / e * k; _c.z += ez / e * k; } }
  _c.add(z.push); z.push.multiplyScalar(Math.exp(-7 * dt)); const ox = z.pos.x, oz = z.pos.z; z.pos.addScaledVector(_c, dt); W.pushOut(z.pos, 0.33 * z.size); const pd = Math.hypot(z.pos.x - P.pos.x, z.pos.z - P.pos.z), pr = 0.3 + 0.3 * z.size; if (pd < pr && P.pos.y < 1.5 && pd > 1e-4) { z.pos.x = P.pos.x + (z.pos.x - P.pos.x) / pd * pr; z.pos.z = P.pos.z + (z.pos.z - P.pos.z) / pd * pr; }
  z.spd = damp(z.spd, Math.hypot(z.pos.x - ox, z.pos.z - oz) / dt, 10, dt); const op = z.ph; z.ph += z.spd * dt * (z.type === 'runner' ? 2.3 : 4.3 / z.size); if (T.heavy && Math.floor(op / Math.PI) !== Math.floor(z.ph / Math.PI)) { at3('stomp', z.pos, 0.5); if (d < 12) P.shake = Math.max(P.shake, 0.22 * (1 - d / 12)); }
  if (z.atk > 0) {
    const o = z.atk; z.atk += dt / (T.wind / 0.62); if (o < 0.5 && z.atk >= 0.5) at3('swing', z.pos);
    if (z.atk > 0.66 && !z.did) { z.did = true; if (z.open && d < reach * 1.18 && P.pos.y < 2.7 && Math.abs(angDiff(z.face, Math.atan2(dx, dz))) < 1) { hurtP(T.dmg * (1 + G.wave * 0.03), z.pos); if (T.heavy) { P.vel.x += dx / d * 9; P.vel.z += dz / d * 9; } } if (T.heavy) { P.shake = Math.max(P.shake, 0.5); burst(puff, _o.set(z.pos.x + Math.sin(z.face) * 1.6, 0.1, z.pos.z + Math.cos(z.face) * 1.6), 14, cDust, 0.3, 2, 0.8, { up: 2, g: 4, grow: 1 }); at3('stomp', z.pos, 1.4); } }
    if (z.atk >= 1) z.atk = 0;
  } else if (z.open && d < reach && P.pos.y < 2.7 && !P.dead && !z.cast && !z.chg && z.type !== 'exploder') { z.atk = 0.01; z.did = false; at3('attack', z.pos, 0.9, z.type); }
  z.groan -= dt; if (z.groan < 0) { z.groan = rnd(3, 9); at3('growl', z.pos, 0.8, z.type); }
  z.idle = (site.wall && P.pos.z > site.wall.z0) !== (site.wall && z.pos.z > site.wall.z0) ? 99 : (d > 14 || !z.los && !z.fuse) && z.spd < 0.35 && !(z.stun > 0) && !z.cast || d > 27 && !z.nest ? (z.idle || 0) + dt : 0; if (z.idle > (d > 27 ? 4 : 7)) { z.idle = 0; if (onRoof()) { climb(z); return false; } const q = spawnSpot(); if (q) { z.pos.set(q[0], 0, q[1]); z.state = site.indoor ? 'chase' : 'rise'; z.st = 0; z.rig.snap = true; z.push.set(0, 0, 0); } } // stuck on scenery, or left far behind: dig in and come up elsewhere
  poseZombie(z); const near = d < 12 || T.heavy; if (m.castShadow !== near) m.castShadow = near; const lay = z.low && !z.rig.real; m.rotation.set(lay ? 1.25 : 0, z.face, 0); m.position.copy(z.pos); z.gy = damp(z.gy, W.groundAt(z.pos.x, z.pos.z, 0), 12, dt); m.position.y += z.gy; if (lay) m.position.y += 0.2; if (z.low && z.atk > 0) { const k = 0.4 * Math.sin(Math.PI * z.atk); m.position.x += Math.sin(z.face) * k; m.position.z += Math.cos(z.face) * k; } m.updateMatrixWorld(true); return false;
}

/* ---------- pickups, grenades, barrels ---------- */
const itemGeo = {
  med: merge([part(rbox(0.46, 0.34, 0.2, 0.05, 2), 0xf6f3ea), part(rbox(0.24, 0.08, 0.22, 0.01), 0xe2352a, { glow: 0.6 }), part(rbox(0.08, 0.24, 0.22, 0.01), 0xe2352a, { glow: 0.6 }), part(torus(0.08, 0.018, 12, 3.14), 0x55595e, { p: [0, 0.17, 0] })]),
  shield: merge([part(cyl(0.13, 0.15, 0.3, 18), 0x3fb8ff, { glow: 0.9, rough: 0.1 }), part(cyl(0.06, 0.13, 0.1, 18), 0x9fe2ff, { p: [0, 0.2, 0], rough: 0.1 }), part(cyl(0.055, 0.055, 0.08, 12), 0xc58a4a, { p: [0, 0.28, 0] })]),
  ammo: merge([part(rbox(0.42, 0.26, 0.28, 0.03, 2), 0x5c6b3a), part(rbox(0.44, 0.06, 0.3, 0.02), 0x47542c, { p: [0, 0.12, 0] }), ...[-1, 0, 1].map(i => part(cyl(0.035, 0.035, 0.2, 10), 0xd23a2c, { p: [i * 0.1, 0.2, 0], glow: 0.3 })), ...[-1, 0, 1].map(i => part(cyl(0.037, 0.037, 0.05, 10), 0xe8b040, { p: [i * 0.1, 0.14, 0], metal: 0.9, rough: 0.3 }))])
}, items = [], beamG = new THREE.CylinderGeometry(0.16, 0.26, 2.6, 16, 1, true).translate(0, 1.3, 0);
// Guns lying around to be found: index of the gun, and spots it may turn up at
const FIND = { smg: [3], sniper: [4] };
function gunItem(i) { const o = new THREE.Group(); guns[i].traverse(q => { if (q.isMesh && q.material === gunMat) o.add(new THREE.Mesh(q.geometry, gunMat)); }); o.scale.setScalar(1.5); return o; }
function hideGuns() { for (const k in FIND) { if (P.own[FIND[k][0]]) continue; const spots = site.find[k].filter(s => !W.isBlocked(...s) && W.reach(...s)); if (spots.length) { const [x, z] = pick(spots); drop(_o.set(x, 0, z), k); } } }
function drop(p, kind) { kind ||= P.hp < 55 && Math.random() < 0.6 ? 'med' : pick(['ammo', 'ammo', 'shield', 'med']); const g = new THREE.Group(), m = FIND[kind] ? gunItem(FIND[kind][0]) : new THREE.Mesh(itemGeo[kind], gunMat), b = new THREE.Mesh(beamG, glowMat([{ med: 0xff6a55, shield: 0x45b6ff, ammo: 0xffc94a, smg: 0xc77dff, sniper: 0xc77dff }[kind], 0.35])); m.castShadow = true; b.material.opacity = 0.5; g.add(m, b); g.position.set(p.x, W.groundAt(p.x, p.z, 1), p.z); scene.add(g); items.push({ kind, g, m, t: 0 }); }
const nadeG = merge([part(ball(0.075, 14), 0x5f8a3a, { rough: 0.5 }), part(cyl(0.028, 0.028, 0.05, 10), 0xb9bcc2, { p: [0, 0.09, 0], metal: 0.8, rough: 0.3 }), part(rbox(0.02, 0.1, 0.035, 0.005), 0xb9bcc2, { p: [0.045, 0.06, 0], r: [0, 0, 0.3], metal: 0.8 }), part(torus(0.076, 0.008, 16).rotateX(1.57), 0xffd23c, { glow: 1 })]), nades = [];
function throwNade() {
  if (P.nades < 1 || P.throwT > 0 || P.dead) return; P.nades--; P.throwT = 0.5; sfx('swing', 1, 0); look(); const m = new THREE.Mesh(nadeG, gunMat); m.castShadow = true; m.position.set(P.pos.x + Math.cos(P.yaw) * 0.35, P.pos.y + 1.6, P.pos.z - Math.sin(P.yaw) * 0.35).addScaledVector(fwd, 0.4); scene.add(m); nades.push({ m, v: fwd.clone().multiplyScalar(15).add(_a.set(P.vel.x * 0.5, 4.6, P.vel.z * 0.5)), t: 1.7, tick: 0 });
}
function explode(p, r = 5.5, dmg = 230, pw = 1, self = pw >= 1 ? 32 : 0, mul = P.up.nade) { // self: most it can hurt the player
  at3('boom', p, 1.1 * Math.min(1, pw + 0.2)); burst(fire_, p, 34 * pw, [cFlame, cHot], 1.5 * pw, 6 * pw, 0.42, { drag: 4, grow: 0.6, up: 3 }); burst(fire_, p, 40 * pw, cSpark, 0.12, 11 * pw, 0.8, { g: 12, up: 6 }); burst(puff, p, 24 * pw, [cSmoke, C(0x3b3634)], 1.1 * pw, 5 * pw, 1.5, { drag: 2, grow: 1.4, up: 2, a: 0.55 }); burst(puff, p, 16 * pw, cDust, 0.2, 7 * pw, 0.9, { g: 14, up: 6 });
  light.position.copy(p).setY(p.y + 1); light.intensity = 120 * pw; lightT = 0.28; ring.position.copy(p); ring.userData = { t: 0, r }; ring.visible = true; const pd = p.distanceTo(P.pos); P.shake = Math.max(P.shake, clamp(1.3 - pd / 16, 0, 1) * pw);
  for (const z of [...zs]) { const d = Math.hypot(z.pos.x - p.x, z.pos.z - p.z); if (d < r && z.state !== 'dying') hurtZ(z, dmg * mul * (z.T.boss ? 1.6 : 1) * (1 - 0.55 * d / r), false, _o.copy(z.pos).setY(1.1 * z.size).clone(), _d.set(z.pos.x - p.x, 0, z.pos.z - p.z).normalize().clone(), 'Blown up'); }
  if (self && pd < r * 0.85 && W.open(p.x, p.z, P.pos.x, P.pos.z, P.pos.y + 1.5)) hurtP(self * (1 - pd / r), p); for (const b of W.barrels) if (!b.col.off && Math.hypot(b.x - p.x, b.z - p.z) < r) popBarrel(b, 0.14);
}
function popBarrel(b, delay = 0) { if (b.col.off) return; b.col.off = true; G.later.push([delay, () => { b.mesh.visible = false; W.buildGrid(); explode(V3(b.x, 0.6, b.z), 6, 260); }]); }
function resetBarrels() { for (const b of W.barrels) { if (Math.hypot(b.x - P.pos.x, b.z - P.pos.z) < 1) continue; b.col.off = false; b.hp = 60; b.mesh.visible = true; } W.buildGrid(); }

/* ---------- player actions ---------- */
function hurtP(d, from) {
  if (P.dead || G.esc || G.state !== 'play') return; d *= G.D.dmg; const s = Math.min(P.shield, d); P.shield -= s; P.hp -= d - s; P.hurtT = 1; P.calm = 0; P.shake = Math.max(P.shake, 0.4); sfx('hurt'); $('dir').style.transform = `rotate(${-angDiff(P.yaw, Math.atan2(-(from.x - P.pos.x), -(from.z - P.pos.z)))}rad)`; dirT = 1;
  if (P.hp <= 0 && !powers.save()) { P.hp = 0; P.dead = 0.001; sfx('over'); setHeat(0); G.later.length = 0; }
}
function reload() { const g = P.gun, T = GUNS[g]; if (P.reload > 0 || P.mel > 0 || P.mag[g] >= magSize(g) || P.res[g] < 1) return; P.reload = P.rTot = T.reload * P.up.reload; sfx(T.pump ? 'shell' : 'magOut'); }
function swap(i) { if (i === P.gun || !P.own[i] || P.dead) return; P.gun = i; P.reload = 0; P.swap = 1; P.cd = i === 2 ? 0.15 : 0.25; P.press = false; sfx('magOut'); }
function melee() { if (P.mel > 0 || P.dead || P.throwT > 0 || G.esc || powers.hurl()) return; if (powers.axeOut()) return; P.mel = 1; P.melHit = false; P.reload = 0; G.later.push([0.1, () => sfx('swing', 1, 0)]); }
function chop() { // the axe lands: everything in an arc in front takes it
  let n = 0; const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw); for (const z of [...zs]) { const dx = z.pos.x - P.pos.x, dz = z.pos.z - P.pos.z, d = Math.hypot(dx, dz); if (z.state === 'dying' || d > 1.9 + 0.5 * z.size || (dx * fx + dz * fz) / (d || 1) < 0.45 || P.pos.y > 2) continue; _o.set(P.pos.x, 1.2, P.pos.z); if (d > 0.5 && W.rayWorld(_o, _b.set(dx / d, 0, dz / d), d).t < d - 0.4) continue;
    n++; const dir = V3(dx / (d || 1), 0, dz / (d || 1)); if (z.hold) letGo(true); if (!z.T.heavy) { z.push.addScaledVector(dir, 6); z.fuse = 0; } hurtZ(z, 95 * P.up.axe * (G.mod.axe ? 3 : 1), false, V3(z.pos.x - dir.x * 0.25, P.pos.y + (z.low ? 0.4 : 1.25), z.pos.z - dir.z * 0.25), dir); at3('axe', z.pos); }
  if (n) P.shake = Math.max(P.shake, 0.3);
}
function shoot() {
  const g = GUNS[P.gun], n = P.gun; if (P.mag[n] < 1) { if (P.empty <= 0) { sfx('empty'); P.empty = 0.3; } if (P.res[n] < 1) swap(P.own[0] && n !== 0 ? 0 : 2); else reload(); return; } if (P.reload > 0) { if (g.pump) P.reload = 0; else return; }
  P.mag[n]--; P.cd = g.rate / P.up.rate; look(); hero.mesh.updateMatrixWorld(true); if (P.fp) { cam.updateMatrixWorld(true); vm[n].localToWorld(muzzle.copy(vm[n].userData.muzzle)); } else guns[n].localToWorld(muzzle.copy(guns[n].userData.muzzle)); sfx(g.snd); if (g.pump || g.scope) G.later.push([g.scope ? 0.5 : 0.36, () => sfx('pump')]);
  const spread = (g.spread * (g.pump ? P.up.choke : 1) + P.bloom * 0.03) * lerp(1, g.ads ?? 0.35, P.ads) * (P.ground ? 1 : 1.8), right = V3(Math.cos(P.yaw), 0, -Math.sin(P.yaw)), up = right.clone().cross(fwd), hits = new Map(); const skip = Math.max(0, _a.copy(P.pos).setY(P.pos.y + 1.4).sub(camPos).dot(fwd) - 0.1), start = camPos.clone().addScaledVector(fwd, skip);
  for (let i = 0; i < g.pellets; i++) {
    const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * spread, d = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize(); let w = W.rayWorld(start, d, g.range), t = w.t, col = w.c, nn = w.n.clone(); const z = rayZ(start, d, t); let end = start.clone().addScaledVector(d, z ? z.t : t);
    const L = muzzle.distanceTo(end), md = end.clone().sub(muzzle).normalize(); w = W.rayWorld(muzzle, md, L); const blocked = !P.fp && w.t < L - 0.35 && w.c; if (blocked) { end = muzzle.clone().addScaledVector(md, w.t); col = w.c; nn.copy(w.n); } if (i % 2 === 0) tracer(muzzle, g.pierce && !blocked ? start.clone().addScaledVector(d, t) : end);
    const dmgOf = q => g.dmg * P.up.dmg * P.up.gun[n] * (G.mod.axe ? 0.8 : 1) * (n === 2 ? P.up.pistol : 1) * (q.hd ? g.head * (G.mod.head ? 1.5 : 1) : q.mul * (G.mod.head ? 0.5 : 1)) * (g.fall ? clamp(g.fall[0] - q.t / g.fall[1], g.fall[2], 1) : 1), hitOn = (q, p) => { const h = hits.get(q.z) || { d: 0, hd: false, leg: 0, p, dir: d }, x = dmgOf(q); h.d += x; h.hd ||= q.hd; if (q.leg) h.leg += x; hits.set(q.z, h); };
    if (z && !blocked) { hitOn(z, end); if (g.pierce) { const seen = new Set([z.z]); let q; while (seen.size < 6 && (q = rayZ(start, d, t, seen))) { seen.add(q.z); hitOn(q, start.clone().addScaledVector(d, q.t)); } } }
    else if (col) { burst(fire_, end, 3, cSpark, 0.05, 2.5, 0.25, { g: 9, n: nn }); burst(puff, end, 3, col === 'ground' ? cDust : cGrey, 0.14, 0.7, 0.55, { n: nn, k: 1.3, grow: 1.2, a: 0.6 }); if (col !== 'ground') { O3.position.copy(end).addScaledVector(nn, 0.006); O3.quaternion.setFromUnitVectors(_b.set(0, 0, 1), nn); O3.scale.setScalar(rnd(0.7, 1.3)); put(holes, hoI++ % 80); } const b = W.barrels.find(q => q.col === col); if (b) { b.hp -= g.dmg; if (b.hp <= 0) popBarrel(b); } }
  }
  for (const [z, h] of hits) { hurtZ(z, h.d, h.hd, h.p, h.dir); powers.hit(z, h.p, h.dir); if (h.leg && (z.legs += h.leg) > z.max * 0.45) cripple(z); }
  P.recoil += g.kick * (1 - P.ads * 0.35); P.yaw += rnd(-1, 1) * g.kick * 0.3; P.bloom = Math.min(1, P.bloom + g.bloom); P.gunKick = 1; P.shake = Math.max(P.shake, g.shake);
  flash.visible = true; flash.userData.t = 0.045; flash.position.copy(muzzle); flash.quaternion.setFromUnitVectors(_b.set(0, 0, 1), fwd); flash.rotateZ(rnd(0, 6)); flash.scale.setScalar(rnd(0.8, 1.2) * g.flash * (P.fp ? 0.13 : 1)); if (g.scope && P.fp) flash.visible = false; light.position.copy(muzzle); light.intensity = g.light * (night ? 3 : 1) * (P.fp ? 0.16 : 1); lightT = 0.05; if (!(g.scope && P.fp)) burst(puff, muzzle, g.flash > 1.5 ? 5 : 1, cGrey, 0.1, 0.4, 0.6, { n: fwd, k: 1.5, grow: 2, a: P.fp ? 0.07 : 0.25 });
  if (!g.pump) { guns[n].localToWorld(_o.set(-0.03, 0.09, 0.05)); shellD[shI++ % 40] = { p: _o.clone(), v: right.clone().multiplyScalar(rnd(1.4, 2.2)).add(_a.set(P.vel.x, rnd(1.6, 2.4), P.vel.z)), r: rnd(0, 6), t: 0 }; }
}

/* ---------- waves and upgrades ---------- */
const G = { state: 'menu', wave: 0, score: 0, kills: 0, combo: 0, comboT: 0, queue: [], spawnT: 0, rest: 0, cards: null, later: [], time: 0, D: LEVELS.normal, mod: {}, scrap: 0, paid: 0, t0: 0, day: null };
function addScrap(n, why) { G.scrap += n * G.D.scrap; if (why) feed(`+${Math.round(n * G.D.scrap)} scrap ${why}`); }
function bank() { const n = Math.floor(G.scrap) - G.paid; if (n > 0) { G.paid += n; earn(n); } }
const UPS = [['Heavy rounds', 'All guns hit 25% harder', () => P.up.dmg *= 1.25], ['Hair trigger', 'Fire 18% faster', () => P.up.rate *= 1.18], ['Big mags', '40% more rounds per mag', () => { P.up.mag *= 1.4; P.mag = P.mag.map((_, i) => magSize(i)); }], ['Thick skin', '+30 max health, fully healed', () => { P.maxHp += 30; P.hp = P.maxHp; }], ['Quick feet', 'Move 12% faster', () => P.up.speed *= 1.12], ['Bloodthirst', 'Each kill heals 3 more health', () => P.up.leech += 3], ['Popcorn', 'Headshot kills explode', () => P.up.boom = true, () => !P.up.boom], ['Fast hands', 'Reload 30% faster', () => P.up.reload *= 0.7], ['Demolition', 'Bigger blasts and 3 more grenades', () => { P.up.nade *= 1.4; P.nades += 3; }], ['Sharp axe', 'The axe hits twice as hard', () => P.up.axe *= 2, () => P.up.axe < 4 * (1 + 0.2 * perk('axe'))], ['Full choke', 'Shotgun pellets fly 40% tighter', () => P.up.choke *= 0.6, () => P.up.choke === 1], ['Hollow points', 'The pistol hits 60% harder', () => P.up.pistol *= 1.6, () => P.up.pistol === 1]];
// One of these is always on offer: they change how you fight rather than by how much
const BIG = [['Fire bullets', 'Whatever you shoot keeps burning', () => P.up.burn = true, () => !P.up.burn], ['Live wire', 'Every fifth hit jumps to three more zombies', () => P.up.zap = true, () => !P.up.zap], ['Sentry gun', () => `A turret now and one more every wave. ${label('turret')} places it`, () => { P.up.sentry = true; P.turrets++; }, () => !P.up.sentry], ['Throwing axe', () => `${label('melee')} throws the axe, and it comes back`, () => P.up.hurl = true, () => !P.up.hurl], ['Dead eye', 'Headshot kills slow time for a second', () => P.up.dead = true, () => !P.up.dead], ['Second wind', 'Once, a killing blow leaves you standing', () => P.up.wind = true, () => !P.up.wind && !P.windUsed], ['Cluster bombs', 'Grenades burst into five more', () => { P.up.cluster = true; P.nades += 2; }, () => !P.up.cluster]];
function startWave() {
  G.wave++; powers.wave(); G.cards = null; $('cards').className = ''; const w = G.wave, q = [], n = { walker: 5 + Math.round(w * 1.6), crawler: Math.ceil(w * 0.5), runner: w < 2 ? 0 : Math.floor(w * 1.1), spitter: w < 2 ? 0 : Math.min(5, Math.ceil(w * 0.45)), exploder: w < 3 ? 0 : Math.min(6, Math.ceil(w * 0.45)), brute: w < 4 ? 0 : Math.floor(w / 3) }; if (G.mod.big) n.brute += 2; if (G.mod.nade && w > 1) P.nades = Math.min(12, P.nades + 3); if (w > 1 && w % 4 === 1) { loot.stock(); feed('Lockers restocked'); } for (const k in n) for (let i = 0; i < Math.max(n[k] ? 1 : 0, Math.round(n[k] * (k === 'brute' ? 1 : G.D.cap))); i++) q.push(k); q.sort(() => Math.random() - 0.5);
  G.queue = q; G.spawnT = 1.2; resetBarrels(); M.wave(); if (!M.pushing()) banner('Wave ' + w, w === 1 ? site.first : w === 2 ? 'Runners and spitters. Keep off the acid' : w === 3 ? 'Shoot the glowing ones before they reach you' : site.wave); sfx('wave'); if (!M.on && w % 5 === 0) G.later.push([4, () => { G.boss = spawnBoss(); }]);
}
function addAmmo(k) { GUNS.forEach((g, i) => { if (P.own[i] && isFinite(g.res)) P.res[i] += Math.round(g.res * k); }); }
function endWave() { G.rest = 14; P.nades = Math.min(9, P.nades + 1); addAmmo(0.25); P.shield = Math.min(100, P.shield + 25); G.score += G.wave * 250; banner('Wave cleared', `+${G.wave * 250} bonus`); sfx('clear'); const pool_ = UPS.filter(u => !u[3] || u[3]()).sort(() => Math.random() - 0.5); const big = BIG.filter(u => u[3]()).sort(() => Math.random() - 0.5)[0]; G.cards = pool_.slice(0, 3); if (big) G.cards.splice(Math.floor(Math.random() * 3), 1, big); $('cards').lastElementChild.innerHTML = G.cards.map((c, i) => `<article data-i="${i}"${BIG.includes(c) ? ' class="big"' : ''}><kbd>${label('g' + i)}</kbd><h2>${c[0]}</h2><div>${typeof c[1] === 'function' ? c[1]() : c[1]}</div></article>`).join(''); $('cards').className = 'on'; }
function choose(i) { if (!G.cards || !G.cards[i]) return; G.cards[i][2](); feed(G.cards[i][0] + ' picked'); sfx('pickup'); bank(); G.cards = null; $('cards').className = ''; G.rest = Math.min(G.rest, 3.5); }
$('cards').addEventListener('click', e => { const a = e.target.closest('article'); if (a) choose(+a.dataset.i); });

/* ---------- HUD ---------- */
let dirT = 0, markT = 0; const nums = [];
const cache = {}, txt = (id, v) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
function num(p, v, h) { if (night) return; // no floating numbers in the realistic look
  let e = nums.length > 26 ? nums.shift() : null; if (!e) { e = { el: document.createElement('span') }; $('nums').append(e.el); } e.el.textContent = v; e.el.className = h ? 'h' : ''; e.p = p.clone(); e.vx = rnd(-0.6, 0.6); e.t = 0; nums.push(e); }
function mark(h, k) { markT = k ? 0.3 : 0.16; if (k) { const e = $('hitmark'); e.className = ''; void e.offsetWidth; e.className = 'kill'; } $('hitmark').style.color = k ? '#ff4a35' : h ? '#ffc93c' : '#fff'; sfx(h ? 'head' : 'hit'); }
function kill(n, t) { const l = document.createElement('li'), b = document.createElement('b'); b.textContent = '+' + n; l.append(b, t); $('kills').prepend(l); setTimeout(() => l.remove(), 1500); while ($('kills').children.length > 3) $('kills').lastChild.remove(); }
function feed(t) { const l = document.createElement('li'); l.textContent = t; $('feed').append(l); setTimeout(() => l.remove(), 2600); while ($('feed').children.length > 4) $('feed').firstChild.remove(); }
function banner(a, b) { const e = $('banner'); e.firstElementChild.textContent = a; e.lastElementChild.textContent = b; e.className = ''; void e.offsetWidth; e.className = 'go'; }
const mapPics = {}; let mapBase; function mapPic(id) { const mapBase = mapPics[id] = document.createElement('canvas'); mapBase.width = 400; mapBase.height = 624; const c = mapBase.getContext('2d'); c.translate(200, 200); c.scale(4, 4); c.fillStyle = '#1d2a26'; c.fillRect(-50, -50, 100, 156); if (site.draw) site.draw(c); else { c.fillStyle = '#56616a'; c.fillRect(-50, -4.5, 100, 9); c.fillRect(-4, 0, 8, 106); c.fillRect(-13, 62.5, 9, 27); c.fillStyle = '#46505a'; c.fillRect(5.5, -31, 27, 24); } for (const o of W.colliders) { if (o.y1 < 0.6 || o.y0 > 1.6 || o.hx > 25 || o.hz > 25) continue; c.save(); c.translate(o.x, o.z); c.fillStyle = o.y1 > 3 ? '#c9bda3' : '#33433d'; if (o.r) { c.beginPath(); c.arc(0, 0, Math.max(0.5, o.r), 0, 7); c.fill(); } else { c.rotate(-Math.atan2(o.s, o.c)); c.fillRect(-o.hx, -o.hz, o.hx * 2, o.hz * 2); } c.restore(); } }
// Switches the whole game to another map: scenery, light, places and the little map
function useMap(id) { if (!W.maps[id]) id = 'station'; const was = W.map.id; W.use(id); site = SITES[id]; mapBase = mapPics[id] || (mapPic(id), mapPics[id]); if (was !== id) { setTime(store.get('time', 'night') !== 'day'); renderer.shadowMap.needsUpdate = true; } }
const mctx = $('map').getContext('2d'); let mapT = 0;
const cap1 = s => s[0].toUpperCase() + s.slice(1);
function drawMap() { const c = mctx, s = 1.35; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#16201d'; c.fillRect(0, 0, 352, 352); c.translate(176, 176); c.rotate(P.yaw); c.scale(s, s); c.drawImage(mapBase, -200 - P.pos.x * 4, -200 - P.pos.z * 4); const dot = (p, col, r) => { let x = (p.x - P.pos.x) * 4, y = (p.z - P.pos.z) * 4; const l = Math.hypot(x, y); if (l > 118) { x *= 118 / l; y *= 118 / l; } c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }; for (const l of loot.all) if (l.on && l.full && Math.hypot(l.g.position.x - P.pos.x, l.g.position.z - P.pos.z) < 24) dot(l.g.position, '#c8e06a', 4); for (const i of items) dot(i.g.position, { med: '#fff', shield: '#58c4ff', ammo: '#ffc93c', smg: '#d68bff', sniper: '#d68bff' }[i.kind], FIND[i.kind] ? 8 : 4); if (M.target) dot(M.target, '#ffbe6b', 11); for (const z of zs) if (z.state !== 'dying') dot(z.pos, LOOK[z.type] && z.type !== 'crawler' && !z.T.boss ? { spitter: '#8dff3a', exploder: '#ffa02a' }[z.type] : '#ff3322', z.T.boss ? 12 : z.T.heavy ? 8 : 5); c.setTransform(1, 0, 0, 1, 176, 176); { const v = c.createRadialGradient(0, 0, 10, 0, 0, 150); v.addColorStop(0, '#fff3dc55'); v.addColorStop(1, '#fff3dc00'); c.fillStyle = v; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 150, -2.1, -1.04); c.fill(); } c.fillStyle = '#fff'; c.strokeStyle = '#10242b'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -15); c.lineTo(11, 12); c.lineTo(0, 6); c.lineTo(-11, 12); c.closePath(); c.stroke(); c.fill(); }
// The ammo counter: three printed wheels that turn like the ones on a fuel pump
const wheels = [...document.querySelectorAll('#pump i')].map(e => { e.textContent = '0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0'; return e; }), roll = { v: 30, at: '' };
function pump(n, dt) {
  const d = n - roll.v; roll.v = Math.abs(d) < 0.02 || calm.matches ? n : roll.v + d * (1 - Math.exp(-dt * 20)); const v = roll.v, ones = v % 10, carry = Math.max(0, ones - 9), tens = Math.floor(v / 10) % 10 + carry, h = Math.floor(v / 100) % 10 + (Math.floor(v / 10) % 10 === 9 ? carry : 0), at = [h, tens, ones].map(q => (q * 62).toFixed(1)).join(); if (at === roll.at) return; roll.at = at;
  at.split(',').forEach((y, i) => { wheels[i].style.transform = `translateY(-${y}px)`; }); cls('pump', magSize(P.gun) > 99 ? 'three' : '');
}
const lag = { hp: 1, gun: -1, prev: 1, slots: 0 }, sway = { x: 0, y: 0, yaw: 0, pitch: 0, t: '' }, corners = [...document.querySelectorAll('.corner')], was_ = {}, cls = (id, c) => { if (was_[id] !== c) { was_[id] = c; $(id).className = c; } };
function keyCaps() { GUNS.forEach((_, i) => { $('s' + i).firstElementChild.textContent = label('g' + i); }); $('nade').firstElementChild.textContent = label('nade'); $('tur').firstElementChild.textContent = label('turret'); $('promptK').textContent = label('use'); } onBinds(keyCaps); keyCaps();
function hud(dt) {
  M.hud(); $('cross').style.visibility = P.fp ? 'hidden' : '';
  txt('pts', G.score.toLocaleString()); txt('combo', G.combo > 1 ? 'x' + Math.min(4, 1 + (G.combo - 1) * 0.1).toFixed(1) : ''); txt('wave', 'Wave ' + Math.max(1, G.wave)); const left = G.queue.length + zs.filter(z => z.state !== 'dying').length; txt('left', G.rest > 0 ? `Next wave in ${Math.ceil(G.rest)}` : `${left} zombie${left === 1 ? '' : 's'} left`);
  const hk = P.hp / P.maxHp; txt('hpTxt', Math.ceil(P.hp)); $('hpBar').style.transform = `scaleX(${hk})`; lag.hp = hk > lag.hp ? hk : P.hurtT > 0.2 ? lag.hp : Math.max(hk, lag.hp - dt * 0.6); $('hpLag').style.transform = `scaleX(${lag.hp})`; $('shBar').style.transform = `scaleX(${P.shield / 100})`; cls('vitals', `corner${hk < 0.35 ? ' low' : ''}${P.hurtT > 0.6 ? ' hit' : ''}`);
  const gd = GUNS[P.gun], left_ = P.mag[P.gun], few = left_ <= magSize(P.gun) * 0.2, dry = !left_ && P.res[P.gun] < 1; pump(left_, dt); txt('res', isFinite(P.res[P.gun]) ? P.res[P.gun] : '∞'); txt('gren', P.nades); cls('nade', P.nades ? '' : 'none'); cls('tur', P.turrets ? '' : 'off'); txt('turN', P.turrets); cls('ammo', dry ? 'dry' : few ? 'low' : '');
  if (P.gun !== lag.gun) { if (lag.gun >= 0) lag.prev = lag.gun; lag.gun = P.gun; lag.slots = 2.6; } lag.slots -= dt; $('slots').classList.toggle('up', lag.slots > 0); GUNS.forEach((q, i) => cls('s' + i, `slot${P.gun === i ? ' sel' : ''}${P.own[i] ? '' : ' none'}`));
  const hint = P.dead || P.reload > 0 || !few || P.fp && gd.scope ? '' : dry ? 'Out of ammo' : 'Reload'; cls('hint', hint ? 'on' : ''); if (hint) { txt('hintT', hint); txt('hintK', dry ? '' : label('reload')); }
  { const k = 1 - Math.exp(-dt * 11), f = calm.matches ? 0 : 1; sway.x += (clamp(angDiff(sway.yaw, P.yaw) * 160, -14, 14) * f - sway.x) * k; sway.y += (clamp((P.pitch - sway.pitch) * 160, -10, 10) * f - sway.y) * k; sway.yaw = P.yaw; sway.pitch = P.pitch; const t = `translate(${sway.x.toFixed(1)}px,${(sway.y + (P.hurtT > 0.7 ? 4 * f : 0)).toFixed(1)}px)`; if (t !== sway.t) { sway.t = t; for (const e of corners) e.style.transform = t; } }
  $('scope').style.display = P.fp && gd.scope && G.state === 'play' ? 'block' : ''; const bz = zs.find(z => z.T.boss && z.state !== 'dying'); $('boss').style.display = bz ? 'block' : ''; if (bz) txt('bossN', cap1(bz.T.name)); if (bz) $('bossB').style.transform = `scaleX(${bz.hp / bz.max})`;
  $('cross').style.setProperty('--g', gd.gap * (gd.pump ? P.up.choke : 1) + (P.bloom * 22 + Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 7) * 9) * (1 - P.ads * 0.7) - P.ads * 3 + 'px'); $('cross').classList.toggle('on', G.onTarget); $('cross').classList.toggle('wide', !!gd.pump); $('cross').style.opacity = P.run > 0.6 || P.dead ? 0.25 : 1;
  $('reload').style.opacity = P.reload > 0 ? 1 : 0; if (P.reload > 0) $('rlK').style.strokeDasharray = `${100 * (1 - P.reload / P.rTot)} 100`; markT -= dt; $('hitmark').style.opacity = markT > 0 ? 1 : 0; dirT -= dt * 0.9; $('dir').style.opacity = clamp(dirT, 0, 1); P.hurtT = Math.max(0, P.hurtT - dt * 2); $('hurt').style.opacity = Math.max(P.hurtT * 0.9, P.hp < P.maxHp * 0.35 ? 0.45 + 0.15 * Math.sin(G.time * 5) : 0);
  for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; n.t += dt; if (n.t > 0.85) { n.el.remove(); nums.splice(i, 1); continue; } _a.copy(n.p); _a.y += 0.35 + n.t * 1.1; _a.project(cam); const k = n.t < 0.1 ? 0.6 + n.t * 7 : Math.max(0.8, 1.3 - n.t); n.el.style.transform = `translate(${(_a.x * 0.5 + 0.5) * innerWidth + n.vx * n.t * 60}px,${(-_a.y * 0.5 + 0.5) * innerHeight}px) translate(-50%,-50%) scale(${k})`; n.el.style.opacity = _a.z > 1 ? 0 : clamp((0.85 - n.t) * 4, 0, 1); }
  mapT -= dt; if (mapT < 0) { mapT = 0.05; drawMap(); }
}

/* ---------- input ---------- */
const keys = new Set(), btn = { l: false, r: false }; let locked = false, everLocked = false, free = false, sens = +store.get('sens', 1), edge = 0; autoQ = store.get('qual', 'auto') === 'auto'; setVolume(+store.get('vol', 0.8)); setMuted(store.get('mute', '') === '1');
let aimSens = +store.get('aimSens', 1), aimHold = store.get('aimHold', '1') === '1', runHold = store.get('runHold', '1') === '1', flip = store.get('flip', '') === '1' ? -1 : 1, view = +store.get('view', 68);
const DOTS = { white: '#fff', green: '#7dff6a', cyan: '#5fe8ff', pink: '#ff7ad9' }, look_ = () => { $('hud').style.setProperty('--ui', store.get('hud', '1')); $('hud').style.setProperty('--dot', DOTS[store.get('dot', 'white')] || '#fff'); }; look_();
const kept = (k, d, f) => ({ get: () => store.get(k, d), set: v => { store.set(k, v); f(v); } });
const options = {
  aimSens: { get: () => aimSens, set: v => { aimSens = v; store.set('aimSens', v); } }, fov: { get: () => view, set: v => { view = v; store.set('view', v); } }, motion: kept('motion', 'auto', setCalm), hud: kept('hud', '1', look_), dot: kept('dot', 'white', look_),
  aimHold: kept('aimHold', '1', v => { aimHold = v === '1'; }), runHold: kept('runHold', '1', v => { runHold = v === '1'; }), flip: kept('flip', '', v => { flip = v ? -1 : 1; }),
  sens: { get: () => sens, set: v => { sens = v; store.set('sens', v); } }, vol: { get: () => +store.get('vol', 0.8), set: v => { setVolume(v); store.set('vol', v); } },
  qual: { get: () => store.get('qual', 'auto'), set: v => { store.set('qual', v); autoQ = v === 'auto'; setQuality(autoQ ? 2 : +v); slow = 0; } },
  mute: { get: () => store.get('mute', ''), set: v => { setMuted(v === '1'); store.set('mute', v); } }, time: { get: () => night ? 'night' : 'day', set: v => { store.set('time', v); setTime(v === 'night'); } }
};
const clearInput = () => { keys.clear(); btn.l = btn.r = false; P.press = false; input.clear(); };
function go() { if (G.state === 'pause') G.state = 'play'; else newGame(); document.body.className = ''; document.activeElement?.blur(); if (night && G.time - G.t0 < 0.1) { bolt.t = 0; bolt.k = 0.7; G.later.push([0.9, () => sfx('thunder', 0.7)]); } }
let waiting = false;
function lockFail() { if (!waiting) return; waiting = false; if (everLocked) { menu.say('The browser needs a second before it can take the mouse again. Click once more.'); return; } free = true; go(); } // no pointer lock here: steer with plain mouse movement
function begin() { initAudio(); if (free) return go(); waiting = true; try { const r = $('view').requestPointerLock(); if (r && r.catch) r.catch(lockFail); } catch (e) { lockFail(); } setTimeout(() => { if (waiting && !locked) lockFail(); }, 900); }
document.addEventListener('pointerlockerror', lockFail);
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === $('view'); if (locked) { everLocked = true; waiting = false; if (G.state !== 'play') go(); } else if (G.state === 'play') pause(); });
function pause() { if (G.state !== 'play' || P.dead) return; G.state = 'pause'; bank(); clearInput(); setHeat(0); pauseT = 0; pauseWas = performance.now(); pauseCam.p.copy(cam.position); pauseCam.q.copy(cam.quaternion); pauseCam.f = cam.fov; menu.show('pause', { title: 'Paused', line: M.on ? `${$('taskA').textContent}. ${$('taskB').textContent}.` : 'Endless', rows: runRows() }); if (locked) document.exitPointerLock(); }
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const runRows = t => [['Score', G.score.toLocaleString()], ['Wave', Math.max(1, G.wave)], ['Kills', G.kills], ['Time', clock(t ?? G.time - G.t0)], ['Scrap earned', G.paid.toLocaleString()]];
const menu = makeMenu({ $, sfx, begin, options, quit: () => { cut(); toTitle(); }, onScreen: s => { const b = s === 'upgrades'; for (const g of bench.guns) g.visible = b; if (b !== bench.on) { bench.on = b; if (b) { bench.back = W.map.id; useMap('station'); } else useMap(bench.back || 'station'); cut(); } } });
function cut() { const e = $('cut'); e.className = ''; void e.offsetWidth; e.className = 'go'; }
const mouse = { x: 0, y: 0, sx: 0, sy: 0 }; addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; });
document.addEventListener('mousemove', e => { if (G.state !== 'play' || P.dead) return; if (!locked) edge = e.clientX < innerWidth * 0.08 ? 1 : e.clientX > innerWidth * 0.92 ? -1 : 0; if (Math.abs(e.movementX) > 400) return; const s = 0.0023 * sens * lerp(1, (GUNS[P.gun].sens ?? 0.55) * aimSens, P.ads); P.yaw -= e.movementX * s; P.pitch = clamp(P.pitch - e.movementY * s * flip, -1.15, 1.2); });
const cycle = d => { if (P.swap > 0.3) return; const n = GUNS.length; let i = P.gun; do i = (i + d + n) % n; while (!P.own[i]); swap(i); };
const TAP = { reload, nade: () => throwNade(), turret: () => powers.place(), melee: () => melee(), pause: () => pause(), light: () => { if (night) { torchOn = !torchOn; sfx('click'); } }, next: () => cycle(1), prev: () => cycle(-1), last: () => swap(lag.prev) };
const input = makeInput({
  playing: () => G.state === 'play',
  tap: id => { if (TAP[id]) return TAP[id](); const n = +id[1]; if (G.cards && n < 3) choose(n); else swap(n); },
  start: a => { if (a.id === 'shoot') { btn.l = true; P.press = true; } else if (a.id === 'aim') btn.r = aimHold ? true : !btn.r; else if (a.id === 'sprint' && !runHold && keys.has(a.hold)) keys.delete(a.hold); else keys.add(a.hold); },
  stop: a => { if (a.id === 'shoot') btn.l = false; else if (a.id === 'aim') { if (aimHold) btn.r = false; } else if (a.id !== 'sprint' || runHold) keys.delete(a.hold); }
});
addEventListener('blur', () => { clearInput(); if (free) pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function clearRun() { dark = 0; powers.clear(); ring.visible = false; letGo(false); grabAt = G.time + 8; for (const z of zs) { z.rig.mesh.visible = false; pool[z.type].push(z); } zs.length = 0; for (const i of items) scene.remove(i.g); items.length = 0; for (const n of nades) scene.remove(n.m); nades.length = 0; wipeAcid(); clearInput(); for (const m of [decals, holes]) { for (let i = 0; i < m.count; i++) m.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); m.instanceMatrix.needsUpdate = true; } }
function newGame() {
  const mode = store.get('mode', 'escape'), day = G.day = mode === 'daily' ? daily() : null; useMap(day ? 'station' : store.get('map', 'station')); G.D = day ? LEVELS.normal : LEVELS[store.get('level', 'normal')] || LEVELS.normal; G.mod = Object.fromEntries((day?.mods || []).map(m => [m.id, true])); G.scrap = G.paid = 0; G.t0 = G.time; Object.assign(lag, { hp: 1, gun: -1, prev: 1 }); Object.assign(sway, { yaw: P.yaw, pitch: P.pitch }); $('kills').replaceChildren(); $('feed').replaceChildren(); txt('taskA', '');
  resetPlayer(); if (G.mod.glass) { P.hp = P.maxHp = 60; P.up.dmg = 1.6; } if (G.mod.nade) P.nades = 8; if (G.mod.pop) P.up.boom = true; world.setMood(night); if (G.mod.fog) scene.fog.density *= 1.7; clearRun();
  Object.assign(G, { state: 'play', wave: 0, score: 0, kills: 0, combo: 0, comboT: 0, queue: [], rest: 2, cards: null, later: [] }); spitAt = 0; $('cards').className = ''; W.flood(P.pos.x, P.pos.z); M.reset(mode !== 'endless', day?.rand); loot.stock(true); hideGuns(); if (day) G.later.push([1, () => banner('Daily challenge', day.mods.map(m => m.name).join(' + '))]);
}
function dayEnd() { if (!G.day) return ''; const k = 'day-' + G.day.key, old = +store.get(k, 0); if (G.score > old) store.set(k, G.score); return G.score > old && old ? ' Your best daily run today!' : ''; }
// The title shot: the soldier under the station lights, with company
function titleScene() {
  resetPlayer(); P.yaw = Math.PI; P.pos.set(...TITLE.at); G.wave = 1; G.D = LEVELS.normal; G.mod = {}; for (const [t, x, z] of TITLE.crowd) { const f = Math.atan2(P.pos.x - x, P.pos.z + 3 - z), q = spawnZ(t, x, z); q.state = 'chase'; q.face = f; q.rig.mesh.position.set(x, 0, z); q.rig.mesh.rotation.y = f; } G.wave = 0;
}
function toTitle() { bank(); clearRun(); useMap('station'); loot.stock(true); M.reset(false); G.later.length = 0; G.queue = []; $('cards').className = ''; setHeat(0); world.setMood(night); G.state = 'menu'; bench.on = false; titleScene(); W.flood(P.pos.x, P.pos.z); menu.show('home'); }
function win(t) { ring.visible = false;
  if (G.day && store.get('dayWon', '') !== String(G.day.key)) { store.set('dayWon', G.day.key); G.scrap += 300; } bank();
  G.state = 'over'; const nb = G.score > +store.get('best', 0), old = +store.get(site.best, 0); if (nb) { store.set('best', G.score); store.set('bestWave', G.wave); } if (!old || t < old) store.set(site.best, t);
  loop('rotor', 0); loop('gen', 0); setHeat(0); menu.show('over', { title: 'You made it out', line: `${!old ? 'Your first escape.' : t < old ? 'Your fastest escape yet.' : `Your fastest escape is still ${clock(old)}.`}${nb ? ' New best score.' : ''}${dayEnd()}`, rows: runRows(t) }); if (locked) document.exitPointerLock(); everLocked = false;
}
function gameOver() { bank(); loop('rotor', 0); loop('gen', 0); G.state = 'over'; const nb = G.score > +store.get('best', 0); if (nb) { store.set('best', G.score); store.set('bestWave', G.wave); } menu.show('over', { title: 'Overrun', line: `${nb ? 'New best score.' : +store.get('best', 0) ? `Your best score is ${(+store.get('best', 0)).toLocaleString()}.` : 'They got you before you scored.'}${dayEnd()}`, rows: runRows() }); if (locked) document.exitPointerLock(); everLocked = false; }

/* ---------- player update ---------- */
let floodT = 0; const pole = V3(0, 0, 0), tgt = V3(0, 0, 0);
function updateP(dt) {
  grabbed(dt); if (!locked && free && edge) P.yaw += edge * 1.7 * dt; let mx = 0, mz = 0; const dead = P.dead > 0; if (!dead) { mx = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft')); mz = (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown')); } const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml; if (!runHold && mz < 0.3) keys.delete('ShiftLeft');
  const firing = btn.l && !dead, aim = btn.r && !dead, sprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && mz > 0.3 && !firing && !P.press && !aim && P.reload <= 0; P.run = damp(P.run, sprint ? 1 : 0, 10, dt); P.ads = damp(P.ads, aim && P.reload <= 0 && P.swap < 0.4 && P.throwT <= 0 && P.mel <= 0 ? 1 : 0, 13, dt);
  let sp = (sprint ? 7.4 : aim ? 2.9 : 4.9) * P.up.speed * (GUNS[P.gun].move || 1) * (mz < 0 ? 0.8 : 1), s = Math.sin(P.yaw), c = Math.cos(P.yaw), wx = (c * mx - s * mz) * sp, wz = (-s * mx - c * mz) * sp, k = P.ground ? 12 : 3; if (GRAB.z) { wx = wz = 0; P.run = 0; } P.vel.x = damp(P.vel.x, wx, k, dt); P.vel.z = damp(P.vel.z, wz, k, dt);
  if (keys.has('Space') && P.ground && !dead && !GRAB.z) { P.vel.y = 6.4; P.ground = false; sfx('jump'); } P.vel.y -= 17 * dt; P.pos.addScaledVector(P.vel, dt); W.pushOut(P.pos, 0.34); const gy = W.groundAt(P.pos.x, P.pos.z, P.pos.y), was = P.ground;
  if (P.pos.y <= gy + 0.001 || was && P.vel.y <= 0 && P.pos.y - gy < 0.36) { if (!was && P.vel.y < -4) { sfx('step', 3, hardGround()); burst(puff, P.pos, 6, cDust, 0.2, 1, 0.5, { grow: 1, a: 0.5 }); } P.pos.y = was ? Math.max(gy, damp(P.pos.y, gy, 22, dt)) : gy; if (gy > P.pos.y) P.pos.y = gy; P.vel.y = 0; P.ground = true; } else P.ground = false;
  P.calm = (P.calm || 0) + dt; if (!dead && P.calm > 4 && P.hp < P.maxHp * 0.7) P.hp = Math.min(P.maxHp * 0.7, P.hp + 9 * dt); // catch your breath
  const GT = GUNS[P.gun]; P.cd -= dt; P.empty -= dt; P.swap = Math.max(0, P.swap - dt * 4); P.throwT = Math.max(0, P.throwT - dt); P.bloom = Math.max(0, P.bloom - dt * GT.cool); P.gunKick = damp(P.gunKick, 0, GT.kd, dt); if (P.mel > 0) { P.mel = Math.max(0, P.mel - dt / 0.58); if (!P.melHit && P.mel < 0.52) { P.melHit = true; if (!dead) chop(); } } const rec = P.recoil * Math.min(1, dt * 22); P.pitch = clamp(P.pitch + rec, -1.15, 1.2); P.recoil -= rec; if (!firing && P.recoil < 0.001) P.recoil = 0;
  if (!dead && P.cd <= 0 && P.throwT < 0.2 && P.mel <= 0 && (firing && GUNS[P.gun].auto || P.press)) { if (P.run < 0.5) { shoot(); P.press = false; } } else if (P.cd > 0.2 || dead) P.press = false; // a click just before the gun is ready still counts
  if (P.reload > 0) { const o = 1 - P.reload / P.rTot; P.reload -= dt; const f = 1 - P.reload / P.rTot; if (o < 0.62 && f >= 0.62) sfx(GT.pump ? 'shell' : 'magIn'); if (GT.pump && o < 0.31 && f >= 0.31) sfx('shell'); if (P.reload <= 0) { const n = Math.min(magSize(P.gun) - P.mag[P.gun], P.res[P.gun]); P.mag[P.gun] += n; P.res[P.gun] -= n; if (GT.pump || GT.scope) sfx('pump'); } }
  // hero pose
  const v = Math.hypot(P.vel.x, P.vel.z), B = hero.B, fz = -(P.vel.x * s + P.vel.z * c), fx = P.vel.x * c - P.vel.z * s, back = fz < -0.3 ? -1 : 1; const mv = clamp(v / 4.9, 0, 1.4); let ly = v > 0.4 ? Math.atan2(-fx * back, fz * back) : 0; ly = clamp(ly, -1.25, 1.25); P.legYaw = damp(P.legYaw, ly, 10, dt); const op = P.ph; P.ph += v * dt * (hero.real ? 2.62 - 0.87 * P.run : (2.15 - 0.25 * P.run) * back); if (P.ground && Math.floor(op / Math.PI) !== Math.floor(P.ph / Math.PI)) sfx('step', 1 + P.run, hardGround());
  P.body = P.yaw + Math.PI + (hero.real && G.state === 'menu' ? 0.75 : 0); hero.mesh.position.copy(P.pos); hero.mesh.rotation.y = P.body; const t = G.time, bob = Math.sin(P.ph * 2); if (P.ground) legs(B, P.ph, 0.68 * Math.min(1, mv) + P.run * 0.18, 1.15 * Math.min(1, mv) + P.run * 0.35); else { B.legL.rotation.x = -0.75; B.shinL.rotation.x = 1.1; B.legR.rotation.x = 0.1; B.shinR.rotation.x = 0.7; B.footL.rotation.x = B.footR.rotation.x = 0.3; }
  if (v < 0.4 && P.ground) { B.legL.rotation.x -= 0.2; B.legR.rotation.x += 0.16; } const st = 1 - Math.min(1, mv); B.legL.rotation.z = 0.12 * st; B.legR.rotation.z = -0.12 * st; B.hips.position.y = 0.93 - 0.03 - 0.05 * Math.min(1, mv) + bob * 0.025 * Math.min(1, mv) + Math.sin(t * 2) * 0.004;
  B.hips.rotation.set(0.05 + 0.16 * P.run + 0.05 * mv * back, P.legYaw, 0); const pt = clamp(P.pitch, -0.9, 0.9), low = Math.max(P.run, G.state === 'menu' ? 0.55 : 0); B.spine.rotation.set(0.08 + 0.12 * P.run - pt * 0.25, -P.legYaw * 0.6, 0); B.chest.rotation.set(0.04 - pt * 0.35 + Math.sin(t * 2) * 0.012 - P.gunKick * 0.05, -P.legYaw * 0.4 - 0.32 * (1 - low), 0); B.head.rotation.set(-0.12 - 0.2 * P.run - pt * 0.35, 0.32 * (1 - low), 0.06 * (1 - low)); if (G.state === 'menu') B.head.rotation.set(-0.02, 0.25 + Math.sin(t * 0.7) * 0.15, 0);
  const mel = P.mel > 0, g = mel ? axe : guns[P.gun]; guns.forEach(q => { q.visible = q === g; }); axe.visible = mel; const rl = P.reload > 0 ? Math.sin(Math.PI * Math.min(1, (1 - P.reload / P.rTot) * 1.0)) ** 0.6 : 0; pivot.rotation.set(-P.pitch * (1 - low * 0.7) + 0.55 * low + rl * 0.25, 0.75 * low, 0); g.position.set(-0.135 + low * 0.1, -0.075 - low * 0.22 - P.swap * 0.25 + bob * 0.008 * mv, 0.33 + (g.userData.z || 0) * (1 - low) - P.gunKick * GT.kz - P.ads * 0.02); g.rotation.set(P.swap * 0.9 - P.gunKick * GT.kr, 0, rl * 0.5 + bob * 0.02 * P.run);
  if (mel) { const q = 1 - P.mel, up = smooth(0, 0.34, q), dn = smooth(0.36, 0.56, q), en = smooth(0.75, 1, q); pivot.rotation.set(-P.pitch * 0.5, 0, 0); g.position.set(-0.2 + 0.22 * dn, 0.02 + 0.2 * up - 0.42 * dn, 0.26 + 0.12 * dn - 0.05 * en); g.rotation.set(-0.5 - 1.5 * up + 2.45 * dn, -0.35 * up + 0.75 * dn, 0.25 * up - 0.5 * dn); }
  hero.mesh.updateMatrixWorld(true); const ud = g.userData, f = P.reload > 0 ? 1 - P.reload / P.rTot : -1; ud.move.position.set(0, 0, 0); ud.move.visible = true; if (GT.pump && !mel && P.cd > 0 && P.reload <= 0) ud.move.position.z = -0.1 * Math.sin(Math.PI * clamp((0.55 - P.cd * P.up.rate) / 0.35, 0, 1));
  pole.set(-0.55, -0.8, -0.35); reachArm(hero, 'R', g.localToWorld(tgt.copy(ud.grip).add(_a.set(-0.03, 0.05, -0.05))), pole); if (hero.real) g.localToWorld(gripR.copy(ud.grip).add(HANDS[ud.hands || 'rifle'][0])); g.localToWorld(tgt.copy(ud.fore).add(hero.real ? HANDS[ud.hands || 'rifle'][1] : _a.set(0.035, 0.01, -0.05)).add(ud.move.position));
  if (f >= 0) { const y = f < 0.2 ? f / 0.2 : f < 0.35 ? 1 : f < 0.62 ? 1 - (f - 0.35) / 0.27 : 0; hero.B.hips.localToWorld(_b.set(0.2, 0.12, 0.14)); const m = _c.copy(tgt); g.localToWorld(m.set(0.03, -0.1, 0.12)); tgt.lerpVectors(m, _b, smooth(0, 1, y)); if (f > 0.8) tgt.lerp(g.localToWorld(_b.copy(ud.fore)), (f - 0.8) / 0.2); if (!GT.pump) { ud.move.position.y = -y * 0.4; ud.move.visible = y < 0.95; } }
  if (P.throwT > 0) { const q = 1 - P.throwT / 0.5; hero.mesh.localToWorld(_b.set(0.3, 1.45 + Math.sin(q * 3.14) * 0.5, -0.25 + q * 0.95)); tgt.lerp(_b, Math.sin(Math.min(1, q * 1.4) * 3.14)); } pole.set(0.6, -0.85, -0.1); reachArm(hero, 'L', tgt, pole);
  if (dead) { P.dead += dt; const q = smooth(0, 0.8, P.dead); hero.mesh.rotation.x = -q * 1.5; hero.mesh.position.y += 0.15 * q; g.visible = P.dead < 0.3; B.armL.rotation.set(0, 0, q * 1.2); B.armR.rotation.set(0, 0, -q * 1.2); if (P.dead > 2.4 && G.state === 'play') gameOver(); }
  if (hero.real) { if (dead) { hero.mesh.rotation.x = 0; hero.mesh.position.y = P.pos.y; } poseHero(hero.real, { dt, ph: P.ph, v, fx, fz, run: P.run, pitch: P.pitch * (1 - low * 0.7), ground: P.ground, dead: P.dead, gun: g, right: gripR, left: tgt, hold: P.throwT > 0 ? 0 : f >= 0 ? 0.35 : 1, time: G.time }); }
}
let orbit = 0, pauseT = 0, pauseWas = 0; const pauseCam = { p: V3(), q: new THREE.Quaternion(), f: 68 }, q1 = new THREE.Quaternion();
const TITLE = { at: [3.4, 0, 1.2], cam: [1.75, 1.0, 4.15], look: [2.05, 1.62, 0], fov: 50, crowd: [['walker', 0.4, -5.2], ['runner', 5.9, -6.4], ['brute', 1.7, -12], ['walker', 7.4, -3.6], ['walker', -2.6, -9]] };
// The workbench in the barn, with the five guns on the wall behind it
const benchMat = paintMat({ rim: 0.35, freq: 3, bump: 0, grime: 0.3 }), bench = { on: false, at: V3(-27.1, 1.7, 22.6), guns: guns.map((_, i) => { const g = gunItem(i); g.children.forEach(q => { q.material = benchMat; }); g.scale.setScalar(1.05); g.home = [[2.36, 22.35], [2.08, 22.35], [1.42, 21.75], [1.42, 22.5], [1.78, 22.35]][i]; g.k = 0; g.position.set(-27.62, g.home[0], g.home[1]); g.rotation.set(0, Math.PI, 0); scene.add(g); return g; }) };
function menuCam(dt) {
  mouse.sx = damp(mouse.sx, mouse.x, 4, Math.max(dt, 0.008)); mouse.sy = damp(mouse.sy, mouse.y, 4, Math.max(dt, 0.008)); P.fp = vmRoot.visible = dot.visible = halo.visible = false; const still = calm.matches ? 0 : 1, wide = innerWidth > 760; let fov = 50;
  if (bench.on) {
    orbit += dt; fov = 46; const lx = wide ? 0.62 : 0; cam.position.set(-24.95, 1.78 - mouse.sy * 0.1 * still, 22.35 + lx * 0.8 - mouse.sx * 0.24 * still); cam.lookAt(-27.6, 1.72, 22.35 + lx); hero.mesh.visible = false;
    bench.guns.forEach((g, i) => { g.k = damp(g.k, menu.gun === i ? 1 : 0, 7, dt); const k = g.k, a = Math.sin(orbit * 0.7) * 0.32 * still * k; g.position.set(lerp(-27.62, -26.6, k), lerp(g.home[0], 1.32, k), lerp(g.home[1], 22.5, k)); g.rotation.set(0, Math.PI + a, -0.06 * k); });
  } else if (G.state === 'pause') { // the world stops, rain and all, and the camera drifts round
    const now = performance.now(); pauseT += Math.min(0.05, (now - pauseWas) / 1000); pauseWas = now; hero.mesh.visible = true; const a = P.yaw + 0.55 + pauseT * 0.045 * still, dir = _c.set(-Math.sin(a), 0.08, -Math.cos(a)).normalize(), mid = _b.set(P.pos.x, P.pos.y + 1.3, P.pos.z), r = clamp(W.rayWorld(mid, dir, 3.5).t - 0.25, 0.9, 3.25);
    cam.position.copy(mid).addScaledVector(dir, r); const side = wide ? r * 0.27 : 0; cam.lookAt(mid.x + dir.z * -side, mid.y - 0.02, mid.z + dir.x * side); fov = 48; const e = still ? smooth(0, 0.9, pauseT) : 1; if (e < 1) { q1.copy(cam.quaternion); cam.quaternion.copy(pauseCam.q).slerp(q1, e); cam.position.lerpVectors(pauseCam.p, _d.copy(cam.position), e); fov = lerp(pauseCam.f, fov, e); if (pauseCam.p.distanceTo(P.pos) < 1.8 && e < 0.35) hero.mesh.visible = false; }
  } else { orbit += dt; hero.mesh.visible = true; const c = TITLE.cam, l = TITLE.look, o = Math.sin(orbit * 0.22) * 0.12 * still; cam.position.set(c[0] + (wide ? 0 : 1.65) + o + mouse.sx * 0.3 * still, c[1] - mouse.sy * 0.14 * still, c[2]); cam.lookAt(l[0] + (wide ? 0 : 1.35), l[1], l[2]); fov = TITLE.fov; }
  if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix(); } camPos.copy(cam.position);
}
function updateCam(dt) {
  look(); const sh = P.shake * P.shake; P.shake = Math.max(0, P.shake - dt * 2.2);
  if (G.esc) { M.cam(); camPos.copy(cam.position); hero.mesh.visible = false; P.fp = vmRoot.visible = dot.visible = halo.visible = false; return; }
  if (bench.on || G.state === 'menu' || G.state === 'pause') { menuCam(dt); return; }
  const right = _a.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw)), a = P.ads, back = P.dead ? 3 + Math.min(2.5, P.dead * 1.5) : lerp(2.75 + P.run * 0.35, 1.55, a), side = lerp(0.62, 0.66, a), head = _b.set(P.pos.x, P.pos.y + lerp(1.62, 1.6, a), P.pos.z);
  let r = side; const h1 = W.rayWorld(head, right, side + 0.2); if (h1.t < side + 0.2) r = Math.max(0, h1.t - 0.2); head.addScaledVector(right, r); const bd = _c.copy(fwd).negate(); bd.y += 0.05; bd.normalize(); const h = W.rayWorld(head, bd, back + 0.25), want = Math.max(0.25, Math.min(back, h.t - 0.25)); P.cb = want < (P.cb ?? 3) ? want : damp(P.cb, want, 8, dt); camPos.copy(head).addScaledVector(bd, P.cb); if (camPos.y < 0.2) camPos.y = 0.2;
  const e = P.dead ? 0 : smooth(0.3, 0.92, a); camPos.lerp(_d.set(P.pos.x, P.pos.y + 1.6 + Math.sin(P.ph * 2) * 0.012 * Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 4), P.pos.z), e); P.fp = e > 0.8;
  P.gv = damp(P.gv || 0, GRAB.z ? 1 : 0, 7, dt); const gv = P.gv > 0.01 ? smooth(0, 1, P.gv) : 0;
  cam.position.copy(camPos); const tm = G.time * 34; cam.quaternion.setFromEuler(new THREE.Euler(P.pitch + Math.sin(tm * 1.1) * sh * 0.05, P.yaw + Math.sin(tm * 1.3 + 2) * sh * 0.05, Math.sin(tm * 0.9 + 4) * sh * 0.06, 'YXZ')); hero.mesh.visible = P.cb > 0.62 && e < 0.62;
  if (gv) { // step round to the side, so you can see what has hold of you
    const mid = _o.set(P.pos.x, P.pos.y + 1.35, P.pos.z), z = GRAB.z, q = z ? P.ga = Math.atan2(z.pos.x - P.pos.x, z.pos.z - P.pos.z) + 1.35 : P.ga || 0, dir = _d.set(Math.sin(q), 0.12, Math.cos(q)).normalize(), r = clamp(W.rayWorld(mid, dir, 2.7).t - 0.25, 0.8, 2.4); q1.copy(cam.quaternion); cam.position.lerp(mid.addScaledVector(dir, r), gv); cam.lookAt(P.pos.x - dir.z * 0, P.pos.y + 1.3, P.pos.z); cam.quaternion.slerp(q1, 1 - gv); hero.mesh.visible = true; P.fp = false;
  } const fov = lerp(view + P.run * 7, GUNS[P.gun].fov, GUNS[P.gun].scope ? e : a);
  const gd = GUNS[P.gun]; vmRoot.visible = e > 0.62 && !(gd.scope && P.fp); dot.visible = halo.visible = P.fp && !!gd.dot; if (vmRoot.visible) { const up = 1 - smooth(0.62, 1, e), kk = P.gunKick, sw = Math.sin(P.ph) * 0.0025 * Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 3), ud = vm[P.gun].userData; vm.forEach((g, i) => { g.visible = i === P.gun; }); vmRoot.position.set(sw, -ud.sight - up * 0.12 + Math.abs(sw) * 0.6 - kk * 0.0015, gd.vz + kk * gd.vk); vmRoot.rotation.set(-kk * gd.vr - up * 0.25, Math.PI, 0); if (gd.pump) ud.move.position.z = P.cd > 0 ? -0.1 * Math.sin(Math.PI * clamp((0.55 - P.cd * P.up.rate) / 0.35, 0, 1)) : 0; } if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  const sk = Math.max(0, _d.copy(P.pos).setY(P.pos.y + 1.4).sub(camPos).dot(fwd)); _o.copy(camPos).addScaledVector(fwd, sk); const wt = W.rayWorld(_o, fwd, 60).t; aimAt.copy(_o).addScaledVector(fwd, Math.max(4, wt)); G.onTarget = !!rayZ(_o.clone(), fwd, wt);
}
function updateFx(dt) {
  fire_.update(dt); puff.update(dt); for (const m of tracers) if (m.visible) { const u = m.userData; u.t += dt; const len = Math.min(u.L, 7), h = u.t * 260, a = Math.max(0, h - len), b = Math.min(u.L, h); if (a >= u.L) { m.visible = false; continue; } m.position.copy(u.a).addScaledVector(u.d, (a + b) / 2); m.quaternion.setFromUnitVectors(_b.set(0, 0, 1), u.d); m.scale.set(1, 1, Math.max(0.1, b - a)); }
  if (flash.visible && (flash.userData.t -= dt) < 0) flash.visible = false; lightT -= dt; if (lightT < 0) light.intensity = damp(light.intensity, 0, 22, dt); if (ring.visible) { const u = ring.userData; u.t += dt * 4; ring.scale.setScalar(u.r * (0.3 + u.t * 0.8)); ring.material.opacity = Math.max(0, 0.13 * (1 - u.t)); if (u.t >= 1) ring.visible = false; }
  shellD.forEach((q, i) => { if (!q || q.t > 4) return; q.t += dt; q.v.y -= 11 * dt; q.p.addScaledVector(q.v, dt); if (q.p.y < 0.05) { q.p.y = 0.05; q.v.y *= -0.35; q.v.x *= 0.6; q.v.z *= 0.6; } O3.position.copy(q.p); O3.rotation.set(q.r + q.t * 14 * (q.p.y > 0.06), q.r, 1.5); O3.scale.setScalar(q.t > 3.9 ? 0 : 1.3); put(shells, i); });
}
function step(dt) {
  G.time += dt; W.wind.uT.value += dt; W.wind.uP.value.copy(P.pos); if (!G.esc) updateP(dt); if (G.state === 'over') return; M.step(dt); loot.step(dt, M.on && M.busy); if (G.state === 'over') return;
  for (let i = G.later.length - 1; i >= 0; i--) if (G.later[i] && (G.later[i][0] -= dt) <= 0) G.later.splice(i, 1)[0][1]();
  floodT -= dt; if (floodT < 0) { floodT = 0.25; W.flood(P.pos.x, P.pos.z); } for (let i = zs.length - 1; i >= 0; i--) if (updateZ(zs[i], dt)) { pool[zs[i].type].push(zs[i]); zs.splice(i, 1); }
  if (!P.dead && !G.esc) {
    if (M.pushing() && G.rest <= 0 && G.queue.length < 3) for (let i = 0; i < 6; i++) { const u = Math.random(); G.queue.push(u < 0.03 ? 'brute' : u < 0.12 ? 'exploder' : u < 0.2 ? 'spitter' : u < 0.34 ? 'crawler' : u < 0.58 ? 'runner' : 'walker'); }
    if ((G.comboT -= dt) < 0) G.combo = 0; const alive = zs.filter(z => z.state !== 'dying').length; setHeat(G.rest > 0 ? 0 : clamp(alive / 14 + 0.15, 0, 1));
    if (G.rest > 0) { G.rest -= dt; if (G.rest <= 0) { G.rest = 0; startWave(); } } else if (G.queue.length) { G.spawnT -= dt; if (G.spawnT <= 0 && alive < ((M.pushing() ? M.bossUp() ? 5 : 10 : Math.min(26, 8 + G.wave * 3)) * G.D.cap * (site.indoor ? onRoof() ? 0.85 : 0.65 : 1))) { G.spawnT = Math.max(0.3, 1.25 - G.wave * 0.09) * rnd(0.6, 1.3) * (site.indoor ? 1.35 : 1); if (arrive(G.queue[G.queue.length - 1])) G.queue.pop(); } } else if (!alive && G.wave) endWave();
  }
  acid(dt); powers.step(dt); if (dark > 0 && (dark -= dt) <= 0) { dark = 1; lightsBack(); }
  for (let i = nades.length - 1; i >= 0; i--) { const n = nades[i], L = n.v.length() * dt; n.t -= dt; if ((n.tick -= dt) < 0) { n.tick = 0.22; at3('tick', n.m.position); } n.v.y -= 15 * dt; const h = W.rayWorld(n.m.position, _b.copy(n.v).normalize(), L + 0.08); if (h.t < L + 0.08) { const vn = n.v.dot(h.n); n.v.addScaledVector(h.n, -1.45 * vn).multiplyScalar(0.62); } else n.m.position.addScaledVector(n.v, dt); if (n.m.position.y < 0.08) n.m.position.y = 0.08; n.m.rotation.x += n.v.length() * dt * 2; if (n.t < 0) { scene.remove(n.m); nades.splice(i, 1); explode(n.m.position.clone()); if (P.up.cluster) powers.bomblets(n.m.position); } }
  for (let i = items.length - 1; i >= 0; i--) { const q = items[i]; q.t += dt; q.m.position.y = 0.5 + Math.sin(q.t * 2.5) * 0.08; q.m.rotation.y += dt * 1.6; q.g.visible = q.t < 22 || q.t % 0.3 < 0.18; let done = q.t > 27 && !FIND[q.kind]; if (FIND[q.kind]) q.g.visible = true; if (Math.hypot(q.g.position.x - P.pos.x, q.g.position.z - P.pos.z) < 1.25 && !P.dead && W.open(P.pos.x, P.pos.z, q.g.position.x, q.g.position.z, P.pos.y + 0.5)) { if (q.kind === 'med' && P.hp < P.maxHp) { P.hp = Math.min(P.maxHp, P.hp + 40); feed('+40 health'); done = true; } else if (q.kind === 'shield' && P.shield < 100) { P.shield = Math.min(100, P.shield + 50); feed('+50 shield'); done = true; } else if (q.kind === 'ammo') { addAmmo(0.4); if (Math.random() < 0.5) { P.nades++; feed('+ammo, +1 grenade'); } else feed('+ammo'); done = true; } else if (FIND[q.kind]) { const i = FIND[q.kind][0]; P.own[i] = true; swap(i); feed(`${GUNS[i].name} found`); banner(GUNS[i].name, `${label('g' + i)} brings it out`); done = true; } if (done) sfx('pickup'); } if (done) { scene.remove(q.g); items.splice(i, 1); } }
}
const powers = makePowers({ scene, P, G, zs, mat: gunMat, axeGeo: axe.children.find(q => q.isMesh).geometry, fwd, camPos, sfx, sfxAt, hurtZ, killZ, tracer, explode, burst, fire: fire_, flame: cFlame, spark: cSpark, smoke: [puff, cSmoke], feed, banner, mark, addScrap });
const loot = makeLoot({ scene, P, G, keys, mat: gunMat, sfx, feed, drop, addScrap });
const M = makeMission({ loot, addScrap, flame: p => fire_.add(p, _a.set(rnd(-0.15, 0.15), rnd(0.9, 1.8), rnd(-0.15, 0.15)), Math.random() < 0.6 ? cFlame : cHot, rnd(0.3, 0.55), rnd(0.35, 0.7), 0, -0.6, 0, 0.7), scene, cam, P, G, zs, $, txt, keys, mat: gunMat, spawnZ, spawnBoss, sfx, sfxAt, loop, feed, banner, drop, dust: (p, n) => burst(puff, p, 1, cGrey, 0.22, 2.2, 0.8, { n, k: 0.6, grow: 2, a: 0.22 }), onWin: win, grip: () => GRAB.z ? GRAB.k : -1, ride, spark: p => burst(fire_, p, 26, cSpark, 0.06, 4, 0.6, { g: 9 }) });
// The lift: a cut to black, and whoever was hunting you has to find another way up
function ride(p) { cut(); P.pos.set(...p); P.vel.set(0, 0, 0); P.yaw = 0; W.flood(P.pos.x, P.pos.z); for (const z of zs) { z.rig.mesh.visible = false; pool[z.type].push(z); } zs.length = 0; for (const q of globs) scene.remove(q.m); globs.length = 0; }
/* ---------- main loop ---------- */
let last = performance.now(), slow = 0, acc = 0, cnt = 0;
function render(dt) {
  updateCam(dt); updateFx(dt); listen(P.pos, fwd, roofed()); hud(dt); nightLights(dt); const s = world.sun, tx = 68 / s.shadow.mapSize.x; _a.copy(bench.on ? bench.at : P.pos).addScaledVector(_b.set(fwd.x, 0, fwd.z), G.state === 'menu' ? 0 : 13); s.target.position.set(Math.round(_a.x / tx) * tx, 0, Math.round(_a.z / tx) * tx); s.position.copy(s.target.position).addScaledVector(W.SUN, 70); world.sky.position.copy(cam.position);
  if (composer) { grade.uniforms.uLow.value = P.dead && !bench.on ? 1 : G.state === 'pause' ? 0.6 : clamp(1 - P.hp / (P.maxHp * 0.35), 0, 1) * 0.5; composer.render(); } else renderer.render(scene, cam);
}
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; const dt = clamp(raw, 0.001, 0.05); if (G.state === 'pause' || dbg.hold) { if (!dbg.hold && G.state === 'pause') render(0.0001); return; }
  const pace = powers.time(dt); if (G.state === 'play') step(dt * pace); else { G.time += dt; W.wind.uT.value += dt; if (G.state === 'menu') { updateP(dt); for (const z of zs) { z.t += dt; z.ph += dt * 1.1; z.spd = 0.35; z.atk = 0; poseZombie(z); } } else if (!bench.on) for (let i = zs.length - 1; i >= 0; i--) if (updateZ(zs[i], dt)) { pool[zs[i].type].push(zs[i]); zs.splice(i, 1); } } render(dt);
  if (raw < 0.2 && G.state === 'play') { acc += raw; if (++cnt >= 90 || acc > 2.5) { const ms = acc / cnt * 1000; dbg.ms = ms; slow = ms > 19.5 ? slow + 1 : 0; if (autoQ && slow >= 2 && Q > 0) { setQuality(Q - 1); slow = 0; } acc = cnt = 0; } }
}
useMap('station'); const dbg = { hold: false }; let photos = 'loading';
// Title scene: the hero with a few zombies shuffling up behind
titleScene(); setTime(night); loot.stock(true);
// Swap the code-made characters for the realistic ones as each finishes loading; any that never load stay as they are.
async function cast(type, n, T) {
  const warm = realRig(T); scene.add(warm.mesh); warm.mesh.position.y = -50; await renderer.compileAsync(scene, cam); scene.remove(warm.mesh); REAL[type] = T;
  for (const z of pool[type]) scene.remove(z.rig.mesh); pool[type] = Array.from({ length: n }, () => newZ(type));
  for (const z of zs) if (z.type === type) { const o = z.rig.mesh; scene.remove(o); dress(z, T); z.rig.snap = true; z.rig.last = z.t; z.rig.mesh.visible = true; z.rig.mesh.castShadow = true; z.rig.mesh.scale.setScalar(z.size); z.rig.mesh.position.copy(o.position); z.rig.mesh.rotation.copy(o.rotation); }
}
const oops = who => e => console.warn(`Realistic ${who} unavailable, using the code-made one.`, e);
loadReal(renderer, 'swat', 1.84).then(async T => { const r = realHero(T); r.mesh.visible = false; hero.mesh.add(r.mesh); await renderer.compileAsync(scene, cam); r.mesh.visible = true; r.mesh.castShadow = true; hero.mesh.material.visible = false; hero.real = r; }).catch(oops('player'));
loadReal(renderer, 'yaku', 1.86).then(async Y => {
  await cast('walker', 14, Y); await cast('spitter', 4, Y);
  await Promise.all([loadReal(renderer, 'war', 1.86, { lend: Y }).then(async T => { await cast('runner', 9, T); await cast('crawler', 5, T); await cast('matron', 1, T); }).catch(oops('runner')), loadReal(renderer, 'hulk', 1.86, { lend: Y, fat: 1.35 }).then(async T => { await cast('brute', 3, T); await cast('exploder', 4, T); await cast('boss', 1, T); await cast('bloater', 1, T); }).catch(oops('brute'))]);
}).catch(oops('zombies'));
loadPhotos(renderer).then(() => { photos = 'loaded'; }, e => { photos = 'failed'; console.warn('Photo textures unavailable, using generated surfaces.', e); });
renderer.compile(scene, cam); menu.show('home'); menu.ready(); requestAnimationFrame(frame);
if (location.hash === '#debug') window.__g = { arrive, climb, powers, BIG, useMap, GRAB, seize, vault, SITES, get site() { return site; }, M, menu, TITLE, bench, pause, toTitle, win, gameOver, loot, world, addScrap, bank, renderer_: renderer, updateCam, vm, vmRoot, dot, mood, bolt, sfx, sfxAt, bounce, voices, initAudio, get audio() { return audioState; }, V3, roofed, hardGround, setT(n) { P.pos.set(...n); }, get photos() { return photos; }, setTime, torch, beam, lampPool, G, P, zs, keys, btn, W, GUNS, items, nades, cam, scene, renderer, dbg, step, render, newGame, go, startWave, spawnZ, shoot, look, fwd, camPos, explode, drop, choose, setQuality, hero, HANDS, gripR, pivot, swap, melee, spawnBoss, globs, pools, axe, guns, FIND, rayZ, get Q() { return Q; }, free() { free = true; go(); }, run(n) { for (let i = 0; i < n * 60; i++) { step(1 / 60); updateCam(1 / 60); updateFx(1 / 60); } render(0.001); } };
