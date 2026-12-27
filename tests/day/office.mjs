// Pandich Lab — «Дейтрейдеры»: the office loop on the author's example day (TSLA, Monday 2026-10-19) with a moving clock.
// The market is fed bar by bar from the fixture; a US stock is { valuePerUnit 1, step 1 }, so every number must equal the original's.
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as DT from '../../daytrade.mjs'; import { createDayOffice, unzipFirst } from '../../dayoffice.mjs';
const dir = path.dirname(fileURLToPath(import.meta.url));
// the fixtures (a stock's quotes, an extract of the House index) are not redistributed with the project: take them from day-trader-skill or save your own
if (!fs.existsSync(path.join(dir, 'fixtures/TSLA-60d5m.json.gz'))) { console.log('skipped: no tests/day/fixtures'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${got === undefined ? '' : ` — got ${JSON.stringify(got)}`}`); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);
const y = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'fixtures/TSLA-60d5m.json.gz'))).toString()).chart.result[0], q = y.indicators.quote[0];
const all = y.timestamp.map((t, i) => ({ openTime: t * 1000, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] || 0 })).filter(b => b.close != null && b.openTime % 300000 === 0);
const at = hm => DT.nyToUtc('2026-10-19', DT.minOf(hm));

function office(cfg, { quote, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dayoffice-')) } = {}) {
  let now = at('09:00');
  const seen = () => all.filter(b => b.openTime <= now), lastPx = () => { const b = seen().pop(); return b ? (b.openTime + 300000 <= now ? b.close : b.open) : 360; };
  const sent = [];
  const D = { dir: tmp, now: () => now, mock: true, digits: () => 2, telegram: async t => { sent.push(t); },
    bars: async (s, tf, n) => (tf === '1d' ? Array.from({ length: 60 }, (_, i) => ({ openTime: at('00:00') - (60 - i) * 86400e3, close: 300 + i })) : seen().slice(-n).map(b => (b.openTime + 300000 > now ? { ...b, close: b.open, high: b.open, low: b.open } : b))),
    quotes: async syms => syms.map(s => { const p = quote ? quote(now) ?? lastPx() : lastPx(); return { symbol: s, price: p, bid: p, ask: p, prevClose: 360, chgPct: 100 * (p / 360 - 1) }; }),
    spec: async () => ({ valuePerUnit: 1, step: 1, min: 1, max: 1e9, digits: 2 }), fetchText: async () => { throw new Error('offline'); }, fetchBuf: async () => { throw new Error('offline'); } };
  const o = createDayOffice(D);
  return { o, sent, set: t => { now = t; }, async run(from, to, stepSec = 30) { for (let t = at(from); t <= at(to); t += stepSec * 1000) { now = t; await o.tick(); } }, post: async (sub, body) => { let out; await o.handle({ method: 'POST' }, {}, new URL(`http://x/api/dayoffice/${sub}`), { sendJSON: (_r, _c, j) => { out = j; }, readBody: async () => body, localOrigin: () => true, sseSink: () => () => {} }); return out; } };
}
if (process.argv[2] === '--seed') {
  const manual = process.argv[4] === 'manual', tmp = process.argv[3]; fs.mkdirSync(tmp, { recursive: true });
  const t = office(undefined, { tmp, quote: now => (now < at('10:17') ? 364.18 : null) });
  await t.post('settings', { cfg: { markets: ['TSLA'], target: '1R', confirm: manual ? 'manual' : 'auto', telegram: false } }); await t.post('start', {});
  await t.run('09:00', manual ? '10:16' : '10:20'); await t.post('pause', {});
  process.exit(0);
}

// 1) the reel: 1R target, auto confirm on paper
{
  const t = office(undefined, { quote: now => (now < at('10:17') ? 364.18 : null) }); await t.post('settings', { cfg: { markets: ['TSLA'], target: '1R' } }); await t.post('start', {});
  await t.run('09:00', '09:44'); let v = t.o.view();
  eq('forming', [v.markets[0].phase, v.positions.length], ['forming', 0]);
  await t.run('09:44:30'.slice(0, 5), '10:14'); v = t.o.view();
  eq('waiting', [v.markets[0].status, v.markets[0].or.high, v.markets[0].or.low, v.markets[0].level], ['waiting', 362.18, 354.47, 362.18]);
  await t.run('10:14', '10:16'); v = t.o.view();
  const p = v.positions[0], m = v.markets[0];
  eq('triggered and bought', [m.trigger.time, m.trigger.price, m.plan.stop, m.plan.target, p && p.qty, p && p.sl, p && p.tp], ['10:15', 364.18, 358.32, 370.04, 8, 358.32, 370.04]);
  ok('time machine', Math.abs(v.tm.p_target + v.tm.p_stop + v.tm.p_neither - 1) < 1e-9 && v.tm.history.triggered === 33 && v.tm.replays === 10000 && v.tm.seed === 19, v.tm);
  ok('time machine until 15:55', v.tm.until === '15:55' && v.tm.pool_sessions === 59, [v.tm.until, v.tm.pool_sessions]);
  eq('sizing', [m.sizing.qty, m.sizing.bound, m.risk.verdict], [8, 'убыток на сделку', 'PASS']);
  eq('day', [v.day.entries, v.day.atRisk <= 50], [1, true]);
  const steps = v.setups[0].steps.map(s => s.agent);
  eq('pipeline order', steps, ['scanner', 'news', 'entry', 'exit', 'timemachine', 'budget', 'risk', 'broker', 'alerts']);
  ok('telegram entry', t.sent.some(x => /куплено 8/.test(x)), t.sent);
  await t.run('10:16', '16:05', 60); v = t.o.view();
  eq('flat by the close', [v.positions.length, v.closed.length, ['stop', 'target', 'flat'].includes(v.closed[0].why)], [0, 1, true]);
  ok('balance moved by the trade', Math.abs(v.account.balance - 5000 - v.closed[0].net) < 0.011, v.account);
  ok('one trade a market a day', v.day.entries === 1 && v.markets[0].done, v.day);
  ok('alerts bell', v.log.some(e => e.agent === 'alerts' && /открыта \(9:30\)/.test(e.text)));
  console.log(`  day result: ${v.closed[0].why} ${v.closed[0].net} (${v.closed[0].r}R), exit ${v.closed[0].exit}`);
}
// 2) manual confirm: nothing is bought without a yes; a yes after the price ran away is blocked by the risk check
{
  const t = office(undefined, { quote: now => (now < at('10:17') ? 364.18 : now >= at('10:50') ? 366.48 : null) }); await t.post('settings', { cfg: { markets: ['TSLA'], target: '1R', confirm: 'manual' } }); await t.post('start', {});
  await t.run('09:00', '10:16'); let v = t.o.view();
  eq('ticket waits', [v.positions.length, v.tickets.length, v.setups[0].decision], [0, 1, 'wait']);
  t.set(at('10:52')); await t.o.tick(); // 10:52: the real quote was 366.48 in the original's example
  const r = await t.post('approve', { id: v.tickets[0].id }); v = r.office;
  ok('late yes is blocked by the risk check', v.positions.length === 0 && v.log.some(e => e.agent === 'risk' && /БЛОК при повторной проверке/.test(e.text)), v.log.slice(-2));
  const t2 = office(undefined, { quote: now => (now < at('10:17') ? 364.18 : null) }); await t2.post('settings', { cfg: { markets: ['TSLA'], target: '1R', confirm: 'manual' } }); await t2.post('start', {});
  await t2.run('09:00', '10:16'); const id = t2.o.view().tickets[0].id; const d = await t2.post('decline', { id });
  eq('decline', [d.office.positions.length, d.office.tickets.length, d.office.markets[0].done], [0, 0, true]);
  const t3 = office(); await t3.post('settings', { cfg: { markets: ['TSLA'], confirm: 'manual' } }); await t3.post('start', {});
  await t3.run('09:00', '15:35', 60); ok('ticket expires at the cutoff', t3.o.view().tickets.length === 0 && t3.o.view().log.some(e => /тикет истёк/.test(e.text)));
}
// 3) limits: a daily loss already used up blocks the entry; a blocked ticker never trades; a paused office does nothing
{
  const t = office(undefined, { quote: now => (now < at('10:17') ? 364.18 : null) }); await t.post('settings', { cfg: { markets: ['TSLA'], target: '1R', max_daily_loss_usd: 40 } }); await t.post('start', {});
  await t.run('09:00', '10:16'); let v = t.o.view();
  ok('daily loss blocks', v.positions.length === 0 && /дневной убыток/.test(v.markets[0].risk.reasons.join()), v.markets[0].risk);
  const b = office(); await b.post('settings', { cfg: { markets: ['TSLA'], blocked: ['TSLA'] } }); await b.post('start', {}); await b.run('09:00', '10:16');
  ok('blocked ticker', b.o.view().positions.length === 0 && /запрещённых/.test(b.o.view().markets[0].note), b.o.view().markets[0]);
  const z = office(); await z.post('settings', { cfg: { markets: ['TSLA'] } }); await z.run('09:00', '10:16'); eq('paused', [z.o.view().positions.length, z.o.view().setups.length], [0, 0]);
}
// 4) the stop is hit on a quote: the loss is about the max loss, the day counts it
{
  const t = office(undefined, { quote: now => (now >= at('10:30') ? 358.30 : now < at('10:17') ? 364.18 : null) }); await t.post('settings', { cfg: { markets: ['TSLA'], target: '1R' } }); await t.post('start', {});
  await t.run('09:00', '10:31'); const v = t.o.view();
  eq('stopped', [v.closed[0].why, v.closed[0].net, v.closed[0].r, v.account.balance], ['stop', -47.04, -1, 4952.96]);
}
// 5) the zip reader on the House Clerk fixture
{ const xml = unzipFirst(fs.readFileSync(path.join(dir, 'fixtures/2026FD.zip')), /FD\.xml$/i); ok('unzip', /<Member>/.test(xml) && DT.parsePtrIndex(xml, 'pelosi', 2026).length > 0); }

console.log(`${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
