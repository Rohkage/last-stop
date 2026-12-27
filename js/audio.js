// Recorded sounds (CC0) placed in 3D, mixed through echo, ducking and a limiter. A synthesised set covers cues and loading.
import { CLIPS } from './sounds.js';
let ac, fx, bed, muffle, master, air, roof, airG, roofG, noise, music, rainG, rainF, windG, offline = false, base = 0;
let wet = false, under = false, vol = 0.8, bufs = null, rainBuf = null; export let muted = false, audioState = 'idle';
const now = () => ac.currentTime + base, MASTER = 1.0;
const grab = f => fetch('snd/' + f).then(r => { if (!r.ok) throw new Error('missing ' + f); return r.arrayBuffer(); }), files = Promise.all([grab('fx.mp3'), grab('rain.mp3')]); files.catch(() => {});

export function setMuted(m) { muted = m; level(); }
export function setVolume(v) { vol = v; level(); }
function level() { if (ac) master.gain.setTargetAtTime(muted ? 0 : vol * vol * MASTER, ac.currentTime, 0.02); }
export function setRain(w) { wet = w; if (ac) ambience(0.5); }
function ambience(t) { rainG.gain.setTargetAtTime(wet ? (rainBuf ? 0.34 : 0.075) * (under ? 0.7 : 1) : 0, now(), t); rainF.frequency.setTargetAtTime(under ? 1500 : 16000, now(), t); airG.gain.setTargetAtTime(under ? 0.35 : 1, now(), 0.1); roofG.gain.setTargetAtTime(under ? 1 : 0, now(), 0.1); }

const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
const filt = (type, f, to, q = 0.7) => { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (to) n.connect(to); return n; };
const comp = (th, ratio, att, rel, knee, to) => { const n = ac.createDynamicsCompressor(); n.threshold.value = th; n.ratio.value = ratio; n.attack.value = att; n.release.value = rel; n.knee.value = knee; n.connect(to); return n; };
// Echo made in code: a few separate slaps off trees and buildings, then a tail that gets darker as it fades
function echo(len, slaps, decay, dark) {
  const r = ac.sampleRate, n = len * r | 0, b = ac.createBuffer(2, n, r);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let y = 0; for (let i = 0; i < n; i++) { const t = i / r, k = Math.exp(-t * dark) * 0.55 + 0.03; y += ((Math.random() * 2 - 1) - y) * k; d[i] = y * Math.exp(-t * decay) * Math.min(1, t / 0.05) * 0.5; } for (const [t, g] of slaps) { const o = (t * (1 + c * 0.07)) * r | 0, m = 0.012 * r | 0; for (let i = 0; i < m && o + i < n; i++) d[o + i] += (Math.random() * 2 - 1) * g * (1 - i / m); } }
  const v = ac.createConvolver(); v.buffer = b; return v;
}
function graph(ctx) {
  ac = ctx; master = gain(0, ac.destination);
  const clip = ac.createWaveShaper(), cv = new Float32Array(2049); for (let i = 0; i < cv.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); cv[i] = a < 0.75 ? x : Math.sign(x) * (0.75 + 0.2 * Math.tanh((a - 0.75) / 0.2)); } clip.curve = cv; clip.connect(master);
  const lim = comp(-3, 20, 0.001, 0.09, 0, clip), glue = comp(-14, 2.5, 0.006, 0.2, 10, lim); muffle = filt('lowpass', 20000, glue);
  fx = gain(1, muffle); bed = gain(1, muffle);
  airG = gain(1, muffle); roofG = gain(0, muffle); air = echo(2.2, [[0.07, 0.8], [0.13, 0.5], [0.21, 0.6], [0.34, 0.35]], 2.6, 2.2); air.connect(airG); roof = echo(0.8, [[0.012, 0.9], [0.021, 0.8], [0.034, 0.6]], 8, 3); roof.connect(roofG);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const w = ac.createBufferSource(), l = ac.createOscillator(), lg = ac.createGain(); windG = gain(0.035, bed); w.buffer = noise; w.loop = true; l.frequency.value = 0.11; lg.gain.value = 0.02; l.connect(lg).connect(windG.gain); w.connect(filt('bandpass', 420, windG)); w.start(); l.start();
  rainG = gain(0, bed); rainF = filt('lowpass', 16000, rainG); startRain(); music = gain(0, bed); ambience(0.01); level();
}
let rainSrc;
function startRain() {
  if (rainSrc && !offline) try { rainSrc.stop(); } catch (e) { /* not started */ }
  const s = rainSrc = ac.createBufferSource(); s.loop = true; if (rainBuf) { s.buffer = rainBuf; s.loopStart = 0.15; s.loopEnd = 20.15; s.connect(rainF); s.start(0, 0.15); } else { s.buffer = noise; s.connect(filt('highpass', 1900, rainF)); s.start(); }
}
async function decode() {
  audioState = 'loading'; const [a, b] = await files, [m, r] = await Promise.all([ac.decodeAudioData(a.slice(0)), ac.decodeAudioData(b.slice(0))]);
  const sr = m.sampleRate, d0 = m.getChannelData(0); let k = 0; while (k < sr * 0.24 && Math.abs(d0[k]) < 0.25) k++; const off = k < sr * 0.24 ? k / sr - 0.0502 : 0; // the marker click shows the decoder's delay
  const out = {}; for (const n in CLIPS) out[n] = CLIPS[n].map(([t, len]) => { const st = Math.max(0, (t + off) * sr | 0), c = ac.createBuffer(2, Math.ceil(len * sr), sr); for (let i = 0; i < 2; i++) c.copyToChannel(m.getChannelData(Math.min(i, m.numberOfChannels - 1)).subarray(st, st + c.length), i); return c; });
  bufs = out; rainBuf = r; startRain(); ambience(0.8); audioState = 'ready';
}
export function initAudio() {
  if (ac) { ac.resume(); return; }
  try { graph(new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })); setInterval(beat, 100); decode().catch(e => { audioState = 'failed'; console.warn('Recorded sounds unavailable, using synthesised ones.', e); }); } catch (e) { ac = null; audioState = 'failed'; }
}

