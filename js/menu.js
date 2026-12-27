// Every screen that is not the game itself: title, pause, end of run, upgrades, settings and controls.
import { SITES } from './maps.js';
import { store, LEVELS, daily, PERKS, perk, price, scrap, buy } from './meta.js';

const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
import { ACTIONS, keysOf, keyName, setBind, clearBind, resetBinds, changed, refuse, listen } from './binds.js';

export function makeMenu({ $, sfx, begin, quit, options, onScreen }) {
  const root = $('menu'), list = $('list'), panel = $('panel'), info = $('info'), title = $('title'), tag = $('tag');
  const M = { screen: 'home', base: 'home', gun: -1 }; let ready = false, run = null, sure = false, last = {};
  const tick = () => { if (ready) sfx('click', 1); };

  /* ---------- controls ---------- */
  function seg(label, choices, value, set) { // one row of choices; left and right change it
    const g = el('div', 'seg'); g.tabIndex = 0; g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', label); let v = value;
    const bits = choices.map(([k, text]) => { const b = el('span', '', text); b.setAttribute('role', 'radio'); b.onclick = () => pick(k); g.append(b); return b; });
    const paint = () => bits.forEach((b, i) => b.setAttribute('aria-checked', choices[i][0] === v));
    const pick = k => { if (k === v) return; v = k; paint(); set(k); tick(); }; g.nudge = d => { const i = choices.findIndex(c => c[0] === v) + d; if (choices[i]) pick(choices[i][0]); }; paint(); return g;
  }
  const row = (label, control) => { const r = el('div', 'row'); r.append(el('span', '', label), control); return r; };

  /* ---------- the big list ---------- */
  const modeBest = () => +store.get('best', 0) ? `Best score ${(+store.get('best', 0)).toLocaleString()}` : 'No score yet';
  const LISTS = {
    home: () => [
      { id: 'escape', text: 'Escape', does: () => start('escape'), about: 'Do three jobs for the pilot, call the helicopter, hold out until it lands.', level: true, map: true, foot: () => { const t = +store.get(SITES[store.get('map', 'station')].best, 0); return t ? `Fastest escape ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : 'Not escaped yet'; } },
      { id: 'endless', text: 'Endless', does: () => start('endless'), about: 'No rescue. Waves keep coming, with something huge in every fifth.', level: true, map: true, foot: modeBest },
      { id: 'daily', text: 'Daily challenge', does: () => start('daily'), about: () => { const s = daily().mods.map(m => m.text).join('; '); return `Today: ${s}.`; }, foot: () => { const d = daily().key, b = +store.get('day-' + d, 0); return `${store.get('dayWon', '') === String(d) ? 'Escaped today' : 'First escape pays 300 scrap'}${b ? `. Best today ${b.toLocaleString()}` : ''}`; } },
      { id: 'upgrades', text: 'Upgrades', side: () => `${scrap().toLocaleString()} scrap`, does: () => go('upgrades'), about: 'Spend scrap at the workbench. What you buy stays for every run.' },
      { id: 'settings', text: 'Settings', does: () => go('settings'), about: 'Look speed, crosshair, display, graphics and sound.' },
      { id: 'controls', text: 'Controls', does: () => go('controls'), about: 'See and change every key and button.' }],
    pause: () => [
      { id: 'resume', text: 'Resume', does: begin }, { id: 'settings', text: 'Settings', does: () => go('settings') }, { id: 'controls', text: 'Controls', does: () => go('controls') },
      { id: 'end', text: sure ? 'End run for good?' : 'End run', does: () => { if (!sure) { sure = true; draw('end'); } else { sure = false; quit(); } }, about: () => sure ? 'This run is over if you press it again. You keep the scrap.' : '' }],
    over: () => [
      { id: 'again', text: 'Play again', does: begin }, { id: 'upgrades', text: 'Upgrades', side: () => `${scrap().toLocaleString()} scrap`, does: () => go('upgrades') }, { id: 'menu', text: 'Main menu', does: quit }]
  };
  function start(mode) { store.set('mode', mode); begin(); }
  let items = [];
  function select(it) {
    for (const q of items) q.b.classList.toggle('on', q === it); last[M.screen] = it.id; info.replaceChildren(); if (sure && it.id !== 'end') { sure = false; const e = items.find(q => q.id === 'end'); if (e) e.b.firstChild.textContent = 'End run'; }
    const about = typeof it.about === 'function' ? it.about() : it.about; tag.textContent = about || run?.line || '';
    if (it.map) { const say = el('p', 'where', ''), tell = () => { say.textContent = SITES[store.get('map', 'station')].about; }; tell(); const s = seg('Place', Object.entries(SITES).map(([k, q]) => [k, q.name]), store.get('map', 'station'), v => { store.set('map', v); tell(); info.querySelector('.foot').textContent = it.foot(); M.onMap?.(v); }); info.append(row('Place', s), say); }
    if (it.level) info.append(row('Difficulty', levelSeg())); if (it.foot) info.append(el('p', 'foot', it.foot()));
  }
  function levelSeg() { const g = seg('Difficulty', Object.entries(LEVELS).map(([k, l]) => [k, l.name]), store.get('level', 'normal'), v => store.set('level', v)); g.id = 'level'; return g; }
  function drawList(focus) {
    items = LISTS[M.screen](); list.replaceChildren(...items.map((it, i) => {
      const b = it.b = el('button', 'item'); b.type = 'button'; if (!i) b.id = 'play'; b.append(el('span', '', it.text)); if (it.side) b.append(el('small', '', it.side())); b.disabled = !ready && i < 3 && M.screen === 'home';
      b.onclick = () => { if (ready) sfx('magIn'); it.does(); }; b.onfocus = () => { if (!b.classList.contains('on')) { select(it); tick(); } }; b.onpointermove = () => { if (document.activeElement !== b) b.focus({ preventScroll: true }); }; return b;
    }));
    const it = items.find(q => q.id === (focus || last[M.screen])) || items[0]; select(it); it.b.focus({ preventScroll: true });
  }

  /* ---------- panels ---------- */
  function range(label, id, min, max, stepBy, show) { const w = el('div', 'range'), r = el('input'), o = el('output'); Object.assign(r, { type: 'range', id, min, max, step: stepBy }); r.value = options[id].get(); r.setAttribute('aria-label', label); const paint = () => { r.style.setProperty('--k', (r.value - min) / (max - min)); o.textContent = show(+r.value); }; r.oninput = () => { options[id].set(+r.value); paint(); }; paint(); w.append(r, o); return row(label, w); }
  const PANELS = {
    settings() {
      const L = [range('Look speed', 'sens', 0.3, 2.5, 0.1, v => v.toFixed(1)), range('Aiming speed', 'aimSens', 0.3, 2, 0.1, v => v.toFixed(1)), range('Field of view', 'fov', 60, 90, 1, v => v + '°'), row('Crosshair', seg('Crosshair', [['white', 'White'], ['green', 'Green'], ['cyan', 'Cyan'], ['pink', 'Pink']], options.dot.get(), options.dot.set)), row('Display size', seg('Display size', [['0.85', 'Small'], ['1', 'Normal'], ['1.2', 'Large']], options.hud.get(), options.hud.set)), row('Motion', seg('Motion', [['auto', matchMedia('(prefers-reduced-motion: reduce)').matches ? 'Match system (less)' : 'Match system'], ['full', 'Full'], ['less', 'Less']], options.motion.get(), options.motion.set)), row('Graphics', seg('Graphics', [['auto', 'Auto'], ['0', 'Low'], ['1', 'Medium'], ['2', 'High']], options.qual.get(), options.qual.set)), range('Volume', 'vol', 0, 1, 0.05, v => Math.round(v * 100) + '%'), row('Sound', seg('Sound', [['', 'On'], ['1', 'Muted']], options.mute.get(), options.mute.set))];
      if (M.base !== 'pause') L.push(row('Time of day', seg('Time of day', [['night', 'Night'], ['day', 'Day']], options.time.get(), options.time.set))); tag.textContent = ''; return L;
    },
    controls() {
      const w = el('div', 'binds'), idle = 'Pick a slot, then press the key, mouse button or wheel direction you want.'; tag.textContent = idle; let busy = false; const cells = [];
      const paint = () => { for (const c of cells) { const [k, l] = keysOf(c.a.id), code = [k, l][c.i]; c.b.textContent = c.b.classList.contains('wait') ? 'Press a key' : keyName(code) || (c.i || l ? '' : 'Not set'); c.b.classList.toggle('gone', !c.i && !k && !l); c.b.setAttribute('aria-label', `${c.a.name}, ${c.i ? 'second' : 'first'} key: ${keyName(code) || 'not set'}`); } reset.disabled = !changed(); };
      const reset = el('button', '', 'Reset all controls'); reset.id = 'reset'; reset.type = 'button'; reset.onclick = () => { resetBinds(); options.aimHold.set('1'); options.runHold.set('1'); options.flip.set(''); sfx('magIn'); draw(); tag.textContent = 'All controls are back to how they came.'; };
      const ask = (c, note) => { busy = true; c.b.classList.add('wait'); paint(); tag.textContent = note || `Press a key, mouse button or wheel direction for ${c.a.name.toLowerCase()}. Esc cancels.`; listen(code => {
        const no = code && refuse(code, c.a); if (no) { setTimeout(() => ask(c, no), 320); return; } busy = false; c.b.classList.remove('wait'); if (code) { const from = setBind(c.a.id, c.i, code), lost = from && !keysOf(from.id).some(Boolean); sfx('magIn'); tag.textContent = from ? `${keyName(code)} was ${from.name.toLowerCase()} before. ${lost ? `${from.name} has no key now.` : `${from.name} still has ${keyName(keysOf(from.id).find(Boolean))}.`}` : `${c.a.name} is now ${keyName(code)}.`; } else tag.textContent = idle; paint(); c.b.focus({ preventScroll: true }); }); };
      for (const group of ['move', 'fight']) {
        const g = el('div'); for (const a of ACTIONS.filter(q => q.group === group)) { g.append(el('span', '', a.name)); for (const i of [0, 1]) { const b = el('button', i ? 'bind two' : 'bind'); b.type = 'button'; const c = { a, i, b }; b.onclick = () => { if (!busy) ask(c); }; b.onkeydown = e => { if (busy || !['Delete', 'Backspace'].includes(e.code)) return; clearBind(a.id, i); sfx('empty'); tag.textContent = `Slot cleared.${keysOf(a.id).some(Boolean) ? '' : ` ${a.name} has no key now.`}`; paint(); }; cells.push(c); g.append(b); } }
        if (group === 'move') for (const [n, k, o] of [['When you sprint', 'runHold', [['1', 'Hold'], ['', 'Toggle']]], ['When you aim', 'aimHold', [['1', 'Hold'], ['', 'Toggle']]], ['Look up and down', 'flip', [['', 'Normal'], ['1', 'Inverted']]]]) g.append(el('span', '', n), seg(n, o, options[k].get(), v => options[k].set(v)));
        w.append(g);
      }
      paint(); return [w, reset];
    },
    upgrades() {
      const ul = el('ul', 'perks'); let cur = null;
      const about = p => { cur = p; ul.querySelectorAll('.perk').forEach((q, i) => q.classList.toggle('on', PERKS[i] === p)); const n = perk(p.id), full = n >= p.max; tag.textContent = `${p.text}${p.max > 1 ? ' per level' : ''}. ${full ? 'Nothing more to buy here.' : scrap() < price(p) ? `You need ${(price(p) - scrap()).toLocaleString()} more scrap.` : 'Press to buy.'}`; M.gun = /^g\d$/.test(p.id) ? +p.id[1] : { smg: 3, sniper: 4 }[p.id] ?? -1; };
      for (const p of PERKS) {
        const li = el('li'), b = el('button', 'perk'); b.type = 'button'; const pips = el('i'), cost = el('b');
        const paint = () => { const n = perk(p.id), full = n >= p.max; pips.replaceChildren(...Array.from({ length: p.max }, (_, i) => el('u', i < n ? 'got' : ''))); cost.textContent = full ? (p.max > 1 ? 'Max' : 'Owned') : price(p).toLocaleString(); b.classList.toggle('full', full); b.classList.toggle('poor', !full && scrap() < price(p)); b.setAttribute('aria-label', `${p.name}, level ${n} of ${p.max}, ${full ? 'complete' : price(p) + ' scrap'}`); };
        b.paint = paint; b.append(el('span', '', p.name), pips, cost); b.onfocus = () => { if (cur !== p) { about(p); tick(); } }; b.onpointermove = () => { if (document.activeElement !== b) b.focus({ preventScroll: true }); };
        b.onclick = () => { if (buy(p)) { sfx('pickup'); ul.querySelectorAll('.perk').forEach(q => q.paint()); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); purse(); } else sfx('empty'); about(p); }; paint(); li.append(b); ul.append(li);
      }
      about(PERKS[0]);
      return [ul];
    }
  };
  const purse = () => { $('purse').textContent = `${scrap().toLocaleString()} scrap`; };
  const NAMES = { settings: 'Settings', controls: 'Controls', upgrades: 'Workbench' };

  /* ---------- drawing and moving about ---------- */
  function draw(focus) {
    const s = M.screen, isPanel = !!PANELS[s]; root.dataset.screen = s; root.dataset.base = M.base; M.gun = -1; tag.textContent = ''; info.replaceChildren(); panel.replaceChildren(); list.replaceChildren(); $('back').hidden = !isPanel; purse(); $('purse').hidden = s !== 'upgrades';
    if (isPanel) title.textContent = NAMES[s]; else if (s === 'home') { title.replaceChildren('Last St', el('i', '', 'o'), 'p'); } else title.textContent = run.title;
    $('stats').replaceChildren(...(!isPanel && s !== 'home' ? run.rows.map(([k, v]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); return d; }) : []));
    if (isPanel) { panel.append(...PANELS[s]()); (stops()[0])?.focus({ preventScroll: true }); } else drawList(focus); onScreen(s);
  }
  function go(s) { M.screen = s; draw(); }
  function back() { if (PANELS[M.screen]) { sfx('click'); go(M.base); } }
  $('back').onclick = back;
  const stops = () => [...root.querySelectorAll('.item:not(:disabled), .perk, .seg, input, .bind, #reset:not(:disabled)')].filter(e => e.offsetParent);
  document.addEventListener('keydown', e => {
    if (!document.body.classList.contains('menu')) return; if (e.code === 'Escape') { back(); return; } const a = document.activeElement, d = { ArrowDown: 1, KeyS: 1, ArrowUp: -1, KeyW: -1 }[e.code], h = { ArrowRight: 1, KeyD: 1, ArrowLeft: -1, KeyA: -1 }[e.code];
    if (M.screen === 'controls' && a?.matches('.bind, .seg, #reset') && (d || h && !a.nudge)) { // move to the nearest slot that way
      const r = a.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; let best = null, bd = 1e9; for (const s of stops()) { if (s === a) continue; const q = s.getBoundingClientRect(), dx = q.x + q.width / 2 - x, dy = q.y + q.height / 2 - y, on = d ? dy * d : dx * h, off = Math.abs(d ? dx : dy); if (on < 6) continue; const k = on + off * (d ? 2.5 : 6); if (k < bd) { bd = k; best = s; } }
      best?.focus(); best?.scrollIntoView({ block: 'nearest' }); if (best) tick(); e.preventDefault();
    } else if (d) { const L = stops(), i = L.indexOf(a), n = L[i < 0 ? 0 : (i + d + L.length) % L.length]; n?.focus(); n?.scrollIntoView({ block: 'nearest' }); e.preventDefault(); }
    else if (h && a?.type !== 'range') { const g = a?.nudge ? a : a?.classList.contains('item') ? $('level') : null; if (g) { g.nudge(h); e.preventDefault(); } }
  });
  M.show = (base, r = null) => { M.base = M.screen = base; run = r; sure = false; last[base] = base === 'home' ? store.get('mode', 'escape') : ''; document.body.className = 'menu'; draw(); };
  M.ready = () => { ready = true; draw(); };
  M.say = t => { tag.textContent = t; };
  return M;
}
