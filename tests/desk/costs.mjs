#!/usr/bin/env node
// Desk costs test: node tests/desk/costs.mjs (MOCK data)
// Both commissions in a trade's net and R, the gate after full costs with its 95% interval, the size at the live price, the trailing twin,
// the one-time upgrade of desks saved before 22.12.2026 and data/desks/_ops.json.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { sizeLive, roundTrip, scoutGate, scoutGateAsync, scoutTrades, upgradeCosts, normConfig, boardPrompt } from '../../desk.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), rows = [], near = (a, b, e = 0.011) => Math.abs(a - b) <= e;
const check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${String(msg).slice(0, 260)}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ───── pure functions
{
  const spec = { valuePerUnit: 1, min: 1e-5, max: 0, step: 1e-5, units: 'unit', minNotional: 5 }, plan = { qty: 2.14568, riskMoney: 100.57 }, L = { side: 'long', sl: 45199.78, tp: 45340.39, spec };
  const late = sizeLive(plan, { ...L, entry: 45335.26, commPct: 0.1, minNetRR: 1.2 }), noFilter = sizeLive(plan, { ...L, entry: 45335.26, commPct: 0.1 }), better = sizeLive(plan, { ...L, entry: 45210, commPct: 0 });
  check('live size: a late entry with no reward left is refused; without the filter its risk stays within the plan', !late.ok && late.netRR < 0 && noFilter.ok && noFilter.riskMoney <= 100.58 && noFilter.qty < plan.qty, JSON.stringify([late, noFilter]));
  check('live size: a price closer to the stop never increases the volume', better.ok && better.qty === plan.qty && better.riskMoney < 100.57, JSON.stringify(better));
  check('live size: beyond the stop or the target → refused; shorts mirror longs', !sizeLive(plan, { ...L, entry: 45199 }).ok && !sizeLive(plan, { ...L, entry: 45341 }).ok && sizeLive(plan, { side: 'short', sl: 110, tp: 80, entry: 100, spec }).netRR === 2, '');
  check('round trip = the spread once + the commission twice', near(roundTrip(45000, 0, 0.1), 90) && near(roundTrip(3600, 0.2, 0), 0.2) && roundTrip(100, null, 0) === 0, roundTrip(45000, 0, 0.1));
}
{
  let z = 7; const R = () => ((z = (z * 48271) % 2147483647) / 2147483647), bars = []; let p = 45000;
  for (let i = 0; i < 6000; i++) { const o = p, c = o + (R() + R() + R() - 1.5) * 90; bars.push({ openTime: Date.UTC(2026, 0, 1) + i * 300e3, closeTime: 0, open: o, high: Math.max(o, c) + R() * 40, low: Math.min(o, c) - R() * 40, close: c, volume: 1 }); p = c; }
  const cfg = { on: ['sweep', 'nr7'], rr: 2, stopAtr: { min: 0.2, max: 4 }, gate: { on: true, minPf: 1.15, minN: 80, halves: true } };
  const a = scoutTrades(bars, cfg, 5, 0, 0).sweep, b = scoutTrades(bars, cfg, 5, 0, 0.1).sweep, g0 = scoutGate(bars, cfg, 5, 0, 0).sweep, g1 = scoutGate(bars, cfg, 5, 0, 0.1).sweep;
  check('gate: the commission lowers every trade, PF falls, the interval surrounds the average', a.length > 80 && a.length === b.length && a.every((x, i) => b[i].r < x.r) && g1.pf < g0.pf && g0.lo < g0.avgR && g0.avgR < g0.hi && g0.proven === (g0.lo > 0), `n ${a.length}, PF ${g0.pf} → ${g1.pf}, avg ${g0.avgR} [${g0.lo}; ${g0.hi}] → ${g1.avgR}`);
  const free = { ...cfg, gate: { minPf: 0.5, minN: 1, halves: false } }, st = scoutGate(bars, { ...free, gate: { ...free.gate, strict: true } }, 5, 0, 0), up = scoutGate(bars, { ...free, gate: { ...free.gate, strict: true } }, 5, 0, -0.5);
  check('strict gate: without a proven plus nothing is allowed, a clear plus passes', Object.values(st).every(v => !v.allowed && /не доказан/.test(v.why)) && Object.values(scoutGate(bars, free, 5, 0, 0)).some(v => v.allowed) && typeof up === 'object', Object.entries(st).map(([i, v]) => `${i} ${v.avgR} [${v.lo}; ${v.hi}]`).join(', '));
  const T2 = bars.map((b, i) => ({ ...b, open: 45000 + i * 60, close: 45060 + i * 60, high: 45065 + i * 60 + (i % 7 === 0 ? 30 : 0), low: 44990 + i * 60 - (i % 5 === 0 ? 120 : 0) })), w = scoutGate(T2, { ...free, on: undefined, gate: { ...free.gate, strict: true } }, 5, 0, 0);
  check('strict gate: a steady trend gives at least one proven combination', Object.values(w).some(v => v.allowed && v.proven), Object.entries(w).filter(([, v]) => v.n).map(([i, v]) => `${i} ${v.n}/${v.avgR}`).join(', '));
  check('the gate computed in parts equals the plain one', JSON.stringify(await scoutGateAsync(bars, cfg, 5, 0, 0.1)) === JSON.stringify(scoutGate(bars, cfg, 5, 0, 0.1)), '');
}

