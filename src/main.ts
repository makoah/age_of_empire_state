import '@fontsource/grenze-gotisch/latin-600.css'; import '@fontsource/grenze-gotisch/latin-700.css'; import '@fontsource/alegreya-sans/latin-500.css'; import '@fontsource/alegreya-sans/latin-700.css'; import '@fontsource/alegreya-sans/latin-800.css'; import './ui/style.css';
import { BUILDS, KLEUREN, KLEURNAAM, NIVEAU, RES, RES_NAAM, TECHS, VOLKEN, hex } from './sim/defs';
import { Cmd, Ent, Ev, PCmd, Settings, Sim, canPay, costOf, isBuild, isUnit, sizeOf } from './sim/sim';
import { Beat, Client, Host, Lobby, MAX, Msg, Slot, Turn, newCode } from './net/net';
import { Renderer } from './render/scene'; import { Hud, HudHost, TOETS } from './ui/hud'; import { h } from './ui/dom'; import { setVol, sfx, unlock, vol } from './audio';

const $ = (i: string) => document.getElementById(i)!; const ui = $('ui'); const R = new Renderer($('gl') as HTMLCanvasElement, $('ov') as HTMLCanvasElement); const icons = R.icons();
const get = (k: string, d = '') => { try { return localStorage.getItem('dv-' + k) ?? d; } catch { return d; } }, put = (k: string, v: string) => { try { localStorage.setItem('dv-' + k, v); } catch { /* geen opslag */ } };
const NAMEN = ['Gerolf', 'Aleida', 'Wichman', 'Ermgard', 'Radbout', 'Heilwig', 'Diederik', 'Machteld'];
// Genummerde kreten: typ alleen het cijfer in de chat.
const KRETEN = ['Ja!', 'Nee!', 'Wie heeft mijn hout gepikt?', 'Ik heb zout nodig, en snel!', 'Help! Ze staan op mijn terp!', 'Aanvallen bij eb!', 'Nog vijf minuten, dan ga ik echt weer werken.', 'De baas komt eraan, alt-tab!', 'Dat was geen lag, dat was tactiek.', 'Goed gespeeld. Koffie?', 'Mijn dorpelingen hebben pauze.', 'Wie durft die fuik van mij te slopen?'];

// ---------------------------------------------------------------- spelsessie
let sim: Sim | null = null, hud: Hud | null = null, me = -1, sel = new Set<number>(), mode: 'demo' | 'spel' = 'demo', role: 'solo' | 'host' | 'gast' = 'solo';
let queue: Turn[] = [], pending: PCmd[] = [], turnN = 0, tickMs = 100, acc = 0, beat: Beat | null = null, paused = false, ended = false, settings: Settings | null = null, lobby: Lobby | null = null, mySlot = 0, host: Host | null = null, client: Client | null = null;
let hist: Turn[] = []; const goneT = new Map<number, number>();
let hashOut: { h: number; hn: number } | null = null; const mine = new Map<number, number>(), theirs = new Map<number, number>(); let resyncAt = 0;
const groups = new Map<number, number[]>(); let alertAt: [number, number] | null = null;
const cmd = (c: Cmd) => { if (role === 'gast') client?.send({ t: 'cmd', c }); else pending.push({ p: me, c }); };