/* ---------- playing recordings ---------- */
export const voices = () => Object.values(live).reduce((s, l) => s + l.length, 0) + tracked.size / 1000;
const live = {}, lastPick = {}, lastAt = {}, tracked = new Set(), ear = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };
const setP = (n, a, x, y, z) => { if (n[a + 'X']) { n[a + 'X'].value = x; n[a + 'Y'].value = y; n[a + 'Z'].value = z; } else n['set' + a[0].toUpperCase() + a.slice(1)](x, y, z); };
// Called every frame: the listener is the hero's head, facing where the camera looks. Moving zombies carry their voices along.
export function listen(p, f, roofed) {
  if (!ac || offline) return; Object.assign(ear, { x: p.x, y: p.y + 1.6, z: p.z, fx: f.x, fz: f.z }); const L = ac.listener; setP(L, 'position', ear.x, ear.y, ear.z);
  if (L.forwardX) { L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; } else L.setOrientation(f.x, f.y, f.z, 0, 1, 0);
  for (const v of tracked) setP(v.pan, 'position', v.ref.x, v.ref.y + 1.4, v.ref.z); if (roofed !== under) { under = roofed; ambience(0.15); }
}
const rv = (a, b) => a + Math.random() * (b - a);
// name: recording set; o: g gain, r pitch, v pitch spread, pos place in the world, ref distance of full loudness, echo send, lp/hp filters, cap voices at once, cut stop the previous one, gap least seconds between
function play(name, o = {}) {
  const set = bufs[name], key = o.key || name, t = now() + (o.delay || 0); if (o.gap && t - (lastAt[key] ?? -9) < o.gap) return; const list = live[key] ??= []; if (o.cut) for (const q of list) { q.g.gain.setTargetAtTime(0, t, 0.05); q.s.stop(t + 0.3); } else if (list.length >= (o.cap || 6)) return; lastAt[key] = t;
  let i = Math.random() * set.length | 0; if (set.length > 1 && i === lastPick[name]) i = (i + 1) % set.length; lastPick[name] = i;
  const s = ac.createBufferSource(), g = gain(o.g ?? 1), v = { s, g }; s.buffer = set[i]; s.playbackRate.value = (o.r || 1) * (1 + rv(-1, 1) * (o.v ?? 0.05)); let n = s, lp = o.lp || 20000;
  if (o.pos) lp = Math.min(lp, Math.max(900, 19000 * Math.exp(-Math.hypot(o.pos.x - ear.x, o.pos.z - ear.z) / 24)));
  if (lp < 18000) { const f = filt('lowpass', lp); n.connect(f); n = f; } if (o.hp) { const f = filt('highpass', o.hp); n.connect(f); n = f; } n.connect(g);
  if (o.pos) { const p = v.pan = ac.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = o.ref || 3; p.rolloffFactor = 1.15; setP(p, 'position', o.pos.x, o.pos.y + 1.2, o.pos.z); g.connect(p).connect(fx); if (o.follow && !offline) { v.ref = o.pos; tracked.add(v); } } else g.connect(fx);
  if (o.echo) { const e = gain(o.echo * (o.pos ? 1 / (1 + Math.hypot(o.pos.x - ear.x, o.pos.z - ear.z) / 14) : 1)); g.connect(e); e.connect(air); e.connect(roof); }
  s.start(t); list.push(v); s.onended = () => { list.splice(list.indexOf(v), 1); tracked.delete(v); g.disconnect(); };
}
// Loud moments push rain, wind and music down for an instant
function duck(to, back) { const t = now(), g = bed.gain; g.cancelScheduledValues(t); g.setTargetAtTime(to, t, 0.012); g.setTargetAtTime(1, t + 0.1, back); }
function deafen(k) { const t = now(), f = muffle.frequency; f.cancelScheduledValues(t); f.setTargetAtTime(20000 * Math.pow(0.03, k), t + 0.05, 0.03); f.setTargetAtTime(20000, t + 0.35 + k * 0.5, 0.45); }
const at = (pos, o) => ({ pos, ...o }), VOICE = { walker: ['moan', 0.95, 0.9], runner: ['snarl', 1.25, 0.7], brute: ['ghoul', 0.62, 1.15], crawler: ['snarl', 0.95, 0.75], spitter: ['moan', 1.3, 0.9], exploder: ['ghoul', 1.25, 0.9], boss: ['ghoul', 0.45, 1.6], matron: ['snarl', 0.62, 1.6], bloater: ['ghoul', 0.4, 1.6] }, big = z => z === 'brute' || z === 'boss' || z === 'bloater' || z === 'matron';
const R = {
  ar: () => { play('rifle', { g: 1.05, v: 0.025, echo: 0.15, cap: 8 }); play('rifleTail', { g: 0.4, cut: 1, delay: 0.03 }); tone(0.09, 0.6, 'sine', 125, 42); duck(0.5, 0.22); },
  shotgun: () => { play('shotgun', { g: 1.35, r: 0.94, v: 0.03, echo: 0.22 }); play('shotTail', { g: 0.6, cut: 1, delay: 0.04 }); tone(0.2, 0.75, 'sine', 95, 30); duck(0.3, 0.4); },
  pistol: () => { play('rifle', { g: 0.95, r: 1.22, v: 0.03, echo: 0.12, key: 'pistol', cap: 5 }); play('rifleTail', { g: 0.28, r: 1.15, cut: 1, delay: 0.03 }); tone(0.08, 0.5, 'sine', 150, 50); duck(0.6, 0.2); },
  smg: () => { play('rifle', { g: 0.72, r: 1.42, v: 0.04, echo: 0.08, key: 'smg', cap: 9 }); play('rifleTail', { g: 0.2, r: 1.3, cut: 1, delay: 0.03 }); tone(0.05, 0.35, 'sine', 140, 60); duck(0.6, 0.18); },
  sniper: () => { play('shotgun', { g: 1.0, r: 1.25, v: 0.02, echo: 0.3, key: 'sn' }); play('rifle', { g: 1.2, r: 0.7, v: 0.02, echo: 0.35, key: 'sn2' }); play('shotTail', { g: 0.95, r: 0.85, cut: 1, delay: 0.03 }); tone(0.25, 0.85, 'sine', 110, 28); duck(0.2, 0.6); },
  sentry: (k, p) => play('rifle', at(p, { g: 0.6 * k, r: 1.65, v: 0.04, key: 'sentry', cap: 4, ref: 5 })),
  axe: (k, p) => { play('crunch', at(p, { g: 0.9 * k, r: 0.8, v: 0.1, key: 'axe', ref: 5 })); play('gore', at(p, { g: 0.6 * k, r: 0.85, key: 'axe2', ref: 5 })); },
  spit: (k, p) => { play('gore', at(p, { g: 0.9 * k, r: 0.7, v: 0.1, key: 'spit', ref: 5 })); play('snarl', at(p, { g: 0.6 * k, r: 1.5, key: 'spit2', ref: 4 })); }, sizzle: (k, p) => play('squelch', at(p, { g: 0.9 * k, r: 0.6, v: 0.1, key: 'sizzle', cap: 3, ref: 4 })),
  fuse: (k, p) => { play('snarl', at(p, { g: 1.1 * k, r: 1.7, v: 0.05, key: 'fuse', cap: 3, ref: 5 })); for (let i = 0; i < 4; i++) S.tick(0.8 * k); },
  scream: (k, p) => { play('snarl', at(p, { g: 1.9 * k, r: 0.72, key: 'scream', cap: 2, echo: 0.6, ref: 12 })); play('snarl', at(p, { g: 1.3 * k, r: 1.5, key: 'scream2', cap: 2, delay: 0.12, echo: 0.6, ref: 12 })); duck(0.35, 0.9); },
  roar: (k, p) => { play('ghoul', at(p, { g: 1.9 * k, r: 0.42, key: 'roar', cap: 1, echo: 0.5, ref: 12 })); play('die', at(p, { g: 1.0 * k, r: 0.4, key: 'roar2', cap: 1, echo: 0.3, ref: 10 })); duck(0.35, 0.8); },
  pump: () => play('pump', { g: 0.42, v: 0.03, echo: 0.03 }), shell: () => play('shell', { g: 0.34, v: 0.05 }), empty: () => play('dry', { g: 0.35, r: 1.2 }), magOut: () => play('magOut', { g: 0.4, cap: 2 }), magIn: () => play('magIn', { g: 0.42 }),
  splat: (k, p) => play('gore', at(p, { g: 0.7 * k, v: 0.15, gap: 0.045, ref: 5 })),
  headpop: (k, p) => { play('crunch', at(p, { g: 0.75 * k, r: 1.1, v: 0.12, gap: 0.04, ref: 6, echo: 0.05 })); play('gore', at(p, { g: 0.7 * k, r: 0.8, key: 'pop', ref: 6 })); },
  swing: (k, p) => { if (p) S.swing(0.8 * k, 0); else S.swing(0.8, 0); },
  growl: (k, p, z) => { const [n, r, g] = VOICE[z] || VOICE.walker, alt = z === 'walker' && Math.random() < 0.45; play(alt ? 'ghoul' : n, at(p, { g: 0.75 * g * k, r: alt ? 0.95 : r, v: 0.13, key: 'growl', cap: 6, echo: 0.10, follow: 1, ref: big(z) ? 5 : 3.2 })); },
  attack: (k, p, z) => play(big(z) ? 'ghoul' : 'snarl', at(p, { g: (big(z) ? 1.0 : 0.75) * k, r: z === 'boss' || z === 'bloater' ? 0.5 : z === 'brute' ? 0.75 : z === 'runner' ? 1.2 : 0.9, v: 0.1, key: 'attack', cap: 4, gap: 0.12, follow: 1, ref: 3.5 })),
  die: (k, p, z) => { play('die', at(p, { g: (big(z) ? 1.5 : 0.8) * k, r: z === 'boss' || z === 'bloater' ? 0.42 : z === 'brute' ? 0.58 : z === 'runner' ? 1.12 : 0.88, v: 0.1, cap: 5, gap: 0.05, echo: 0.12, ref: 4 })); play('crunch', at(p, { g: 0.4 * k, r: 0.75, key: 'body', cap: 3, delay: 0.42, lp: 1800, ref: 4 })); },
  stomp: (k, p) => play('boom', at(p, { g: 0.34 * k, r: 1.5, lp: 420, key: 'stomp', cap: 4, ref: 5 })),
  hurt: () => { play('crunch', { g: 0.5, r: 0.7, lp: 2600, key: 'hurt', cap: 2 }); tone(0.16, 0.3, 'sine', 130, 55); duck(0.6, 0.3); },
  boom: (k, p) => { const d = Math.hypot(p.x - ear.x, p.z - ear.z); play('boom', at(p, { g: 1.7 * k, v: 0.08, cap: 5, echo: 0.35, ref: 5.5 })); play('shotTail', at(p, { g: 0.9 * k, r: 0.6, key: 'boomTail', cap: 3, delay: 0.05, ref: 7 })); tone(0.8, 0.9 * k / (1 + d / 12), 'sine', 78, 22); duck(0.15, 0.7); if (d < 9 && k > 0.6) deafen(1 - d / 9); },
  step: (k, hard) => { const g = 0.13 + 0.09 * k; play('step', { g: hard ? g * 1.5 : g, r: hard ? 1 : 0.72, v: 0.12, lp: hard ? 9000 : 1100, cap: 4 }); if (wet) play('squelch', { g: g * (hard ? 0.3 : 0.55), r: 1.15, v: 0.2, hp: hard ? 900 : 300, cap: 4 }); },
  jump: () => play('step', { g: 0.25, r: 0.85, key: 'jump' }), thunder: (k = 1) => play('thunder', { g: 0.75 * k, r: rv(0.8, 1.05), lp: 2500 + 9000 * k * k, cap: 2, echo: 0.1 }),
  can: () => { play('magIn', { g: 0.4, r: 0.7, key: 'can' }); play('squelch', { g: 0.4, r: 0.7, key: 'slosh' }); S.pickup(); }, pour: () => play('squelch', { g: 0.4, r: 0.6, v: 0.15, key: 'pour' }), start: () => { play('pump', { g: 0.5, r: 0.6, key: 'start' }); play('boom', { g: 0.12, r: 1.6, lp: 700, key: 'cough' }); },
  wave: () => { play('ghoul', { g: 0.4, r: 0.42, lp: 1500, echo: 0.9, key: 'omen' }); S.wave(); }
};
function fire(n, k, pos, a) {
  if (!ac || !offline && (muted || ac.state !== 'running')) return;
  try { if (bufs && R[n]) { if (pos) R[n](k, pos, ...a); else R[n](...a); } else if (pos) { const dx = pos.x - ear.x, dz = pos.z - ear.z, l = Math.max(1, Math.hypot(dx, dz)), v = Math.min(1, 1.25 - l / 26); if (v > 0.03) S[n](v * k, (dz * ear.fx - dx * ear.fz) / l * 0.7, ...a); } else S[n](...a); } catch (e) { if (offline) throw e; /* sound is optional */ }
}
export const sfx = (n, ...a) => fire(n, 1, null, a), sfxAt = (n, pos, k = 1, ...a) => fire(n, k, pos, a);
// Test hook: renders a list of [seconds, () => sound] through the real mix, faster than real time
export async function bounce(list, secs, o = {}) {
  if (!bufs) throw new Error('recordings not ready'); const keep = { ac, fx, bed, muffle, master, air, roof, airG, roofG, noise, music, rainG, rainF, windG, rainSrc, under, wet, vol, muted, e: { ...ear } };
  offline = true; vol = o.vol ?? 0.8; muted = false; wet = o.rain ?? false; under = o.under ?? false; for (const k in lastAt) delete lastAt[k]; const saved = { ...live }; for (const k in live) live[k] = []; Object.assign(ear, { x: 0, y: 1.6, z: 0, fx: 0, fz: -1 });
  const off = new OfflineAudioContext(2, secs * 48000, 48000); let done; try { graph(off); master.gain.cancelScheduledValues(0); master.gain.value = vol * vol * MASTER; setP(off.listener, 'position', 0, 1.6, 0); for (const [t, f] of list) { base = t; for (const k in live) if (!k.endsWith('Tail')) live[k] = []; f(); } base = 0; done = off.startRendering(); } finally { base = 0; offline = false; ({ ac, fx, bed, muffle, master, air, roof, airG, roofG, noise, music, rainG, rainF, windG, rainSrc, under, wet, vol, muted } = keep); Object.assign(ear, keep.e); Object.assign(live, saved); for (const k in lastAt) delete lastAt[k]; }
  return done;
}

