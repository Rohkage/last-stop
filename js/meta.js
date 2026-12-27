// What carries over between runs: scrap, permanent upgrades, difficulty and the daily challenge.
const mem = {}; // used when the browser will not store anything
export const store = { get(k, d) { try { return localStorage.getItem('laststop-' + k) ?? mem[k] ?? d; } catch (e) { return mem[k] ?? d; } }, set(k, v) { mem[k] = v; try { localStorage.setItem('laststop-' + k, v); } catch (e) { /* private mode */ } } };

// hp, dmg, speed: of the zombies. cap: how many at once. scrap: how much a run pays
export const LEVELS = {
  easy: { name: 'Easy', hp: 0.75, dmg: 0.5, speed: 0.92, cap: 0.75, scrap: 0.7 },
  normal: { name: 'Normal', hp: 0.9, dmg: 0.78, speed: 1, cap: 0.9, scrap: 1 },
  hard: { name: 'Hard', hp: 1.1, dmg: 1.1, speed: 1.06, cap: 1.1, scrap: 1.6 }
};

export const MODS = [
  { id: 'head', name: 'Headhunter', text: 'headshots hit 50% harder, everything else half as hard' },
  { id: 'fast', name: 'In a hurry', text: 'zombies move 18% faster' },
  { id: 'axe', name: 'Lumberjack', text: 'the axe hits three times as hard, guns 20% softer' },
  { id: 'big', name: 'Big boned', text: 'two extra brutes every wave' },
  { id: 'glass', name: 'Glass cannon', text: 'you hit 60% harder but have 60 health' },
  { id: 'nade', name: 'Boom town', text: 'start with 8 grenades and get 3 more each wave' },
  { id: 'fog', name: 'Pea soup', text: 'the fog is much thicker' },
  { id: 'pop', name: 'Popcorn', text: 'headshot kills explode from the start' }
];
const mulberry = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const shuffle = (a, r = Math.random) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
// Everyone who plays on the same date gets the same twists and the same jobs
export function daily(now = new Date()) { const key = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate(), rand = mulberry(key); for (let i = 0; i < 5; i++) rand(); const [a, b] = shuffle(MODS, rand), clash = a.id === 'head' && b.id === 'axe' || a.id === 'axe' && b.id === 'head'; return { key, mods: clash ? [a, MODS[1]] : [a, b], rand }; }

export const PERKS = [
  { id: 'g0', name: 'Rifle barrel', text: '+6% rifle damage', max: 5, cost: 60 }, { id: 'g1', name: 'Shotgun barrel', text: '+6% shotgun damage', max: 5, cost: 60 }, { id: 'g2', name: 'Pistol barrel', text: '+6% pistol damage', max: 5, cost: 45 },
  { id: 'g3', name: 'SMG barrel', text: '+6% SMG damage', max: 5, cost: 60 }, { id: 'g4', name: 'Sniper barrel', text: '+6% sniper damage', max: 5, cost: 60 }, { id: 'mag', name: 'Longer mags', text: '+8% rounds in every mag', max: 4, cost: 80 },
  { id: 'vest', name: 'Better vest', text: '+15 starting shield', max: 3, cost: 70 }, { id: 'body', name: 'Conditioning', text: '+8 max health', max: 4, cost: 90 }, { id: 'nade', name: 'Grenade pouch', text: '+1 starting grenade', max: 3, cost: 60 },
  { id: 'axe', name: 'Whetstone', text: '+20% axe damage', max: 3, cost: 60 }, { id: 'smg', name: 'SMG in the bag', text: 'Start every run with the SMG', max: 1, cost: 400 }, { id: 'sniper', name: 'Sniper in the bag', text: 'Start every run with the sniper rifle', max: 1, cost: 650 }
];
export const perk = id => Math.min(PERKS.find(p => p.id === id).max, Math.max(0, +store.get('perk-' + id, 0) || 0));
export const scrap = () => Math.max(0, Math.floor(+store.get('scrap', 0) || 0));
export const earn = n => store.set('scrap', scrap() + n);
export const price = p => p.cost * (perk(p.id) + 1);
export function buy(p) { const c = price(p); if (perk(p.id) >= p.max || scrap() < c) return false; earn(-c); store.set('perk-' + p.id, perk(p.id) + 1); return true; }
