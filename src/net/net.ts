// Online spelen: rechtstreeks tussen browsers (WebRTC). De gastheer bundelt alle opdrachten
// tot genummerde beurten en stuurt die rond. Iedereen rekent dezelfde simulatie uit.
import Peer, { DataConnection } from 'peerjs';
import type { Cmd, PCmd, Settings } from '../sim/sim';

export const PREFIX = 'deltavorsten-v1-', MAX = 8;
export interface Slot { naam: string; volk: string; kleur: number; team: number; ai: number; klaar: boolean; on: boolean }
export interface Lobby { slots: Slot[]; speed: number; code: string; chat?: string }
export interface Turn { n: number; c: PCmd[]; h?: number; hn?: number }
export type Msg =
  | { t: 'hallo'; naam: string; tok: string; at?: number; seed?: number } | { t: 'zet'; naam?: string; volk?: string; kleur?: number; team?: number; klaar?: boolean }
  | { t: 'cmd'; c: Cmd } | { t: 'chat'; m: string; p?: number; ally?: boolean } | { t: 'resync' }
  | { t: 'lobby'; l: Lobby; you: number } | { t: 'start'; s: Settings; you: number } | { t: 'beurt'; b: Turn }
  | { t: 'stand'; s: string; q: Turn[]; set: Settings; you: number } | { t: 'bij'; q: Turn[]; you: number } | { t: 'nee'; m: string } | { t: 'pauze'; on: boolean; p: number } | { t: 'terug' } | { t: 'hartslag' };

export const newCode = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(5)); return [...r].map(v => a[v % a.length]).join(''); };
const mijnToken = () => { try { let t = sessionStorage.getItem('dv-tok'); if (!t) { t = crypto.randomUUID(); sessionStorage.setItem('dv-tok', t); } return t; } catch { return Math.random().toString(36); } };

