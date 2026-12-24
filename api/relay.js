// Doorgeefluik voor spelers bij wie rechtstreeks contact (WebRTC) niet lukt.
// Kent het spel niet: geeft alleen berichten door tussen gastheer en gasten van één kamer.
// Kamers leven in het geheugen van één instantie; clients proberen opnieuw als ze elkaar mislopen.
import http from 'node:http';
import { WebSocketServer } from 'ws';

const rooms = new Map(); // code -> { key, hosts: ws[], guests: Map<id, ws> }
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
const put = (ws, d) => { if (ws && ws.readyState === 1) ws.send(typeof d === 'string' ? d : JSON.stringify(d)); };
let teller = 0;

function handle(ws, url) {
  const q = url.searchParams, code = (q.get('kamer') ?? '').toUpperCase(), key = q.get('sleutel') ?? '';
  if (!/^[A-Z0-9]{5}$/.test(code)) return ws.close(4000, 'ongeldige code');
  let r = rooms.get(code); ws.on('error', () => ws.close());
  if (key) {
    if (r && r.key !== key) return ws.close(4003, 'bezet'); if (!r && rooms.size >= 300) return ws.close(4008, 'vol');
    if (!r) rooms.set(code, (r = { key, hosts: [], guests: new Map() })); r.hosts.push(ws); put(ws, { ok: 1 }); for (const id of r.guests.keys()) put(ws, { open: id });
    ws.on('message', b => { let m; try { m = JSON.parse(b.toString()); } catch { return; } if (m.shut) r.guests.get(m.shut)?.close(4001, 'verwijderd'); else if (m.to && typeof m.d === 'string') put(r.guests.get(m.to), m.d); });
    ws.on('close', () => { r.hosts = r.hosts.filter(h => h !== ws); if (!r.hosts.length) { rooms.delete(code); for (const g of r.guests.values()) g.close(4004, 'gastheer weg'); } });
  } else {
    if (!r) return ws.close(4004, 'geen kamer hier'); if (r.guests.size >= 24) return ws.close(4008, 'vol');
    const id = (++teller).toString(36) + Math.random().toString(36).slice(2, 8); r.guests.set(id, ws); put(r.hosts.at(-1), { open: id }); put(ws, '{"t":"hartslag"}');
    ws.on('message', b => put(r.hosts.at(-1), { from: id, d: b.toString() })); ws.on('close', () => { r.guests.delete(id); put(r.hosts.at(-1), { gone: id }); });
  }
}
export function attach(server) {
  server.on('upgrade', (req, sock, head) => { const url = new URL(req.url ?? '/', 'http://x'); if (!url.pathname.startsWith('/api/relay')) return; wss.handleUpgrade(req, sock, head, ws => handle(ws, url)); });
}
const server = http.createServer((_, res) => { res.setHeader('content-type', 'text/plain'); res.end('ok'); });
attach(server);
export default server;
