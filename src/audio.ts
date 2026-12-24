// Alle geluiden en muziek worden ter plekke gemaakt met WebAudio. Geen opnames.
let ac: AudioContext | null = null, out: GainNode, mus: GainNode, nb: AudioBuffer; const last: Record<string, number> = {};
export const vol = { fx: 0.7, mus: 0.35 }; try { Object.assign(vol, JSON.parse(localStorage.getItem('dv-vol') || '{}')); } catch { /* geen opslag */ }
export function setVol(k: 'fx' | 'mus', v: number) { vol[k] = v; if (ac) { out.gain.value = vol.fx; mus.gain.value = vol.mus; } try { localStorage.setItem('dv-vol', JSON.stringify(vol)); } catch { /* geen opslag */ } }
export function unlock() {
  if (ac) { if (ac.state === 'suspended') void ac.resume(); return; } ac = new AudioContext(); const c = ac.createDynamicsCompressor(); c.connect(ac.destination);
  out = ac.createGain(); out.gain.value = vol.fx; out.connect(c); mus = ac.createGain(); mus.gain.value = vol.mus; mus.connect(c);
  nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; bar = 0; next = ac.currentTime + 0.5; setInterval(music, 400);
}
function tone(f: number, t: number, d: number, v: number, type: OscillatorType = 'triangle', to = f, dst: AudioNode = out, at = 0.005) { const o = ac!.createOscillator(), g = ac!.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(dst); o.start(t); o.stop(t + d + 0.02); }
function hiss(t: number, d: number, v: number, f: number, q = 1, type: BiquadFilterType = 'bandpass', to = f, dst: AudioNode = out) { const s = ac!.createBufferSource(), b = ac!.createBiquadFilter(), g = ac!.createGain(); s.buffer = nb; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + d); b.Q.value = q; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(b).connect(g).connect(dst); s.start(t, Math.random()); s.stop(t + d); }
const horn = (t: number, f: number, d: number, v = 0.12) => { for (const k of [1, 1.004, 2]) tone(f * k, t, d, v / k, 'sawtooth', f * k, out, 0.09); };
const FX: Record<string, [number, (t: number, r: number) => void]> = {
  klik: [30, t => { tone(420, t, 0.05, 0.12, 'square', 300); }], fout: [150, t => { tone(170, t, 0.16, 0.16, 'square', 120); }],
  ja: [120, (t, r) => { const f = 190 + r * 80; tone(f, t, 0.09, 0.2, 'sawtooth', f * 1.25); tone(f * 1.3, t + 0.1, 0.12, 0.18, 'sawtooth', f * 0.95); }],
  hak: [90, (t, r) => { hiss(t, 0.07, 0.3, 900 + r * 500, 2); tone(170, t, 0.07, 0.16, 'triangle', 90); }], graaf: [130, (t, r) => hiss(t, 0.13, 0.16, 2400 + r * 900, 1.5)], pluk: [220, (t, r) => hiss(t, 0.06, 0.07, 4200 + r * 900, 1)], klop: [100, (t, r) => { tone(520 + r * 160, t, 0.05, 0.13, 'triangle', 260); hiss(t, 0.03, 0.16, 1800, 2); }],
  slag: [70, (t, r) => { hiss(t, 0.09, 0.2, 3300 + r * 1500, 5); tone(1100 + r * 700, t, 0.12, 0.05, 'square', 900); }], schot: [60, t => { hiss(t, 0.13, 0.15, 1400, 2, 'bandpass', 3400); tone(240, t, 0.06, 0.08, 'triangle', 420); }],
  dood: [120, (t, r) => tone(200 + r * 60, t, 0.28, 0.16, 'sawtooth', 70)], instort: [200, t => { hiss(t, 1.1, 0.6, 700, 0.6, 'lowpass', 90); tone(80, t, 0.7, 0.4, 'sine', 32); }],
  klaar: [200, t => { tone(523, t, 0.16, 0.14); tone(784, t + 0.11, 0.3, 0.14); }], eenheid: [150, t => { tone(392, t, 0.1, 0.12); tone(587, t + 0.08, 0.18, 0.12); }],
  onderzoek: [300, t => [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.08, 0.28, 0.12))], tijdperk: [800, t => { horn(t, 147, 0.9); horn(t + 0.5, 220, 1.0); horn(t + 1.0, 294, 1.8, 0.15); }],
  alarm: [5000, t => { horn(t, 220, 0.3); horn(t + 0.35, 220, 0.3); horn(t + 0.7, 175, 0.7); }], tij: [1000, t => { for (const [i, f] of [440, 660, 1108].entries()) tone(f, t, 2.6 - i * 0.6, 0.1 / (i + 1), 'sine'); hiss(t, 2.8, 0.1, 400, 0.5, 'lowpass', 1300); }],
  chat: [80, t => tone(880, t, 0.09, 0.08, 'sine', 990)], win: [1000, t => [294, 370, 440, 587].forEach((f, i) => horn(t + i * 0.28, f, 1.6 - i * 0.2, 0.1))], verlies: [1000, t => [294, 262, 220, 147].forEach((f, i) => horn(t + i * 0.4, f, 1.0, 0.1))],
};
export function sfx(k: string, v = 1) { if (!ac || !vol.fx || v < 0.05) return; const e = FX[k]; if (!e) return; const n = performance.now(); if (n - (last[k] ?? -1e9) < e[0]) return; last[k] = n; e[1](ac.currentTime, Math.random()); }
// Eigen achtergrondmuziek: langzame dorische lijntjes op een snaar, boven een lage bourdon.
let bar = 0, next = 0; const SC = [146.8, 164.8, 174.6, 196, 220, 246.9, 261.6, 293.7, 329.6, 349.2]; let pos = 4;
function music() {
  if (!ac || ac.state !== 'running') return; while (next < ac.currentTime + 1.2) {
    if (vol.mus > 0.01) {
      const root = [73.4, 73.4, 65.4, 82.4, 73.4, 98, 65.4, 73.4][(bar >> 1) % 8]; if (bar % 2 === 0) { tone(root, next, 4.6, 0.13, 'triangle', root, mus, 0.7); tone(root * 1.5, next, 4.2, 0.05, 'triangle', root * 1.5, mus, 0.9); }
      if (bar % 16 < 13) for (let i = 0; i < 4; i++) { if (Math.random() < 0.34) continue; pos = Math.max(0, Math.min(9, pos + Math.floor(Math.random() * 5) - 2)); const t = next + i * 0.6; tone(SC[pos], t, 1.5, 0.12, 'triangle', SC[pos], mus); tone(SC[pos] * 2, t, 0.6, 0.03, 'sine', SC[pos] * 2, mus); }
      if (bar % 4 === 3) { hiss(next + 1.8, 0.18, 0.05, 180, 1, 'lowpass', 90, mus); tone(85, next + 1.8, 0.25, 0.14, 'sine', 50, mus); }
    } next += 2.4; bar++;
  }
}
