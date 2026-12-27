// Computertegenstander. Draait binnen de simulatie en geeft dezelfde opdrachten als een mens.
import type { Ent, Sim } from './sim';
import { blockedBy, canPay, costOf } from './sim';
import { BUILDS, RES, RESKIND, Res, UNITS } from './defs';
import { PLAAT } from './map';

const DOEL = [0, 20, 32, 42], GOLF = [0, 5, 9, 14], GROEI = [0, 2, 4, 7], EERST = [0, 9600, 6600, 4200], TUSSEN = [0, 3000, 2200, 1500];
const KIND: Record<Res, string> = { f: 'braam', w: 'boom', c: 'klei', s: 'zout' };

export function think(S: Sim, p: number) {
  const P = S.s.players[p], L = P.ai, T = S.s.tick;
  const B = S.blds.filter(b => b.o === p && b.hp > 0), U = S.units.filter(u => u.o === p), V = U.filter(u => u.k === 'dorpeling'), A = U.filter(u => u.k !== 'dorpeling' && u.id !== P.sc);
  scout(S, p, U, A);
  const cnt = (k: string) => B.filter(b => b.k === k).length, ok = (k: string) => B.filter(b => b.k === k && S.built(b));
  const base = ok('terp')[0] ?? B[0]; if (!base) { if (A.length && T % 100 < 10) wave(S, p, A); return; }
  const bx = base.x + 1.5, by = base.y + 1.5;
  const nextAge = P.age === 1 ? 'tijd2' : P.age === 2 ? 'tijd3' : '', wantAge = nextAge && V.length >= (P.age === 1 ? 15 : 24) && ok('kamp').length > 0;
  const researching = B.some(b => b.q!.some(q => q.i.startsWith('tijd')));
  const spare = (i: string) => { const c = costOf(P, i); if (!canPay(P, c)) return false; if (!wantAge || researching) return true; const n = costOf(P, nextAge); return RES.every(r => !c[r] || !n[r] || P.res[r] - c[r]! >= n[r]!); };

  // Terp: tijdperk en dorpelingen
  for (const t of ok('terp')) {
    if (wantAge && !researching && t.q!.length < 2 && canPay(P, costOf(P, nextAge))) S.apply(p, { c: 'train', e: t.id, i: nextAge });
    else if (!t.q!.length && V.length < DOEL[L] && P.res.f >= 50 && !(wantAge && !researching && V.length >= (P.age === 1 ? 18 : 28))) S.apply(p, { c: 'train', e: t.id, i: 'dorpeling' });
  }

  // Bouwen
  const busy = V.filter(v => v.ord?.t === 'bld').length;
  const pick = () => { let b: Ent | null = null, bd = 1e9; for (const v of V) { if (v.ord?.t === 'bld') continue; const d = S.dist(v.x, v.y, base) + (v.carry ?? 0) + (v.ord ? 4 : 0); if (d < bd) { bd = d; b = v; } } return b; };
  const place = (k: string, x: number, y: number, r0: number, r1: number, gap = 1) => {
    if (blockedBy(P, k) || !canPay(P, costOf(P, k))) return false; const v = pick(); if (!v) return false; const s = BUILDS[k].size;
    for (let i = 0; i < 46; i++) {
      const r = r0 + ((r1 - r0) * i) / 46, X = Math.round(x + (S.rnd() * 2 - 1) * r - s / 2), Y = Math.round(y + (S.rnd() * 2 - 1) * r - s / 2);
      if (Math.max(Math.abs(X + s / 2 - x), Math.abs(Y + s / 2 - y)) < r0 || !S.canPlace(p, k, X, Y)) continue;
      let free = true; for (let b = Y - gap; b < Y + s + gap && free; b++) for (let a = X - gap; a < X + s + gap; a++) if (a < 0 || b < 0 || a >= S.n || b >= S.n || S.block[b * S.n + a]) { free = false; break; }
      if (!free) continue; S.apply(p, { c: 'build', u: [v.id], b: k, x: X, y: Y }); return true;
    }
    return false;
  };
  for (const b of B) if (!S.built(b) && !V.some(v => v.ord?.t === 'bld' && v.ord.id === b.id)) { const v = pick(); if (v) S.apply(p, { c: 'act', u: [v.id], id: b.id }); }
  if (busy < 3) {
    const unfinished = (k: string) => B.some(b => b.k === k && !S.built(b));
    if (P.cap - P.pop < 4 + P.age * 2 && P.cap < 120 && !unfinished('hoeve')) place('hoeve', bx, by, 4, 11);
    else {
      let done = false;
      for (const r of ['w', 'c', 's'] as Res[]) {
        if (V.length < (r === 'w' ? 7 : r === 'c' ? 11 : 14) || cnt('schuur') >= 7) continue; const n = S.nearRes(KIND[r], bx, by, 26); if (!n) continue;
        if (S.nearBuild(p, n.x, n.y, e => !!BUILDS[e.k].drop, 5)) continue; if ((done = place('schuur', n.x, n.y, 1, 4, 0))) break;
      }
      const farms = cnt('akker'), berries = S.nearRes('braam', bx, by, 13), wantF = berries ? 0 : Math.min(16, Math.floor(V.length * 0.45));
      if (done) { /* wacht */ }
      else if (farms < wantF && P.res.w >= 50 && !unfinished('akker')) place('akker', bx, by, 2, 8, 0);
      else if (V.length >= 11 && !cnt('kamp')) place('kamp', bx, by, 5, 12);
      else if (V.length >= 17 && !cnt('schietbaan')) place('schietbaan', bx, by, 5, 12);
      else if (V.length >= 12 && cnt('fuik') < L && P.res.w > 120) fuik(S, p, bx, by, pick());
      else if (P.age >= 2) {
        if (!cnt('smidse')) place('smidse', bx, by, 5, 12); else if (!cnt('stal') && spare('stal')) place('stal', bx, by, 5, 13);
        else if (cnt('toren') < L && spare('toren')) place('toren', bx, by, 5, 9); else if (P.age >= 3 && !cnt('werkplaats')) place('werkplaats', bx, by, 5, 14);
        else if (cnt('kamp') < 2 && P.res.w > 400) place('kamp', bx, by, 6, 14);
        else if (P.age >= 3 && !cnt('baken') && T > 15000 && canPay(P, costOf(P, 'baken'))) place('baken', bx, by, 5, 14);
      }
    }
  }

  // Dorpelingen aan het werk
  const want: Record<Res, number> = P.age === 1 ? { f: 0.5, w: 0.37, c: 0.1, s: V.length > 14 ? 0.08 : 0 } : { f: 0.42, w: 0.25, c: 0.12, s: 0.21 };
  for (const r of RES) if (P.res[r] > 900) want[r] *= 0.35;
  const have: Record<Res, number> = { f: 0, w: 0, c: 0, s: 0 }; for (const v of V) if (v.ord?.t === 'gat') have[v.ord.k === 'akker' ? 'f' : RESKIND[v.ord.k!].r]++;
  const send = (v: Ent) => {
    const order = [...RES].sort((a, b) => have[a] / (want[a] + 0.001) - have[b] / (want[b] + 0.001) || (a < b ? -1 : 1));
    for (const r of order) {
      if (!want[r]) continue; let t = r === 'f' ? S.nearRes('braam', bx, by, 13, have.f % 5) : null;
      if (r === 'f' && !t) t = S.nearBuild(p, v.x, v.y, e => e.k === 'akker' && S.built(e) && S.farmFree(e, v)); if (r !== 'f') t = S.nearRes(KIND[r], bx, by, 30, have[r] % 5);
      if (t) { S.apply(p, { c: 'act', u: [v.id], id: t.id }); have[r]++; return; }
    }
  };
  for (const v of V) if (!v.ord) send(v);
  if (T % 200 < 10) { const over = RES.filter(r => have[r] > (want[r] + 0.12) * V.length + 1)[0]; if (over) { const v = V.find(v => v.ord?.t === 'gat' && !v.carry && v.ord.k !== 'akker' && RESKIND[v.ord.k!].r === over); if (v) send(v); } }

  // Leger en onderzoek
  if (P.age >= 2 || V.length >= 16) for (const [b, l] of [['schuur', ['dissel', 'sikkel', 'spade', 'juk']], ['smidse', ['wapen1', 'pantser1', 'wapen2', 'pantser2']]] as [string, string[]][]) {
    const e = ok(b).find(x => !x.q!.length); if (!e) continue; const i = l.find(i => !blockedBy(P, i)); if (i && spare(i)) S.apply(p, { c: 'train', e: e.id, i });
  }
  const maxA = P.age === 1 && P.res.f < 700 ? [0, 5, 8, 12][L] : [0, 26, 45, 70][L];
  if (A.length < maxA) for (const [b, l] of [['stal', ['ruiter']], ['kamp', ['bijlman', 'speerman']], ['schietbaan', ['boogschutter', 'slingeraar']], ['werkplaats', ['ram', 'steenwerper']]] as [string, string[]][]) {
    for (const e of ok(b)) { if (e.q!.length) continue; const o = S.rnd() < 0.35 ? [...l].reverse() : l; const i = o.find(i => UNITS[i].age <= P.age && spare(i)); if (i && !(b === 'werkplaats' && A.filter(a => UNITS[a.k].cls === 'tuig').length > 5)) S.apply(p, { c: 'train', e: e.id, i }); }
  }

  // Verdedigen of aanvallen
  if (T % 20 < 10) {
    let foe: Ent | null = null; for (const u of S.units) if (S.enemy(p, u.o) && B.some(b => S.dist(u.x, u.y, b) < 6)) { foe = u; break; }
    if (foe) {
      const f = foe, D = A.filter(a => !(a.ord?.t === 'atk') && !(a.ord?.t === 'amove' && a.ord.sub)); if (D.length) S.apply(p, { c: 'amove', u: D.map(a => a.id), x: f.x, y: f.y });
      if (A.length < 3 && S.dist(f.x, f.y, base) < 7) { const m = V.filter(v => S.dist(v.x, v.y, f) < 7 && v.ord?.t !== 'atk').slice(0, 6); if (m.length && m.length > 3) S.apply(p, { c: 'act', u: m.map(v => v.id), id: f.id }); }
      return;
    }
  }
  if (!P.aw) P.aw = EERST[L]; const size = Math.min(GOLF[L] + P.golf * GROEI[L], [0, 22, 40, 64][L]); // elke aanval is wat groter dan de vorige
  if (T >= P.aw && A.length >= size && wave(S, p, A.slice(0, size))) { P.aw = T + TUSSEN[L]; P.golf++; }
}
/** Valt het dichtstbijzijnde ontdekte gebouw aan. Geeft false als er nog niets gevonden is. */
function wave(S: Sim, p: number, A: Ent[]) {
  const a = A[0], F = S.s.players[p].found; let t: Ent | null = null, bd = 1e9;
  for (const b of S.blds) if (b.hp > 0 && S.enemy(p, b.o) && b.k !== 'palissade' && F.includes(b.id)) { const d = S.dist(a.x, a.y, b) + (b.k === 'terp' ? 0 : 6); if (d < bd) { bd = d; t = b; } }
  if (!t) return false;
  S.apply(p, { c: 'amove', u: A.map(a => a.id), x: t.x, y: t.y + BUILDS[t.k].size + 0.5 }); return true;
}
/** Onthoudt wat eigen mensen zien en stuurt een verkenner zolang er geen vijandelijk gebouw bekend is. */
function scout(S: Sim, p: number, U: Ent[], A: Ent[]) {
  const P = S.s.players[p], T = S.s.tick;
  P.found = P.found.filter(i => S.byId.has(i));
  for (const b of S.blds) if (S.enemy(p, b.o) && b.k !== 'palissade' && !P.found.includes(b.id) && U.some(u => S.dist(u.x, u.y, b) < UNITS[u.k].sight)) P.found.push(b.id);
  let v = U.find(u => u.id === P.sc);
  if (P.found.length) { if (v) { const [x, y] = S.map.spawns[p]; S.apply(p, { c: 'move', u: [v.id], x: x + 3, y: y + 3 }); } P.sc = 0; return; }
  if (!v) { if (T < EERST[P.ai] * 0.5 || !A.length) return; v = A.find(a => a.k === 'ruiter') ?? A[0]; P.sc = v.id; A.splice(A.indexOf(v), 1); S.apply(p, { c: 'stop', u: [v.id] }); }
  if (v.ord) return;
  // Eerst de plekken waar een nederzetting kan liggen, daarna willekeurige hoeken van de kaart.
  const k = P.si++, sp = S.map.spawns, n = sp.length;
  const [x, y] = k < n - 1 ? sp[(p + 1 + k) % n] : [2 + S.rnd() * (S.n - 4), 2 + S.rnd() * (S.n - 4)];
  S.apply(p, { c: 'move', u: [v.id], x, y });
}
function fuik(S: Sim, p: number, x: number, y: number, v: Ent | null) {
  if (!v) return; let b = -1, bd = 22 * 22; const n = S.n;
  for (let i = 0; i < n * n; i++) if (S.map.t[i] === PLAAT && !S.block[i]) {
    const X = i % n, Y = (i - X) / n, d = (X - x) * (X - x) + (Y - y) * (Y - y); if (d >= bd) continue;
    // Alleen naast diep water, zodat de computer geen oversteek dichtbouwt.
    if (!(S.map.t[i + 1] === 2 || S.map.t[i - 1] === 2 || S.map.t[i + n] === 2 || S.map.t[i - n] === 2)) continue; bd = d; b = i;
  }
  if (b >= 0) S.apply(p, { c: 'build', u: [v.id], b: 'fuik', x: b % n, y: Math.floor(b / n) });
}
