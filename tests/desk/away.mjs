#!/usr/bin/env node
// A paper desk that was not running: node tests/desk/away.mjs
// A position is stored, the candles move while the Lab is closed, the Lab starts again with the price beyond a level.
// The trade must end as the candles say (the level, or the open after a gap; the stop first), never at the price of the restart.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const rows = [], check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${msg ? ` — ${String(msg).slice(0, 200)}` : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms)), TF = 900, SYM = 'XAUUSDm';
const STRAT = '//@version=6\nstrategy("never trades", overlay=true)\nif close > 1000000\n    strategy.entry("L", strategy.long)\n';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-away-')), stateF = path.join(home, 'fake_mt5.json');
const setState = s => fs.writeFileSync(stateF, JSON.stringify({ account: 'A', ...s }));
function start(port) {
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MOCK: '0', MT5: '1', QL_TEST: '1', QL_DESK_MS: '700', QL_MT5_POLL_MS: '600000', FAKE_MT5_STATE: stateF, QL_PYTHON: `${process.execPath} ${path.join(ROOT, 'tests', 'broker', 'fake-bridge.mjs')}` }, stdio: 'ignore' });
  const U = `http://127.0.0.1:${port}`;
  return { srv, get: p => fetch(U + p).then(r => r.json()), post: (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()),
    async ready() { for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/mt5/state').then(r => r.json())).ready) return true; } catch { /* starting */ } await wait(250); } return false; },
    stop: () => new Promise(r => { srv.on('close', r); srv.kill(); }) };
}
let port = 39500 + Math.floor(Math.random() * 200);
// one desk, made once; every case starts from a copy of it
setState({});
let S = start(port); await S.ready();
const made = await S.post('/api/desk/create', { name: 'away', code: STRAT, mode: 'paper', markets: [{ symbol: SYM, interval: '15m' }], risk: { riskPct: 1 }, news: { calendar: false, headlines: false }, analyst: { minPf: 0 }, telegram: false });
await S.stop();
if (!made.ok) { console.log(`✗ desk not created — ${made.error}`); process.exit(1); }
const file = path.join(home, 'data', 'desks', `${made.desk.id}.json`), clean = fs.readFileSync(file, 'utf8');

const LONG = { side: 'long', sl: 1990, tp: 2020 }, SHORT = { side: 'short', sl: 2010, tp: 1980 };
// bars: {how many bars ago (0 = the one still forming): [open, high, low, close]}
async function run(name, { pos = LONG, bars = {}, tick = 2000, norates = false, flatAgo = 0, then = null }, want) {
  if (TF - (Date.now() / 1000) % TF < 25) await wait((TF - (Date.now() / 1000) % TF + 2) * 1000); // not across a bar's edge
  const now = Math.floor(Date.now() / 1000), t0 = now - now % TF, at = k => t0 - k * TF;
  const d = JSON.parse(clean), k = `${d.mk ? Object.keys(d.mk)[0] : ''}`, mk = d.mk[k];
  mk.lastBar = at(9); mk.lastStub = at(8); mk.histFrom = at(400);
  d.state = 'running'; delete d.watchAt;
  d.positions = [{ id: 'p1', sid: 's1', symbol: mk.symbol, interval: '15m', qty: 0.1, entry: 2000, valuePerUnit: 100, riskMoney: 100, commPct: 0, entryComm: 0, et: at(8), checkedTo: at(8) - 1, ...pos }];
  if (flatAgo) { const due = new Date(at(flatAgo) * 1000); d.cfg.risk.flatAt = due.toISOString().slice(11, 16); d.flatSince = 0; }
  fs.writeFileSync(file, JSON.stringify(d));
  const state = { flat: 2000, bars: { [SYM]: Object.fromEntries(Object.entries(bars).map(([n, x]) => [at(+n), x])) }, tick: { [SYM]: tick }, norates };
  setState(state);
  const S = start(++port); let x = null;
  try {
    await S.ready();
    const read = async () => (await S.get(`/api/desk/${made.desk.id}`)).desk;
    for (let i = 0; i < 12; i++) { await wait(500); x = await read(); if (x.closed.length) break; }
    if (then) { setState({ ...state, tick: { [SYM]: then } }); for (let i = 0; i < 12; i++) { await wait(500); x = await read(); if (x.closed.length) break; } }
  } finally { await S.stop(); }
  const c = x.closed[0], got = c ? [c.why, c.exit] : ['open'];
  check(name, JSON.stringify(got) === JSON.stringify(want), `${got.join(' ')}, wanted ${want.join(' ')}`);
}

await run('target passed while closed: booked at the target', { bars: { 3: [2000, 2025, 1999, 2022] }, tick: 2050 }, ['tp', 2020]);
await run('stop first, then a rally above the target: it is a stop', { bars: { 4: [2000, 2001, 1985, 1995], 2: [1995, 2030, 1994, 2028] }, tick: 2050 }, ['sl', 1990]);
await run('a gap over the target: the open of that bar', { bars: { 3: [2030, 2035, 2028, 2031] }, tick: 2050 }, ['tp', 2030]);
await run('short, target passed while closed', { pos: SHORT, bars: { 3: [2000, 2001, 1975, 1978] }, tick: 1950 }, ['tp', 1980]);
await run('short, stop first, then a fall below the target', { pos: SHORT, bars: { 4: [2000, 2015, 1999, 2005], 2: [2000, 2001, 1970, 1972] }, tick: 1950 }, ['sl', 2010]);
await run('stop hit and the price came back: still a stop', { bars: { 3: [2000, 2001, 1985, 2000] }, tick: 2000 }, ['sl', 1990]);
await run('the hit is in the bar that is still forming', { bars: { 0: [2000, 2025, 1999, 2022] }, tick: 2050 }, ['tp', 2020]);
await run('closing time passed while closed: the open at that time', { flatAgo: 4, bars: { 4: [2005, 2006, 2004, 2005] }, tick: 2050 }, ['flat', 2005]);
await run('nothing was hit: the position stays', { tick: 2001 }, ['open']);
await run('no candles: the quote alone does not close it', { norates: true, tick: 2050 }, ['open']);
await run('after the start a live quote closes it as before', { tick: 2001, then: 2026 }, ['tp', 2026]);

console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); fs.rmSync(home, { recursive: true, force: true }); process.exit(rows.every(Boolean) ? 0 : 1);
