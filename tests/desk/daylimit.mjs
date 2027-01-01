#!/usr/bin/env node
// Desk day-limit test: node tests/desk/daylimit.mjs (about two minutes)
// risk.dayWorstPct (the worst case of the day at the stops) and risk.flatAt (every position closed at HH:MM UTC): the arithmetic, a paper
// replay with and without them, the live clock on paper and through the stand-in MT5 bridge. Both are off by default.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { dayWorst, flatAfter, riskCheck, normConfig, pnlOf, commOf } from '../../desk.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), rows = [], near = (a, b, e = 0.011) => Math.abs(a - b) <= e;
const check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${String(msg).slice(0, 260)}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const LIB = fs.readFileSync(path.join(ROOT, 'library', 'strat_ema_atr.pine'), 'utf8');
const hhmm = t => new Date(t * 1000).toISOString().slice(11, 16);
let nextPort = 39000 + Math.floor(Math.random() * 600);
async function start(env) {
  const port = nextPort++, srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), ...env }, stdio: 'ignore' }), U = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(250); }
  return { get: p => fetch(U + p).then(r => r.json()), post: (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()),
    stop: () => new Promise(r => { if (srv.exitCode !== null || srv.signalCode) return r(); srv.once('exit', r); srv.kill(); }) };
}

// ───── the arithmetic
{
  const T = (h, m = 0, d = 5) => Date.UTC(2026, 0, d, h, m) / 1000;
  check('flat time: the next moment strictly after the entry', flatAfter(T(10), '20:55') === T(20, 55) && flatAfter(T(20, 55), '20:55') === T(20, 55, 6) && flatAfter(T(23), '20:55') === T(20, 55, 6) && flatAfter(T(10), '') === null, hhmm(flatAfter(T(10), '20:55')));
  const pos = (side, entry, sl, qty = 1, commPct = 0) => ({ symbol: 'X', side, entry, sl, qty, valuePerUnit: 1, commPct, entryComm: commPct ? entry * qty * commPct / 100 : 0 });
  const cfg = normConfig({ markets: [], risk: { dayWorstPct: 3 } }), st = (open, dayPnl = 0) => ({ open, dayPnl, dayStartEquity: 10000, dayTrades: 0, halted: false });
  const a = dayWorst(cfg, st([pos('long', 100, 0.5 + 99), pos('short', 100, 150)], -120), 129.5), b = dayWorst(cfg, st([pos('long', 100, 0.5 + 99), pos('short', 100, 150)], -120), 129.6);
  check('worst case = today\'s loss + open risk + the new trade; exactly the limit is allowed, a cent more is not', a.ok && a.limit === 300 && near(a.used, 170.5) && !b.ok, `${a.used} of ${a.limit}; ${b.why}`);
  const c = dayWorst(cfg, st([pos('long', 100, 110)], 500), 300), e = dayWorst(cfg, st([pos('long', 100, 110)], 500), 301);
  check('a profit of the day or a stop in profit does not widen the limit', c.ok && c.used === 0 && !e.ok, `${c.used}`);
  const f = dayWorst(cfg, st([pos('long', 1000, 990, 1, 0.1)]));
  check('both commissions are inside', near(f.used, 10 + 1 + 0.99), f.used);
  check('a position without a stop blocks new entries', !dayWorst(cfg, st([pos('long', 100, null)]), 1).ok);
  const rc = riskCheck(cfg, st([], -300), { symbol: 'X', now: T(10) }), off = normConfig({ markets: [] });
  check('limit used up → the risk manager refuses before the Strategist is asked; off by default', !rc.ok && /худший случай/.test(rc.why.join()) && off.risk.dayWorstPct === 0 && off.risk.flatAt === '' && dayWorst(off, st([]), 1e9) === null && normConfig({ markets: [], risk: { flatAt: '25:00' } }).risk.flatAt === '', rc.why.join());
}

const mk = [{ symbol: 'XAUUSD', interval: '5m' }, ...['BTCUSDT', 'ETHUSDT', 'EURUSD'].map(symbol => ({ symbol, interval: '15m' }))], // four markets: two trades have to be open at once
   news = { calendar: false, headlines: false };
