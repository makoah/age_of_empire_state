import { describe, expect, it } from 'vitest';
import { Sim, Settings, PCmd, tideLevel } from '../src/sim/sim';
import { genMap, mapSize, DIEP } from '../src/sim/map';
import { findPath } from '../src/sim/path';

const cfg = (n: number, ai: number, seed = 42): Settings => ({ seed, speed: 1, players: Array.from({ length: n }, (_, i) => ({ naam: 'S' + i, volk: ['veen', 'duin', 'rivier', 'heide'][i % 4], kleur: i, team: i, ai })) });
const run = (s: Sim, n: number, c: PCmd[] = []) => { for (let i = 0; i < n; i++) s.step(i ? [] : c); };
const vill = (s: Sim, p = 0) => s.units.filter(u => u.o === p && u.k === 'dorpeling');

describe('kaart', () => {
  it('verbindt alle nederzettingen, voor elk aantal spelers', () => {
    for (let pl = 2; pl <= 8; pl++) for (let seed = 1; seed <= 12; seed++) {
      const m = genMap(seed * 991, mapSize(pl), pl), G = { n: m.n, pass: (i: number) => m.t[i] !== DIEP, cost: () => 1 };
      for (const [x, y] of m.spawns.slice(1)) { const [a, b] = m.spawns[0], p = findPath(G, a + .5, b + .5, x, y, x, y, 0, 0); expect(Math.floor(p[p.length - 2])).toBe(x); expect(Math.floor(p[p.length - 1])).toBe(y); }
      for (const k of ['boom', 'braam', 'klei', 'zout']) for (const [x, y] of m.spawns) expect(m.res.some(r => r[0] === k && Math.hypot(r[1] - x, r[2] - y) < 14), `${k} seed ${seed} spelers ${pl}`).toBe(true);
    }
  });
});
describe('simulatie', () => {
  it('is deterministisch, ook na een momentopname', () => {
    const a = new Sim(cfg(4, 2)), b = new Sim(cfg(4, 2)); run(a, 2500); run(b, 2500); expect(a.hash()).toBe(b.hash());
    const c = new Sim(null, JSON.parse(a.snapshot())); for (let i = 0; i < 2500; i++) { a.step([]); c.step([]); if (i % 100 === 0) expect(c.hash(), 'stap ' + i).toBe(a.hash()); } expect(JSON.parse(c.snapshot())).toEqual(JSON.parse(a.snapshot()));
  });
  it('dorpelingen verzamelen alle grondstoffen', () => {
    for (const [k, r] of [['boom', 'w'], ['braam', 'f'], ['klei', 'c'], ['zout', 's']] as const) {
      const s = new Sim(cfg(2, 0)), t = s.nearRes(k, vill(s)[0].x, vill(s)[0].y, 20)!, v0 = s.s.players[0].res[r];
      run(s, 700, [{ p: 0, c: { c: 'act', u: vill(s).map(v => v.id), id: t.id } }]); expect(s.s.players[0].res[r], k).toBeGreaterThan(v0 + 60);
    }
  });
  it('bouwt een akker en boert daarna door', () => {
    const s = new Sim(cfg(2, 0)), [sx, sy] = s.map.spawns[0]; let at: number[] | null = null;
    for (let y = sy - 6; y < sy + 6 && !at; y++) for (let x = sx - 6; x < sx + 6; x++) if (s.canPlace(0, 'akker', x, y)) { at = [x, y]; break; }
    run(s, 900, [{ p: 0, c: { c: 'build', u: [vill(s)[0].id], b: 'akker', x: at![0], y: at![1] } }]); expect(s.s.players[0].res.w).toBe(200); expect(s.s.players[0].res.f).toBeGreaterThan(260);
  });
  it('leidt op, respecteert de bevolkingslimiet en geeft geld terug bij annuleren', () => {
    const s = new Sim(cfg(2, 0)), t = s.blds.find(b => b.o === 0)!; s.s.players[0].res.f = 1000;
    for (let i = 0; i < 8; i++) s.step([{ p: 0, c: { c: 'train', e: t.id, i: 'dorpeling' } }]); run(s, 1500); expect(vill(s).length).toBe(10); expect(t.q!.length).toBe(3);
    const f = s.s.players[0].res.f; s.step([{ p: 0, c: { c: 'cancel', e: t.id, n: 0 } }]); expect(s.s.players[0].res.f).toBe(f + 50);
  });
  it('weigert opdrachten voor andermans eenheden en overleeft onzin', () => {
    const s = new Sim(cfg(2, 0)), v = vill(s, 1)[0]; s.step([{ p: 0, c: { c: 'move', u: [v.id], x: 5, y: 5 } }]); expect(v.ord).toBeNull();
    const bad: unknown[] = [{ c: 'move', u: null, x: 'a' }, { c: 'build', u: [vill(s)[0].id], b: 'constructor', x: 3, y: 3 }, { c: 'train', e: 'x', i: '__proto__' }, { c: 'gift', to: 99 }, { c: 'gift', to: 1, r: 'f', n: -50 }, { c: 'zzz' }, { c: 'act', u: {}, id: null }, { c: 'rally', e: 1 }, { c: 'del', u: 3 }];
    for (const c of bad) s.step([{ p: 0, c: c as never }]); expect(s.s.players[0].res.f).toBe(250);
  });
  it('opgeven beslist het spel', () => { const s = new Sim(cfg(2, 0)); run(s, 12, [{ p: 1, c: { c: 'resign' } }]); expect(s.s.winner).toBe(0); });
  it('eb en vloed wisselen', () => { expect(tideLevel(0)).toBe(0); expect(tideLevel(1500)).toBe(1); });
});
describe('computerspeler', () => {
  it('ontwikkelt zich en vecht potjes uit', () => {
    let ended = 0;
    for (const seed of [1, 2, 3, 4]) {
      const s = new Sim(cfg(2, 2, seed * 77)); let ms = performance.now(), kills = 0; const log: string[] = [];
      while (s.s.winner < 0 && s.s.tick < 40000) { s.step([]); if (s.s.tick % 5000 === 0) log.push(s.s.players.map(p => `${p.age}/${p.pop}/${p.stat.kill}`).join(' ')); }
      ms = performance.now() - ms; kills = s.s.players[0].stat.kill + s.s.players[1].stat.kill; console.log(seed, 'tick', s.s.tick, 'winnaar', s.s.winner, (ms / s.s.tick).toFixed(2) + 'ms', log.join(' | '));
      expect(Math.max(...s.s.players.map(p => p.age))).toBe(3); expect(kills).toBeGreaterThan(20); if (s.s.winner >= 0) ended++;
    }
    expect(ended).toBeGreaterThan(1);
  }, 120000);
  it('valt pas aan na verkennen, en op Rustig laat en klein', () => {
    for (const [lvl, min, max] of [[1, 9600, 5], [2, 6600, 9], [3, 4200, 14]]) for (const seed of [11, 12, 13]) {
      const s = new Sim(cfg(2, lvl, seed * 31)); s.s.players[0].ai = 0; const P = s.s.players[1]; let zag = 0, eerste = 0, groep = 0;
      while (!eerste && s.s.tick < 20000 && s.s.winner < 0) { s.step([]); if (!zag && P.found.length) zag = s.s.tick; if (P.golf) { eerste = s.s.tick; groep = s.units.filter(u => u.o === 1 && u.ord?.t === 'amove').length; } }
      console.log('niveau', lvl, 'gevonden', zag, 'aanval', eerste, 'groep', groep); expect(zag).toBeGreaterThan(0); expect(eerste).toBeGreaterThanOrEqual(Math.max(min, zag)); expect(groep).toBeLessThanOrEqual(max);
    }
  }, 60000);
  it('8 spelers blijven ruim binnen de tijd per stap', () => {
    const s = new Sim(cfg(8, 3, 5)); run(s, 8000); const t = performance.now(); run(s, 1000); const ms = (performance.now() - t) / 1000; console.log('8 spelers', ms.toFixed(2), 'ms/stap', s.units.length, 'eenheden'); expect(ms).toBeLessThan(40);
  }, 120000);
});