const relayUrl = (q: string) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/relay?${q}`;
const only = new URLSearchParams(location.search).get('net'); // 'relay' of 'p2p' om een route af te dwingen bij testen
const VERVERS = 240_000; // ruim voor de limiet van 5 minuten per verbinding
interface Link { send(s: string): void; close(): void }

/** Houdt één WebSocket naar het doorgeefluik open en ververst die voordat hij verloopt. */
class HostRelay {
  socks: WebSocket[] = []; where = new Map<string, WebSocket>(); private key = crypto.randomUUID(); private tm = 0; private closed = false; up = false;
  constructor(private code: string, private on: { open(id: string): void; data(id: string, d: string): void; gone(id: string): void }) {}
  start(): Promise<void> { return new Promise((ok, no) => { this.dial(ok, no); }); }
  private dial(ok?: () => void, no?: () => void) {
    if (this.closed) return; const w = new WebSocket(relayUrl(`kamer=${this.code}&sleutel=${this.key}`)); let good = false;
    w.onmessage = e => { const m = JSON.parse(e.data as string); if (m.ok) { good = this.up = true; this.socks.push(w); clearTimeout(this.tm); this.tm = window.setTimeout(() => this.dial(), VERVERS); ok?.(); } else if (m.open) { const nw = !this.where.has(m.open); this.where.set(m.open, w); if (nw) this.on.open(m.open); } else if (m.from) { this.where.set(m.from, w); this.on.data(m.from, m.d); } else if (m.gone) { this.where.delete(m.gone); this.on.gone(m.gone); } };
    w.onclose = () => { this.socks = this.socks.filter(s => s !== w); for (const [id, s] of [...this.where]) if (s === w) { const o = this.socks.at(-1); void o; this.where.delete(id); this.on.gone(id); } if (!good) no?.(); if (!this.socks.length && !this.closed) { this.up = false; clearTimeout(this.tm); this.tm = window.setTimeout(() => this.dial(), 1500); } };
  }
  to(id: string, d: string) { const w = this.where.get(id); if (w?.readyState === 1) w.send(JSON.stringify({ to: id, d })); }
  shut(id: string) { const w = this.where.get(id); if (w?.readyState === 1) w.send(JSON.stringify({ shut: id })); }
  close() { this.closed = true; clearTimeout(this.tm); this.socks.forEach(s => s.close()); }
}

export class Host {
  peer: Peer | null = null; relay: HostRelay; conns = new Map<Link, { slot: number; heard: number }>(); toks: (string | null)[] = []; private timer = 0; private links = new Map<string, Link>();
  onMsg: (slot: number, m: Msg) => void = () => {}; onJoin: (naam: string, tok: string, prev: number) => number | string = () => 'vol'; onLeave: (slot: number) => void = () => {};
  constructor(public code: string) {
    this.relay = new HostRelay(code, { open: id => { this.links.set(id, { send: s => this.relay.to(id, s), close: () => this.relay.shut(id) }); }, data: (id, d) => { const l = this.links.get(id); if (l) this.got(l, d); }, gone: id => { const l = this.links.get(id); this.links.delete(id); if (l) this.drop(l); } });
  }
  /** Lukt zodra minstens één route open is. */
  async open() {
    const routes: Promise<void>[] = []; if (only !== 'p2p') routes.push(this.relay.start()); if (only !== 'relay') routes.push(this.openPeer());
    const late = new Promise<void>((_, no) => setTimeout(() => no(new Error()), 15000)); try { await Promise.race([Promise.any(routes), late]); } catch { throw new Error('De lobby kon niet open. Controleer je internet en probeer het opnieuw.'); }
    this.timer = window.setInterval(() => { const now = Date.now(); for (const [c, r] of this.conns) if (now - r.heard > 15000) { this.drop(c); c.close(); } }, 3000);
  }
  private openPeer() {
    return new Promise<void>((ok, no) => {
      const p = (this.peer = new Peer(PREFIX + this.code)); p.on('open', () => ok()); p.on('error', e => { no(e); console.info('peer', e.type); }); p.on('disconnected', () => { setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect(); }, 2000); });
      p.on('connection', (c: DataConnection) => { const l: Link = { send: s => { if (c.open) c.send(s); }, close: () => c.close() }; c.on('data', d => this.got(l, d as string)); c.on('close', () => this.drop(l)); c.on('error', () => this.drop(l)); });
    });
  }
  private got(l: Link, d: string) {
    let m: Msg; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object') return; const r = this.conns.get(l); if (r) r.heard = Date.now();
    if (m.t === 'hallo') { if (r) return; const tok = String(m.tok), prev = this.toks.indexOf(tok), s = this.onJoin(String(m.naam).slice(0, 18), tok, prev); if (typeof s === 'string') { l.send(JSON.stringify({ t: 'nee', m: s })); setTimeout(() => l.close(), 600); return; } for (const [o, v] of [...this.conns]) if (v.slot === s) { this.conns.delete(o); setTimeout(() => o.close(), 1500); } this.toks[s] = tok; this.conns.set(l, { slot: s, heard: Date.now() }); this.onMsg(s, m); }
    else if (r) this.onMsg(r.slot, m);
  }
  private drop(l: Link) { const r = this.conns.get(l); if (!r) return; this.conns.delete(l); this.onLeave(r.slot); }
  has(slot: number) { for (const r of this.conns.values()) if (r.slot === slot) return true; return false; }
  send(slot: number, m: Msg) { for (const [c, r] of this.conns) if (r.slot === slot) c.send(JSON.stringify(m)); }
  all(m: Msg) { const s = JSON.stringify(m); for (const c of this.conns.keys()) c.send(s); }
  kick(slot: number) { for (const [c, r] of [...this.conns]) if (r.slot === slot) { c.send(JSON.stringify({ t: 'nee', m: 'De gastheer heeft je plek vrijgemaakt.' })); this.conns.delete(c); this.toks[slot] = null; setTimeout(() => c.close(), 300); } }
  close() { clearInterval(this.timer); this.relay.close(); this.peer?.destroy(); }
}

export class Client {
  closed = false; via: '' | 'direct' | 'relay' = ''; private link: Link | null = null; private peer: Peer | null = null; private hb = 0; private last = 0; private renew = 0; private fails = 0; private everUp = false;
  onMsg: (m: Msg) => void = () => {}; onState: (s: 'verbonden' | 'weg' | 'mislukt', m?: string) => void = () => {}; at: () => { at: number; seed: number } = () => ({ at: -1, seed: 0 });
  constructor(public code: string, public naam: string) { this.hb = window.setInterval(() => { if (!this.link) return; this.send({ t: 'hartslag' }); if (Date.now() - this.last > 15000) this.lost(this.link); }, 3000); }
  /** Probeert eerst rechtstreeks; na drie seconden ook via het doorgeefluik. De eerste die open is, wint. */
  open() {
    if (this.closed) return; let left = 0, won = false; const fail = () => { if (--left > 0 || won || this.closed) return; if (++this.fails < (this.everUp ? 8 : 2)) setTimeout(() => this.open(), 1500); else this.onState('mislukt', this.everUp ? 'De verbinding met de gastheer is verbroken.' : 'Geen spel gevonden met deze code. Is de gastheer er nog?'); };
    const win = (l: Link, via: 'direct' | 'relay') => { if (this.closed || won) { l.close(); return false; } won = true; this.use(l, via); return true; };
    if (only !== 'relay' && this.via !== 'relay') { left++; this.dialPeer(win, fail); } if (only !== 'p2p') { left++; setTimeout(() => { if (won || this.closed) return; this.dialRelay(l => win(l, 'relay'), fail, 6); }, left > 1 ? 3000 : 0); }
  }
  private use(l: Link, via: 'direct' | 'relay') {
    this.link = l; this.via = via; this.everUp = true; this.fails = 0; this.last = Date.now(); l.send(JSON.stringify({ t: 'hallo', naam: this.naam, tok: mijnToken(), ...this.at() })); this.onState('verbonden');
    clearTimeout(this.renew); if (via === 'relay') { this.peer?.destroy(); this.peer = null; const again = () => { this.renew = window.setTimeout(() => this.dialRelay(n => { if (this.closed || !this.link) { n.close(); return false; } const o = this.link; this.use(n, 'relay'); setTimeout(() => o.close(), 3000); return true; }, () => { if (!this.closed && this.link) again(); }, 6), VERVERS + 12_000); }; again(); }
  }
  private got(l: Link | null, d: string) { if (l !== this.link || this.closed) return; this.last = Date.now(); const m = JSON.parse(d) as Msg; if (m.t === 'hartslag') return; if (m.t === 'nee') { this.close(); this.onState('mislukt', m.m); return; } this.onMsg(m); }
  private lost(l: Link) { if (this.closed || l !== this.link) return; this.link = null; clearTimeout(this.renew); l.close(); this.onState('weg'); setTimeout(() => this.open(), 700); }
  private dialPeer(win: (l: Link, v: 'direct') => boolean, fail: () => void) {
    this.peer?.destroy(); const p = (this.peer = new Peer()); let end = false; const no = () => { if (!end) { end = true; clearTimeout(tm); fail(); } }; const tm = setTimeout(() => { p.destroy(); no(); }, 14000); p.on('error', no);
    p.on('open', () => { const c = p.connect(PREFIX + this.code, { reliable: true }), l: Link = { send: s => { if (c.open) c.send(s); }, close: () => c.close() }; c.on('open', () => { clearTimeout(tm); if (end) return; end = true; win(l, 'direct'); }); c.on('data', d => this.got(l, d as string)); c.on('close', () => { no(); this.lost(l); }); });
  }
  private dialRelay(win: (l: Link) => boolean, fail: () => void, tries: number) {
    const w = new WebSocket(relayUrl('kamer=' + this.code)); let up = false; const l: Link = { send: s => { if (w.readyState === 1) w.send(s); }, close: () => w.close() };
    w.onmessage = e => { if (!up) { up = true; if (!win(l)) return; } this.got(l, e.data as string); }; w.onclose = () => { if (up) this.lost(l); else if (tries > 1 && !this.closed && !(this.link && this.via === 'direct')) setTimeout(() => this.dialRelay(win, fail, tries - 1), 1000); else fail(); };
  }
  send(m: Msg) { this.link?.send(JSON.stringify(m)); }
  close() { this.closed = true; clearInterval(this.hb); clearTimeout(this.renew); this.link?.close(); this.peer?.destroy(); }
}

/** Tikker in een worker: loopt door als de gastheer even naar een ander tabblad gaat. */
export class Beat {
  w: Worker; constructor(f: () => void) { this.w = new Worker(URL.createObjectURL(new Blob(['let i;onmessage=e=>{clearInterval(i);if(e.data)i=setInterval(()=>postMessage(0),e.data)}'], { type: 'text/javascript' }))); this.w.onmessage = f; }
  set(ms: number) { this.w.postMessage(ms); } stop() { this.w.terminate(); }
}