const desk = (name, risk = {}) => ({ name, code: LIB, source: 'library', mode: 'paper', markets: mk, account: { start: 10000 }, news, telegram: false, risk: { riskPct: 1, maxOpen: 5, maxPerSymbol: 1, maxTradesDay: 50, ...risk } });
const paperHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ql-dl-'));
async function run(name, risk, bars = 300) { // one replay on a server of its own
  const S = await start({ QL_HOME: paperHome(), MOCK: '1', QL_DESK_MS: '600000' });
  try { const c = await S.post('/api/desk/create', desk(name, risk)); return (await S.post('/api/debug/desk-replay', { id: c.desk.id, bars })).desk; } finally { await S.stop(); }
}
const all = d => [...d.closed, ...d.positions].sort((a, b) => a.et - b.et);
// rebuilt from the trades alone: at every entry the day's closed loss + the open trades at their stops + the new one
const peak = d => { const xs = all(d); let worst = 0; for (const t of xs) { const day = Math.floor(t.et / 86400), done = d.closed.filter(c => c.xt <= t.et && Math.floor(c.xt / 86400) === day).reduce((s, c) => s + c.net, 0);
  const open = xs.filter(p => p !== t && p.et <= t.et && (!p.xt || p.xt > t.et) && xs.indexOf(p) < xs.indexOf(t)), risk = p => Math.max(0, -pnlOf(p, p.sl) + commOf(p, p.sl) + (p.entryComm || 0));
  worst = Math.max(worst, Math.max(0, -done) + open.reduce((s, p) => s + risk(p), 0) + risk(t)); } return worst; };