function begin(s: Settings, you: number, snap?: string, q: Turn[] = []) {
  settings = s; me = you; mode = 'spel'; sim = snap ? new Sim(null, JSON.parse(snap)) : new Sim(s); queue = q; pending = []; hist = []; goneT.forEach(clearTimeout); goneT.clear(); turnN = sim.s.tick; acc = 0; paused = ended = false; hashOut = null; mine.clear(); theirs.clear(); sel = new Set(); hudHost.sel = sel; groups.clear(); alertAt = null; hudHost.placing = null; hudHost.amove = false; tickMs = 100 / s.speed;
  R.zoom = innerWidth < 720 ? 7 : 9; R.setGame(sim, me); hudHost.sim = sim; hudHost.me = me; hudHost.paused = false; hud = new Hud(hudHost); ui.replaceChildren(hud.root);
  beat?.stop(); beat = null; if (role !== 'gast') { beat = new Beat(emit); beat.set(tickMs); }
  if (!snap) { hud.feed('Stuur je dorpelingen aan het werk en leid er meer op in de terp.', 'geel', 12000); hud.feed('F1 toont de bediening. Enter opent de chat.', 'geel', 12000); sfx('tijdperk'); }
}
function emit() { // gastheer: maak de volgende beurt
  if (paused || !sim || turnN - sim.s.tick > 60) return; const t: Turn = { n: ++turnN, c: pending }; pending = []; if (hashOut) { t.h = hashOut.h; t.hn = hashOut.hn; hashOut = null; } queue.push(t); if (host) { hist.push(t); if (hist.length > 900) hist.splice(0, 300); } host?.all({ t: 'beurt', b: t }); if (document.hidden) drain(99);
}
function stepOne() {
  const t = queue.shift()!; if (t.n !== sim!.s.tick + 1) { if (role === 'gast' && t.n > sim!.s.tick + 1) resync(); return; } sim!.step(t.c); const T = sim!.s.tick; R.onTick(); events(sim!.ev);
  if (role !== 'solo' && T % 50 === 0) { const x = sim!.hash(); if (role === 'host') hashOut = { h: x, hn: T }; else { mine.set(T, x); check(T); } } if (t.h !== undefined && role === 'gast') { theirs.set(t.hn!, t.h); check(t.hn!); }
}
function check(T: number) { const a = mine.get(T), b = theirs.get(T); if (a === undefined || b === undefined) return; mine.delete(T); theirs.delete(T); if (a !== b) resync(); }
function resync() { if (Date.now() - resyncAt < 4000) return; resyncAt = Date.now(); console.warn('uit de pas, stand opgevraagd'); client?.send({ t: 'resync' }); }
function drain(max: number) { let n = 0; while (queue.length && n++ < max) stepOne(); }
const naam = (p: number) => sim!.s.players[p]?.naam ?? '?';
function events(ev: Ev[]) {
  if (mode !== 'spel') return; const [cx, cy] = [R.tx, R.ty];
  for (const e of ev) {
    const near = e.x === undefined ? 1 : Math.max(0, 1 - Math.hypot(e.x - cx, e.y! - cy) / (R.zoom * 2.2)), see = e.x === undefined || R.tileVis(e.x, e.y!) === 2, my = e.o === me;
    switch (e.t) {
      case 'hak': case 'graaf': case 'pluk': case 'klop': case 'slag': case 'schot': if (see && near > 0.1) sfx(e.t); break;
      case 'dood': if (see && near > 0.1) sfx(isBuild(e.i!) ? 'instort' : 'dood'); if (my && isBuild(e.i!) && sim!.s.players[me].dead === false && e.i !== 'palissade') hud!.feed(BUILDS[e.i!].naam + ' verloren', 'rood'); break;
      case 'klaar': if (my) { sfx('klaar'); if (e.i === 'baken') hud!.feed('Je Zeebaken staat. Houd het vijf minuten in stand!', 'geel'); } break;
      case 'eenheid': if (my) sfx('eenheid'); break;
      case 'onderzoek': if (my) { sfx('onderzoek'); hud!.feed(TECHS[e.i!].naam + ' is klaar', 'geel'); } break;
      case 'tijdperk': sfx('tijdperk'); hud!.feed(`${my ? 'Je bereikt' : naam(e.o!) + ' bereikt'} de ${e.i === 'tijd2' ? 'Kleitijd' : 'Zouttijd'}`, 'geel', 10000); break;
      case 'tij': sfx('tij'); hud!.feed(e.i === 'vloed' ? 'Het water komt op. Oversteken gaat straks veel langzamer.' : 'Het wordt eb. De zandplaten vallen droog.', '', 6000); break;
      case 'alarm': if (my && !sim!.s.players[me].dead) { if (Math.hypot(e.x! - cx, e.y! - cy) > R.zoom) { if (!alertAt || performance.now() - alarmT > 12000) { sfx('alarm'); hud!.feed('Je wordt aangevallen! Spatiebalk brengt je erheen.', 'rood'); alarmT = performance.now(); } } alertAt = [e.x!, e.y!]; } break;
      case 'baken': hud!.feed(`${naam(e.o!)} heeft een Zeebaken ontstoken!`, 'rood', 12000); sfx('tijdperk'); break;
      case 'gift': if (my) { sfx('klaar'); hud!.feed(`${naam(e.a!)} stuurt je ${e.x} ${RES_NAAM[e.i as 'f'].toLowerCase()}`, 'geel'); } break;
      case 'verslagen': hud!.feed(my ? 'Je bent verslagen. Je kunt blijven kijken.' : `${naam(e.o!)} is verslagen`, 'rood', 12000); if (my) sfx('verlies'); break;
      case 'einde': finish(); break;
    }
  }
}
let alarmT = 0;
function finish() {
  if (ended) return; ended = true; const S = sim!, w = S.s.winner, won = S.s.players[me]?.team === w; sfx(won ? 'win' : 'verlies');
  setTimeout(() => { if (sim !== S) return; const d = overlay('smal', h('h2', {}, won ? 'Gewonnen!' : 'Verloren'), h('p', {}, S.s.players.filter(p => p.team === w).map(p => p.naam).join(' en ') + (S.s.players.filter(p => p.team === w).length > 1 ? ' heersen' : ' heerst') + ' over de delta.'),
    h('table', {}, h('tr', {}, ['Speler', 'Verzameld', 'Verslagen', 'Verloren', 'Top'].map(x => h('th', {}, x))), S.s.players.map(p => h('tr', {}, h('td', {}, p.naam), [p.stat.col, p.stat.kill, p.stat.lost, p.stat.peak].map(x => h('td', {}, Math.round(x)))))),
    h('div', { class: 'stapel' }, role === 'host' ? h('button', { class: 'knop hoofd', onclick: () => { host!.all({ t: 'terug' }); toLobby(); } }, 'Nog een potje') : role === 'gast' ? h('p', { class: 'wacht' }, 'De gastheer kan een nieuw potje starten.') : h('button', { class: 'knop hoofd', onclick: () => solo() }, 'Nog een potje'), h('button', { class: 'knop', onclick: () => d.remove() }, 'Slagveld bekijken'), h('button', { class: 'knop', onclick: leave }, 'Naar het beginscherm'))); }, 1800);
}
const overlay = (cls: string, ...k: Parameters<typeof h>[2][]) => { const d = h('div', { class: 'midden' }, h('div', { class: 'vlak ' + cls, role: 'dialog' }, ...k)); ui.append(d); return d; };

