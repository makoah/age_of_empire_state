// De simulatie. Volledig deterministisch: zelfde startwaarden + zelfde opdrachten = zelfde spel
// op iedere computer. Daarom hoeven online alleen opdrachten over de lijn.
import { BAKEN_TICKS, BUILDS, Cost, RES, RESKIND, Res, TECHS, UNITS, VOLKEN } from './defs';
import { DIEP, GameMap, PLAAT, genMap, mapSize } from './map';
import { findPath, Grid } from './path';
import { think } from './ai';

export interface Order { t: 'move' | 'amove' | 'atk' | 'gat' | 'bld'; x?: number; y?: number; id?: number; k?: string; r?: number; auto?: number; sub?: number }
export interface Ent {
  id: number; k: string; o: number; x: number; y: number; hp: number; // gebouwen: x,y = linkerbovenhoek
  // eenheid
  ord?: Order | null; oq?: Order[]; path?: number[]; pk?: number; cd?: number; carry?: number; ct?: Res; fail?: number; st?: number;
  // gebouw
  prog?: number; q?: { i: string; t: number }[]; rx?: number; ry?: number; rid?: number; w?: number; bt?: number;
  amt?: number; hit?: number;
}
export interface PlayerCfg { naam: string; volk: string; kleur: number; team: number; ai: number }
export interface Player extends PlayerCfg {
  res: Record<Res, number>; age: number; up: Record<string, number>; dead: boolean; pop: number; cap: number;
  aw: number; golf: number; found: number[]; sc: number; si: number; // computer: volgende aanval, aantal aanvallen, ontdekte gebouwen, verkenner
  stat: { col: number; kill: number; lost: number; built: number; peak: number };
}
export interface Settings { seed: number; players: PlayerCfg[]; speed: number }
export interface State { tick: number; rng: number; nextId: number; seed: number; n: number; players: Player[]; ents: Ent[]; winner: number }
export type Cmd =
  | { c: 'move' | 'amove'; u: number[]; x: number; y: number; q?: number }
  | { c: 'act'; u: number[]; id: number; q?: number }
  | { c: 'stop'; u: number[] }
  | { c: 'build'; u: number[]; b: string; x: number; y: number; q?: number }
  | { c: 'train'; e: number; i: string }
  | { c: 'cancel'; e: number; n: number }
  | { c: 'rally'; e: number; x: number; y: number; id?: number }
  | { c: 'del'; u: number[] }
  | { c: 'gift'; to: number; r: Res; n: number }
  | { c: 'resign' } | { c: 'ai'; lvl: number };
export type Ev = { t: string; x?: number; y?: number; a?: number; b?: number; o?: number; i?: string; x2?: number; y2?: number };
export interface PCmd { p: number; c: Cmd }

export const MAXPOP = 120;
export const TIJ = 2400;
export function tideLevel(tick: number) {
  const p = (tick % TIJ) / TIJ;
  if (p < 0.42) return 0; if (p < 0.5) return (p - 0.42) / 0.08; if (p < 0.92) return 1; return 1 - (p - 0.92) / 0.08;
}
export const isUnit = (k: string) => k in UNITS;
export const isBuild = (k: string) => k in BUILDS;
export const sizeOf = (k: string) => (k in BUILDS ? BUILDS[k].size : 1);

export function costOf(p: PlayerCfg, i: string): Cost {
  const c = (UNITS[i] ?? BUILDS[i] ?? TECHS[i]).cost, m = VOLKEN[p.volk].goedkoop?.[i];
  if (!m) return c; const o: Cost = {}; for (const r of RES) if (c[r]) o[r] = Math.round(c[r]! * m); return o;
}
export const canPay = (p: Player, c: Cost) => RES.every(r => p.res[r] >= (c[r] ?? 0));
export function maxHp(p: Player | undefined, k: string) {
  if (k in BUILDS) return Math.round(BUILDS[k].hp * (p ? VOLKEN[p.volk].hp ?? 1 : 1));
  const u = UNITS[k]; return Math.round(u.hp * (p?.up.pantser2 && u.cls !== 'burger' ? 1.1 : 1) + (u.cls === 'burger' && p ? (p.age - 1) * 5 : 0));
}
export const atkOf = (p: Player, k: string) => {
  const u = UNITS[k]; if (!u) return BUILDS[k].atk! + (p.age - 1) * 2;
  return u.atk + (u.cls === 'burger' || u.cls === 'tuig' ? 0 : (p.up.wapen1 ? 1 : 0) + (p.up.wapen2 ? 2 : 0));
};
export const armOf = (p: Player, k: string, ranged: boolean) => {
  const u = UNITS[k]; if (!u) return BUILDS[k].arm + (ranged ? 2 : 0);
  return (ranged ? u.parm : u.arm) + (u.cls === 'burger' ? 0 : (p.up.pantser1 ? 1 : 0) + (p.up.pantser2 ? 1 : 0));
};
export const rangeOf = (p: Player, k: string) => {
  const u = UNITS[k]; if (!u) return BUILDS[k].range ?? 0;
  return u.range + (u.cls === 'schut' ? VOLKEN[p.volk].range ?? 0 : 0);
};
export const capOf = (p: Player) => 10 + (p.up.juk ? 6 : 0);
/** Kan speler dit item nu starten (los van kosten)? Geeft reden terug of ''. */
export function blockedBy(p: Player, i: string): string {
  const d = UNITS[i] ?? BUILDS[i] ?? TECHS[i]; if (!d) return '?';
  if (d.age > p.age) return d.age === 2 ? 'Pas in de Kleitijd' : 'Pas in de Zouttijd';
  if (i in TECHS) { if (p.up[i]) return 'Klaar'; const r = TECHS[i].req; if (r && !p.up[r]) return 'Eerst ' + TECHS[r].naam; }
  return '';
}

