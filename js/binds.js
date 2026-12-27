// Which key, mouse button or wheel direction does what. Every action has two slots the player can change.
import { store } from './meta.js';

// id, name, defaults, held down (rather than tapped), and the code the rest of the game listens for
const A = (id, name, keys, hold = '', group = 'fight') => ({ id, name, keys, hold, group });
export const ACTIONS = [
  A('fwd', 'Forward', ['KeyW', 'ArrowUp'], 'KeyW', 'move'), A('back', 'Back', ['KeyS', 'ArrowDown'], 'KeyS', 'move'), A('left', 'Left', ['KeyA', 'ArrowLeft'], 'KeyA', 'move'), A('right', 'Right', ['KeyD', 'ArrowRight'], 'KeyD', 'move'),
  A('sprint', 'Sprint', ['ShiftLeft', 'ShiftRight'], 'ShiftLeft', 'move'), A('jump', 'Jump', ['Space', ''], 'Space', 'move'), A('use', 'Use and search', ['KeyE', ''], 'KeyE', 'move'), A('light', 'Flashlight', ['KeyF', ''], '', 'move'), A('pause', 'Pause', ['KeyP', ''], '', 'move'),
  A('shoot', 'Shoot', ['Mouse0', ''], 'shoot'), A('aim', 'Aim', ['Mouse2', ''], 'aim'), A('reload', 'Reload', ['KeyR', '']), A('melee', 'Axe', ['KeyV', '']), A('nade', 'Grenade', ['KeyG', '']), A('turret', 'Place turret', ['KeyT', '']),
  A('next', 'Next gun', ['WheelDown', '']), A('prev', 'Previous gun', ['WheelUp', '']), A('last', 'Last used gun', ['KeyQ', '']),
  ...['Rifle', 'Shotgun', 'Pistol', 'SMG', 'Sniper'].map((n, i) => A('g' + i, n, ['Digit' + (i + 1), '']))];
export const byId = Object.fromEntries(ACTIONS.map(a => [a.id, a]));

const defaults = () => Object.fromEntries(ACTIONS.map(a => [a.id, [...a.keys]]));
let map = defaults(); try { const s = JSON.parse(store.get('binds', '{}')); for (const id in map) if (Array.isArray(s[id])) map[id] = [0, 1].map(i => typeof s[id][i] === 'string' ? s[id][i] : ''); for (const id in map) if (!s[id]) map[id] = map[id].map(k => ACTIONS.some(a => a.id !== id && s[a.id]?.includes(k)) ? '' : k); } catch { map = defaults(); }
const heard = new Set(), save = () => { store.set('binds', JSON.stringify(map)); heard.forEach(f => f()); };
export const onBinds = f => heard.add(f);
export const keysOf = id => map[id];
export const actionsFor = code => ACTIONS.filter(a => map[a.id].includes(code));
export const changed = () => JSON.stringify(map) !== JSON.stringify(defaults());
export const resetBinds = () => { map = defaults(); save(); };
export const clearBind = (id, slot) => { map[id][slot] = ''; save(); };
export function setBind(id, slot, code) { // a key does one thing: taking it leaves its old action without it. Returns that action.
  let from = null; for (const a of ACTIONS) for (const i of [0, 1]) if (map[a.id][i] === code && !(a.id === id && i === slot)) { map[a.id][i] = ''; if (a.id !== id) from = a; }
  map[id][slot] = code; save(); return from;
}
// Why a key cannot be used, or nothing if it can
export function refuse(code, action) {
  if (!code || code === 'Unidentified') return 'The browser does not say which key that is. Try another.';
  if (/^Control/.test(code)) return 'Ctrl with W closes the browser tab, so it is not safe to play with. Try another key.';
  if (/^(Meta|Alt|ContextMenu)/.test(code)) return 'Your computer uses that key itself. Try another.';
  if (/^F\d+$/.test(code)) return 'The browser uses the F keys. Try another.';
  if (/^Wheel/.test(code) && action.hold) return `The wheel cannot be held down, and ${action.name.toLowerCase()} needs that. Try another.`;
  return '';
}

let layout = null; navigator.keyboard?.getLayoutMap?.().then(m => { layout = m; heard.forEach(f => f()); }).catch(() => {}); // letters as printed on this keyboard
const NAMES = { Mouse0: 'Left click', Mouse1: 'Wheel click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', CapsLock: 'Caps', Backquote: '`' };
export function keyName(code) { if (!code) return ''; if (NAMES[code]) return NAMES[code]; const l = layout?.get(code); if (l && l.trim()) return l.length === 1 ? l.toUpperCase() : l; return code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/([a-z])([A-Z])/g, '$1 $2'); }
export const label = id => keyName(map[id][0] || map[id][1]) || 'no key';

/* ---------- play: turn what is pressed into actions ---------- */
export function makeInput({ playing, start, stop, tap }) {
  const held = new Set();
  const down = code => { if (!playing() || held.has(code)) return; held.add(code); for (const a of actionsFor(code)) a.hold ? start(a) : tap(a.id); };
  const up = code => { if (!held.delete(code)) return; for (const a of actionsFor(code)) if (a.hold && !map[a.id].some(k => held.has(k))) stop(a); };
  document.addEventListener('keydown', e => { if (!playing()) return; if (e.code === 'Escape') { tap('pause'); return; } if (e.ctrlKey || e.code === 'Tab' || actionsFor(e.code).length) e.preventDefault(); if (!e.repeat) down(e.code); });
  document.addEventListener('keyup', e => up(e.code));
  document.addEventListener('mousedown', e => { if (!playing() || e.target.closest?.('article')) return; if (e.button) e.preventDefault(); down('Mouse' + e.button); });
  document.addEventListener('mouseup', e => { if (e.button > 2) e.preventDefault(); up('Mouse' + e.button); });
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('wheel', e => { if (!playing() || !e.deltaY) return; const c = e.deltaY > 0 ? 'WheelDown' : 'WheelUp'; down(c); held.delete(c); }, { passive: true });
  return { clear: () => held.clear() };
}
// Settings: wait for the next key, button or wheel turn, and keep it from doing anything else
export function listen(done) {
  let over = false, ends = '', end = null; const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); if (over && e.type === ends) end(); }, types = ['keydown', 'mousedown', 'wheel'], eat = ['click', 'auxclick', 'contextmenu', 'keyup', 'mouseup'];
  const got = e => { if (over) { stop(e); return; } stop(e); if (e.repeat || e.type === 'wheel' && !e.deltaY) return; finish(e.type === 'keydown' ? e.code : e.type === 'wheel' ? (e.deltaY > 0 ? 'WheelDown' : 'WheelUp') : 'Mouse' + e.button); };
  const off = () => { types.forEach(t => removeEventListener(t, got, true)); eat.forEach(t => removeEventListener(t, stop, true)); };
  const finish = code => { over = true; ends = code.startsWith('Mouse') ? 'mouseup' : code.startsWith('Wheel') ? '' : 'keyup'; let gone = false; end = () => { if (gone) return; gone = true; setTimeout(off, ends === 'keyup' ? 0 : 60); }; setTimeout(end, ends ? 1500 : 250); done(code === 'Escape' ? null : code); };
  types.forEach(t => addEventListener(t, got, { capture: true, passive: false })); eat.forEach(t => addEventListener(t, stop, true)); addEventListener('blur', () => { if (!over) { over = true; off(); done(null); } }, { once: true });
}