// ───── server: an old desk file, ops, a replay with a commission
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-cost-')), port = 39500 + Math.floor(Math.random() * 90), U = `http://127.0.0.1:${port}`;
const get = p => fetch(U + p).then(r => r.json()), post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
let srv = null, out = '';
const start = async () => { srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MOCK: '1', QL_DESK_MS: '1000' } }); srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; }); for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/config')).ok) return true; } catch { /* starting */ } await wait(250); } return false; };
const stop = () => new Promise(r => { srv.on('close', r); srv.kill(); });
try {
  check('server up', await start());
  const base = { source: 'scouts', mode: 'paper', account: { start: 10000 }, risk: { riskPct: 1, maxOpen: 3, maxTradesDay: 50, trailShadow: 20 }, news: { calendar: false, headlines: false }, telegram: false };
  const on = ['sweep', 'asia', 'fvg', 'ob', 'snr', 'retest', 'silver', 'turtle', 'lbo', 'orb', 'nr7', 'squeeze', 'grail', 'rsi2'];
  const c = await post('/api/desk/create', { ...base, name: 'comm', markets: [{ symbol: 'XAUUSD', interval: '5m' }], scouts: { on, rr: 2 } });
  await post(`/api/desk/${c.desk.id}/pause`); await stop();
  { const f0 = path.join(home, 'data', 'desks', `${c.desk.id}.json`), j = JSON.parse(fs.readFileSync(f0, 'utf8')); for (const m of Object.values(j.mk)) m.commPct = 0.02; fs.writeFileSync(f0, JSON.stringify(j)); } // MOCK markets have no commission of their own
  await start();
  const r = (await post('/api/debug/desk-replay', { id: c.desk.id, bars: 600 })).desk, cl = r.closed, openE = r.positions.reduce((s, p) => s + (p.entryComm || 0), 0), sum = cl.reduce((s, x) => s + x.net, 0);
  check('replay with a commission: it is charged on both sides', cl.length > 3 && cl.every(x => x.entryComm > 0 && near(x.net, (x.exit - x.entry) * (x.side === 'long' ? 1 : -1) * x.qty * x.valuePerUnit - (x.entry + x.exit) * x.qty * x.valuePerUnit * x.commPct / 100, 0.02)), `${cl.length} trades, comm ${cl[0] && cl[0].commPct}`);
  check('the sum of the trades equals the change of the balance', near(r.balance - 10000 + openE, sum, 0.02 * (cl.length + 1)), `${(r.balance - 10000).toFixed(2)} vs ${sum.toFixed(2)}`);
  check('the setups feed carries the same result', (r.setups || []).filter(x => x.result).every(x => { const t = cl.find(y => y.sid === x.id); return !t || (t.net === x.result.net && t.r === x.result.r); }), '');
  check('risk per trade never above the plan', cl.every(x => x.riskMoney <= 10000 * 1.3 * 0.0101 && near(x.riskMoney, Math.abs(x.entry - x.sl) * x.qty * x.valuePerUnit, 0.02)), cl.map(x => x.riskMoney).join(', '));
  check('trailing twin: follows the same trades, the account is untouched', r.twin && r.twin.pips === 20 && r.twin.n > 0 && r.twin.n <= cl.length && near(r.twin.real, cl.reduce((s, x) => s + x.r, 0), 0.05) && r.twin.twin !== r.twin.real, JSON.stringify(r.twin));
  const f = await post('/api/desk/create', { ...base, name: 'rr', markets: [{ symbol: 'XAUUSD', interval: '5m' }], scouts: { on, rr: 2 }, risk: { ...base.risk, trailShadow: 0, minNetRR: 9 } });
  const fr = (await post('/api/debug/desk-replay', { id: f.desk.id, bars: 300 })).desk;
  check('the R:R filter skips entries with the reason in the journal', fr.closed.length + fr.positions.length === 0 && fr.log.some(e => e.agent === 'chief' && /R:R после комиссий/.test(e.text)) && fr.twin === null, (fr.log.find(e => /R:R после/.test(e.text)) || {}).text);
  // the same board twice; before the second replay the gate is marked: nr7 proven, everything else not
  const bd = { ...base, markets: [{ symbol: 'XAUUSD', interval: '5m' }], scouts: { on, rr: 2, board: true, tfs: ['15m'], gate: { on: true, minPf: 0.8, minN: 20, halves: false, unprovenRisk: 0.25 }, guard: { on: false } } };
  const b1 = await post('/api/desk/create', { ...bd, name: 'board' }); await post(`/api/desk/${b1.desk.id}/pause`); await stop();
  { const f1 = path.join(home, 'data', 'desks', `${b1.desk.id}.json`), j = JSON.parse(fs.readFileSync(f1, 'utf8')); for (const m of Object.values(j.mk)) for (const g of Object.values(m.gate)) for (const [i, v] of Object.entries(g)) v.proven = i === 'nr7'; fs.writeFileSync(f1, JSON.stringify(j)); }
  await start();
  const br = (await post('/api/debug/desk-replay', { id: b1.desk.id, bars: 1200 })).desk, bt = [...br.closed, ...br.positions], of = p => bt.filter(x => x.combo.startsWith('nr7|') === p);
  check('board: a combination without a proven edge trades at 0.25% risk, a proven one at 1%', of(true).length > 0 && of(false).length > 0 && of(false).every(x => x.riskMoney <= 10000 * 1.5 * 0.0025) && of(true).some(x => x.riskMoney > 10000 * 0.006), bt.map(x => `${x.combo}:${x.riskMoney}`).join(', '));
  // strict on a desk without the board: a one-time setting rebuilds the gate, nothing unproven trades, the setups are followed as shadows
  const sg = await post('/api/desk/create', { ...base, name: 'strict', markets: [{ symbol: 'XAUUSD', interval: '5m' }], scouts: { on, rr: 2 } }), sf = path.join(home, 'data', 'desks', `${sg.desk.id}.json`), sj = () => JSON.parse(fs.readFileSync(sf, 'utf8'));
  await stop(); fs.writeFileSync(path.join(home, 'data', 'desks', '_ops.json'), JSON.stringify([{ id: sg.desk.id, scouts: { gate: { on: true, strict: true, days: 1825, minPf: 1.15, minN: 80, halves: true } }, note: 'strict' }]));
  await start(); let s1; for (let i = 0; i < 160; i++) { s1 = sj(); if (Object.values(s1.mk).every(m => m.gateKey)) break; await wait(500); }
  check('strict: the gate is rebuilt on the long history', Object.values(s1.mk).every(m => m.gateKey && m.gate['5m'] && m.gateSpan['5m'].bars > 5000) && s1.cfg.scouts.gate.strict, JSON.stringify(Object.values(s1.mk).map(m => m.gateSpan)));
  await post(`/api/desk/${sg.desk.id}/pause`); await stop();
  const mark = f => { const j = sj(); for (const m of Object.values(j.mk)) for (const [i, v] of Object.entries(m.gate['5m'])) v.allowed = f(i); fs.writeFileSync(sf, JSON.stringify(j)); };
  mark(() => false); await start(); const n0 = (await post('/api/debug/desk-replay', { id: sg.desk.id, bars: 500 })).desk; await stop(); const sh = ((sj().aiState || {}).shadows || []).filter(x => x.kind === 'gated');
  check('strict: no proven combination → no entry at all, the setups are followed as shadows', n0.closed.length + n0.positions.length === 0 && n0.balance === 10000 && sh.length > 3 && sh.some(x => x.r !== null), `shadows ${sh.length}`);
  mark(i => i === 'nr7'); await start(); const n1 = (await post('/api/debug/desk-replay', { id: sg.desk.id, bars: 500 })).desk, tr1 = [...n1.closed, ...n1.positions];
  check('strict: only the proven combination trades', tr1.length > 0 && (n1.setups || []).filter(x => x.decision === 'go').length > 0 && (n1.log || []).filter(x => x.kind === 'setup').every(x => /NR7/.test(x.text) && !/Ликвидность|RSI\(2\)|FVG/.test(x.text)), `${tr1.length} trades`);
  await stop(); fs.writeFileSync(path.join(home, 'data', 'desks', '_ops.json'), JSON.stringify([{ id: sg.desk.id, delete: true }])); await start();
  check('ops: a deleted desk leaves the list, its files are kept as _deleted_*', !(await get(`/api/desk/${sg.desk.id}`)).desk && !fs.existsSync(sf) && fs.existsSync(path.join(home, 'data', 'desks', `_deleted_${sg.desk.id}.json`)) && !!(await get(`/api/desk/${b1.desk.id}`)).desk, '');
  // an old file: net without the entry commission, a gate without costs; ops change the settings, replace a market and pause another desk
  await stop();
  const F = id => path.join(home, 'data', 'desks', `${id}.json`), rd = id => JSON.parse(fs.readFileSync(F(id), 'utf8')), wr = (id, d) => fs.writeFileSync(F(id), JSON.stringify(d));
  const o = rd(c.desk.id), keep = JSON.parse(JSON.stringify(o.closed)), bal = o.account.balance; delete o.costV; for (const x of o.closed) { x.net = +(x.net + x.entryComm).toFixed(2); x.r = +(x.net / x.riskMoney).toFixed(2); } wr(o.id, o);
  const q = rd(b1.desk.id); delete q.costV; for (const m of Object.values(q.mk)) delete m.costV; q.state = 'running'; q.positions = []; wr(q.id, q);
  fs.writeFileSync(path.join(home, 'data', 'desks', '_ops.json'), JSON.stringify([{ id: o.id, risk: { trailPips: 0, trailShadow: 25, minNetRR: 1.2 }, note: 'ops one' }, { id: q.id, markets: [{ symbol: 'XAUUSD', interval: '5m' }, { symbol: 'BTCUSDM', interval: '5m' }] }, { id: f.desk.id, state: 'paused', note: 'duplicate' }]));
  check('server up again', await start());
  const o2 = (await get(`/api/desk/${o.id}`)).desk;
  check('upgrade: old trades get the entry commission once, the balance stays, ops are applied', o2.closed.every((x, i) => near(x.net, keep.slice(-200)[i].net)) && near(o2.balance, bal, 0.001) && o2.cfg.risk.trailShadow === 25 && o2.cfg.risk.minNetRR === 1.2 && o2.log.some(e => /Учёт исправлен/.test(e.text)) && o2.log.some(e => e.text === 'ops one'), `balance ${o2.balance}`);
  check('ops: the duplicate is paused, the ops file is used up', (await get(`/api/desk/${f.desk.id}`)).desk.state === 'paused' && !fs.existsSync(path.join(home, 'data', 'desks', '_ops.json')), '');
  let q2; for (let i = 0; i < 120; i++) { q2 = (await get(`/api/desk/${q.id}`)).desk; if (q2.mk['BTCUSDM|5m']) break; await wait(500); }
  check('the new market is built and the old gate is rebuilt with an interval', q2.mk['BTCUSDM|5m'] && q2.mk['BTCUSDM|5m'].gate && Object.values(q2.mk['XAUUSD|5m'].gate['5m']).some(v => v.lo !== null) && q2.cfg.markets.length === 2, Object.keys(q2.mk).join(', '));
  await stop(); await start();
  const o3 = (await get(`/api/desk/${o.id}`)).desk;
  check('a second start changes nothing', JSON.stringify(o3.closed) === JSON.stringify(o2.closed) && o3.balance === o2.balance, '');
} catch (e) { check('crashed', false, e.stack + out.slice(-600)); }
finally { srv && srv.kill(); }
check('config: new settings default to off, limits kept', (() => { const c = normConfig({}).risk; return c.trailShadow === 0 && c.minNetRR === 0; })() && typeof upgradeCosts === 'function' && typeof boardPrompt === 'function', '');
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`);
process.exit(rows.every(Boolean) ? 0 : 1);