export class Sim implements Grid {
  s!: State; map!: GameMap; byId = new Map<number, Ent>(); block!: Int32Array; gate!: Int8Array; n = 0;
  ev: Ev[] = []; blds: Ent[] = []; ress: Ent[] = []; units: Ent[] = []; cells: Ent[][] = []; cw = 0; high = false; budget = 0;

  constructor(set: Settings | null, snap?: State) {
    if (snap) { this.load(snap); return; }
    const P = set!.players, n = mapSize(P.length);
    this.s = {
      tick: 0, rng: set!.seed | 0, nextId: 1, seed: set!.seed, n, winner: -1, ents: [],
      players: P.map(p => ({ ...p, res: { f: 250, w: 250, c: 100, s: 50 }, age: 1, up: {}, dead: false, pop: 0, cap: 0, aw: 0, golf: 0, found: [], sc: 0, si: 0, stat: { col: 0, kill: 0, lost: 0, built: 0, peak: 0 } })),
    };
    this.map = genMap(set!.seed, n, P.length); this.n = n; this.caches();
    for (const [k, x, y] of this.map.res) this.add({ id: 0, k, o: -1, x, y, hp: 1, amt: RESKIND[k].amt });
    P.forEach((_, p) => {
      const [x, y] = this.map.spawns[p];
      const t = this.add({ id: 0, k: 'terp', o: p, x: x - 1, y: y - 1, hp: maxHp(this.s.players[p], 'terp'), prog: BUILDS.terp.time, q: [] });
      for (let i = 0; i < 5; i++) this.spawn('dorpeling', p, t);
    });
    this.scan();
  }
  load(s: State) { this.s = s; this.n = s.n; this.map = genMap(s.seed, s.n, s.players.length); this.caches(); for (const e of s.ents) { this.byId.set(e.id, e); this.occupy(e, true); } this.scan(); }
  private caches() { const m = this.n * this.n; this.byId.clear(); this.block = new Int32Array(m); this.gate = new Int8Array(m); this.cw = Math.ceil(this.n / 4); this.cells = Array.from({ length: this.cw * this.cw }, () => []); }
  snapshot(): string { return JSON.stringify(this.s); }
  hash(): number {
    let h = this.s.tick ^ this.s.rng; const mix = (v: number) => { h = Math.imul(h ^ (v | 0), 16777619); };
    for (const e of this.s.ents) if (e.o >= 0) { mix(e.id); mix(e.x * 1024); mix(e.y * 1024); mix(e.hp * 16); }
    for (const p of this.s.players) for (const r of RES) mix(p.res[r] * 16);
    return h >>> 0;
  }
  rnd() { let a = (this.s.rng = (this.s.rng + 0x6d2b79f5) | 0); a = Math.imul(a ^ (a >>> 15), 1 | a); a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a; return ((a ^ (a >>> 14)) >>> 0) / 4294967296; }

