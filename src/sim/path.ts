// A* op het tegelraster, met rechttrekken van de route.
export interface Grid { n: number; pass(i: number, team: number): boolean; cost(i: number): number }
const M = 128 * 128;
const g = new Float64Array(M), f = new Float64Array(M), from = new Int32Array(M), seen = new Int32Array(M), done = new Int32Array(M);
let stamp = 0;
const heap: number[] = [];
const less = (a: number, b: number) => f[a] < f[b] || (f[a] === f[b] && a < b);
function push(i: number) { let k = heap.length; heap.push(i); while (k > 0) { const p = (k - 1) >> 1; if (!less(heap[k], heap[p])) break; const t = heap[k]; heap[k] = heap[p]; heap[p] = t; k = p; } }
function pop() {
  const r = heap[0], l = heap.pop()!; if (heap.length) {
    heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c++; if (!less(heap[c], heap[k])) break; const t = heap[k]; heap[k] = heap[c]; heap[c] = t; k = c; }
  } return r;
}
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];

function clear(G: Grid, ax: number, ay: number, bx: number, by: number, team: number) {
  const dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy); if (d < 0.001) return true;
  const nx = (-dy / d) * 0.28, ny = (dx / d) * 0.28, st = Math.ceil(d * 4), c0 = G.cost(Math.floor(ay) * G.n + Math.floor(ax));
  for (let i = 0; i <= st; i++) {
    const x = ax + (dx * i) / st, y = ay + (dy * i) / st;
    for (let s = -1; s <= 1; s++) { const j = Math.floor(y + ny * s) * G.n + Math.floor(x + nx * s); if (!G.pass(j, team) || G.cost(j) > c0) return false; }
  }
  return true;
}

/** Route naar rechthoek [x0..x1]×[y0..y1] (tegels); reach 1 = ernaast staan is genoeg. */
export function findPath(G: Grid, px: number, py: number, x0: number, y0: number, x1: number, y1: number, reach: number, team: number): number[] {
  const n = G.n, sx = Math.floor(px), sy = Math.floor(py), s = sy * n + sx; stamp++; heap.length = 0;
  const h = (x: number, y: number) => {
    const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
    return dx > dy ? dx + dy * 0.4142 : dy + dx * 0.4142;
  };
  g[s] = 0; f[s] = h(sx, sy); from[s] = -1; seen[s] = stamp; push(s);
  let best = s, bh = f[s], end = -1;
  while (heap.length) {
    const i = pop(); if (done[i] === stamp) continue; done[i] = stamp;
    const x = i % n, y = (i - x) / n, hh = h(x, y);
    if (hh < bh) { bh = hh; best = i; }
    if (Math.max(x0 - x, 0, x - x1) <= reach && Math.max(y0 - y, 0, y - y1) <= reach && (i === s || G.pass(i, team))) { end = i; break; }
    for (let k = 0; k < 8; k++) {
      const X = x + DX[k], Y = y + DY[k]; if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
      const j = Y * n + X; if (done[j] === stamp || !G.pass(j, team)) continue;
      if (k > 3 && (!G.pass(y * n + X, team) || !G.pass(Y * n + x, team))) continue;
      const ng = g[i] + (k > 3 ? 1.4142 : 1) * G.cost(j);
      if (seen[j] !== stamp || ng < g[j]) { g[j] = ng; f[j] = ng + h(X, Y); from[j] = i; seen[j] = stamp; push(j); }
    }
  }
  if (end < 0) end = best;
  const pts: number[] = []; for (let i = end; i !== s && i !== -1; i = from[i]) pts.push(i);
  pts.reverse(); if (!pts.length) return [];
  const out: number[] = []; let ax = px, ay = py, k = 0;
  const cx = (i: number) => (i % n) + 0.5, cy = (i: number) => Math.floor(i / n) + 0.5;
  if (!clear(G, ax, ay, cx(pts[0]), cy(pts[0]), team)) { ax = sx + 0.5; ay = sy + 0.5; out.push(ax, ay); }
  while (k < pts.length) {
    let j = k; while (j + 1 < pts.length && j - k < 14 && clear(G, ax, ay, cx(pts[j + 1]), cy(pts[j + 1]), team)) j++;
    ax = cx(pts[j]); ay = cy(pts[j]); out.push(ax, ay); k = j + 1;
  }
  return out;
}