async function replays() {
  try {
    let bars = 300, D0 = await run('off'); if (peak(D0) <= 155) D0 = await run('off', {}, bars = 500); // the synthetic bars depend on the clock
    const long = all(D0).filter(x => x.xt).sort((a, b) => (b.xt - b.et) - (a.xt - a.et))[0]; // the flat times are taken inside the longest trade, so there is something to close
    const mid = Math.ceil((long.et + (long.xt - long.et) / 3) / 900) * 900, at = hhmm(mid), inside = hhmm(mid + 420);
    const [D1, D2, D3] = await Promise.all([run('worst', { dayWorstPct: 1.5 }, bars), run('flat', { flatAt: at }, bars), run('flat2', { flatAt: inside }, bars)]);
    const refused = D1.log.filter(e => e.agent === 'chief' && /худший случай дня/.test(e.text)).length;
    check('replay with 1.5%: no entry ever goes over the limit, some are refused; without the limit the same signals do go over', all(D1).length > 0 && peak(D1) <= 10000 * 1.02 * 0.015 && refused > 0 && peak(D0) > 155 && all(D1).length < all(D0).length, `peak ${peak(D1).toFixed(2)} against ${peak(D0).toFixed(2)}, trades ${all(D1).length} / ${all(D0).length}, refused ${refused}`);
    const fl = d => d.closed.filter(c => c.why === 'flat'), end = d => Math.max(...all(d).map(x => x.xt || x.et));
    const late = (d, t) => all(d).filter(p => (p.xt || end(d) - 900) > flatAfter(p.et, t) + 900);
    check('replay with a flat time (on a bar border and inside a bar): nothing lives past it by more than a bar', fl(D2).length > 0 && fl(D3).length > 0 && !late(D2, at).length && !late(D3, inside).length && fl(D2).every(c => c.xt - flatAfter(c.et, at) < 60) && fl(D3).every(c => { const lag = c.xt - flatAfter(c.et, inside); return lag > 0 && lag < 540; }), `${at} and ${inside}: ` + [...fl(D2), ...fl(D3)].map(c => `${c.symbol} ${hhmm(c.xt)}`).join(', '));
    check('off: no close by time', D0.closed.length > 0 && !fl(D0).length);
  } catch (e) { check('replays crashed', false, e.stack); }
}
async function live() { // the live clock on paper: a position put into the desk file, then the server started on it
  const home = paperHome(), env = { QL_HOME: home, MOCK: '1' }; let S = await start({ ...env, QL_DESK_MS: '600000' });
  try {
    const id = (await S.post('/api/desk/create', desk('live'))).desk.id, now = () => Math.floor(Date.now() / 1000), px = (await S.get(`/api/desk/${id}/chart?k=${encodeURIComponent('BTCUSDT|15m')}`)).bars.at(-1).c;
    await S.stop();
    const f = [path.join(home, 'desks', `${id}.json`), path.join(home, 'data', 'desks', `${id}.json`)].find(x => fs.existsSync(x));
    const pos = { id: 'plive', symbol: 'BTCUSDT', interval: '15m', side: 'long', qty: 0.01, entry: px, sl: px * 0.5, tp: px * 2, valuePerUnit: 1, units: 'unit', riskMoney: 50, srcKey: null, et: now() - 600, checkedTo: now(), commPct: 0.1, entryComm: 0 };
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), positions: [pos] }));
    S = await start({ ...env, QL_DESK_MS: '400' });
    const past = hhmm(now() - 120), s1 = await S.post(`/api/desk/${id}/settings`, { risk: { flatAt: past, dayWorstPct: 2 } }); await wait(2000);
    const v = (await S.get(`/api/desk/${id}`)).desk;
    check('a time that already passed today closes nothing until tomorrow; the day panel shows the worst case', s1.ok && s1.desk.cfg.risk.flatAt === past && v.positions.length === 1 && v.worst && v.worst.used > 0 && v.worst.limit > 0, JSON.stringify(v.worst));
    await S.stop();
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), flatSince: 0 })); // as if the setting had been there before the entry
    S = await start({ ...env, QL_DESK_MS: '400' }); let x = null; for (let i = 0; i < 20 && !x; i++) { await wait(300); x = (await S.get(`/api/desk/${id}`)).desk.closed.find(c => c.id === 'plive'); }
    check('the live clock on paper: the position is closed at the market, reason «flat»', x && x.why === 'flat' && x.exit > 0, x ? `${x.symbol} ${x.entry} → ${x.exit}` : 'still open');
  } catch (e) { check('live part crashed', false, e.stack); } finally { await S.stop(); }
}
async function mt5() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-dl5-')), stateF = path.join(home, 'fake_mt5.json'); fs.writeFileSync(stateF, JSON.stringify({ account: 'A' }));
  const S = await start({ QL_HOME: home, MOCK: '0', MT5: '1', QL_TEST: '1', QL_DESK_MS: '1000', QL_MT5_POLL_MS: '600000', FAKE_MT5_STATE: stateF, FAKE_LOG: path.join(home, 'fake.log'), QL_PYTHON: `${process.execPath} ${path.join(ROOT, 'tests', 'broker', 'fake-bridge.mjs')}` });
  const STRAT = '//@version=6\nstrategy("t", overlay=true)\nf = ta.ema(close, 3)\ns = ta.ema(close, 8)\na = ta.atr(14)\nif ta.crossover(f, s)\n    strategy.entry("L", strategy.long)\n    strategy.exit("LX", "L", stop = close - 2 * a, limit = close + 3 * a)\nif ta.crossunder(f, s)\n    strategy.entry("S", strategy.short)\n    strategy.exit("SX", "S", stop = close + 2 * a, limit = close - 3 * a)\n';
  try {
    for (let i = 0; i < 40; i++) { if ((await S.get('/api/mt5/state')).ready) break; await wait(250); }
    const c = await S.post('/api/desk/create', { name: 'mt5', code: STRAT, mode: 'mt5demo', markets: [{ symbol: 'XAUUSDM', interval: '15m' }], risk: { riskPct: 1, maxOpen: 5, maxTradesDay: 50, followExits: false }, news, telegram: false });
    const id = c.desk.id; await S.post('/api/debug/desk-replay', { id, bars: 120 });
    const n = (await S.get(`/api/desk/${id}`)).desk.positions.length, now = Math.floor(Date.now() / 1000), t = Math.ceil((now + 2) / 60) * 60;
    await S.post(`/api/desk/${id}/settings`, { risk: { flatAt: hhmm(t) } });
    await wait(1500); const before = (await S.get(`/api/desk/${id}`)).desk.positions.length;
    let d; for (let i = 0; i < 70; i++) { await wait(1000); d = (await S.get(`/api/desk/${id}`)).desk; if (!d.positions.length) break; }
    const fl = d.closed.filter(x => x.why === 'flat');
    check('MT5 demo: at the set minute every position is closed through the broker', n > 0 && before === n && !d.positions.length && fl.length === n && fl.every(x => x.ticket >= 9000), `${n} open, ${fl.length} closed at ${hhmm(t)}`);
  } catch (e) { check('MT5 part crashed', false, e.stack); } finally { await S.stop(); }
}
await Promise.all([replays(), live(), mt5()]);
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`);
process.exit(rows.every(Boolean) ? 0 : 1);