// ---------------------------------------------------------------- bediening
const hudHost: HudHost = {
  sim: null as unknown as Sim, me: 0, sel, placing: null, amove: false, r: R, icons, cmd, paused: false,
  setPlace(k) { this.placing = this.placing === k ? null : k; this.amove = false; sfx('klik'); }, setAmove() { this.amove = !this.amove; this.placing = null; sfx('klik'); }, select(ids) { select(ids); },
  idle(mil) { const l = sim!.units.filter(u => u.o === me && !u.ord && (u.k === 'dorpeling') !== mil); if (!l.length) return; idleI = (idleI + 1) % l.length; const u = l[idleI]; select([u.id]); R.tx = u.x; R.ty = u.y; },
  openMenu: () => menu(), openChat: () => chat(), openHelp: () => help(), toggleSound() { const on = !(vol.fx > 0); setVol('fx', on ? 0.7 : 0); setVol('mus', on ? 0.35 : 0); return on; },
  minimap(x, y, right) { if (right) order(x, y, null, false); else { R.tx = x; R.ty = y; } },
};
let idleI = 0, mx = innerWidth / 2, my = innerHeight / 2, box: { x: number; y: number; el: HTMLElement | null } | null = null, drag: { x: number; y: number } | null = null, wall: [number, number] | null = null, lastClick = { t: 0, k: '', id: 0 }, inside = false; const keys = new Set<string>();
function select(ids: number[]) { sel.clear(); ids.forEach(i => sel.add(i)); }
const selUnits = () => [...sel].map(i => sim!.byId.get(i)).filter((e): e is Ent => !!e && e.o === me && isUnit(e.k));
const alive = () => mode === 'spel' && sim && !sim.s.players[me]?.dead && sim.s.winner < 0;
function order(x: number, y: number, t: Ent | null, q: boolean) {
  if (!alive()) return; const u = selUnits();
  if (u.length) { const ids = u.map(e => e.id); if (t && !sel.has(t.id)) { cmd({ c: 'act', u: ids, id: t.id, q: q ? 1 : 0 }); R.ping(x, y, t.o >= 0 && sim!.enemy(me, t.o) ? '#ff6a4d' : '#ffe08a'); } else { cmd({ c: 'move', u: ids, x, y, q: q ? 1 : 0 }); R.ping(x, y, '#b9f08a'); } sfx('ja'); return; }
  for (const i of sel) { const b = sim!.byId.get(i); if (b && b.o === me && isBuild(b.k)) { cmd({ c: 'rally', e: b.id, x, y, id: t?.id ?? 0 }); R.ping(x, y, '#ffe08a'); } }
}
function placeTiles(k: string): [number, number, boolean][] {
  const s = sizeOf(k), [gx, gy] = R.ground(mx, my), x = Math.round(gx - s / 2), y = Math.round(gy - s / 2); const ok = (a: number, b: number) => sim!.canPlace(me, k, a, b) && R.tileVis(a, b, s) > 0;
  if ((k === 'palissade') && wall) { const [a, b] = wall, dx = x - a, dy = y - b, n = Math.min(40, Math.max(Math.abs(dx), Math.abs(dy))), o: [number, number, boolean][] = []; let px = a, py = b; o.push([a, b, ok(a, b)]); for (let i = 1; i <= n; i++) { const X = a + Math.round((dx * i) / n), Y = b + Math.round((dy * i) / n); if (X !== px && Y !== py) o.push([X, py, ok(X, py)]); o.push([X, Y, ok(X, Y)]); px = X; py = Y; } return o; }
  return [[x, y, ok(x, y)]];
}
function doPlace(shift: boolean) {
  const k = hudHost.placing!, u = selUnits().filter(e => e.k === 'dorpeling').map(e => e.id), t = placeTiles(k).filter(a => a[2]); if (!t.length || !u.length) { sfx('fout'); return; } if (!canPay(sim!.s.players[me], costOf(sim!.s.players[me], k))) { sfx('fout'); hud!.feed('Niet genoeg grondstoffen', 'rood', 2500); return; }
  t.forEach(([x, y], i) => cmd({ c: 'build', u, b: k, x, y, q: shift || i ? 1 : 0 })); sfx('klop'); if (!shift) hudHost.placing = null;
}
const cv = R.canvas; const touches = new Map<number, { x: number; y: number }>(); let tap: { x: number; y: number; t: number; moved: boolean } | null = null, pinch = 0;
addEventListener('contextmenu', e => { if (mode === 'spel' && !(e.target as HTMLElement).closest('input')) e.preventDefault(); }); addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
document.addEventListener('mouseleave', () => { inside = false; }); document.addEventListener('mousemove', () => { inside = true; }); addEventListener('blur', () => { keys.clear(); inside = false; });
cv.addEventListener('pointerdown', e => {
  if (mode !== 'spel') return; mx = e.clientX; my = e.clientY; (document.activeElement as HTMLElement)?.blur?.(); cv.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') { touches.set(e.pointerId, { x: mx, y: my }); if (touches.size === 1) { tap = { x: mx, y: my, t: performance.now(), moved: false }; if (hudHost.placing === 'palissade') { const s = placeTiles('palissade')[0]; wall = [s[0], s[1]]; } } else { tap = null; wall = null; const [a, b] = [...touches.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } return; }
  if (e.button === 1) { drag = { x: mx, y: my }; e.preventDefault(); return; }
  if (e.button === 2 || (e.button === 0 && e.ctrlKey)) { if (hudHost.placing || hudHost.amove) { hudHost.placing = null; hudHost.amove = false; wall = null; return; } const [x, y] = R.ground(mx, my); order(x, y, R.pick(mx, my), e.shiftKey); return; }
  if (e.button !== 0) return; if (hudHost.placing) { if (hudHost.placing === 'palissade') { const s = placeTiles('palissade')[0]; wall = [s[0], s[1]]; } else doPlace(e.shiftKey); return; }
  if (hudHost.amove) { attackMove(e.shiftKey); return; } box = { x: mx, y: my, el: null };
});
function attackMove(q: boolean) { const [x, y] = R.ground(mx, my), t = R.pick(mx, my), ids = selUnits().map(u => u.id); if (t && t.o >= 0 && sim!.enemy(me, t.o)) cmd({ c: 'act', u: ids, id: t.id, q: q ? 1 : 0 }); else cmd({ c: 'amove', u: ids, x, y, q: q ? 1 : 0 }); R.ping(x, y, '#ff6a4d'); sfx('ja'); if (!q) hudHost.amove = false; }
addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') {
    const p = touches.get(e.pointerId); if (!p || mode !== 'spel') return; const dx = e.clientX - p.x, dy = e.clientY - p.y; mx = e.clientX; my = e.clientY; p.x = mx; p.y = my; if (tap && Math.hypot(mx - tap.x, my - tap.y) > 9) tap.moved = true;
    if (touches.size === 1) { if (!hudHost.placing && tap?.moved) panPx(-dx, -dy); } else { const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) R.zoom = clampZ((R.zoom * pinch) / d); pinch = d; } return;
  }
  mx = e.clientX; my = e.clientY; if (drag) { panPx(drag.x - mx, drag.y - my); drag = { x: mx, y: my }; }
  if (box && (box.el || Math.hypot(mx - box.x, my - box.y) > 6)) { if (!box.el) ui.append((box.el = h('div', { class: 'kader' }))); box.el.style.cssText = `left:${Math.min(mx, box.x)}px;top:${Math.min(my, box.y)}px;width:${Math.abs(mx - box.x)}px;height:${Math.abs(my - box.y)}px`; }
});
const clampZ = (z: number) => Math.max(4.5, Math.min(19, z)); const panPx = (dx: number, dy: number) => { const k = (2 * R.zoom) / R.H; R.pan(dx * k, dy * k * 1.52); };
addEventListener('pointercancel', e => { touches.delete(e.pointerId); tap = null; box?.el?.remove(); box = null; drag = null; });
addEventListener('pointerup', e => {
  if (mode !== 'spel') return;
  if (e.pointerType === 'touch') { if (!touches.delete(e.pointerId)) return; pinch = 0; if (touches.size || !tap) return; const t = tap; tap = null; if (hudHost.placing) { doPlace(false); wall = null; return; } if (t.moved) return; if (hudHost.amove) { attackMove(false); return; } const p = R.pick(mx, my), [x, y] = R.ground(mx, my), u = selUnits(); if (u.length && !(p && p.o === me && isUnit(p.k)) && !(p && p.o === me && isBuild(p.k) && sim!.built(p) && u.every(a => a.k !== 'dorpeling'))) order(x, y, p, false); else click(p, false); return; }
  if (e.button === 1) { drag = null; return; } if (wall && hudHost.placing) { doPlace(e.shiftKey); wall = null; return; }
  if (!box) return; const b = box; box = null; if (b.el) { b.el.remove(); let l = R.inBox(Math.min(mx, b.x), Math.min(my, b.y), Math.max(mx, b.x), Math.max(my, b.y)); const mil = l.filter(u => u.k !== 'dorpeling'); if (mil.length && !e.altKey) l = mil; if (!e.shiftKey) sel.clear(); l.forEach(u => sel.add(u.id)); if (l.length) sfx('ja'); } else click(R.pick(mx, my), e.shiftKey);
});
function click(t: Ent | null, shift: boolean) {
  const now = performance.now(); if (!t) { if (!shift) sel.clear(); return; } sfx('klik');
  if (t.o === me && now - lastClick.t < 320 && lastClick.id === t.id) { select([...sim!.units, ...sim!.blds].filter(u => { if (u.o !== me || u.k !== t.k) return false; const [x, y] = R.screen(u.x, 0.2, u.y); return x > 0 && y > 0 && x < R.W && y < R.H - 190; }).map(u => u.id)); return; } lastClick = { t: now, k: t.k, id: t.id };
  if (shift && t.o === me && [...sel].every(i => sim!.byId.get(i)?.o === me)) { if (sel.has(t.id)) sel.delete(t.id); else sel.add(t.id); } else select([t.id]);
}
addEventListener('wheel', e => { if (mode !== 'spel' || (e.target as HTMLElement).closest?.('.midden')) return; const [a, b] = R.ground(mx, my); R.zoom = clampZ(R.zoom * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0035)); const c = R.cam, k = R.W / R.H; c.left = -R.zoom * k; c.right = R.zoom * k; c.top = R.zoom; c.bottom = -R.zoom; c.updateProjectionMatrix(); const [x, y] = R.ground(mx, my); R.tx += a - x; R.ty += b - y; }, { passive: true });
addEventListener('keydown', e => {
  if (mode !== 'spel' || !hud || (e.target as HTMLElement).tagName === 'INPUT') return; const k = e.key;
  if (k.startsWith('Arrow')) { keys.add(k); e.preventDefault(); return; }
  if (k === 'Escape') { const m = ui.querySelector('.midden'); if (m) m.remove(); else if (hudHost.placing || hudHost.amove) { hudHost.placing = null; hudHost.amove = false; wall = null; } else if (sel.size) sel.clear(); else menu(); return; }
  if (k === 'F1') { e.preventDefault(); help(); return; } if (k === 'F10') { e.preventDefault(); menu(); return; } if (ui.querySelector('.midden')) return; if (k === 'Enter') { e.preventDefault(); chat(); return; }
  if (/^Digit\d$/.test(e.code)) { const n = +e.code[5]; if (e.ctrlKey || e.altKey || e.metaKey) { e.preventDefault(); groups.set(n, [...sel]); hud.feed(`Groep ${n} opgeslagen`, '', 1500); } else { const l = (groups.get(n) ?? []).filter(i => sim!.byId.has(i)); if (l.length) { const same = l.length === sel.size && l.every(i => sel.has(i)); select(l); if (same) { const u = sim!.byId.get(l[0])!; R.tx = u.x; R.ty = u.y; } } } return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === ' ') { e.preventDefault(); if (alertAt) [R.tx, R.ty] = alertAt; return; } if (k === '.') { hudHost.idle(false); return; } if (k === ',') { hudHost.idle(true); return; } if (k === 'Delete' || k === 'Backspace') { if (sel.size) cmd({ c: 'del', u: [...sel] }); return; }
  if (k === 'h' || k === 'H') { const t = sim!.blds.filter(b => b.o === me && b.k === 'terp'); if (t.length) { select([t[0].id]); R.tx = t[0].x + 1.5; R.ty = t[0].y + 1.5; } return; } if (k === 'p' || k === 'P') { togglePause(); return; }
  const i = TOETS.indexOf(k.toUpperCase()); if (i >= 0) hud.run(i);
});
addEventListener('keyup', e => keys.delete(e.key));
function setPaused(on: boolean, p: number) { paused = on; hudHost.paused = on; hud?.feed(`${naam(p)} ${on ? 'pauzeert het spel' : 'gaat verder'}`, 'geel'); }
function togglePause() { if (role === 'gast') client?.send({ t: 'pauze', on: !paused, p: me }); else { setPaused(!paused, me); host?.all({ t: 'pauze', on: paused, p: me }); } }

