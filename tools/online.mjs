// Rooktest in echte browsers: gastheer + gast spelen online, gast valt weg en komt terug.
// Gebruik: node tools/online.mjs [url] [map voor schermafdrukken]
import { chromium } from 'playwright';
const REC = () => { window.__H = {}; setInterval(() => { const s = __dv.sim; if (__dv.mode === 'spel') window.__H[s.s.tick] = s.hash(); }, 15); };
// Vergelijkt de stand per stap; een gast loopt online altijd een paar stappen achter.
const gelijk = async (A, B) => { const [x, y] = await Promise.all([A, B].map(p => p.evaluate(() => { const h = window.__H; window.__H = {}; return h; }))), k = Object.keys(x).filter(t => t in y); return { samen: k.length, anders: k.filter(t => x[t] !== y[t]).length }; };
const url = process.argv[2] ?? 'http://localhost:4173/', dir = process.argv[3] || '', net = process.argv[4] ? '&net=' + process.argv[4] : ''; const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--disable-features=WebRtcHideLocalIpsWithMdns'] }).catch(() => chromium.launch());
const errs = []; const page = async n => { const c = await b.newContext({ viewport: { width: 1440, height: 860 } }); const p = await c.newPage(); p.on('pageerror', e => errs.push(n + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(n + ' [' + m.type() + '] ' + m.text().slice(0, 300)); }); return p; };
const shot = (p, n) => dir && p.screenshot({ path: `${dir}/${n}.png` }); const st = p => p.evaluate(() => ({ t: __dv.sim.s.tick, h: __dv.sim.hash(), q: __dv.queue, me: __dv.me, ai: __dv.sim.s.players.map(p => p.ai), pop: __dv.sim.s.players.map(p => p.pop) }));
const A = await page('gastheer'), B = await page('gast');
try {
  await A.goto(url + '?' + net.slice(1)); await A.waitForTimeout(2500); await shot(A, '1-begin'); await A.getByLabel('Je naam').fill('Speler'); await A.getByRole('button', { name: 'Nieuw spel met vrienden' }).click(); await A.locator('.codeblok b').waitFor({ timeout: 20000 }); const code = await A.locator('.codeblok b').textContent();
  await B.goto(url + '?spel=' + code + net); await B.getByLabel('Je naam').fill('Collega'); await B.getByRole('button', { name: 'Meedoen' }).click(); await B.getByRole('button', { name: 'Ik ben klaar' }).click({ timeout: 25000 }); await A.getByRole('button', { name: 'Computer erbij' }).click(); await B.getByLabel('Bericht').fill('3'); await B.getByLabel('Bericht').press('Enter'); await A.waitForTimeout(700); await shot(A, '2-lobby');
  await A.getByRole('button', { name: 'Start het spel' }).click(); await B.waitForFunction(() => __dv.mode === 'spel'); await A.waitForTimeout(1500);
  for (const p of [A, B]) await p.evaluate(() => { const { sim, me, cmd } = __dv; const v = sim.units.filter(u => u.o === me), t = sim.blds.find(b => b.o === me); cmd({ c: 'act', u: v.slice(0, 3).map(u => u.id), id: sim.nearRes('braam', t.x, t.y, 20).id }); cmd({ c: 'act', u: v.slice(3).map(u => u.id), id: sim.nearRes('boom', t.x, t.y, 20).id }); cmd({ c: 'train', e: t.id, i: 'dorpeling' }); __dv.sel.add(v[0].id); });
  console.log('route:', await B.evaluate(() => __dv.via)); await A.waitForTimeout(16000); await shot(A, '3-spel-gastheer'); await shot(B, '4-spel-gast');
  const cmpr = async wat => { for (const p of [A, B]) await p.evaluate(REC); await A.waitForTimeout(5000); const g = await gelijk(A, B); console.log(wat, g); if (g.samen < 15 || g.anders) throw new Error('gastheer en gast lopen niet gelijk'); };
  await cmpr('samen spelen:');
  await B.goto('about:blank'); await A.waitForTimeout(13000); console.log('gast weg, computer speelt:', (await st(A)).ai); await B.goto(url + '?spel=' + code + net); await B.getByRole('button', { name: 'Meedoen' }).click(); await B.waitForFunction(() => __dv.mode === 'spel', null, { timeout: 30000 }); await A.waitForTimeout(3000);
  await cmpr('na terugkeer:'); if ((await st(A)).ai[1] !== 0) throw new Error('terugkeren mislukt');
} catch (e) { console.log('MISLUKT', e.message.slice(0, 600)); await shot(A, 'fout-a'); await shot(B, 'fout-b'); process.exitCode = 1; }
console.log('meldingen:', [...new Set(errs)].slice(0, 12)); await b.close();