  // ---- raster
  pass(i: number, team: number) {
    if (this.map.t[i] === DIEP) return false; if (this.block[i] === 0) return true;
    const g = this.gate[i]; return g > 0 && this.s.players[g - 1].team === team;
  }
  cost(i: number) { return this.map.t[i] === PLAAT ? (this.high ? 3 : 1.15) : 1; }
  occupy(e: Ent, on: boolean) {
    if (isUnit(e.k)) return; const d = BUILDS[e.k]; if (d?.walk) return; const s = sizeOf(e.k);
    for (let y = e.y; y < e.y + s; y++) for (let x = e.x; x < e.x + s; x++) { const i = y * this.n + x; this.block[i] = on ? e.id : 0; this.gate[i] = on && e.k === 'poort' && e.prog! >= d.time ? e.o + 1 : 0; }
  }
  add(e: Ent) { e.id = this.s.nextId++; this.s.ents.push(e); this.byId.set(e.id, e); this.occupy(e, true); return e; }
  freeNear(x: number, y: number, team: number): [number, number] {
    const X = Math.floor(x), Y = Math.floor(y);
    for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const a = X + dx, b = Y + dy;
      if (a >= 0 && b >= 0 && a < this.n && b < this.n && this.pass(b * this.n + a, team)) return [a + 0.5, b + 0.5];
    }
    return [x, y];
  }
  spawn(k: string, o: number, b: Ent) {
    const s = sizeOf(b.k), team = this.s.players[o].team, tx = b.rx ?? b.x + s / 2, ty = b.ry ?? b.y + s + 2;
    let bx = 0, by = 0, bd = 1e9; // vrije rand-tegel het dichtst bij het verzamelpunt
    for (let y = b.y - 1; y <= b.y + s; y++) for (let x = b.x - 1; x <= b.x + s; x++) {
      if (x >= b.x && y >= b.y && x < b.x + s && y < b.y + s) continue;
      if (x < 0 || y < 0 || x >= this.n || y >= this.n || !this.pass(y * this.n + x, team)) continue;
      const d = (x + 0.5 - tx) * (x + 0.5 - tx) + (y + 0.5 - ty) * (y + 0.5 - ty); if (d < bd) { bd = d; bx = x + 0.5; by = y + 0.5; }
    }
    if (bd === 1e9) [bx, by] = this.freeNear(b.x, b.y, team);
    const p = this.s.players[o], u = this.add({ id: 0, k, o, x: bx + (this.rnd() - 0.5) * 0.5, y: by + (this.rnd() - 0.5) * 0.5, hp: maxHp(p, k), ord: null, oq: [], path: [], cd: 0, carry: 0, fail: 0 });
    if (b.rx !== undefined) {
      const t = b.rid ? this.byId.get(b.rid) : undefined; const o2 = t && this.smart(u, t);
      u.ord = o2 || { t: 'move', x: b.rx, y: b.ry! };
    }
    return u;
  }
  scan() {
    this.blds.length = this.ress.length = this.units.length = 0; for (const c of this.cells) c.length = 0;
    for (const p of this.s.players) { p.pop = 0; p.cap = 0; }
    for (const e of this.s.ents) {
      if (e.amt !== undefined) this.ress.push(e);
      else if (isUnit(e.k)) { this.units.push(e); this.s.players[e.o].pop++; this.cells[(Math.floor(e.y) >> 2) * this.cw + (Math.floor(e.x) >> 2)].push(e); }
      else { this.blds.push(e); if (this.built(e)) this.s.players[e.o].cap += BUILDS[e.k].pop ?? 0; }
    }
    for (const p of this.s.players) { p.cap = Math.min(MAXPOP, p.cap); p.stat.peak = Math.max(p.stat.peak, p.pop); }
  }
  built(e: Ent) { return e.prog! >= BUILDS[e.k].time; }
  enemy(a: number, b: number) { return a >= 0 && b >= 0 && this.s.players[a].team !== this.s.players[b].team; }
  /** Afstand van punt naar (rand van) entiteit. */
  dist(x: number, y: number, e: Ent) {
    if (isUnit(e.k)) { const dx = x - e.x, dy = y - e.y; return Math.max(0, Math.sqrt(dx * dx + dy * dy) - 0.6); }
    const s = sizeOf(e.k), dx = Math.max(e.x - x, 0, x - e.x - s), dy = Math.max(e.y - y, 0, y - e.y - s); return Math.sqrt(dx * dx + dy * dy);
  }
  nearUnits(x: number, y: number, r: number, f: (u: Ent) => void) {
    const c = this.cw, x0 = Math.max(0, Math.floor((x - r) / 4)), x1 = Math.min(c - 1, Math.floor((x + r) / 4)), y0 = Math.max(0, Math.floor((y - r) / 4)), y1 = Math.min(c - 1, Math.floor((y + r) / 4));
    for (let b = y0; b <= y1; b++) for (let a = x0; a <= x1; a++) for (const u of this.cells[b * c + a]) if (u.hp > 0) f(u);
  }

  // ---- opdrachten
  smart(u: Ent, t: Ent): Order | null {
    const v = u.k === 'dorpeling';
    if (t.amt !== undefined) return v ? { t: 'gat', id: t.id, k: t.k } : { t: 'move', x: t.x + 0.5, y: t.y + 0.5 };
    if (this.enemy(u.o, t.o)) return { t: 'atk', id: t.id };
    if (v && t.o === u.o && isBuild(t.k)) {
      if (!this.built(t)) return { t: 'bld', id: t.id };
      if (t.k === 'akker') return { t: 'gat', id: t.id, k: 'akker' };
      if (BUILDS[t.k].drop && u.carry! > 0) return { t: 'gat', id: 0, k: u.ct === 'w' ? 'boom' : u.ct === 'c' ? 'klei' : u.ct === 's' ? 'zout' : 'braam', r: 1 };
      if (t.hp < maxHp(this.s.players[t.o], t.k)) return { t: 'bld', id: t.id };
    }
    return { t: 'move', x: isUnit(t.k) ? t.x : t.x + sizeOf(t.k) / 2, y: isUnit(t.k) ? t.y : t.y + sizeOf(t.k) + 0.6 };
  }
  give(u: Ent, o: Order | null, q?: number) {
    if (q && u.ord) { if (u.oq!.length < 30 && o) u.oq!.push(o); return; }
    u.ord = o; u.oq = []; u.path = []; u.pk = undefined; u.fail = 0;
  }
  next(u: Ent) { u.ord = u.oq!.shift() ?? null; u.path = []; u.pk = undefined; u.fail = 0; }
  canPlace(p: number, k: string, x: number, y: number) {
    const d = BUILDS[k]; if (!d) return false;
    for (let b = y; b < y + d.size; b++) for (let a = x; a < x + d.size; a++) {
      if (a < 1 || b < 1 || a >= this.n - 1 || b >= this.n - 1) return false; const i = b * this.n + a, t = this.map.t[i];
      if (this.block[i] || t === DIEP || (d.water ? t !== PLAAT : t === PLAAT)) return false;
    }
    for (const e of this.blds) { const s = sizeOf(e.k); if (BUILDS[e.k].walk && x < e.x + s && x + d.size > e.x && y < e.y + s && y + d.size > e.y) return false; }
    return true;
  }
  apply(p: number, c: Cmd) {
    const P = this.s.players[p]; if (!P || P.dead || this.s.winner >= 0) return;
    const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
    const inb = (v: number) => Math.min(this.n - 1.01, Math.max(1.01, v));
    const us = (l: unknown) => { const o: Ent[] = []; if (Array.isArray(l)) for (const i of l.slice(0, 200)) { const e = this.byId.get(i); if (e && e.o === p && e.hp > 0 && isUnit(e.k) && !o.includes(e)) o.push(e); } return o; };
    const own = (i: number) => { const e = this.byId.get(i); return e && e.o === p && e.hp > 0 && isBuild(e.k) ? e : undefined; };
    switch (c.c) {
      case 'move': case 'amove': {
        if (!num(c.x) || !num(c.y)) return; const l = us(c.u), side = Math.ceil(Math.sqrt(l.length));
        l.forEach((u, i) => {
          let x = c.x, y = c.y; if (l.length > 1) { x += ((i % side) - (side - 1) / 2) * 0.75; y += (Math.floor(i / side) - (side - 1) / 2) * 0.75; }
          x = inb(x); y = inb(y); if (!this.pass(Math.floor(y) * this.n + Math.floor(x), P.team)) { x = inb(c.x); y = inb(c.y); }
          this.give(u, { t: c.c, x, y }, c.q);
        }); break;
      }
      case 'act': {
        const t = this.byId.get(c.id); if (!t || t.hp <= 0) return; const l = us(c.u);
        l.forEach((u, i) => { let o = this.smart(u, t); if (i && o?.t === 'gat' && o.k !== 'akker' && !o.r) { const a = this.nearRes(t.k, t.x, t.y, 6, i % 6); if (a) o = { ...o, id: a.id }; } if (u !== t) this.give(u, o, c.q); }); break;
      }
      case 'stop': us(c.u).forEach(u => this.give(u, null)); break;
      case 'build': {
        const d = Object.hasOwn(BUILDS, c.b) ? BUILDS[c.b] : undefined; if (!d || !Number.isInteger(c.x) || !Number.isInteger(c.y) || blockedBy(P, c.b)) return;
        const l = us(c.u).filter(u => u.k === 'dorpeling'); if (!l.length || !this.canPlace(p, c.b, c.x, c.y)) return;
        const co = costOf(P, c.b); if (!canPay(P, co)) return; this.pay(P, co, -1);
        const e = this.add({ id: 0, k: c.b, o: p, x: c.x, y: c.y, hp: 1, prog: 0, q: [] }); this.blds.push(e);
        l.forEach(u => this.give(u, { t: 'bld', id: e.id }, c.q)); this.ev.push({ t: 'plaats', x: c.x, y: c.y, o: p }); break;
      }
      case 'train': {
        const e = own(c.e); if (!e || !this.built(e) || e.q!.length >= 8) return;
        const d = Object.hasOwn(UNITS, c.i) ? UNITS[c.i] : Object.hasOwn(TECHS, c.i) ? TECHS[c.i] : undefined; if (!d || d.at !== e.k || blockedBy(P, c.i)) return;
        if (c.i in TECHS && this.blds.some(b => b.o === p && b.q!.some(q => q.i === c.i))) return;
        const co = costOf(P, c.i); if (!canPay(P, co)) return; this.pay(P, co, -1); e.q!.push({ i: c.i, t: 0 }); break;
      }
      case 'cancel': { const e = own(c.e); if (!e || !Number.isInteger(c.n) || !e.q![c.n]) return; this.pay(P, costOf(P, e.q!.splice(c.n, 1)[0].i), 1); break; }
      case 'rally': { const e = own(c.e); if (!e || !num(c.x) || !num(c.y)) return; e.rx = inb(c.x); e.ry = inb(c.y); e.rid = num(c.id) ? c.id : 0; break; }
      case 'del': if (Array.isArray(c.u)) for (const i of c.u.slice(0, 200)) { const e = this.byId.get(i); if (e && e.o === p) { if (isBuild(e.k) && !this.built(e)) this.pay(P, costOf(P, e.k), 1); e.hp = 0; } } break;
      case 'gift': {
        const T = this.s.players[c.to]; if (!T || T === P || T.dead || T.team !== P.team || !RES.includes(c.r) || !num(c.n) || c.n <= 0) return;
        const n = Math.min(Math.floor(c.n), Math.floor(P.res[c.r])); P.res[c.r] -= n; T.res[c.r] += n; this.ev.push({ t: 'gift', a: p, o: c.to, i: c.r, x: n }); break;
      }
      case 'resign': this.defeat(p); break;
      case 'ai': if (num(c.lvl)) { P.ai = Math.max(0, Math.min(3, Math.floor(c.lvl))); P.aw = Math.max(P.aw, this.s.tick + 1200); } break;
    }
  }
  pay(p: Player, c: Cost, m: number) { for (const r of RES) if (c[r]) p.res[r] += m * c[r]!; }

  // ---- zoeken
  nearRes(k: string, x: number, y: number, r: number, skip = 0): Ent | null {
    const l: [number, Ent][] = [];
    for (const e of this.ress) {
      if (e.k !== k || e.hp <= 0) continue; const dx = e.x + 0.5 - x, dy = e.y + 0.5 - y, d = dx * dx + dy * dy; if (d > r * r) continue;
      let open = false; for (let b = -1; b <= 1 && !open; b++) for (let a = -1; a <= 1; a++) { const X = e.x + a, Y = e.y + b; if (X >= 0 && Y >= 0 && X < this.n && Y < this.n && this.pass(Y * this.n + X, -9)) { open = true; break; } }
      if (open) l.push([d, e]);
    }
    if (!l.length) return null; l.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id); return l[Math.min(skip, l.length - 1)][1];
  }
  nearBuild(p: number, x: number, y: number, f: (e: Ent) => boolean, r = 1e9): Ent | null {
    let b: Ent | null = null, bd = r; for (const e of this.blds) if (e.o === p && e.hp > 0 && f(e)) { const d = this.dist(x, y, e); if (d < bd) { bd = d; b = e; } } return b;
  }
  farmFree(f: Ent, u: Ent) { if (!f.w || f.w === u.id) return true; const w = this.byId.get(f.w); return !w || w.hp <= 0 || w.ord?.id !== f.id; }
  acquire(e: Ent, x: number, y: number, r: number, min = 0, builds = true): Ent | null {
    let b: Ent | null = null, bd = 1e9; const ram = e.k === 'ram';
    if (!ram) this.nearUnits(x, y, r + 1, u => { if (!this.enemy(e.o, u.o)) return; const d = this.dist(x, y, u); if (d > r || d < min) return; const s = d + (u.k === 'dorpeling' ? 1.5 : u.k === 'ram' ? 1 : 0); if (s < bd) { bd = s; b = u; } });
    if (b || !builds) return b;
    for (const t of this.blds) if (t.hp > 0 && this.enemy(e.o, t.o)) { const d = this.dist(x, y, t); if (d > r || d < min) continue; const s = d + (t.k === 'palissade' ? 6 : BUILDS[t.k].atk ? -1 : 0); if (s < bd) { bd = s; b = t; } }
    return b;
  }

  // ---- beweging: 0 onderweg, 1 route op
  goTo(u: Ent, x0: number, y0: number, x1: number, y1: number, reach: number, fx?: number, fy?: number) {
    const key = x0 + y0 * 256 + reach * 65536 + (x1 - x0) * 131072;
    if (u.pk !== key) {
      if (this.budget <= 0) return 0; this.budget--;
      u.path = findPath(this, u.x, u.y, x0, y0, x1, y1, reach, this.s.players[u.o].team); u.pk = key;
      if (fx !== undefined && u.path.length) { const l = u.path.length; if (Math.floor(u.path[l - 2]) === x0 && Math.floor(u.path[l - 1]) === y0) { u.path[l - 2] = fx; u.path[l - 1] = fy!; } }
    }
    const P = u.path!; if (!P.length) return 1;
    const pl = this.s.players[u.o], V = VOLKEN[pl.volk], d = UNITS[u.k]; let sp = d.speed / 10; if (d.cls === 'burger') sp *= V.burgerSnel ?? 1;
    const here = Math.floor(u.y) * this.n + Math.floor(u.x); if (this.high && !V.tij && this.map.t[here] === PLAAT) sp *= 0.35;
    let x = u.x, y = u.y;
    while (sp > 0 && P.length) {
      const dx = P[0] - x, dy = P[1] - y, l = Math.sqrt(dx * dx + dy * dy);
      if (l <= sp) { x = P[0]; y = P[1]; sp -= l; P.splice(0, 2); } else { x += (dx / l) * sp; y += (dy / l) * sp; sp = 0; }
    }
    const to = Math.floor(y) * this.n + Math.floor(x);
    if (to !== here && !this.pass(to, pl.team) && this.pass(here, pl.team)) { u.pk = undefined; u.path = []; if (++u.fail! > 12) { u.fail = 0; return 1; } return 0; }
    u.x = x; u.y = y; u.st = this.s.tick; return P.length ? 0 : 1;
  }
  goEnt(u: Ent, e: Ent) { const s = sizeOf(e.k), x = Math.floor(e.x), y = Math.floor(e.y); return this.goTo(u, x, y, x + s - 1, y + s - 1, 1); }

  hurt(from: Ent, t: Ent, mul = 1) {
    if (t.hp <= 0) return; const A = this.s.players[from.o], T = this.s.players[t.o], fu = UNITS[from.k], ranged = fu ? fu.range > 1 : true;
    const cls = isBuild(t.k) ? 'gebouw' : UNITS[t.k].cls; let d = atkOf(A, from.k) * (fu?.bonus?.[cls] ?? 1);
    if (cls === 'gebouw' && fu && fu.cls !== 'tuig') d *= ranged ? 0.35 : 0.75;
    d = Math.max(1, d - armOf(T, t.k, ranged)) * mul; t.hp -= d; t.hit = this.s.tick;
    if (t.hp <= 0) { A.stat.kill++; T.stat.lost++; }
    else if (isUnit(t.k) && !t.ord && isUnit(from.k)) t.ord = { t: 'atk', id: from.id, auto: 1 };
    if ((this.s.tick + t.id) % 10 === 0 || t.hp <= 0) this.ev.push({ t: 'alarm', x: t.x, y: t.y, o: t.o });
  }
  strike(e: Ent, t: Ent) {
    const d = UNITS[e.k]; e.cd = d ? d.cd : 18; const s = isUnit(t.k) ? 0 : sizeOf(t.k) / 2;
    const ranged = !d || d.range > 1; this.ev.push({ t: ranged ? 'schot' : 'slag', a: e.id, b: t.id, i: e.k, x: t.x + s, y: t.y + s, o: e.o, x2: isUnit(e.k) ? e.x : e.x + sizeOf(e.k) / 2, y2: isUnit(e.k) ? e.y : e.y + sizeOf(e.k) / 2 });
    this.hurt(e, t);
    if (d?.splash) this.nearUnits(t.x, t.y, d.splash, u => { if (u !== t && this.enemy(e.o, u.o)) { const dx = u.x - t.x, dy = u.y - t.y; if (dx * dx + dy * dy < d.splash! * d.splash!) this.hurt(e, u, 0.6); } });
  }
  /** Vecht met t. Geeft false als het doel onbereikbaar is. */
  fight(u: Ent, t: Ent): boolean {
    const d = UNITS[u.k], r = Math.max(isUnit(t.k) ? 0.35 : 0.95, rangeOf(this.s.players[u.o], u.k)), q = this.dist(u.x, u.y, t);
    if (q <= r && (q >= (d.minr ?? 0) || !isUnit(t.k))) { u.path = []; u.pk = undefined; u.fail = 0; if (u.cd! <= 0) this.strike(u, t); return true; }
    if (q < (d.minr ?? 0)) return true;
    if (this.goEnt(u, t)) {
      if (isUnit(t.k) && q < 1.6) { // laatste stukje zonder routezoeker
        const dx = t.x - u.x, dy = t.y - u.y, l = Math.sqrt(dx * dx + dy * dy) || 1, x = u.x + (dx / l) * 0.12, y = u.y + (dy / l) * 0.12;
        if (this.pass(Math.floor(y) * this.n + Math.floor(x), this.s.players[u.o].team)) { u.x = x; u.y = y; } u.pk = undefined; return ++u.fail! < 40;
      }
      u.pk = undefined; return ++u.fail! < 4;
    }
    return true;
  }

  unit(u: Ent) {
    const p = this.s.players[u.o], o = u.ord, T = this.s.tick; if (u.cd! > 0) u.cd!--;
    const mil = u.k !== 'dorpeling';
    if (!o) { if (mil && (T + u.id) % 5 === 0) { const t = this.acquire(u, u.x, u.y, Math.max(6, rangeOf(p, u.k) + 1)); if (t) u.ord = { t: 'atk', id: t.id, auto: 1 }; } return; }
    switch (o.t) {
      case 'move': if (this.goTo(u, Math.floor(o.x!), Math.floor(o.y!), Math.floor(o.x!), Math.floor(o.y!), 0, o.x, o.y)) this.next(u); return;
      case 'amove': {
        let t = o.sub ? this.byId.get(o.sub) : undefined; if (t && t.hp <= 0) t = undefined;
        if ((T + u.id) % 5 === 0 && (!t || isBuild(t.k))) { const a = mil ? this.acquire(u, u.x, u.y, 7) : null; if (a && a !== t) { t = a; u.pk = undefined; } }
        const had = o.sub; o.sub = t?.id; if (t) { if (!this.fight(u, t)) { const w = this.wall(u); if (w) this.fight(u, w); else { o.sub = 0; u.fail = 0; } } return; }
        if (had) u.pk = undefined;
        if (this.goTo(u, Math.floor(o.x!), Math.floor(o.y!), Math.floor(o.x!), Math.floor(o.y!), 0, o.x, o.y)) { const w = this.wall(u); if (w) o.sub = w.id; else this.next(u); } return;
      }
      case 'atk': {
        const t = this.byId.get(o.id!); if (!t || t.hp <= 0 || !this.enemy(u.o, t.o)) { this.next(u); return; }
        if (o.auto && this.dist(u.x, u.y, t) > 12) { this.next(u); return; }
        if (o.auto && isBuild(t.k) && (T + u.id) % 5 === 0) { const a = this.acquire(u, u.x, u.y, 6, 0, false); if (a) { o.id = a.id; u.pk = undefined; } }
        if (!this.fight(u, t)) { const w = this.wall(u); if (w && w !== t) { u.oq!.unshift(o); u.ord = { t: 'atk', id: w.id }; u.fail = 0; u.pk = undefined; } else this.next(u); } return;
      }
      case 'gat': this.gather(u, o, p); return;
      case 'bld': {
        const t = this.byId.get(o.id!); if (!t || t.hp <= 0) { this.next(u); return; }
        const d = BUILDS[t.k], walk = d.walk; if (this.dist(u.x, u.y, t) > 0.95) { if (this.goEnt(u, t) && this.dist(u.x, u.y, t) > 0.95 && (u.pk = undefined, ++u.fail! > 3)) this.next(u); return; }
        u.path = []; u.pk = undefined; u.st = -T; const m = maxHp(p, t.k);
        if (!this.built(t)) {
          t.prog!++; t.hp = Math.min(m, t.hp + m / d.time);
          if ((T + u.id) % 8 === 0) this.ev.push({ t: 'klop', x: u.x, y: u.y, o: u.o });
          if (this.built(t)) { p.stat.built++; this.occupy(t, true); this.ev.push({ t: 'klaar', x: t.x, y: t.y, o: u.o, i: t.k }); if (!walk && t.k !== 'poort') this.eject(t); }
        } else if (t.hp < m) t.hp = Math.min(m, t.hp + m / d.time / 2);
        else {
          if (u.oq!.length) { this.next(u); return; }
          if (t.k === 'akker') { u.ord = { t: 'gat', id: t.id, k: 'akker' }; return; }
          const nb = this.nearBuild(u.o, u.x, u.y, e => !this.built(e), 9); if (nb) { u.ord = { t: 'bld', id: nb.id }; return; }
          if (t.k === 'schuur') { let b: Ent | null = null, bd = 1e9; for (const k in RESKIND) { const r = this.nearRes(k, u.x, u.y, 7); if (r && this.dist(u.x, u.y, r) < bd) { bd = this.dist(u.x, u.y, r); b = r; } } if (b) { u.ord = { t: 'gat', id: b.id, k: b.k }; return; } }
          this.next(u);
        }
      }
    }
  }
  wall(u: Ent) { let b: Ent | null = null, bd = 3; for (const e of this.blds) if (e.hp > 0 && this.enemy(u.o, e.o)) { const d = this.dist(u.x, u.y, e); if (d < bd) { bd = d; b = e; } } return b; }
  eject(b: Ent) { const s = sizeOf(b.k); this.nearUnits(b.x + s / 2, b.y + s / 2, s, u => { if (u.x >= b.x && u.y >= b.y && u.x < b.x + s && u.y < b.y + s) { [u.x, u.y] = this.freeNear(u.x, u.y, this.s.players[u.o].team); u.pk = undefined; } }); }

  gather(u: Ent, o: Order, p: Player) {
    const farm = o.k === 'akker', r: Res = farm ? 'f' : RESKIND[o.k!].r;
    if (o.r) {
      const d = this.nearBuild(u.o, u.x, u.y, e => !!BUILDS[e.k].drop && this.built(e)); if (!d) { this.next(u); return; }
      if (this.dist(u.x, u.y, d) <= 0.95) {
        p.res[u.ct!] += u.carry!; p.stat.col += u.carry!; u.carry = 0; o.r = 0; u.pk = undefined; u.fail = 0; if (u.oq!.length) this.next(u);
      } else if (this.goEnt(u, d)) { u.pk = undefined; if (++u.fail! > 5) this.next(u); }
      return;
    }
    if (u.carry! >= capOf(p) && u.ct === r) { o.r = 1; u.pk = undefined; return; }
    let t = this.byId.get(o.id!);
    if (!t || t.hp <= 0 || (farm && !this.farmFree(t, u))) {
      const a = farm ? this.nearBuild(u.o, u.x, u.y, e => e.k === 'akker' && this.built(e) && this.farmFree(e, u), 14) : this.nearRes(o.k!, u.x, u.y, 13);
      if (a) { o.id = a.id; t = a; u.pk = undefined; }
      else if (!farm && o.k === 'braam') { const f = this.nearBuild(u.o, u.x, u.y, e => e.k === 'akker' && this.built(e) && this.farmFree(e, u), 14); if (f) { o.k = 'akker'; o.id = f.id; u.pk = undefined; } else if (u.carry! > 0) o.r = 1; else this.next(u); return; }
      else { if (u.carry! > 0 && u.ct === r) { o.r = 1; u.oq!.unshift({ t: 'move', x: u.x, y: u.y }); } else this.next(u); return; }
    }
    if (farm) t.w = u.id;
    const dd = this.dist(u.x, u.y, t);
    if (farm ? dd > 0.01 || (u.path!.length && u.pk !== undefined) : dd > 0.95) {
      const a = farm ? this.goTo(u, t.x + (u.id % 2), t.y + ((u.id >> 1) % 2), t.x + (u.id % 2), t.y + ((u.id >> 1) % 2), 0) : this.goEnt(u, t);
      if (a && !(farm && this.dist(u.x, u.y, t) <= 0.01) && this.dist(u.x, u.y, t) > 0.95) { u.pk = undefined; const alt = farm ? null : this.nearRes(o.k!, u.x, u.y, 13, u.fail!); if (++u.fail! > 5 || !alt) this.next(u); else o.id = alt.id; }
      return;
    }
    u.path = []; u.pk = undefined; u.fail = 0; u.st = -this.s.tick; if (u.ct !== r) { u.ct = r; u.carry = 0; }
    let v = farm ? 0.062 : r === 'f' ? 0.085 : r === 'w' ? 0.075 : 0.07;
    v *= (VOLKEN[p.volk].gather?.[r] ?? 1) * (r === 'f' && p.up.sikkel ? 1.2 : 1) * (r === 'w' && p.up.dissel ? 1.2 : 1) * ((r === 'c' || r === 's') && p.up.spade ? 1.25 : 1);
    if (p.ai === 1) v *= 0.8; else if (p.ai === 3) v *= 1.25;
    if (!farm) { v = Math.min(v, t.amt!); t.amt! -= v; if (t.amt! <= 0.0001) t.hp = 0; }
    u.carry = Math.min(capOf(p), u.carry! + v);
    if ((this.s.tick + u.id * 3) % 12 === 0) this.ev.push({ t: r === 'w' ? 'hak' : r === 'f' ? 'pluk' : 'graaf', x: t.x + 0.5, y: t.y + 0.5, o: u.o });
  }

  building(b: Ent) {
    const p = this.s.players[b.o], d = BUILDS[b.k]; if (!this.built(b)) return; if (b.cd! > 0) b.cd!--;
    if (d.atk && !(b.cd! > 0) && (this.s.tick + b.id) % 4 === 0) { const s = d.size / 2, t = this.acquire(b, b.x + s, b.y + s, d.range! + s, 0, false); if (t) this.strike(b, t); }
    if (b.k === 'fuik' && this.high) { const v = 0.055 * (VOLKEN[p.volk].fuik ?? 1); p.res.f += v; p.stat.col += v; }
    if (b.k === 'baken') { b.bt = (b.bt ?? 0) + 1; if (b.bt === 1) this.ev.push({ t: 'baken', o: b.o, x: b.x, y: b.y }); if (b.bt >= BAKEN_TICKS) this.win(p.team); }
    const q = b.q![0]; if (!q) return; const u = UNITS[q.i], time = (u ?? TECHS[q.i]).time;
    if (q.t < time) q.t += p.ai === 3 ? 1.15 : 1;
    if (q.t >= time) {
      if (u) { if (p.pop >= p.cap) return; p.pop++; this.spawn(q.i, b.o, b); this.ev.push({ t: 'eenheid', o: b.o, i: q.i, x: b.x, y: b.y }); }
      else {
        const old = this.units.filter(e => e.o === b.o).map(e => [e, maxHp(p, e.k)] as const); p.up[q.i] = 1; if (q.i === 'tijd2') p.age = 2; if (q.i === 'tijd3') p.age = 3;
        for (const [e, m] of old) e.hp += maxHp(p, e.k) - m;
        this.ev.push({ t: q.i.startsWith('tijd') ? 'tijdperk' : 'onderzoek', o: b.o, i: q.i, x: b.x, y: b.y });
      }
      b.q!.shift();
    }
  }
  separate() {
    for (const u of this.units) {
      if (u.hp <= 0) continue; let px = 0, py = 0; const still = u.st !== undefined && u.st < 0 && u.st === -this.s.tick;
      if (still) continue;
      this.nearUnits(u.x, u.y, 0.5, v => {
        if (v === u) return; let dx = u.x - v.x, dy = u.y - v.y, d2 = dx * dx + dy * dy; if (d2 >= 0.2) return;
        if (d2 < 0.0004) { dx = u.id < v.id ? 0.02 : -0.02; dy = (u.id % 3 - 1) * 0.02; d2 = dx * dx + dy * dy; } const d = Math.sqrt(d2); const m = (0.447 - d) * 0.22; px += (dx / d) * m; py += (dy / d) * m;
      });
      if (px || py) { px = Math.max(-0.12, Math.min(0.12, px)); py = Math.max(-0.12, Math.min(0.12, py)); const x = u.x + px, y = u.y + py; if (this.pass(Math.floor(y) * this.n + Math.floor(x), this.s.players[u.o].team)) { u.x = x; u.y = y; } }
    }
  }
  defeat(p: number) { const P = this.s.players[p]; if (P.dead) return; P.dead = true; for (const e of this.s.ents) if (e.o === p) e.hp = 0; this.ev.push({ t: 'verslagen', o: p }); }
  win(team: number) { if (this.s.winner < 0) { this.s.winner = team; this.ev.push({ t: 'einde', o: team }); } }

  step(cmds: PCmd[]) {
    const s = this.s; s.tick++; this.ev = []; this.high = tideLevel(s.tick) > 0.5; this.budget = 14;
    if (s.tick % TIJ === Math.floor(TIJ * 0.42) || s.tick % TIJ === Math.floor(TIJ * 0.92)) this.ev.push({ t: 'tij', i: s.tick % TIJ < TIJ / 2 ? 'vloed' : 'eb' });
    for (const c of cmds) this.apply(c.p, c.c);
    if (s.winner < 0) s.players.forEach((p, i) => { if (p.ai && !p.dead && (s.tick + i * 3) % 10 === 0) think(this, i); });
    // Wisselende volgorde, zodat niemand structureel voorgaat bij het routebudget.
    const U = this.units, m = U.length, o0 = m ? (s.tick * 17) % m : 0; for (let i = 0; i < m; i++) { const u = U[(i + o0) % m]; if (u.hp > 0) this.unit(u); }
    for (const b of this.blds) if (b.hp > 0) this.building(b);
    this.separate();
    let dead = false; for (const e of s.ents) if (e.hp <= 0) { dead = true; this.byId.delete(e.id); this.occupy(e, false); if (e.o >= 0) this.ev.push({ t: 'dood', x: isUnit(e.k) ? e.x : e.x + sizeOf(e.k) / 2, y: isUnit(e.k) ? e.y : e.y + sizeOf(e.k) / 2, o: e.o, i: e.k }); }
    if (dead) s.ents = s.ents.filter(e => e.hp > 0);
    this.scan();
    if (s.tick % 10 === 0 && s.winner < 0) {
      s.players.forEach((p, i) => { if (!p.dead && !this.units.some(u => u.o === i && u.k === 'dorpeling') && !this.blds.some(b => b.o === i && (b.k === 'terp' || BUILDS[b.k].size === 3)) && !this.units.some(u => u.o === i)) this.defeat(i); });
      const T = new Set(s.players.filter(p => !p.dead).map(p => p.team)); if (T.size === 1 && s.players.length > 1) this.win([...T][0]);
    }
  }
}