function chat() {
  if (ui.querySelector('.praat')) return; const team = sim!.s.players.filter(p => p.team === sim!.s.players[me].team).length > 1; const i = h('input', { class: 'veld praat', maxlength: '160', placeholder: `Bericht of kreet 1-${KRETEN.length}${team ? '. Begin met / voor alleen je team' : ''}`, 'aria-label': 'Bericht' });
  i.addEventListener('keydown', e => { if (e.key === 'Enter' && i.value.trim()) { const v = i.value.trim(); say(v.replace(/^\//, ''), v.startsWith('/')); } if (e.key === 'Enter' || e.key === 'Escape') { i.blur(); e.stopPropagation(); } }); i.addEventListener('blur', () => { if (i.isConnected) setTimeout(() => i.remove()); }); ui.append(i); i.focus();
}
function say(m: string, ally = false) { if (role === 'gast') client?.send({ t: 'chat', m, ally }); else relay(mySlot, m, ally); }
function relay(p: number, m: string, ally = false) { // gastheer verdeelt berichten
  m = m.slice(0, 160); const team = (i: number) => (mode === 'spel' ? settings!.players[i]?.team : lobby?.slots[i]?.team); const msg: Msg = { t: 'chat', m, p, ally }; const n = lobby?.slots.length ?? 1; for (let i = 0; i < n; i++) if (i !== mySlot && (!ally || team(i) === team(p))) host?.send(i, msg); if (!ally || team(mySlot) === team(p)) heard(p, m, ally);
}
const lobLog: string[] = [];
function heard(p: number, m: string, ally = false) { const n = /^\d{1,2}$/.test(m) ? KRETEN[+m - 1] : undefined; sfx(n ? 'ja' : 'chat'); const who = p < 0 ? '' : (mode === 'spel' ? naam(p) : lobby?.slots[p]?.naam ?? '?') + (ally ? ' (team)' : '') + ': '; if (mode === 'spel') hud!.feed(who + (n ?? m), p < 0 ? 'geel' : '', 11000); else { lobLog.unshift(who + (n ?? m)); drawLobby(); } }
function announce(m: string) { host?.all({ t: 'chat', m, p: -1 }); heard(-1, m); }

function menu() {
  if (ui.querySelector('.midden')) return; const S = sim!, P = S.s.players[me], ally = S.s.players.map((p, i) => ({ p, i })).filter(a => a.i !== me && a.p.team === P.team && !a.p.dead); const sl = (n: string, k: 'fx' | 'mus') => h('label', {}, n, h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(vol[k]), oninput: (e: Event) => setVol(k, +(e.target as HTMLInputElement).value) }));
  const d = overlay('smal', h('h2', {}, 'Menu'), h('div', { class: 'stapel' }, sl('Effecten', 'fx'), sl('Muziek', 'mus'), ally.length ? h('div', {}, h('p', { class: 'wacht', style: 'margin:4px 0' }, 'Stuur 100 naar een bondgenoot'), ally.map(a => h('div', { class: 'rij', style: 'flex-wrap:wrap;margin-bottom:6px' }, h('b', { style: 'min-width:80px' }, a.p.naam), RES.map(r => h('button', { class: 'knop klein', onclick: () => cmd({ c: 'gift', to: a.i, r, n: 100 }) }, RES_NAAM[r]))))) : null,
    role === 'host' ? h('p', { class: 'wacht' }, `Code: ${lobby!.code}. Wie wegvalt, kan met dezelfde link terugkomen. Laat dit tabblad open, want jij bent de gastheer.`) : null, h('button', { class: 'knop hoofd', onclick: () => d.remove() }, 'Verder spelen'), h('button', { class: 'knop', onclick: () => { togglePause(); d.remove(); } }, paused ? 'Pauze opheffen' : 'Pauzeren (P)'), h('button', { class: 'knop', onclick: () => { d.remove(); help(); } }, 'Uitleg'), alive() ? h('button', { class: 'knop', onclick: () => { cmd({ c: 'resign' }); d.remove(); } }, 'Opgeven') : null, h('button', { class: 'knop', onclick: leave }, role === 'host' ? 'Spel beëindigen voor iedereen' : 'Spel verlaten')));
}
function help() {
  if (ui.querySelector('.midden')) return; const T = [['Klik of sleep', 'Selecteren. Dubbelklik pakt alles van dezelfde soort.'], ['Rechtsklik', 'Lopen, verzamelen, bouwen, aanvallen of verzamelpunt zetten.'], ['Shift', 'Opdrachten achter elkaar zetten, of meer selecteren.'], ['Q t/m B', 'De knoppen linksonder. Q met soldaten is aanvallend oprukken.'], ['Pijltjes of rand', 'Over de kaart schuiven. Scrollen zoomt.'], ['Ctrl + 1-9', 'Groep opslaan. Op een Mac kan ook Option. Daarna 1-9.'], ['H  .  ,', 'Terp, werkloze dorpeling, wachtende soldaat.'], ['Spatie', 'Naar de laatste aanval.'], ['Enter', `Chat. Alleen een cijfer (1-${KRETEN.length}) is een kreet.`]];
  const d = overlay('', h('h2', {}, 'Zo speel je'), h('p', {}, 'Verzamel, bouw en versla alle anderen, of houd in de Zouttijd een Zeebaken vijf minuten brandend. Om de paar minuten wisselt het tij. Bij eb loop je vlot over de zandplaten, bij vloed kom je er nauwelijks doorheen.'), h('dl', {}, T.map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), h('p', { class: 'wacht' }, 'Speerdrager wint van ruiter, ruiter van schutters, slingeraar van boogschutter, boogschutter van voetvolk. De stormram is voor gebouwen.'), h('button', { class: 'knop hoofd', onclick: () => d.remove() }, 'Begrepen'));
}

// ---------------------------------------------------------------- lobby
const freeColor = (l: Slot[]) => KLEUREN.findIndex((_, i) => !l.some(s => s.kleur === i)); const freeTeam = (l: Slot[]) => [...Array(MAX).keys()].find(i => !l.some(s => s.team === i)) ?? 0;
const mk = (n: string, ai: number, l: Slot[]): Slot => ({ naam: n, volk: ai ? Object.keys(VOLKEN)[Math.floor(Math.random() * 4)] : get('volk', 'veen'), kleur: freeColor(l), team: freeTeam(l), ai, klaar: ai > 0, on: true });
const greeted = new WeakSet<Slot>();
const push = () => { lobby!.slots.forEach((_, i) => host?.send(i, { t: 'lobby', l: lobby!, you: i })); drawLobby(); };
async function hostGame(naam: string) {
  beginMsg('Lobby wordt geopend...'); const H = new Host(newCode()); try { await H.open(); } catch (e) { H.close(); beginMsg((e as Error).message); return; }
  host = H; role = 'host'; mySlot = 0; lobby = { slots: [], speed: 1, code: H.code }; lobby.slots.push({ ...mk(naam, 0, []), klaar: true }); H.toks = [null]; lobLog.length = 0; history.replaceState(null, '', '?spel=' + H.code);
  H.onJoin = (n, tok, prev) => {
    if (mode === 'spel') { let s = prev; if (s < 0) s = settings!.players.findIndex((p, i) => i > 0 && !lobby!.slots[i].ai && p.naam === n && !lobby!.slots[i].on); if (s <= 0 || !settings!.players[s]) return 'Dit spel is al begonnen.'; lobby!.slots[s].on = true; return s; }
    if (prev > 0 && lobby!.slots[prev]) { lobby!.slots[prev].on = true; return prev; } if (lobby!.slots.length >= MAX) return 'De lobby is vol.'; let m = n.trim() || 'Gast', k = 2; while (lobby!.slots.some(s => s.naam === m)) m = `${n} ${k++}`; const s = mk(m, 0, lobby!.slots); s.volk = 'veen'; lobby!.slots.push(s); H.toks[lobby!.slots.length - 1] = tok; return lobby!.slots.length - 1;
  };
  H.onMsg = (p, m) => {
    switch (m.t) {
      case 'hallo': if (mode === 'spel') { const away = !goneT.has(p) && sim!.s.players[p].ai > 0; clearTimeout(goneT.get(p)); goneT.delete(p); if (away) pending.push({ p, c: { c: 'ai', lvl: 0 } }); if (m.seed === settings!.seed && hist.length && m.at! >= hist[0].n - 1) H.send(p, { t: 'bij', q: hist.filter(t => t.n > m.at!), you: p }); else H.send(p, { t: 'stand', s: sim!.snapshot(), q: queue, set: settings!, you: p }); if (paused) H.send(p, { t: 'pauze', on: true, p: me }); if (away) announce(`${lobby!.slots[p].naam} is terug`); } else { const nw = !greeted.has(lobby!.slots[p]); greeted.add(lobby!.slots[p]); push(); if (nw) announce(`${lobby!.slots[p].naam} doet mee`); } break;
      case 'zet': if (mode !== 'spel') { change(p, m); push(); } break; case 'cmd': if (mode === 'spel' && pending.length < 400 && m.c && typeof m.c === 'object' && m.c.c !== 'ai' && !(JSON.stringify(m.c).length > 4000)) pending.push({ p, c: m.c }); break; case 'chat': relay(p, String(m.m), !!m.ally); break;
      case 'resync': if (mode === 'spel') H.send(p, { t: 'stand', s: sim!.snapshot(), q: queue, set: settings!, you: p }); break; case 'pauze': if (mode === 'spel') { setPaused(!!m.on, p); H.all({ t: 'pauze', on: paused, p }); } break;
    }
  };
  H.onLeave = p => { const s = lobby?.slots[p]; if (!s) return; if (mode === 'spel') { s.on = false; if (sim!.s.players[p].dead || ended) return; clearTimeout(goneT.get(p)); goneT.set(p, window.setTimeout(() => { goneT.delete(p); if (mode !== 'spel' || ended) return; pending.push({ p, c: { c: 'ai', lvl: 2 } }); announce(`${s.naam} is weggevallen. De computer neemt het over tot ${s.naam} terug is.`); }, 9000)); } else { s.on = false; setTimeout(() => { const i = lobby?.slots.indexOf(s) ?? -1; if (mode === 'spel' || i < 1 || s.on || H.has(i)) return; announce(`${s.naam} is vertrokken`); removeSlot(i); }, 6000); } };
  drawLobby();
}
function removeSlot(i: number) { host!.kick(i); lobby!.slots.splice(i, 1); host!.toks.splice(i, 1); for (const v of host!.conns.values()) if (v.slot > i) v.slot--; push(); }
function change(i: number, m: Partial<Slot>) { const s = lobby!.slots[i]; if (!s) return; if (m.volk && Object.hasOwn(VOLKEN, m.volk)) s.volk = m.volk; if (Number.isInteger(m.kleur) && m.kleur! >= 0 && m.kleur! < 8 && !lobby!.slots.some((o, j) => j !== i && o.kleur === m.kleur)) s.kleur = m.kleur!; if (Number.isInteger(m.team) && m.team! >= 0 && m.team! < 8) s.team = m.team!; if (typeof m.klaar === 'boolean' && i !== mySlot) s.klaar = m.klaar; }
function edit(i: number, m: Partial<Slot>) { if (i === mySlot && m.volk) put('volk', m.volk); if (role === 'gast') client!.send({ t: 'zet', ...m }); else { change(i, m); if (m.ai !== undefined) lobby!.slots[i].ai = m.ai; push(); } }
function startGame() { const s: Settings = { seed: Math.floor(Math.random() * 2 ** 31), speed: lobby!.speed, players: lobby!.slots.map(({ naam, volk, kleur, team, ai }) => ({ naam, volk, kleur, team, ai })) }; lobby!.slots.forEach((_, i) => host?.send(i, { t: 'start', s, you: i })); begin(s, mySlot); }
function toLobby() { mode = 'demo'; beat?.stop(); beat = null; if (role === 'host') { for (let i = lobby!.slots.length - 1; i > 0; i--) { lobby!.slots[i].klaar = lobby!.slots[i].ai > 0; if (!lobby!.slots[i].on) removeSlot(i); } push(); } demo(); drawLobby(); }

function drawLobby() {
  if (mode === 'spel' || !lobby) return; const L = lobby, isH = role !== 'gast', old = ui.querySelector<HTMLInputElement>('#lc'), txt = old?.value ?? '', foc = document.activeElement === old && old; const link = location.origin + '/?spel=' + L.code;
  const row = (s: Slot, i: number) => { const mine = i === mySlot || (isH && s.ai > 0); return h('div', { class: 'plek' },
    h('button', { class: 'kleur', style: 'background:' + hex(KLEUREN[s.kleur]), disabled: !mine, title: KLEURNAAM[s.kleur], 'aria-label': 'Kleur ' + KLEURNAAM[s.kleur], onclick: () => { for (let k = 1; k < 8; k++) { const c = (s.kleur + k) % 8; if (!L.slots.some(o => o.kleur === c)) { edit(i, { kleur: c }); return; } } } }), h('b', {}, s.naam),
    h('select', { class: 'veld', disabled: !mine, 'aria-label': 'Volk', onchange: (e: Event) => edit(i, { volk: (e.target as HTMLSelectElement).value }) }, Object.entries(VOLKEN).map(([k, v]) => h('option', { value: k, selected: k === s.volk }, v.naam))), h('select', { class: 'veld', disabled: !mine, 'aria-label': 'Team', onchange: (e: Event) => edit(i, { team: +(e.target as HTMLSelectElement).value }) }, [...Array(8).keys()].map(t => h('option', { value: String(t), selected: t === s.team }, 'Team ' + (t + 1)))),
    s.ai && isH ? h('div', { class: 'rij' }, h('button', { class: 'knop klein', title: 'Niveau wisselen', onclick: () => edit(i, { ai: (s.ai % 3) + 1 }) }, NIVEAU[s.ai])) : isH && i ? h('span', { class: s.klaar ? 'ja' : 'wacht' }, s.klaar ? 'Klaar' : 'Kiest nog') : h('span', { class: s.klaar ? 'ja' : 'wacht' }, s.ai ? NIVEAU[s.ai] : i === 0 ? 'Gastheer' : s.klaar ? 'Klaar' : 'Kiest nog')); };
  const teams = new Set(L.slots.map(s => s.team)).size, wait = L.slots.filter(s => !s.klaar).length, input = h('input', { class: 'veld', id: 'lc', maxlength: '160', placeholder: 'Zeg iets tegen de rest', 'aria-label': 'Bericht', value: txt }); input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value.trim()) { const v = input.value.trim(); input.value = ''; say(v); } });
  const copy = h('button', { class: 'knop klein', onclick: async () => { try { await navigator.clipboard.writeText(link); copy.textContent = 'Gekopieerd'; } catch { prompt('Kopieer deze link:', link); } } }, 'Kopieer link');
  ui.replaceChildren(h('div', { class: 'midden' }, h('div', { class: 'vlak' }, h('div', { class: 'lobkop' }, h('div', {}, h('h2', {}, L.code ? 'De lobby' : 'Tegen de computer'), h('p', {}, L.code ? (isH ? 'Stuur de link naar je medespelers. Met één klik zitten ze hier.' : 'Kies je volk en meld je klaar. De gastheer start het spel.') : 'Kies je tegenstanders.')), L.code ? h('div', { class: 'codeblok' }, h('b', {}, L.code), copy) : null),
    L.slots.map(row), isH && L.slots.length < MAX ? h('div', { class: 'plek' }, h('span'), h('div', { class: 'leeg rij', style: 'flex-wrap:wrap' }, h('button', { class: 'knop klein', onclick: () => { L.slots.push(mk(NAMEN.find(n => !L.slots.some(s => s.naam === n))!, 2, L.slots)); push(); } }, 'Computer erbij'), L.slots.length > 1 && L.slots.at(-1)!.ai ? h('button', { class: 'knop klein', onclick: () => removeSlotAny(L.slots.length - 1) }, 'Laatste weg') : null)) : null,
    h('p', { class: 'volkinfo' }, `${VOLKEN[L.slots[mySlot].volk].naam}: ${VOLKEN[L.slots[mySlot].volk].info}`), L.code ? h('div', { class: 'lobchat' }, h('div', { class: 'log' }, lobLog.slice(0, 40).map(t => h('div', {}, t))), input) : null,
    h('div', { class: 'lobvoet' }, h('button', { class: 'knop', onclick: leave }, 'Terug'), h('div', { class: 'rij' }, isH ? h('select', { class: 'veld', style: 'width:auto', 'aria-label': 'Snelheid', onchange: (e: Event) => { L.speed = +(e.target as HTMLSelectElement).value; push(); } }, [[1, 'Rustig tempo'], [1.5, 'Vlot tempo'], [2, 'Snel tempo']].map(([v, n]) => h('option', { value: String(v), selected: v === L.speed }, n))) : h('span', { class: 'wacht' }, { 1: 'Rustig tempo', 1.5: 'Vlot tempo', 2: 'Snel tempo' }[L.speed]),
      isH ? h('button', { class: 'knop hoofd', disabled: teams < 2 || wait > 0, title: teams < 2 ? 'Je hebt minstens twee teams nodig' : wait ? 'Nog niet iedereen is klaar' : '', onclick: startGame }, teams < 2 ? 'Wacht op spelers' : wait ? `Wacht op ${wait}` : 'Start het spel') : h('button', { class: 'knop hoofd', onclick: () => edit(mySlot, { klaar: !L.slots[mySlot].klaar }) }, L.slots[mySlot].klaar ? 'Toch niet klaar' : 'Ik ben klaar'))))));
  if (foc) input.focus();
}
function removeSlotAny(i: number) { if (host) removeSlot(i); else { lobby!.slots.splice(i, 1); drawLobby(); } }
function solo() { host?.close(); host = null; role = 'solo'; mySlot = 0; const n = get('naam') || 'Jij'; lobby = { slots: [], speed: 1.5, code: '' }; lobby.slots.push({ ...mk(n, 0, []), klaar: true }); lobby.slots.push(mk(NAMEN[0], 1, lobby.slots)); if (mode === 'spel') { mode = 'demo'; beat?.stop(); demo(); } drawLobby(); }
function join(code: string, naam: string) {
  beginMsg('Verbinden...'); client?.close(); host?.close(); host = null; const C = (client = new Client(code, naam)); role = 'gast'; lobLog.length = 0; C.at = () => mode === 'spel' && sim ? { at: queue.at(-1)?.n ?? sim.s.tick, seed: settings!.seed } : { at: -1, seed: 0 };
  C.onState = (s, m) => { if (client !== C) return; if (s === 'mislukt') { C.close(); client = null; const was = mode; mode = 'demo'; lobby = null; if (was === 'spel') demo(); start(); beginMsg(m ?? ''); } else if (s === 'weg') { if (mode === 'spel') hud!.feed('Verbinding weg. We proberen het opnieuw...', 'rood', 15000); else beginMsg('Verbinding weg. We proberen het opnieuw...'); } };
  C.onMsg = m => {
    switch (m.t) {
      case 'lobby': lobby = m.l; mySlot = m.you; if (mode !== 'spel') drawLobby(); break; case 'start': mySlot = m.you; begin(m.s, m.you); break; case 'stand': { mySlot = m.you; if (mode === 'spel' && sim && settings?.seed === m.set.seed) { const [x, y, z] = [R.tx, R.ty, R.zoom], keep = [...sel], old = R.vis.slice(); begin(m.set, m.you, m.s, m.q); old.forEach((v, i) => { if (v && !R.vis[i]) R.vis[i] = 1; }); [R.tx, R.ty, R.zoom] = [x, y, z]; keep.forEach(i => sel.add(i)); } else begin(m.set, m.you, m.s, m.q); break; }
      case 'bij': if (mode === 'spel') queue.push(...m.q); break;
      case 'beurt': queue.push(m.b); if (document.hidden && mode === 'spel') drain(999); break; case 'chat': heard(m.p ?? -1, m.m, m.ally); break; case 'pauze': if (mode === 'spel') setPaused(m.on, m.p); break; case 'terug': toLobby(); break;
    }
  }; C.open();
}
function leave() { host?.close(); host = null; client?.close(); client = null; beat?.stop(); beat = null; lobby = null; role = 'solo'; history.replaceState(null, '', location.pathname); if (mode === 'spel') { mode = 'demo'; demo(); } start(); }

