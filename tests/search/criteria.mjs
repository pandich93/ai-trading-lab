#!/usr/bin/env node
// Criteria of the auto-search: node tests/search/criteria.mjs — every criterion against a value worked out by hand.
import { CRITERIA, CRIT_KEYS, GROUPS, critDef, extraValues, nyDay, blockMcDrawdown, planIssues, MANY } from '../../criteria.mjs';
import { evaluate, gates, normCriteria, holdCriteria, closeness, brief, PRESETS } from '../../search.mjs';
const rows = [], check = (name, ok, msg) => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
const at = (d, h = 0) => Date.UTC(2026, 0, d, h) / 1000, near = (a, b) => a === b || Math.abs(a - b) < 1e-3, seen = new Set();

// ── A: two weeks of hourly bars, 6 closed trades and one left open ──
// Price: open = close = 100, 99…101 in every bar; 10 Jan 05:00 dips to 90; the last bar closes at 104. Capital 1000.
// Slippage 0.5 a side → a trade of size 1 costs 1. NY day ends at 22:00 UTC (winter).
const from = at(5), to = at(19), bars = [];
for (let t = from; t < to; t += 3600) bars.push({ openTime: t * 1000, closeTime: t * 1000 + 3599999, open: 100, high: 101, low: t === at(10, 5) ? 90 : 99, close: 100 });
Object.assign(bars.at(-1), { close: 104, high: 104 });
const T = (et, xt, size, ep, xp) => ({ et, xt, size, ep, xp, profit: (xp - ep) * size });
const trades = [ // net: +5, −4, −2, +10, +2, −3 = +8
  T(at(5, 10), at(5, 12), 1, 100, 106), T(at(5, 20), at(5, 23), -1, 100, 103), T(at(6, 10), at(6, 10), 2, 100, 100),
  T(at(9, 15), at(12, 15), 1, 100, 111), T(at(13, 9), at(13, 13), -1, 100, 97), T(at(13, 14), at(13, 15), 1, 100, 98)];
const open = [{ et: at(14, 10), size: 1, ep: 100 }], days = [...new Set(bars.map(b => Math.floor(b.openTime / 86400000)))];
const need = Object.fromEntries(CRIT_KEYS.map(k => [k, 0]));
const A = evaluate(trades, { from, to, costs: { spread: 0, slip: 0.5 }, days, ann: 252, capital: 1000, need, bars, open }).val;
const want = {
  // the account: closes of the NY days 5…19 Jan: 4, −1, −1, −1, −2, −2, −2, 9, 8, 7, 7, 7, 7, 7, 11; lowest point −12 (10 Jan), highest close before it 5
  pf: 17 / 9, ddPct: 0.6, trades: 6, sharpe: 3.24752, win: 50, net: 8, payoff: 3 / (17 / 3), no5: -4, top1: 125, months: 'na', last90: 'na', cost15: 4.5,
  netPct: 0.8, cagr: 'na', grossWin: 17, grossLoss: 9, openPnl: 3, longPct: 1, shortPct: -0.2, avgDay: 0.2, bestDay: 1,
  ddAbs: 17, runup: 13, runupPct: 1.3, sortino: 15.1789, recovery: 8 / 17, calmar: 'na', ulcer: 'na', mcDd: 'na', dayLoss: 1, dayLossClose: 0.5, eodTrail: 1.6, tradeWorst: 1.1, maxSize: 2,
  openN: 1, winsN: 3, lossesN: 3, flatN: 1, avgTrade: 8 / 6, avgTradePct: 0.8 / 6, avgWin: 17 / 3, avgLoss: 3, bestTrade: 10, worstTrade: 4, tradeDays: 4, winDays: 2, loseDays: 2, goodDays: 2, maxPerDay: 2, sizeRatio: 12 / 7, sqn: 0.60166, overCost: 8 / 7,
  topDay: 125, worstMonth: 0, r2: 'na', flat: 6,
  avgLen: 82 / 6, maxLen: 110, minLen: 0, perWeek: 3, winRun: 2, loseRun: 2, inMarket: 198 / 336 * 100, overnight: 3, weekend: 2,
  bhNet: 40, bhPct: 4, overBh: -3.2,
};
for (const k of Object.keys(CRITERIA)) { const ok = k in want && near(A[k], want[k]); seen.add(k); check(`A ${k}`, ok, `${CRITERIA[k].label}: ${A[k]} (by hand ${want[k]})`); }
check('the opposite direction reads the same value', ['bestTrade', 'avgLen', 'perWeek', 'inMarket', 'bhNet', 'bhPct'].every(k => A[k + '~'] === A[k] && critDef(k + '~').dir !== CRITERIA[k].dir), 'bestTrade~ avgLen~ perWeek~ inMarket~ bhNet~ bhPct~');