// Engines that run on: helicopter and generator. Volume 0 fades one out.
const loops = {};
export function loop(name, vol_, pos) {
  if (!ac || offline) return; let q = loops[name]; if (!q) { if (!vol_) return; q = loops[name] = {}; const p = q.p = ac.createPanner(), g = q.g = gain(0), o = ac.createOscillator(), m = gain(0.5), k = gain(0.5), s = ac.createBufferSource(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; s.buffer = noise; s.loop = true;
    if (name === 'rotor') { p.refDistance = 9; o.type = 'sawtooth'; o.frequency.value = 10.5; o.connect(m).connect(k.gain); s.connect(filt('lowpass', 210, k)); s.connect(filt('bandpass', 1400, gain(0.10, k))); const w = ac.createOscillator(); w.type = 'triangle'; w.frequency.value = 340; w.connect(gain(0.025, g)); w.start(); k.connect(gain(2.0, g)); }
    else { p.refDistance = 1.8; p.rolloffFactor = 1.5; o.type = 'sawtooth'; o.frequency.value = 46; o.connect(filt('lowpass', 260, gain(0.5, g))); s.connect(filt('bandpass', 700, gain(0.12, g))); }
    g.connect(p).connect(fx); o.start(); s.start(); }
  q.g.gain.setTargetAtTime(vol_ * (name === 'rotor' ? 0.55 : 0.3), ac.currentTime, 0.25); if (pos) setP(q.p, 'position', pos.x, pos.y + 1, pos.z);
}

/* ---------- synthesised cues and music ---------- */
function hiss(dur, vol, type, f0, f1, pan = 0, delay = 0, q = 0.8) {
  const t = now() + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner(); s.buffer = noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); p.pan.value = pan; s.connect(f).connect(g).connect(p).connect(fx); s.start(t, Math.random()); s.stop(t + dur);
}
function tone(dur, vol, type, f0, f1, pan = 0, delay = 0, dest = fx) {
  const t = now() + delay, o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); p.pan.value = pan; o.connect(g).connect(p).connect(dest); o.start(t); o.stop(t + dur);
}
function growl(vol, pan, base, dur) {
  const t = now(), o = ac.createOscillator(), l = ac.createOscillator(), lg = ac.createGain(), f = ac.createBiquadFilter(), f2 = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner();
  o.type = 'sawtooth'; o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * 1.35, t + dur * 0.3); o.frequency.linearRampToValueAtTime(base * 0.7, t + dur); l.type = 'square'; l.frequency.value = 23 + Math.random() * 12; lg.gain.value = base * 0.22; l.connect(lg).connect(o.frequency);
  f.type = 'bandpass'; f.frequency.setValueAtTime(420, t); f.frequency.linearRampToValueAtTime(820, t + dur * 0.4); f.frequency.linearRampToValueAtTime(330, t + dur); f.Q.value = 3; f2.type = 'lowpass'; f2.frequency.value = 1500;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.001, t + dur); p.pan.value = pan; o.connect(f).connect(f2).connect(g).connect(p).connect(fx); o.start(t); l.start(t); o.stop(t + dur); l.stop(t + dur);
}
let step = 0, next = 0, heat = 0;
export const setHeat = h => { heat = h; };
function beat() {
  if (!ac || ac.state !== 'running') return; music.gain.setTargetAtTime(heat > 0 ? 0.3 : 0, ac.currentTime, 0.6); if (heat <= 0) { next = 0; return; }
  if (next < ac.currentTime) next = ac.currentTime + 0.05;
  while (next < ac.currentTime + 0.25) {
    const d = next - ac.currentTime, s = step++ % 32, root = [55, 55, 65.4, 49][s >> 3];
    if (s % 4 === 0) tone(0.22, 0.4, 'sine', 110, 40, 0, d, music); if (s % 2 === 0 || heat > 0.5) tone(0.16, 0.12, 'sawtooth', root * (s % 8 === 6 ? 1.5 : 1), root, 0, d, music); if (heat > 0.6 && s % 8 === 4) tone(0.3, 0.05, 'triangle', root * 8, root * 7.6, 0, d, music); next += 0.15;
  }
}
const BASE = { walker: 85, runner: 140, brute: 48, crawler: 110, spitter: 120, exploder: 70, boss: 34, matron: 95, bloater: 30 };
// Synthesised versions: menu and score cues, and a stand-in for any recording that has not loaded
const S = {
  ar: () => { hiss(0.16, 0.5, 'lowpass', 5200, 300); hiss(0.05, 0.35, 'highpass', 2500, 5000); tone(0.1, 0.45, 'square', 190, 45); hiss(0.45, 0.09, 'bandpass', 900, 250, 0, 0.05); },
  shotgun: () => { hiss(0.36, 0.95, 'lowpass', 4200, 140); tone(0.22, 0.8, 'square', 140, 32); hiss(0.8, 0.16, 'bandpass', 700, 160, 0, 0.07); },
  pistol: () => S.ar(), smg: () => { hiss(0.09, 0.35, 'lowpass', 5200, 500); tone(0.06, 0.3, 'square', 220, 70); }, sniper: () => S.shotgun(), sentry: v => hiss(0.07, 0.25 * v, 'lowpass', 4000, 500), axe: (v, p) => S.splat(v, p), spit: (v, p) => hiss(0.25, 0.35 * v, 'bandpass', 700, 1800, p), sizzle: (v, p) => hiss(0.5, 0.2 * v, 'highpass', 2500, 5000, p), fuse: (v, p) => { S.growl(v, p, 'runner'); S.tick(v, p); }, roar: (v, p) => growl(0.9 * v, p, 34, 1.8),
  pump: () => { hiss(0.07, 0.25, 'bandpass', 1800, 900, 0, 0, 3); hiss(0.07, 0.3, 'bandpass', 1300, 2200, 0, 0.13, 3); },
  empty: () => tone(0.04, 0.15, 'square', 900, 500), magOut: () => { hiss(0.09, 0.25, 'bandpass', 1500, 700, 0, 0, 4); tone(0.05, 0.1, 'square', 300, 160); }, magIn: () => { hiss(0.06, 0.4, 'bandpass', 900, 2000, 0, 0, 4); tone(0.07, 0.2, 'square', 220, 120, 0, 0.02); },
  hit: () => tone(0.05, 0.16, 'triangle', 1100, 700), head: () => { tone(0.12, 0.25, 'triangle', 1900, 1500); tone(0.18, 0.12, 'sine', 2850, 2700); }, kill: () => { tone(0.09, 0.2, 'triangle', 660, 660); tone(0.16, 0.2, 'triangle', 990, 990, 0, 0.07); },
  splat: (v, p) => { hiss(0.2, 0.45 * v, 'lowpass', 1100, 160, p); tone(0.12, 0.25 * v, 'sine', 170, 50, p); }, swing: (v, p) => hiss(0.2, 0.25 * v, 'bandpass', 500, 1500, p), growl: (v, p, k) => growl(0.5 * v, p, (BASE[k] || 85) * (0.85 + Math.random() * 0.4), 0.7 + Math.random() * 0.6),
  hurt: () => { hiss(0.14, 0.5, 'lowpass', 900, 200); tone(0.2, 0.35, 'sawtooth', 190, 80); }, boom: (v = 1, p = 0) => { hiss(1.3, 1.1 * v, 'lowpass', 2400, 50, p); tone(0.7, 0.95 * v, 'sine', 120, 24, p); }, tick: (v = 1, p = 0) => tone(0.06, 0.12 * v, 'square', 1400, 1300, p),
  radio: () => { hiss(0.22, 0.16, 'bandpass', 1900, 1500, 0, 0, 2); hiss(0.05, 0.3, 'bandpass', 2600, 1800, 0, 0.24, 3); tone(0.09, 0.05, 'square', 1250, 1250, 0, 0.05); }, can: () => S.pickup(), pour: () => hiss(0.3, 0.2, 'bandpass', 500, 900), start: () => S.boom(0.3), shell: () => S.magIn(), headpop: (v, p) => S.splat(v, p), attack: (v, p, k) => S.growl(v, p, k), die: (v, p, k) => S.growl(v, p, k), stomp: (v, p) => S.boom(v * 0.3, p), thunder: () => {},
  click: () => tone(0.03, 0.16, 'square', 2200, 1300), step: v => hiss(0.07, 0.07 * v, 'lowpass', 900, 250), jump: () => hiss(0.12, 0.12, 'bandpass', 500, 1200), pickup: () => { tone(0.1, 0.2, 'triangle', 700, 900); tone(0.18, 0.2, 'triangle', 1050, 1400, 0, 0.08); },
  wave: () => { for (const [f, d] of [[110, 0], [130.8, 0.18], [164.8, 0.36], [220, 0.54]]) { tone(0.9, 0.2, 'sawtooth', f, f, 0, d); tone(0.9, 0.12, 'square', f * 2, f * 2, 0, d); } }, clear: () => [523, 659, 784, 1047].forEach((f, i) => tone(0.35, 0.18, 'triangle', f, f, 0, i * 0.1)), over: () => [220, 185, 147, 110].forEach((f, i) => tone(0.9, 0.25, 'sawtooth', f, f * 0.97, 0, i * 0.3))
};