// ---------------------------------------------------------------- beginscherm
const beginMsg = (m: string) => { const e = ui.querySelector('.meld'); if (e) e.textContent = m; };
function start() {
  const code = new URLSearchParams(location.search).get('spel')?.toUpperCase().slice(0, 5) ?? ''; const nm = h('input', { class: 'veld', maxlength: '16', value: get('naam'), placeholder: 'Zo ziet de rest je', autocomplete: 'nickname' }), cd = h('input', { class: 'veld code', maxlength: '5', value: code, placeholder: 'Code', 'aria-label': 'Spelcode', autocomplete: 'off' });
  const ok = () => { const n = nm.value.trim(); if (!n) { beginMsg('Vul eerst je naam in.'); nm.focus(); return ''; } put('naam', n); return n; }; const doJoin = () => { const n = ok(); if (!n) return; const c = cd.value.trim().toUpperCase(); if (c.length !== 5) { beginMsg('Een code heeft vijf tekens.'); return; } history.replaceState(null, '', '?spel=' + c); join(c, n); };
  for (const i of [nm, cd]) i.addEventListener('keydown', e => { if (e.key === 'Enter' && (code || i === cd)) doJoin(); }); const joinRow = h('div', { class: 'rij' }, cd, h('button', { class: 'knop' + (code ? ' hoofd' : ''), onclick: doJoin }, 'Meedoen')), hostB = h('button', { class: 'knop' + (code ? '' : ' hoofd'), onclick: () => { const n = ok(); if (n) void hostGame(n); } }, 'Nieuw spel met vrienden');
  ui.replaceChildren(h('div', { class: 'begin' }, h('div', { class: 'kolom' }, h('h1', {}, 'Delta­vorsten'), h('p', {}, code ? 'Je bent uitgenodigd. Vul je naam in en doe mee.' : 'Bouw op de terp, let op het tij en versla je oud-collega’s. Met 2 tot 8 spelers, gewoon in de browser.'), h('div', { class: 'stapel' }, h('label', {}, 'Je naam', nm), code ? [joinRow, h('div', { class: 'of' }), hostB] : [hostB, joinRow, h('div', { class: 'of' })], h('button', { class: 'knop', onclick: () => { if (ok()) solo(); } }, 'Tegen de computer'), h('p', { class: 'meld', role: 'status' }))))); if (code && !nm.value) nm.focus();
}
function demo() { const s: Settings = { seed: 20 + Math.floor(Math.random() * 500), speed: 1, players: NAMEN.slice(0, 3).map((n, i) => ({ naam: n, volk: Object.keys(VOLKEN)[i], kleur: [0, 1, 2][i], team: i, ai: 3 })) }; sim = new Sim(s); for (let i = 0; i < 3300; i++) sim.step([]); sel.clear(); hud = null; R.setGame(sim, -1); R.zoom = 7.5; const t = sim.blds.find(b => b.k === 'terp') ?? sim.blds[0]; demoAt = [t.x + 1.5, t.y + 1.5]; tickMs = 100; }
let demoAt = [0, 0], prev = performance.now(), hudT = 0;

