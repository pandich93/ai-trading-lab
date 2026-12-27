#!/usr/bin/env node
// Auto-search: node tests/search/run.mjs — unit checks of search.mjs + a full search driven by a stand-in Claude Code (MOCK data).
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { splitBars, evaluate, gates, closeness, holdCriteria, normCriteria, brief, guardFails, gridCells, PRESETS, regimeIndex, byRegime, regimeLine, robust, blockStats, searchPBO, proofStats, finalGates, sharpeToProve, entryOverlap, crossDefaults, crossGates, firstFail } from '../../search.mjs';
import { buildReport } from '../../validate.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const rows = [], check = (name, ok, msg) => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ── unit ──
{
  const bars = Array.from({ length: 1000 }, (_, i) => ({ openTime: (1e9 + i * 3600) * 1000, closeTime: (1e9 + i * 3600 + 3599) * 1000 }));
  const sp = splitBars(bars, 0.7);
  check('split 70/30 at a bar boundary', sp.cut === 700 && sp.holdFrom === 1e9 + 700 * 3600 && sp.devTo === sp.holdFrom, JSON.stringify(sp));
  const days = [...new Set(bars.map(b => Math.floor(b.openTime / 86400000)))];
  const tr = [{ et: 1e9 + 3600, xt: 1e9 + 7200, size: 1, ep: 100, xp: 102, profit: 2 }, { et: 1e9 + 800 * 3600, xt: 1e9 + 801 * 3600, size: 1, ep: 100, xp: 99, profit: -1 }, { et: 1e9 + 699 * 3600, xt: 1e9 + 702 * 3600, size: 1, ep: 100, xp: 101, profit: 1 }];
  const dev = evaluate(tr, { from: sp.devFrom, to: sp.holdFrom, costs: { spread: 0.5 }, days, ann: 252, capital: 1000 });
  const hold = evaluate(tr, { from: sp.holdFrom, to: sp.holdTo, entryFrom: sp.holdFrom, costs: { spread: 0.5 }, days, ann: 252, capital: 1000 });
  check('development window: costs charged, trades exiting in the held-out part excluded', dev.m.n === 1 && Math.abs(dev.m.net - 1.5) < 1e-9, `n ${dev.m.n}, net ${dev.m.net}`);
  check('held-out window: only trades entered there (no straddling trade)', hold.m.n === 1 && Math.abs(hold.m.net + 1.5) < 1e-9, `n ${hold.m.n}, net ${hold.m.net}`);
  const c = normCriteria({}), g = gates({ pf: 1.1, ddPct: 10, trades: 150, sharpe: 1, win: 40, net: 5 }, c);
  check('defaults PF ≥ 1.3, DD ≤ 25%, trades ≥ 100, Sharpe ≥ 0.8, net > 0; trades checked first', g[0].k === 'trades' && g.find(x => x.k === 'pf').ok === false && g.filter(x => x.ok).length === 4, g.map(x => (x.ok ? '✓' : '✗') + x.text).join(' | '));
  check('closeness ranks a near miss', closeness(g) > 90 && closeness(gates({ pf: 0.5, ddPct: 80, trades: 20, sharpe: -1, net: -5 }, c)) < 40, `${closeness(g)}`);
  check('held-out trade minimum scales with its share', holdCriteria(c).trades === 43, `trades ≥ ${holdCriteria(c).trades}`);
  const S = { id: 'sX', task: 'trend on gold', symbol: 'XAUUSD', interval: '1h', direction: 'both', limits: { minutes: 60, attempts: 40 }, criteria: c, devShare: 0.7, holdLooks: 2, state: 'paused', elapsedMs: 0,
    bars: { devBars: 700, devFrom: sp.devFrom, devTo: sp.devTo }, attempts: [{ n: 1, title: 'Breakout: a', logic: 'x', family: 'breakout', dev: {}, gates: g, score: 93, stage: 'hold-fail' }, { n: 2, title: 'RSI: b', logic: 'y', family: 'rsi', dev: {}, gates: g, score: 50, stage: 'dev-fail', fail: 'PF 1.10 (≥ 1.30)' }] };
  const B = brief(S);
  S.attempts[0].regDev = { trend: { 'тренд': { n: 30, win: 60, pf: 1.8, net: 40 }, 'флэт': { n: 20, win: 30, pf: 0.6, net: -25 } }, vol: {}, sess: {} };
  check('brief names where the best attempt earns and loses by regime', /Regimes of #1 .*trend 30tr net 40 PF 1.8, range 20tr net -25 PF 0.6/.test(brief(S)), (brief(S).match(/Regimes of[^\n]*/) || [''])[0].slice(0, 160));
  check('brief: budget, held-out openings, near misses, no held-out numbers', /attempt 3 of 40/.test(B) && /Held-out openings used: 2\/5/.test(B) && /HELD-OUT: FAILED/.test(B) && !/hold\.|holdGates/.test(B), B.split('\n').slice(4, 6).join(' / '));
}

// ── robustness criteria, held-out thresholds of their own ──
{
  const D0 = 19000, days = Array.from({ length: 250 }, (_, i) => D0 + Math.floor(i * 7 / 5)), from = D0 * 86400, to = (days.at(-1) + 1) * 86400;
  const mk = nets => nets.map((x, i) => ({ et: days[i] * 86400 + 3600, xt: days[i] * 86400 + 7200, size: 1, ep: 100, xp: 100 + x, profit: x + 0.1 }));
  const ev = nets => evaluate(mk(nets), { from, to, costs: { spread: 0.1 }, days, ann: 252, capital: 10000, need: PRESETS.normal.criteria, bars: days.map(d => ({ openTime: d * 86400000, open: 100, high: 100, low: 100, close: 100 })) }), C = PRESETS.normal.criteria;
  const steady = ev(Array.from({ length: 240 }, (_, i) => (i % 5 < 3 ? 10 + i % 3 : -9))), lucky = ev(Array.from({ length: 240 }, (_, i) => (i === 120 ? 900 : i % 2 ? 10 : -10.2)));
  const bad = gates(lucky.val, C).filter(g => !g.ok).map(g => g.k);
  check('a steady strategy meets the robustness criteria', gates(steady.val, C).every(g => g.ok), gates(steady.val, C).map(g => g.text).join(' | '));
  check('one lucky trade: PF, trades and net are fine, the robustness criteria reject it', lucky.val.pf > 1.3 && lucky.val.net > 0 && bad.includes('no5') && bad.includes('top1'), `PF ${lucky.val.pf.toFixed(2)}, net ${lucky.val.net.toFixed(0)}; failed: ${bad.join(', ')}`);
  const thin = ev(Array.from({ length: 240 }, (_, i) => (i % 2 ? 1 : -0.96)));
  check('a thin edge dies at 1.5× costs', thin.val.net > 0 && thin.val.cost15 < 0, `net ${thin.val.net.toFixed(2)}, at 1.5× ${thin.val.cost15.toFixed(2)}`);
  const sh = robust(mk([1, 2]).map(t => ({ ...t, net: 1 })), from, from + 20 * 86400, days), g = gates({ ...steady.val, ...sh }, { months: 50, last90: 0, trades: 30 });
  check('too little history for months / 90 days: skipped and said so, not failed', sh.months === 'na' && g.filter(x => x.na).length === 2 && g.every(x => x.ok), g.map(x => x.text).join(' | '));
  const h = holdCriteria(C, 0.7, PRESETS.normal.hold);
  check('held-out thresholds of their own: PF ≥ 1.15, ≥ 30 trades, never below 10 trades', h.pf === 1.15 && h.trades === 30 && !('months' in h) && holdCriteria(C, 0.7, { trades: 1 }).trades === 10 && holdCriteria(C, 0.7, { trades: 1 }).net === 0, JSON.stringify(h));
  check('cross-check: gold → silver and euro, never the market itself; every market needs a profit and PF ≥ 1.1', crossDefaults('XAUUSDm').join() === 'XAGUSD,EURUSD' && !crossDefaults('EURUSDm').includes('EURUSD') && crossDefaults('BTCUSDm').join() === 'ETHUSD,XRPUSD' && crossDefaults('BTCUSDT').join() === 'ETHUSDT,SOLUSDT' && firstFail(crossGates({ trades: 80, net: 5, pf: 1.05 }, { criteria: C })).k === 'pf' && !firstFail(crossGates({ trades: 80, net: 5, pf: 1.2 }, { criteria: C })), crossDefaults('XAUUSDm').join());
  // Panda must not read held-out numbers from the reasons of failed attempts
  const S = { id: 'sY', task: 't', symbol: 'X', interval: '1h', direction: 'both', limits: { minutes: 60, attempts: 40 }, criteria: C, devShare: 0.6, holdLooks: 1, state: 'paused', want: 2, cross: [{ ask: 'XAGUSD' }], bars: { devBars: 1, devFrom: 1, devTo: 2 },
    attempts: [{ n: 1, title: 'a', stage: 'hold-fail', fail: 'отложенные: PF 0.77 (≥ 1.15)', gates: [], dev: {}, score: 9 }, { n: 2, title: 'b', stage: 'validated', fail: 'Deflated Sharpe: 41%', gates: [], dev: {}, score: 8 }, { n: 3, title: 'c', stage: 'cross-fail', fail: 'XAGUSD: PF 0.90 (≥ 1.10)', gates: [], dev: {}, score: 7 }, { n: 4, title: 'd', passed: true, stage: 'validated', gates: [], dev: {}, score: 7 }] };
  const B = brief(S);
  check('brief: no held-out or validation numbers, other markets and finds named', !/0\.77|41%/.test(B) && /XAGUSD: PF 0\.90/.test(B) && /Found so far: #4 d.*2 DIFFERENT/.test(B) && /last 40% of history/.test(B), B.split('\n').slice(-5, -1).join(' / '));
}

// ── is the find proven? whole searches on simulated daily results with a known answer ──
{
  let s = 20261224; const R = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }, N = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  // Y years, one trade a day, `sr` = true annual Sharpe; 9 neighbour parameter sets share 90% of their noise (a real plateau)
  const Y = 8, days = Array.from({ length: 252 * Y }, (_, i) => 17000 + Math.floor(i * 365 / 252)), from = days[0] * 86400, to = (days.at(-1) + 1) * 86400, cut = days[Math.floor(days.length * 0.7)] * 86400;
  const series = sr => days.map(() => sr / Math.sqrt(252) + N()), tr = x => x.map((v, i) => ({ et: days[i] * 86400 + 3600, xt: days[i] * 86400 + 7200, size: 1, ep: 100, xp: 100, profit: 10 * v + 0.1, net: 10 * v }));
  const search = edges => { // every attempt is a trial; the best one on development data goes on, as in the app
    const A = edges.map(series), T = A.map(tr), blk = T.map(t => blockStats(t, from, cut, days)), sum = T.map(t => t.filter(q => q.xt < cut).reduce((a, q) => a + q.net, 0)), k = sum.indexOf(Math.max(...sum));
    const cells = Array.from({ length: 9 }, (_, i) => ({ inputs: { a: i % 3, b: Math.floor(i / 3) }, trades: i === 4 ? T[k] : tr(A[k].map(v => edges[k] / Math.sqrt(252) + 0.95 * (v - edges[k] / Math.sqrt(252)) + 0.31 * N())) }));
    const axis = key => ({ key, label: key, values: [0, 1, 2], numeric: true });
    const r = buildReport({ axes: [axis('b'), axis('a')], cells, costs: { spread: 0.1 }, trialsBefore: edges.length, minTrades: 10, bars: { from, to, days, ann: 252, capital: 10000, count: days.length } });
    const P = searchPBO(blk), g = finalGates(proofStats(r, edges.length), edges.length, P);
    return { ok: g.every(x => x.ok), pbo: P.pbo, k, g };
  };
  const M = 25, none = Array.from({ length: M }, () => search(Array(40).fill(0))), real = Array.from({ length: M }, () => search([...Array(39).fill(0), 2.2]));
  const cnt = a => a.filter(x => x.ok).length, avg = a => a.reduce((q, x) => q + x.pbo, 0) / a.length;
  check('the best of 40 random strategies is not called proven', cnt(none) <= 1, `${cnt(none)} of ${M} searches, mean PBO ${(avg(none) * 100).toFixed(0)}%`);
  check('a planted edge (Sharpe 2.2, 8 years) among 39 random ones is found', cnt(real) >= M * 0.8, `${cnt(real)} of ${M} searches, mean PBO ${(avg(real) * 100).toFixed(0)}%; ${real[0].g.map(x => x.text).join(' | ')}`);
  check('the PBO of a search tells noise from an edge', avg(none) > 0.35 && avg(real) < 0.15, `${avg(none).toFixed(2)} / ${avg(real).toFixed(2)}`);
  check('too few trials: PBO is not measurable, so nothing is called proven', !Number.isFinite(searchPBO([blockStats(tr(series(1)), from, cut, days)]).pbo) && finalGates({ S: 9, years: 8, ann: 252, n: 2016, skew: 0, kurt: 3, otherTrials: 9, median: 1, code: 'forward', title: '' }, 1, { pbo: NaN, trials: 1 }).find(x => x.k === 'pbo').ok === false, 'needs 8');
  const a = sharpeToProve(0.8, 69), b = sharpeToProve(8, 69), c = sharpeToProve(8, 300);
  check('the Sharpe needed for a proof falls with history and rises with trials', a > 4 && b < 1.6 && c > b, `0.8 y: ${a.toFixed(1)}, 8 y: ${b.toFixed(2)}, 8 y and 300 trials: ${c.toFixed(2)}`);
  check('the same entries under other exits are one strategy', entryOverlap([1, 2, 3, 4], [1, 2, 3, 9]) === 0.75 && entryOverlap([1, 2], [5, 6]) === 0, '0.75 / 0');
}

// ── high win rate: the guards and the loss/win limit ──
{
  const t = (et, xt, ep, xp) => ({ et, xt, ep, xp, size: 1, net: xp - ep });
  const ok = Array.from({ length: 20 }, (_, i) => t(i * 10, i * 10 + 5, 100, i % 5 ? 101 : 99));
  const bigLoss = [...ok, t(300, 305, 100, 90)], overlap = [...ok, t(12, 30, 100, 101)];
  check('guard: a loss far beyond the typical one = no hard stop', guardFails(ok).length === 0 && guardFails(bigLoss).some(g => g.k === 'stop'), guardFails(bigLoss).map(g => g.text).join('; '));
  check('guard: overlapping positions = averaging / grid', guardFails(overlap).some(g => g.k === 'overlap'), guardFails(overlap).map(g => g.text).join('; '));
  // partial closes of one position are not averaging; breakeven scratches and small signal exits do not make a real stop look like "no stop"
  const bars = Array.from({ length: 400 }, (_, i) => ({ openTime: i * 3600e3, open: 100, high: 101, low: 99, close: 100 })); // ATR = 2
  const parts = [], H = 3600;
  for (let i = 0; i < 30; i++) {
    const et = (20 + i * 10) * H, xt = et + 5 * H;
    if (i % 3 === 0) parts.push(t(et, xt, 100, 94)); // stopped: 3 ATR
    else if (i % 3 === 1) { parts.push(t(et, et + 2 * H, 100, 102)); parts.push(t(et, xt, 100, 99.98)); } // TP1, then breakeven scratch
    else parts.push(t(et, xt, 100, 99)); // exit on signal: 0.5 ATR
  }
  parts.push(t(330 * H, 335 * H, 100, 93)); // a gap through the stop: 3.5 ATR
  const g1 = guardFails(parts, bars), ns = [...parts, t(350 * H, 380 * H, 100, 70)];
  check('guard: partial closes + breakeven scratches + signal exits with a 3-ATR stop pass; a 15-ATR loss fails', g1.length === 0 && guardFails(ns, bars).some(g => g.k === 'stop'), `${g1.map(g => g.text).join('; ') || 'ok'} | ${guardFails(ns, bars).map(g => g.text).join('; ')}`);
  const W = PRESETS.winrate.criteria, rob = { no5: 60, top1: 5, months: 80, cost15: 90, mcDd: 12, r2: 0.95, recovery: 5, loseRun: 2 }, fake = gates({ win: 92, pf: 0.8, payoff: 12, net: -50, trades: 300, ...rob }, W), real = gates({ win: 91, pf: 1.6, payoff: 5.5, net: 120, trades: 300, ...rob }, W);
  check('preset: 92% win with loss 12× win fails; 91% with loss 5.5× passes', fake.some(g => g.k === 'payoff' && !g.ok) && real.every(g => g.ok), `${fake.filter(g => !g.ok).map(g => g.text).join(', ')} | ${real.map(g => g.text).join(', ')}`);
  check('grid 3×4 = 12 sets', gridCells({ a: [1, 2, 3], b: [1, 2, 3, 4] }).length === 12, '12');
}

// ── market regimes: bar before entry, trailing windows only ──
{
  const bars = []; let p = 100;
  for (let i = 0; i < 1600; i++) { const trend = Math.floor(i / 200) % 2 === 0; const step = trend ? 0.5 : (i % 2 ? 1.2 : -1.2); p += step; const rng = trend ? 0.6 : 1.6 + (i > 1200 ? 6 : 0); bars.push({ openTime: (1700000000 + i * 3600) * 1000, open: p - step, high: p + rng, low: p - rng, close: p }); }
  const R = regimeIndex(bars), at = i => 1700000000 + i * 3600;
  const tr = R(at(980)), fl = R(at(780)), wild = R(at(1500)); // segments of 200 bars: even = steady drift, odd = zig-zag
  check('regimes: steady drift = trend, zig-zag = range, a burst of range = volatile; session by UTC hour', tr.trend === 'тренд' && fl.trend === 'флэт' && wild.vol === 'бурно' && ['Азия', 'Европа', 'США', 'вечер'].includes(tr.sess), `${JSON.stringify(tr)} ${JSON.stringify(fl)} ${JSON.stringify(wild)}`);
  const changed = bars.map(b => ({ ...b })); for (let i = 790; i < 1600; i++) { changed[i].close += 50; changed[i].high += 80; }
  check('regimes: a label does not change when later bars change (no look-ahead)', JSON.stringify(regimeIndex(changed)(at(781))) === JSON.stringify(R(at(781))), JSON.stringify(regimeIndex(changed)(at(781))));
  const T = [{ et: at(780), net: 2 }, { et: at(785), net: -1 }, { et: at(980), net: -3 }], B = byRegime(T, R);
  check('regimes: results summed per regime', B.trend['флэт'].n === 2 && B.trend['флэт'].net === 1 && B.trend['флэт'].pf === 2 && B.trend['тренд'].net === -3 && /range 2tr net 1/.test(regimeLine(B)), regimeLine(B));
}

// ── a whole search on MOCK data with a stand-in Claude Code ──
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-search-')), port = 39500 + Math.floor(Math.random() * 90), log = path.join(home, 'fake.log');
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: '/bin/false', CLAUDE_BIN: path.join(HERE, 'fake-claude-search.sh'), FAKE_LOG: log }, stdio: 'ignore' });
// a backtest can hold the server past the keep-alive limit and the idle socket is reset: a read is repeated once, as a browser does
const U = `http://127.0.0.1:${port}`, get = async p => { try { return await (await fetch(U + p)).json(); } catch { await wait(500); return (await fetch(U + p)).json(); } }, post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(300); }
  const cat = await get('/api/search');
  check('catalog of criteria', cat.ok && cat.criteria.pf && cat.holdMax === 5 && cat.devShare === 0.7, Object.keys(cat.criteria || {}).join(','));
  // loose criteria so that every attempt passes development → the held-out cap must stop at 5 openings
  const st = await post('/api/search/start', { task: 'EMA crosses', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 8, stopOnPass: false, telegram: false, bars: 5000,
    criteria: { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' } });
  check('search started', st.ok, st.ok ? st.search.id : st.error);
  const id = st.search && st.search.id; let S;
  for (let i = 0; i < 400; i++) { S = (await get(`/api/search/${id}`)).search; if (S && ['done', 'stopped', 'error', 'limit'].includes(S.state)) break; await wait(1000); }
  const f = S.funnel, fake = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  check('search finished on the attempt budget', S.state === 'done' && S.stopReason === 'attempts' && f.attempts === 8, `${S.state}/${S.stopReason}, attempts ${f.attempts}, turns ${S.turns}`);
  check('charts/history refused inside a search turn', /Auto-search turn: only `node ql.mjs attempt/.test(fake), (fake.split('== context')[1] || '').trim().split('\n')[0].slice(0, 90));
  const dis = ((fake.match(/--disallowedTools (.+?) --setting-sources/) || [])[1] || '').split(',');
  check('search turns: the data folder (quotes, stored results) and the internet closed', dis.includes(`Read(/${path.join(home, 'data')}/**)`) && dis.includes('WebSearch') && dis.includes('WebFetch'), dis.join(', ') || 'no --disallowedTools');
  check(`${3} attempts per turn: the 4th refused`, /3 attempts per turn/.test(fake), (fake.match(/.*attempts per turn.*/) || ['no refusal'])[0].slice(0, 80));
  check('held-out data opened at most 5 times', S.holdLooks === 5 && f.holdSpent >= 1, `openings ${S.holdLooks}, used-up ${f.holdSpent}, held-out pass ${f.holdPass}, fail ${f.holdFail}, repaint ${f.repaint}`);
  const v = S.attempts.find(a => a.validation);
  check('attempts carry development results by regime', S.attempts.every(a => a.error || (a.regDev && a.regDev.sess)), JSON.stringify(S.attempts[0].regDev && S.attempts[0].regDev.sess));
  check('finalist validated with every attempt in the deflation', v && v.validation.trials >= S.attempts.length, v ? `#${v.n}: ${v.validation.verdict.title}, trials ${v.validation.trials}, CPCV ${v.validation.cpcv ? 'yes' : 'no'}` : 'no finalist');
  const code = await get(`/api/search/${id}/code/1`), rep = v ? await get(`/api/search/${id}/report/${v.n}`) : {};
  check('code and report of an attempt', code.ok && /strategy\(/.test(code.code) && (!v || (rep.ok && rep.report.verdict)), `code ${code.ok}, report ${rep.ok}`);
  check('validation report has the regime breakdown of the region centre', !v || (rep.report.regimes && rep.report.regimes.trend), v ? Object.keys(rep.report.regimes || {}).join(',') : 'no finalist');
  // the same trades under three names: the held-out part is opened once, the copies reuse it
  const tw = await post('/api/search/start', { task: 'twin check', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 3, stopOnPass: false, telegram: false, bars: 5000, criteria: { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' } });
  let TW; for (let i = 0; i < 300; i++) { TW = (await get(`/api/search/${tw.search.id}`)).search; if (TW && ['done', 'stopped', 'error', 'limit'].includes(TW.state)) break; await wait(1000); }
  const twins = TW.attempts.filter(a => a.stage === 'dup' && a.dupOf === 1);
  check('a copy with the same trades is rejected before the held-out part, but counts as a trial', TW.holdLooks === 1 && twins.length === 2 && TW.trials === 3 && TW.funnel.dup === 2, `openings ${TW.holdLooks}, copies of #1: ${twins.map(a => '#' + a.n).join(', ')}, trials ${TW.trials}`);
  check('one first attempt is never enough for «found»', TW.funnel.passed === 0 && (!TW.attempts[0].final || TW.attempts[0].final.some(g => g.k === 'pbo' && !g.ok)), (TW.attempts[0].final || []).map(g => g.text).join(' | ') || TW.attempts[0].fail);
  // other markets: a strict PF there stops every candidate before the held-out part is opened
  const loose = { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' }, until = async sid => { let X; for (let i = 0; i < 400; i++) { X = (await get(`/api/search/${sid}`)).search; if (X && ['done', 'stopped', 'error', 'limit'].includes(X.state)) return X; await wait(1000); } return X; };
  const cx = await post('/api/search/start', { task: 'random entries', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 3, want: 0, telegram: false, bars: 5000, criteria: loose, devShare: 0.6, holdCriteria: { pf: 1.15, trades: 12 }, cross: 'ethusdt, XAUUSD', crossPf: 3 }), CX = await until(cx.search.id);
  check('cross-check: a candidate that fails on another market never opens the held-out part', CX.state === 'done' && CX.funnel.crossFail === 3 && CX.holdLooks === 0 && CX.attempts[0].cross.length === 2 && CX.why.some(w => w[0] === 'cross-fail'), `${CX.state} ${CX.note}, stopped there ${CX.funnel.crossFail}, openings ${CX.holdLooks}; ${CX.attempts[0].fail}`);
  check('held-out share and thresholds chosen by the user', CX.devShare === 0.6 && Math.abs(CX.bars.holdBars / CX.bars.total - 0.4) < 0.01 && CX.holdCriteria.pf === 1.15 && CX.holdCriteria.trades === 12, `${CX.bars.holdBars} of ${CX.bars.total}, ${JSON.stringify(CX.holdCriteria)}`);
  check('cross-check: the main market or a nonsense name is refused', !(await post('/api/search/start', { task: 'x', symbol: 'BTCUSDT', interval: '15m', cross: ['BTCUSDT'] })).ok && !(await post('/api/search/start', { task: 'x', symbol: 'BTCUSDT', interval: '15m', cross: ['A', '<b>'] })).ok && !(await post('/api/search/start', { task: 'x', symbol: 'BTCUSDT', interval: '15m', cross: 'A1,A2,A3,A4' })).ok, 'refused');
  // MOCK prices carry a slow cycle: 8 random strategies, then one that follows it → only that one is found, and the search stops by itself
  const pe = await post('/api/search/start', { task: 'planted edge', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 20, want: 1, telegram: false, bars: 5000, criteria: { pf: 1.3, ddPct: 50, trades: 15, sharpe: 0.8, net: 0, no5: 0, top1: 50, months: 50, cost15: 0 }, holdCriteria: { pf: 1.15, trades: 10, net: 0 }, cross: ['ETHUSDT'] }), PE = await until(pe.search.id), won = PE.attempts.filter(a => a.passed);
  check('whole app: random strategies rejected, the planted edge found, the search stops', PE.stopReason === 'passed' && PE.funnel.passed === 1 && won[0].title.startsWith('Edge') && PE.attempts.filter(a => /^Random/.test(a.title)).every(a => !a.passed) && won[0].cross[0].ok, `${PE.state}/${PE.stopReason} ${PE.note}; ${PE.attempts.map(a => `#${a.n} ${a.title}: ${a.passed ? 'FOUND' : a.stage + ' ' + (a.fail || a.error || '')}`).join('; ')}; ${(won[0] || {}).final?.map(g => g.text).join(' | ')}`);
  // all 68 criteria at once on a real run: every value is measured or says why not; a criterion only the open positions show
  const ALL = Object.fromEntries(Object.entries(cat.criteria).map(([k, d]) => [k, d.dir === 'min' ? -1e9 : 1e9])), full = await post('/api/search/start', { task: 'EMA crosses', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 3, want: 0, telegram: false, bars: 5000, criteria: ALL, holdCriteria: ALL }), FA = await until(full.search.id), g1 = FA.attempts.find(a => !a.error).gates;
  const dead = g1.filter(g => !g.na && g.got === '—').map(g => g.k), skipped = g1.filter(g => g.na).map(g => g.k);
  check('all 68 criteria measured in a real run', g1.length === 68 && !dead.length, `${g1.length} values, not measurable on this history: ${skipped.join(', ') || 'none'}; empty: ${dead.join(', ') || 'none'}`);
  const chk = await get(`/api/search/check?symbol=XAUUSDm&years=1&criteria=${encodeURIComponent('{"winDays":300}')}`), refuse = await post('/api/search/start', { task: 'x', symbol: 'BTCUSDT', interval: '15m', direction: 'long', criteria: { shortPct: 5 } });
  check('the plan check names what cannot be met; the start refuses contradictions', chk.ok && chk.issues.some(x => x.hard) && !refuse.ok && /противоречат/.test(refuse.error), `${chk.issues[0] && chk.issues[0].text} | ${refuse.error}`);
  const hint = await get('/api/search/hints?symbol=XAUUSDm&years=0.8&trials=69');
  check('hints for the plan', hint.ok && hint.cross.join() === 'XAGUSD,EURUSD' && hint.sharpe > 4, JSON.stringify(hint));
  // variations of the user's indicator, high win rate preset
  const IND = '//@version=6\nindicator("My EMA signal", overlay = true)\nplotshape(ta.crossover(ta.ema(close, 5), ta.ema(close, 20)), style = shape.triangleup)\n';
  const sv = await post('/api/search/start', { task: 'variations of my signal', base: { kind: 'file', name: 'my_signal.pine', code: IND }, preset: 'winrate', criteria: { win: 90, pf: 1.3, net: 0, trades: 5 }, symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 3, stopOnPass: false, telegram: false, bars: 5000 });
  check('variations search started; locked loss/win limit kept although the plan dropped it; nothing else added', sv.ok && sv.search.criteria.payoff === 6 && !('sharpe' in sv.search.criteria) && sv.search.preset === 'winrate' && sv.search.base.isStrategy === false, sv.ok ? JSON.stringify(sv.search.criteria) : sv.error);
  let V; for (let i = 0; i < 300; i++) { V = (await get(`/api/search/${sv.search.id}`)).search; if (V && ['done', 'stopped', 'error', 'limit'].includes(V.state)) break; await wait(1000); }
  const fk = fs.readFileSync(log, 'utf8'), A1 = V.attempts[0], A2 = V.attempts[1], A3 = V.attempts[2];
  check('base file given to Panda', /== base\nindicator\("My EMA signal"/.test(fk), (fk.split('== base\n')[1] || '').split('\n')[0]);
  check('12-set grid scored in one attempt, 12 trials', A1 && A1.cellsN === 12 && V.trials >= 13, `#1 sets ${A1 && A1.cellsN}, best ${JSON.stringify(A1 && A1.inputs)}, trials ${V.trials}`);
  const A2f = await get(`/api/search/${sv.search.id}`).then(r => r.search.attempts[1]), pay = A2f && (A2f.gates || []).find(g => g.k === 'payoff');
  check('tiny target / huge stop rejected by the loss/win limit', A2 && A2.stage === 'dev-fail' && pay && !pay.ok, `#2 win ${A2 && A2.dev && A2.dev.win}%, ${pay ? pay.text : 'no payoff gate'}`);
  check('grid over 12 sets refused', A3 && /1[34] sets, the limit is 12/.test(A3.error || ''), A3 ? A3.error : 'no #3');
  const del = await post(`/api/search/${id}/delete`);
  check('delete a finished search', del.ok && !(await get(`/api/search/${id}`)).ok, 'gone');
} catch (e) { check('test ran', false, e.stack); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