// ── B: two years, −100 on day 100 and +310 on day 700, no costs: 1000 → 900 → 1210 ──
{
  const f = at(1), Y = 2 * 365.25 * 86400, B = []; for (let d = 0; d < 730; d++) B.push({ openTime: (f + d * 86400) * 1000, open: 100, high: 100, low: 100, close: 100 });
  const x = (d, p) => ({ et: f + d * 86400, xt: f + d * 86400, size: 1, ep: 100, xp: 100 + p, net: p, cost: 0 }), v = extraValues(['cagr', 'calmar', 'ulcer', 'worstMonth', 'ddAbs', 'flat'], { ts: [x(100, -100), x(700, 310)], bars: B, from: f, to: f + Y, cap: 1000 });
  check('B cagr', near(v.cagr, 10), `1000 → 1210 in two years: ${v.cagr.toFixed(3)}% a year (by hand 10)`);
  check('B calmar', near(v.calmar, 1), `10% a year / 10% drawdown: ${v.calmar.toFixed(3)} (by hand 1)`);
  check('B ulcer', near(v.ulcer, Math.sqrt(600 * 100 / 730)), `10% deep for 600 of 730 days: ${v.ulcer.toFixed(3)} (by hand ${Math.sqrt(600 * 100 / 730).toFixed(3)})`);
  check('B worstMonth', near(v.worstMonth, 10), `${v.worstMonth}% (by hand 10)`);
  check('B flat', v.flat === 699, `${v.flat} days before the first new high (by hand 699)`);
}
// ── C: steadiness on known shapes ──
{
  const f = at(1), line = nets => { const B = nets.map((_, d) => ({ openTime: (f + d * 86400) * 1000, open: 1, high: 1, low: 1, close: 1 })), ts = nets.map((p, d) => ({ et: f + d * 86400, xt: f + d * 86400, size: 1, ep: 1, xp: 1 + p, net: p, cost: 0 })).filter(t => t.net); return extraValues(['r2'], { ts, bars: B, from: f, to: f + nets.length * 86400, cap: 1000 }).r2; };
  const step = line(Array.from({ length: 20 }, (_, i) => (i === 10 ? 1 : 0)));
  check('C r2', near(line(Array(30).fill(1)), 1) && line(Array(30).fill(-1)) === 0 && near(step, 2500 / 3325), `straight up 1, straight down 0, one step ${step.toFixed(5)} (by hand 0.75188)`);
  const streak = [...Array(10).fill(-1), ...Array(90).fill(1)], block = blockMcDrawdown(streak), single = (() => { let s = 5; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, o = []; for (let r = 0; r < 1000; r++) { const a = [...streak]; for (let i = 99; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } let e = 0, p = 0, d = 0; for (const x of a) { e += x; p = Math.max(p, e); d = Math.max(d, p - e); } o.push(d); } return o.sort((a, b) => a - b)[949]; })();
  check('C mcDd', blockMcDrawdown(Array(10).fill(-1)) === 10 && block > single && block <= 10 && blockMcDrawdown(streak) === block, `ten losses in any order 10; a losing streak kept in blocks ${block}, shuffled one by one ${single}; the same on every run`);
}
// ── the NY day through the daylight saving changes of 2026 (8 March, 1 November) ──
{
  const u = (m, d, h, mi = 0) => Date.UTC(2026, m - 1, d, h, mi) / 1000, day = (m, d) => Date.UTC(2026, m - 1, d) / 86400000;
  check('NY day ends at 17:00 there, winter and summer', nyDay(u(3, 6, 21, 59)) === day(3, 6) && nyDay(u(3, 6, 22)) === day(3, 7) && nyDay(u(3, 9, 20, 59)) === day(3, 9) && nyDay(u(3, 9, 21)) === day(3, 10) && nyDay(u(10, 30, 21)) === day(10, 31) && nyDay(u(11, 2, 21, 59)) === day(11, 2) && nyDay(u(11, 2, 22)) === day(11, 3), '22:00 UTC in winter, 21:00 in summer');
}
// ── held-out window: only positions entered there; costs scale with the P&L unit ──
{
  const hf = at(13), v = evaluate(trades, { from: hf, to, entryFrom: hf, costs: { spread: 0, slip: 0.5 }, days, ann: 252, capital: 1000, need: { netPct: 0, openN: 0, ddAbs: 0, winRun: 0 }, bars, open: [...open, { et: at(12, 3), size: 1, ep: 100 }] }).val;
  // +2, −3, then the open one: closes 2, −1 … worst: 13 Jan 15:00 → −1, open position −2 → −3; peak 2 → 5
  check('held-out window', near(v.netPct, -0.1) && v.openN === 1 && near(v.ddAbs, 5) && v.winRun === 1, `net ${v.netPct}%, open ${v.openN}, drawdown ${v.ddAbs} (by hand −0.1, 1, 5)`);
  const none = evaluate([], { from, to, costs: {}, days, ann: 252, capital: 1000, need, bars, open: [] }).val, g = gates(none, normCriteria(PRESETS.normal.criteria, false));
  check('no trades: nothing breaks and the attempt fails', g.some(x => !x.ok) && Number.isFinite(closeness(g)), g.filter(x => !x.ok).map(x => x.k).join(','));
}
// ── thresholds and texts ──
{
  const c = normCriteria({ avgLen: 24, 'avgLen~': 2, 'perWeek~': 10, r2: 0.8, trades: 100, winsN: 40, 'pf~': 3, nonsense: 1 }, false);
  check('keys: opposite directions kept, unknown ones dropped', c.avgLen === 24 && c['avgLen~'] === 2 && c['perWeek~'] === 10 && !('pf~' in c) && !('nonsense' in c), JSON.stringify(c));
  const g = gates({ avgLen: 1, 'avgLen~': 1, 'perWeek~': 12, r2: 0.9, trades: 100, winsN: 50 }, c), bad = g.filter(x => !x.ok).map(x => x.k).join();
  check('gates follow the direction', bad === 'avgLen~,perWeek~', g.map(x => (x.ok ? '✓' : '✗') + x.text).join(' | '));
  const h = holdCriteria(c, 0.7), o = holdCriteria(c, 0.7, { r2: 0.5, avgLen: '', 'avgLen~': 1 });
  check('held-out: counts scaled to its share, own thresholds taken as they are', h.trades === 43 && h.winsN === 17.14 && h.r2 === 0.8 && o.r2 === 0.5 && o['avgLen~'] === 1 && !('avgLen' in o), `${JSON.stringify(h)} | ${JSON.stringify(o)}`);
  const S = { id: 'sZ', task: 't', symbol: 'X', interval: '1h', direction: 'both', limits: { minutes: 60, attempts: 40 }, criteria: c, devShare: 0.7, holdLooks: 0, state: 'paused', bars: { devBars: 1, devFrom: 1, devTo: 2 }, attempts: [] }, B = brief(S).split('\n').find(x => x.startsWith('Criteria'));
  check('the brief lists only the criteria that are on, in English', /average trade length, hours ≤ 24, average trade length, hours ≥ 2/.test(B) && /R² ≥ 0\.8/.test(B) && !/Calmar|[а-яё]/i.test(B), B);
  const D = Object.entries(CRITERIA), miss = D.filter(([, d]) => !(d.label && d.hint && d.short && d.en && d.fmt && d.step && GROUPS[d.group] && ['min', 'max'].includes(d.dir) && (d.def ?? d.rec) !== null && (d.def ?? d.rec) !== undefined));
  check('every criterion has a label, a hint, a direction, a group and a suggested value; 68 + PBO and Deflated Sharpe as gates = 70', !miss.length && D.length === 68 && new Set(D.map(([, d]) => d.label)).size === 68, miss.map(x => x[0]).join() || `${D.length} in ${Object.keys(GROUPS).length} groups`);
}
// ── the plan's sanity check ──
{
  const I = (c, o) => planIssues(c, o), hard = (c, o) => I(c, o).some(x => x.hard), pairs = [
    [{ 'avgLen~': 48, maxLen: 24 }], [{ 'avgLen~': 48, avgLen: 24 }], [{ minLen: 120, avgLen: 1 }], [{ avgWin: 50, bestTrade: 20 }], [{ avgTrade: 50, bestTrade: 20 }], [{ avgDay: 2, bestDay: 1 }], [{ goodDays: 3, bestDay: 0.3 }], [{ perWeek: 40, maxPerDay: 3 }],
    [{ shortPct: 5 }, { direction: 'long' }], [{ longPct: 5 }, { direction: 'short' }], [{ win: 101 }], [{ r2: 1.2 }], [{ winDays: 300 }, { years: 1 }], [{ trades: 500, 'perWeek~': 2 }, { years: 1 }]];
  const miss = pairs.filter(([c, o]) => !hard(c, o) || hard(Object.fromEntries(Object.entries(c).slice(0, 1)), {}) && Object.keys(c).length > 1);
  check('impossible pairs are named, each half alone is fine', !miss.length, miss.map(x => JSON.stringify(x)).join() || `${pairs.length} cases; ${I(...pairs[0])[0].text}`);
  const low = I({ loseRun: 6, win: 35, trades: 300 }), many = Object.fromEntries(Object.keys(CRITERIA).slice(0, MANY + 1).map(k => [k, 1]));
  check('remarks: a losing-streak limit below the usual one, twins, too many criteria', low.length === 1 && !low[0].hard && /около 11/.test(low[0].text) && I({ sharpe: 1, sortino: 1 }).length === 1 && I(many).some(x => /Включено 16/.test(x.text)), low[0] && low[0].text);
  check('the presets have nothing to object to', !I(PRESETS.normal.criteria).length && !I(PRESETS.winrate.criteria).length && !I(PRESETS.normal.hold).length && !I(PRESETS.winrate.hold).length, [...I(PRESETS.normal.criteria), ...I(PRESETS.winrate.criteria)].map(x => x.text).join() || 'clean');
}
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exit(rows.every(Boolean) ? 0 : 1);
