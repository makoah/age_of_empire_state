import { BUILDS, BUILD_ORDER, Cost, BAKEN_TICKS, KLEUREN, RES, RESKIND, RES_NAAM, Res, TECHS, TIJDPERK, UNITS, hex } from '../sim/defs';
import { Ent, Sim, TIJ, armOf, atkOf, blockedBy, canPay, costOf, isBuild, isUnit, maxHp, rangeOf, tideLevel } from '../sim/sim';
import { DIEP, PLAAT } from '../sim/map';
import type { Renderer } from '../render/scene';
import { h, hasSvg, svg } from './dom';

export const TOETS = ['Q', 'W', 'E', 'R', 'T', 'A', 'S', 'D', 'F', 'G', 'Z', 'X', 'C', 'V', 'B'];
export interface Act { k: string; naam: string; info: string; cost?: Cost; no?: string; run: () => void; on?: boolean }
export interface HudHost {
  sim: Sim; me: number; sel: Set<number>; placing: string | null; amove: boolean; r: Renderer; icons: Record<string, string>;
  setPlace(k: string | null): void; setAmove(): void; cmd(c: import('../sim/sim').Cmd): void; select(ids: number[]): void; idle(mil: boolean): void; openMenu(): void; openChat(): void; openHelp(): void; toggleSound(): boolean; minimap(x: number, y: number, right: boolean): void; paused: boolean;
}
export class Hud {
  root: HTMLElement; acts: Act[] = []; private key = ''; private ikey = ''; private res: Record<string, HTMLElement> = {}; private sub: Record<string, HTMLElement> = {}; private pop = h('span'); private age = h('span', { class: 'tijdperk' }); private tidei = h('i'); private tides = h('span'); private clock = h('span'); private idleN = h('em');
  private cmds = h('div', { class: 'cmds' }); private info = h('div', { class: 'info' }); private map = h('canvas', { width: 580, height: 372, style: 'width:290px;height:186px' }); private tip: HTMLElement | null = null; feedEl = h('div', { class: 'feed', role: 'log' }); private pls = h('div', { class: 'spelers' }); private big = h('div', { class: 'groot' }); private terr: HTMLCanvasElement | null = null;
  constructor(private g: HudHost) {
    const top = h('div', { class: 'top' }, RES.map(r => h('div', { class: 'res', title: RES_NAAM[r] }, svg(r), (this.res[r] = h('span')), (this.sub[r] = h('small')))), h('div', { class: 'res', title: 'Inwoners / plaats' }, svg('pop'), this.pop), this.age, h('div', { class: 'rek' }),
      h('div', { class: 'tij', title: 'Bij vloed waad je veel langzamer over zandplaten. Fuiken vangen dan juist vis.' }, this.tides, h('div', { class: 'tijb' }, this.tidei)), this.clock,
      h('button', { class: 'icb', title: 'Werkloze dorpeling (.)', 'aria-label': 'Werkloze dorpeling', onclick: () => g.idle(false) }, svg('lui'), this.idleN), h('button', { class: 'icb', title: 'Chat (Enter)', 'aria-label': 'Chat', onclick: () => g.openChat() }, svg('chat')), h('button', { class: 'icb', title: 'Uitleg (F1)', 'aria-label': 'Uitleg', onclick: () => g.openHelp() }, svg('hulp')),
      h('button', { class: 'icb', title: 'Geluid aan of uit', 'aria-label': 'Geluid', onclick: (e: Event) => { const on = g.toggleSound(); (e.currentTarget as HTMLElement).replaceChildren(svg(on ? 'geluid' : 'stil')); } }, svg('geluid')), h('button', { class: 'icb', title: 'Menu (F10)', 'aria-label': 'Menu', onclick: () => g.openMenu() }, svg('menu')));
    this.root = h('div', { style: 'position:absolute;inset:0;pointer-events:none' }, top, this.feedEl, this.big, this.pls, h('div', { class: 'onder' }, this.cmds, this.info, h('div', { class: 'mapv' }, this.map))); for (const c of this.root.children) (c as HTMLElement).style.pointerEvents = 'auto';
    let dn = -1; const mv = (e: PointerEvent) => { const b = this.map.getBoundingClientRect(), [x, y] = this.unmap((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); g.minimap(x, y, dn === 2); };
    this.map.addEventListener('pointerdown', e => { dn = e.button === 2 || e.ctrlKey ? 2 : 0; this.map.setPointerCapture(e.pointerId); mv(e); }); this.map.addEventListener('pointermove', e => { if (dn === 0) mv(e); }); this.map.addEventListener('pointerup', () => { dn = -1; });
  }
  feed(t: string, cls = '', ms = 7000) { const d = h('div', { class: cls }, t); this.feedEl.append(d); while (this.feedEl.children.length > 9) this.feedEl.firstChild!.remove(); setTimeout(() => d.remove(), ms); }

  private buildActs(): Act[] {
    const g = this.g, S = g.sim, P = S.s.players[g.me], l = [...g.sel].map(i => S.byId.get(i)).filter((e): e is Ent => !!e && e.o === g.me); if (!P || P.dead || !l.length) return [];
    const u = l.filter(e => isUnit(e.k)), item = (i: string, run: () => void, on = false): Act => { const d = UNITS[i] ?? BUILDS[i] ?? TECHS[i]; return { k: i, naam: d.naam, info: d.info, cost: costOf(P, i), no: blockedBy(P, i), run, on }; };
    const stop: Act = { k: 'stop', naam: 'Stop', info: 'Leg al het werk neer.', run: () => g.cmd({ c: 'stop', u: u.map(e => e.id) }) }, del: Act = { k: 'sloop', naam: 'Opheffen', info: 'Verwijdert de selectie. Ook met Delete.', run: () => g.cmd({ c: 'del', u: l.map(e => e.id) }) };
    if (u.length) { if (u.some(e => e.k === 'dorpeling')) return [...BUILD_ORDER.map(b => item(b, () => g.setPlace(b), g.placing === b)), stop]; return [{ k: 'aanval', naam: 'Aanvallend oprukken', info: 'Loop naar een plek en vecht met alles onderweg.', run: () => g.setAmove(), on: g.amove }, stop, del]; }
    const b = l[0]; if (!S.built(b)) return [del]; const out: Act[] = [];
    for (const i in UNITS) if (UNITS[i].at === b.k) out.push(item(i, () => { const t = l.filter(e => e.k === b.k && S.built(e)).sort((a, c) => a.q!.length - c.q!.length)[0]; g.cmd({ c: 'train', e: t.id, i }); }));
    for (const i in TECHS) if (TECHS[i].at === b.k && !P.up[i] && !(TECHS[i].req && !P.up[TECHS[i].req!]) && !S.blds.some(e => e.o === g.me && e.q!.some(q => q.i === i))) out.push(item(i, () => g.cmd({ c: 'train', e: b.id, i }))); out.push(del); return out;
  }
  private icon(k: string) { const s = this.g.icons[k]; return s ? h('img', { src: s, alt: '' }) : svg(hasSvg(k) ? k : 'stop'); }
  private showTip(a: Act | null) {
    this.tip?.remove(); this.tip = null; if (!a) return; const P = this.g.sim.s.players[this.g.me];
    this.tip = h('div', { class: 'vlak tip' }, h('b', {}, a.naam), h('p', {}, a.info), a.no ? h('div', { style: 'color:var(--fout);font-weight:700' }, a.no) : null, a.cost ? h('div', { class: 'kost' }, RES.filter(r => a.cost![r]).map(r => h('span', { class: P.res[r] < a.cost![r]! ? 'te' : '' }, svg(r), a.cost![r]))) : null); this.root.append(this.tip);
  }
  run(i: number) { const a = this.acts[i]; if (!a) return false; const P = this.g.sim.s.players[this.g.me]; if (a.no) { this.feed(a.naam + ': ' + a.no.toLowerCase(), 'rood', 2500); return true; } if (a.cost && !canPay(P, a.cost)) { this.feed('Niet genoeg ' + RES.filter(r => P.res[r] < (a.cost![r] ?? 0)).map(r => RES_NAAM[r].toLowerCase()).join(' en '), 'rood', 2500); return true; } a.run(); return true; }

  update() {
    const g = this.g, S = g.sim, T = S.s.tick, P = S.s.players[g.me], spec = !P;
    if (!spec) {
      const n: Record<Res, number> = { f: 0, w: 0, c: 0, s: 0 }; let idle = 0; for (const u of S.units) if (u.o === g.me && u.k === 'dorpeling') { if (u.ord?.t === 'gat') n[u.ord.k === 'akker' ? 'f' : RESKIND[u.ord.k!].r]++; else if (!u.ord) idle++; }
      for (const r of RES) { this.res[r].textContent = String(Math.floor(P.res[r])); this.sub[r].textContent = n[r] ? '×' + n[r] : ''; } this.pop.textContent = P.pop + '/' + P.cap; this.pop.className = P.pop >= P.cap ? 'vol' : ''; this.age.textContent = TIJDPERK[P.age]; this.idleN.textContent = idle ? String(idle) : ''; this.idleN.style.display = idle ? '' : 'none';
    }
    const lv = tideLevel(T), ph = (T % TIJ) / TIJ, left = Math.ceil(((ph < 0.42 ? 0.42 : ph < 0.92 ? 0.92 : 1.42) - ph) * TIJ / 10); this.tidei.style.width = 8 + lv * 92 + '%'; this.tides.textContent = `${lv > 0.5 ? 'Vloed' : 'Eb'}, nog ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; const s = Math.floor(T / 10); this.clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const bk = S.blds.filter(b => b.k === 'baken' && S.built(b)).sort((a, b) => (b.bt ?? 0) - (a.bt ?? 0))[0]; let big = g.paused ? 'Gepauzeerd' : ''; if (!big && bk && S.s.winner < 0) { const t = Math.ceil((BAKEN_TICKS - (bk.bt ?? 0)) / 10); big = `Zeebaken van ${S.s.players[bk.o].naam} brandt nog ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; } if (this.big.textContent !== big) this.big.textContent = big;
    const pk = S.s.players.map(p => +p.dead + '' + p.ai + p.age).join(); if (this.pls.dataset.k !== pk) { this.pls.dataset.k = pk; this.pls.replaceChildren(...S.s.players.map(p => h('div', { class: p.dead ? 'weg' : '' }, p.naam, h('i', { style: 'background:' + hex(KLEUREN[p.kleur]) })))); }
    this.acts = spec ? [] : this.buildActs(); const key = this.acts.map(a => a.k + (a.no ? 'n' : '') + (a.cost && P && !canPay(P, a.cost) ? 'd' : '') + (a.on ? 'o' : '')).join();
    if (key !== this.key) { this.key = key; this.showTip(null); this.cmds.replaceChildren(...this.acts.map((a, i) => h('button', { class: `cmd${a.no ? ' nee' : ''}${key.split(',')[i].includes('d') && a.cost && !canPay(P, a.cost) ? ' duur' : ''}${a.on ? ' aan' : ''}`, 'aria-label': a.naam, onclick: () => this.run(i), onpointerenter: () => this.showTip(this.acts[i]), onpointerleave: () => this.showTip(null) }, this.icon(a.k), h('kbd', {}, TOETS[i])))); }
    this.infoPanel(); if (T % 3 === 0 || !this.terr) this.drawMap();
  }
  private infoPanel() {
    const g = this.g, S = g.sim, l = [...g.sel].map(i => S.byId.get(i)).filter((e): e is Ent => !!e); const k = l.map(e => e.id + ':' + Math.ceil(e.hp) + ':' + Math.floor((e.q?.[0]?.t ?? 0) / 4) + ':' + (e.q?.length ?? 0) + ':' + Math.floor(e.amt ?? e.carry ?? 0) + ':' + Math.floor((e.prog ?? 0) / 8)).join() + (l[0]?.o >= 0 ? S.s.players[l[0].o].age : ''); if (k === this.ikey) return; this.ikey = k;
    if (!l.length) { this.info.replaceChildren(); return; }
    if (l.length > 1) { this.info.replaceChildren(h('div', { class: 'groep' }, l.slice(0, 60).map(e => h('button', { class: 'mini', title: (UNITS[e.k] ?? BUILDS[e.k]).naam, onclick: (ev: MouseEvent) => g.select(ev.shiftKey ? l.filter(x => x !== e).map(x => x.id) : [e.id]) }, h('img', { src: g.icons[e.k], alt: '' }), h('i', { style: `width:${(100 * e.hp) / maxHp(S.s.players[e.o], e.k)}%` }))))); return; }
    const e = l[0], O = S.s.players[e.o], d = UNITS[e.k] ?? BUILDS[e.k], m = O ? maxHp(O, e.k) : 1, st = (n: string, v: string | number) => h('div', {}, h('span', {}, n + ' '), v); const nums: HTMLElement[] = [];
    if (e.amt !== undefined) nums.push(st(RES_NAAM[RESKIND[e.k].r], Math.ceil(e.amt))); else { nums.push(st('Leven', `${Math.ceil(e.hp)}/${m}`)); if (isUnit(e.k) || BUILDS[e.k].atk) nums.push(st('Aanval', atkOf(O, e.k)), st('Bereik', rangeOf(O, e.k) >= 1 ? rangeOf(O, e.k) : 'dichtbij')); nums.push(st('Bescherming', `${armOf(O, e.k, false)}/${armOf(O, e.k, true)}`)); if (e.carry && e.carry >= 1) nums.push(st('Draagt', `${Math.floor(e.carry)} ${RES_NAAM[e.ct!].toLowerCase()}`)); }
    const q = e.o === g.me && e.q?.length ? h('div', { class: 'rijtje' }, e.q.map((x, i) => h('button', { class: 'mini', title: 'Klik om te annuleren', onclick: () => g.cmd({ c: 'cancel', e: e.id, n: i }) }, this.icon(x.i), i ? null : h('i', { style: `width:${Math.min(100, (100 * x.t) / (UNITS[x.i] ?? TECHS[x.i]).time)}%` })))) : null;
    this.info.replaceChildren(h('div', {}, h('img', { class: 'portret', src: g.icons[e.k], alt: '' }), h('div', { class: 'hp' }, h('i', { style: `width:${e.amt !== undefined ? 100 * Math.min(1, e.amt / RESKIND[e.k].amt) : (100 * e.hp) / m}%` }))), h('div', { style: 'min-width:0' }, h('h3', {}, e.amt !== undefined ? RESKIND[e.k].naam : d.naam), h('p', {}, e.amt !== undefined ? 'Stuur dorpelingen hierheen.' : isBuild(e.k) && !S.built(e) ? `In aanbouw, ${Math.floor((100 * e.prog!) / BUILDS[e.k].time)}%` : e.o === g.me ? d.info : `Van ${O.naam}`), h('div', { class: 'getal' }, nums), q, q && e.q![0].t >= (UNITS[e.q![0].i]?.time ?? 1e9) && O.pop >= O.cap ? h('p', { style: 'color:var(--fout);margin-top:6px' }, 'Wacht op woonruimte: bouw een hoeve.') : null));
  }
  // minikaart: gekanteld zoals het speelveld
  private unmap(u: number, v: number): [number, number] { const n = this.g.sim.n, a = (u - 0.5) * 2 * n, b = v * 2 * n; return [(a + b) / 2, (b - a) / 2]; }
  private drawMap() {
    const g = this.g, S = g.sim, n = S.n, R = g.r, c = this.map.getContext('2d')!, W = this.map.width, H = this.map.height, t = S.map.t;
    this.terr ??= Object.assign(document.createElement('canvas'), { width: n, height: n }); const tc = this.terr.getContext('2d')!, im = tc.createImageData(n, n), C = [[112, 138, 70], [205, 182, 128], [44, 92, 108], [150, 156, 124], [134, 120, 92]], hi = tideLevel(S.s.tick) > 0.5;
    const res = new Map<number, number[]>(); for (const e of S.ress) res.set(e.y * n + e.x, { boom: [58, 86, 44], braam: [168, 58, 100], klei: [206, 104, 64], zout: [245, 243, 238] }[e.k]!);
    for (let i = 0; i < n * n; i++) { const v = R.vis[i], p = res.get(i) ?? (t[i] === PLAAT && hi ? [88, 134, 138] : C[t[i]]), f = v === 2 ? 1 : v === 1 ? 0.6 : 0; im.data[i * 4] = v ? p[0] * f : 18; im.data[i * 4 + 1] = v ? p[1] * f : 29; im.data[i * 4 + 2] = v ? p[2] * f : 28; im.data[i * 4 + 3] = 255; } tc.putImageData(im, 0, 0); void DIEP;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); const kx = W / (2 * n), ky = H / (2 * n); c.setTransform(kx, ky, -kx, ky, W / 2, 0); c.imageSmoothingEnabled = false; c.drawImage(this.terr, 0, 0);
    for (const l of [S.blds, S.units]) for (const e of l) { if (!R.shown(e)) continue; const u = isUnit(e.k), s = u ? 1.5 : Math.max(1.5, BUILDS[e.k].size), P = S.s.players[e.o]; c.fillStyle = g.sel.has(e.id) ? '#fff' : hex(KLEUREN[P.kleur]); c.fillRect(e.x - (u ? 0.75 : 0), e.y - (u ? 0.75 : 0), s, s); }
    c.strokeStyle = '#fff6d8'; c.lineWidth = n / 70; const q = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => R.ground(a * R.W, 46 + b * (R.H - 242))); c.beginPath(); q.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke();
  }
}