function frame(now: number) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - prev) / 1000); prev = now; if (!sim) return;
  if (mode === 'demo') { acc += dt * 1000; while (acc >= 100) { acc -= 100; if (sim.s.winner < 0) { sim.step([]); R.onTick(); } } const a = now / 14000; R.tx = demoAt[0] - 4 + Math.sin(a) * 3; R.ty = demoAt[1] + 4 + Math.cos(a) * 3; R.frame(acc / 100, dt, sel); return; }
  // Loopt de wachtrij op, dan spelen we iets sneller af om bij te blijven.
  const lag = queue.length; acc += dt * 1000 * (lag > 3 ? 1 + (lag - 3) * 0.3 : lag === 0 ? 1 : 1); if (lag > 40) drain(Math.min(60, lag - 5)); let n = 0; while (acc >= tickMs && queue.length && n++ < 30) { acc -= tickMs; stepOne(); if (mode !== 'spel') return; } if (acc > tickMs) acc = tickMs;
  for (const i of sel) { const e = sim.byId.get(i); if (!e || (e.o !== me && isUnit(e.k) && !R.shown(e))) sel.delete(i); }
  const v = R.zoom * 1.5 * dt; let px = 0, py = 0; if (keys.has('ArrowLeft')) px--; if (keys.has('ArrowRight')) px++; if (keys.has('ArrowUp')) py--; if (keys.has('ArrowDown')) py++; if (inside && !drag && !box && !ui.querySelector('.midden') && matchMedia('(pointer:fine)').matches) { if (mx <= 2) px--; if (mx >= innerWidth - 3) px++; if (my <= 2) py--; if (my >= innerHeight - 3) py++; } if (px || py) R.pan(px * v, py * v * 1.5);
  if (hudHost.placing && !selUnits().some(u => u.k === 'dorpeling')) hudHost.placing = null; R.setGhost(hudHost.placing, hudHost.placing ? placeTiles(hudHost.placing) : []); cv.style.cursor = hudHost.amove ? 'crosshair' : hudHost.placing ? 'none' : 'default';
  R.frame(paused ? 1 : Math.min(1, acc / tickMs), dt, sel); if ((hudT += dt) > 0.08) { hudT = 0; hud!.update(); }
}
addEventListener('beforeunload', e => { if (mode === 'spel' && role === 'host' && !ended) e.preventDefault(); });
demo(); start(); requestAnimationFrame(frame);
// Alleen voor tests en foutzoeken.
Object.assign(window, { __dv: { get sim() { return sim; }, get me() { return me; }, get queue() { return queue.length; }, get mode() { return mode; }, get via() { return client?.via; }, R, cmd, get sel() { return sel; }, begin } });
