// Kaartgenerator. Alleen + - * / en sqrt: die geven in elke browser exact hetzelfde
// resultaat, en dat is nodig omdat iedere speler de simulatie zelf uitrekent.
export const GRAS = 0, ZAND = 1, DIEP = 2, PLAAT = 3, HEIDE = 4;
export interface GameMap { n: number; seed: number; t: Uint8Array; spawns: [number, number][]; res: [string, number, number][] }

export function hash2(x: number, y: number, s: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function noise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number, s: number) => noise(x, y, s) * 0.65 + noise(x * 2.1, y * 2.1, s + 7) * 0.35;

function dsin(a: number) { // deterministische sinus
  const P = 3.141592653589793; a = a % (2 * P); if (a < 0) a += 2 * P;
  let sg = 1; if (a > P) { a -= P; sg = -1; } if (a > P / 2) a = P - a;
  const q = a * a; return sg * a * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72))));
}

export const mapSize = (players: number) => players <= 2 ? 64 : players <= 4 ? 84 : 108;

export function genMap(seed: number, n: number, players: number): GameMap {
  const t = new Uint8Array(n * n), P = 3.141592653589793;
  const spawns: [number, number][] = [], off = hash2(1, 2, seed) * 2 * P, R = n * 0.355;
  for (let i = 0; i < players; i++) {
    const a = off + (i * 2 * P) / players;
    spawns.push([Math.floor(n / 2 + R * dsin(a + P / 2)), Math.floor(n / 2 + R * dsin(a))]);
  }
  const d2s = (x: number, y: number) => { let m = 1e9; for (const [a, b] of spawns) { const d = (x - a) * (x - a) + (y - b) * (y - b); if (d < m) m = d; } return Math.sqrt(m); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, ds = d2s(x, y);
    const r = Math.abs(fbm(x / 21, y / 21, seed) - 0.5), wide = 0.028 + 0.03 * noise(x / 13, y / 13, seed + 3);
    let k = noise(x / 9, y / 9, seed + 11) > 0.62 ? HEIDE : GRAS;
    if (ds > 10) {
      if (r < wide) k = noise(x / 6, y / 6, seed + 5) > 0.66 ? PLAAT : DIEP;
      else if (r < wide + 0.016) k = PLAAT;
      else if (r < wide + 0.034) k = ZAND;
    }
    const rand = Math.min(x, y, n - 1 - x, n - 1 - y);
    if (rand < 1) k = DIEP;
    t[i] = k;
  }
  // Garandeer een route: van elke nederzetting naar het midden worden diepe stukken een zandplaat.
  const mid: [number, number] = [n >> 1, n >> 1];
  for (const sp of spawns) {
    const dist = new Float64Array(n * n).fill(1e9), prev = new Int32Array(n * n).fill(-1);
    const q: number[][] = Array.from({ length: 41 }, () => []); // emmers-wachtrij
    const s0 = sp[1] * n + sp[0]; dist[s0] = 0; q[0].push(s0);
    let left = 1, c = 0; const goal = mid[1] * n + mid[0];
    while (left > 0) {
      const b = q[c % 41]; if (!b.length) { c++; continue; }
      const i = b.pop()!; left--; if (dist[i] !== c) continue; if (i === goal) break;
      const x = i % n, y = (i - x) / n;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 2 || Y < 2 || X >= n - 2 || Y >= n - 2) continue;
        const j = Y * n + X, nd = c + (t[j] === DIEP ? 40 : 1);
        if (nd < dist[j]) { dist[j] = nd; prev[j] = i; q[nd % 41].push(j); left++; }
      }
    }
    for (let i = goal; i !== -1; i = prev[i]) {
      const x = i % n, y = (i - x) / n;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * n + x + dx; if (t[j] === DIEP && x + dx > 0 && y + dy > 0 && x + dx < n - 1 && y + dy < n - 1) t[j] = PLAAT;
      }
    }
  }
  // Grondstoffen
  const used = new Uint8Array(n * n), res: [string, number, number][] = [];
  const land = (x: number, y: number) => x > 1 && y > 1 && x < n - 2 && y < n - 2 && (t[y * n + x] === GRAS || t[y * n + x] === HEIDE || t[y * n + x] === ZAND);
  const put = (k: string, x: number, y: number) => { if (land(x, y) && !used[y * n + x]) { used[y * n + x] = 1; res.push([k, x, y]); return true; } return false; };
  const clump = (k: string, cx: number, cy: number, cnt: number, s: number) => {
    let placed = 0;
    for (let r = 0; r < 5 && placed < cnt; r++) for (let dy = -r; dy <= r && placed < cnt; dy++) for (let dx = -r; dx <= r && placed < cnt; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || hash2(cx + dx, cy + dy, s) < 0.3) continue;
      if (put(k, cx + dx, cy + dy)) placed++;
    }
  };
  spawns.forEach(([sx, sy], p) => {
    const a0 = hash2(p, 5, seed) * 2 * P;
    ([['braam', 6, 7], ['boom', 14, 8], ['klei', 4, 8], ['zout', 4, 9], ['boom', 14, 9]] as [string, number, number][]).forEach(([k, c, r], j) => {
      const a = a0 + (j * 2 * P) / 5;
      clump(k, Math.round(sx + r * dsin(a + P / 2)), Math.round(sy + r * dsin(a)), c, seed + j + p * 10);
    });
  });
  for (let y = 2; y < n - 2; y++) for (let x = 2; x < n - 2; x++) {
    if (d2s(x, y) < 11) continue;
    const f = noise(x / 7, y / 7, seed + 21);
    if (f > 0.67 && hash2(x, y, seed + 22) > 0.22 && t[y * n + x] !== ZAND) put('boom', x, y);
    else if (hash2(x, y, seed + 23) > 0.985) put('boom', x, y);
  }
  for (let i = 0; i < players * 6; i++) {
    const x = 5 + Math.floor(hash2(i, 31, seed) * (n - 10)), y = 5 + Math.floor(hash2(i, 32, seed) * (n - 10));
    if (d2s(x, y) > 13) clump(['zout', 'klei', 'braam'][i % 3], x, y, 4, seed + 40 + i);
  }
  return { n, seed, t, spawns, res };
}
