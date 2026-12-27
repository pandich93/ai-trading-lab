// Pandich Lab — automatic strategy search: pure logic (no I/O), unit-tested in tests/search/run.mjs.
// The history is split once: the first DEV_SHARE is where Panda develops and sees full numbers; the rest is held out and
// opened only for candidates that pass every criterion on the development part, at most HOLD_MAX times per search —
// each opening is recorded, and Panda learns only pass / fail from it.
// A candidate's way: development criteria → not a copy → repaint → other markets (development dates only) → held-out part →
// full validation → final gates (PBO of the search, Deflated Sharpe, CPCV). Only the last step makes it «found».
import { tradeCost, metrics, deflated } from './validate.mjs';
import { CRITERIA, CRIT_KEYS, critDef, extraValues } from './criteria.mjs';
import { psr } from './forward.mjs';

export const DEV_SHARE = 0.7, HOLD_MAX = 5, PER_TURN = 3;
export const DEV_SHARES = [0.8, 0.7, 0.6]; // 20 / 30 / 40% held out
export const CROSS_MAX = 3, CROSS_PF = 1.1, CROSS_TRADES = 30, WANT_MAX = 5;
export const PBO_MAX = 0.5, DSR_MIN = 0.95, PBO_BLOCKS = 10, PBO_MIN_TRIALS = 8;

const STEADY = { mcDd: 30, r2: 0.8, recovery: 2, loseRun: 20 }; // a streak of 12 is usual at a 30% win rate (RR 3): a limit there rejected half of the strategies with a real edge
// presets: «high win rate» always keeps the payoff limit and the no-stop / averaging guards (a 90% win rate is easy to fake)
export const PRESETS = {
  normal: { label: 'Обычный', criteria: { pf: 1.3, ddPct: 25, trades: 100, sharpe: 0.8, net: 0, no5: 0, top1: 20, months: 50, cost15: 0, ...STEADY },
    hold: { pf: 1.15, ddPct: 25, trades: 30, sharpe: 0.4, net: 0, top1: 50, cost15: 0, mcDd: 30, loseRun: 20 } }, // the held-out part is short: softer thresholds, no month / best-5 / smoothness checks
  winrate: { label: 'Высокий винрейт', criteria: { win: 90, pf: 1.3, payoff: 6, net: 0, trades: 100, no5: 0, top1: 20, months: 50, cost15: 0, ...STEADY },
    hold: { win: 85, pf: 1.15, payoff: 6, net: 0, trades: 30, top1: 50, cost15: 0, mcDd: 30, loseRun: 20 }, locked: ['payoff', 'pf', 'net'], guards: true },
};
export const GRID_MAX = 12;
export function normCriteria(c = {}, useDefaults = true) {
  const out = {};
  for (const k of CRIT_KEYS) {
    const v = c[k] === undefined ? (useDefaults && k in CRITERIA ? CRITERIA[k].def : null) : c[k];
    if (v === null || v === '' || v === false) continue;
    const n = Number(v); if (Number.isFinite(n)) out[k] = n;
  }
  if (!('trades' in out)) out.trades = 30; // below this nothing is measurable
  return out;
}
// thresholds of the held-out part: the user's own list, or (none given) the development ones, with everything that grows with history (counts, sums) scaled to its share
export function holdCriteria(c, devShare = DEV_SHARE, own = null) {
  if (own && typeof own === 'object') {
    const h = {};
    for (const k of CRIT_KEYS) { if (!(k in c)) continue; const v = own[k]; if (v === undefined || v === null || v === '' || v === false) continue; const n = Number(v); if (Number.isFinite(n)) h[k] = n; }
    h.trades = Math.max(10, h.trades || 30); // never "opened and passed" on a handful of trades
    if (!('pf' in h) && !('net' in h)) h.net = 0;
    return h;
  }
  const h = { ...c }, part = (1 - devShare) / devShare;
  for (const k of Object.keys(h)) if (k !== 'trades' && critDef(k).sum) h[k] = +(h[k] * part).toFixed(2);
  if (Number.isFinite(h.trades)) h.trades = Math.max(10, Math.ceil(h.trades * (1 - devShare) / devShare));
  return h;
}

export function splitBars(bars, devShare = DEV_SHARE) {
  const cut = Math.max(50, Math.min(bars.length - 50, Math.floor(bars.length * devShare)));
  const sec = b => Math.floor(b.openTime / 1000);
  return { cut, devFrom: sec(bars[0]), devTo: sec(bars[cut]), holdFrom: sec(bars[cut]), holdTo: Math.floor(bars[bars.length - 1].closeTime / 1000) + 1, total: bars.length };
}

// closed trades → net after costs → metrics on a window; the metric value used for every criterion
// need = the criteria asked for; those beyond the basic ones are measured only then (bars = the bars of the run, open = positions left at its end)
export function evaluate(rawTrades, { from, to, costs, days, ann, capital, k = 1, entryFrom = null, need = null, bars = null, open = [] }) {
  const trades = rawTrades.filter(t => t.xt && (entryFrom === null || t.et >= entryFrom)).map(t => { const cost = tradeCost(t, costs, k); return { ...t, cost, net: (t.profit ?? 0) - cost }; });
  const m = metrics(trades, from, to, { days, ann, capital });
  const inW = trades.filter(t => t.xt >= from && t.xt < to), wins = inW.filter(t => t.net > 0), losses = inW.filter(t => t.net <= 0);
  const avgWin = wins.length ? wins.reduce((a, t) => a + t.net, 0) / wins.length : NaN, avgLoss = losses.length ? -losses.reduce((a, t) => a + t.net, 0) / losses.length : NaN;
  m.avgWin = avgWin; m.avgLoss = avgLoss; m.payoff = avgWin > 0 && Number.isFinite(avgLoss) ? avgLoss / avgWin : (losses.length ? Infinity : 0);
  m.expectancy = inW.length ? m.net / inW.length : NaN; m.expR = avgLoss > 0 ? m.expectancy / avgLoss : NaN;
  m.worst = inW.length ? Math.min(...inW.map(t => t.net)) : NaN;
  const val = { pf: m.pf, ddPct: m.ddPct, trades: m.n, sharpe: m.sharpe, win: m.win * 100, net: m.net, payoff: m.payoff, ...robust(inW, from, to, days) };
  const more = need && Object.keys(need).filter(x => !(x in val));
  if (more && more.length) {
    const left = open.filter(t => t.et < to && (entryFrom === null || t.et >= entryFrom)).map(t => ({ ...t, cost: tradeCost({ ...t, xt: t.et, xp: t.ep }, costs, k) }));
    const x = extraValues(more, { ts: inW, open: left, bars, from, to, cap: capital, k, ann, days }); for (const key of more) val[key] = x[key.replace('~', '')];
  }
  const eq = []; let e = 0; for (const t of inW) { e += t.net; eq.push([t.xt, +e.toFixed(4)]); }
  return { m, val, eq, trades: inW };
}
// the robustness values of a window; 'na' = this history is too short to measure it (the criterion is then skipped, and says so)
export function robust(ts, from, to, days) {
  const net = ts.reduce((a, t) => a + t.net, 0), best = ts.map(t => t.net).sort((a, b) => b - a);
  const cost15 = ts.reduce((a, t) => a + t.net - 0.5 * (t.cost || 0), 0);
  // calendar months (UTC) with at least 10 market days inside the window
  const ym = d => { const x = new Date(d * 86400000); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
  const d0 = Math.floor(from / 86400), d1 = Math.floor((to - 1) / 86400), size = new Map(), sum = new Map();
  for (const d of days) if (d >= d0 && d <= d1) size.set(ym(d), (size.get(ym(d)) || 0) + 1);
  for (const t of ts) { const k = ym(Math.floor(t.xt / 86400)); sum.set(k, (sum.get(k) || 0) + t.net); }
  const full = [...size].filter(([, n]) => n >= 10).map(([k]) => k);
  return { no5: ts.length ? net - best.slice(0, 5).reduce((a, x) => a + x, 0) : NaN, top1: net > 0 ? best[0] / net * 100 : (ts.length ? Infinity : NaN), cost15: ts.length ? cost15 : NaN,
    months: full.length >= 3 ? full.filter(k => (sum.get(k) || 0) > 0).length / full.length * 100 : 'na',
    last90: to - from >= 120 * 86400 ? ts.filter(t => t.xt >= to - 90 * 86400).reduce((a, t) => a + t.net, 0) : 'na' };
}
export function gates(val, crit) {
  const out = [];
  for (const [k, need] of Object.entries(crit)) {
    const d = critDef(k); if (!d) continue;
    const v = val[k], ok = Number.isFinite(v) ? (d.dir === 'min' ? (d.zero ? v > need : v >= need) : v <= need) : (d.dir === 'min' && v === Infinity);
    if (v === 'na') { out.push({ k, ok: true, na: true, v: null, need, text: `${d.short}: мало истории, не проверялось` }); continue; }
    if (!Number.isFinite(v) && k === 'payoff') { out.push({ k, ok: false, v: null, need, text: `${d.short} — (нет выигрышей)` }); continue; }
    const got = Number.isFinite(v) ? d.fmt(v) : v === Infinity ? '∞' : '—', lim = d.zero ? '> ' + d.fmt(need) : (d.dir === 'min' ? '≥ ' : '≤ ') + d.fmt(need);
    out.push({ k, ok, v: Number.isFinite(v) ? v : (v === Infinity ? Infinity : null), need, got, lim, text: `${d.short} ${got} (${lim})` });
  }
  // order: the trade count first (nothing else means anything without it), then as the user listed them
  return out.sort((a, b) => (a.k === 'trades' ? -1 : b.k === 'trades' ? 1 : 0));
}
// 0–100: how close an attempt came (each criterion capped at 1; a miss gives partial credit) — ranks near misses for Panda
export function closeness(gs) {
  if (!gs.length) return 0;
  const part = g => {
    if (g.ok) return 1; if (g.v === null) return 0;
    const d = critDef(g.k);
    if (d.zero) return g.v > 0 ? 1 : 0;
    if (d.dir === 'min') return g.need > 0 ? Math.max(0, Math.min(1, g.v / g.need)) : 0;
    return g.v > 0 ? Math.max(0, Math.min(1, g.need / g.v)) : 1;
  };
  return Math.round(gs.reduce((s, g) => s + part(g), 0) / gs.length * 100);
}
export const firstFail = gs => gs.find(g => !g.ok) || null;

// what Panda gets at the start of every turn: the task, the score so far, and why recent attempts failed — never held-out numbers
export function brief(S, { now = Date.now() } = {}) {
  const L = [], left = Math.max(0, S.limits.minutes * 60000 - (S.elapsedMs || 0) - (S.state === 'running' && S.runStart ? now - S.runStart : 0));
  const A = S.attempts;
  L.push(`[Auto-search ${S.id}] Task: ${S.task}`);
  if (S.base) L.push(S.base.code ? `MODE: VARIATIONS of the user's ${S.base.isStrategy ? 'strategy' : 'indicator'} "${S.base.name}" — Read ${S.base.file} first. Keep its core signal (the entry moment) in EVERY attempt; vary filters, exits, confirmations and parameters. Replacing the entry with another family (e.g. Bollinger/RSI reversion instead of the base's own trigger) is NOT a variation — if the core signal cannot meet the criteria, say so in the research note instead.${!S.base.isStrategy && !A_(S).length ? ' It is an indicator: your FIRST attempt turns its signals into a strategy as they are (no changes), so the base itself gets scored.' : ''}` : `MODE: VARIATIONS of the user's idea (text above): first formalise it as one strategy as literally as possible, then vary filters, exits and parameters around it.`);
  if (S.preset === 'winrate') L.push('PRESET high win rate: a hard stop on every trade, one position at a time (no averaging, pyramiding or grid) — the app rejects attempts that break this. A tiny target with a huge stop fails the loss/win limit.');
  L.push(`Market: ${S.symbol} ${S.interval}. Direction: ${S.direction}. ${S.style ? 'Style: ' + S.style + '.' : ''}`);
  L.push(`Development data: ${S.bars.devBars} bars (${iso(S.bars.devFrom)} … ${iso(S.bars.devTo)}). The last ${Math.round((1 - S.devShare) * 100)}% of history is HELD OUT: you never see it; a candidate that passes every criterion is checked there by the app (pass / fail only).`);
  L.push(`Criteria on development data (after spread, slippage, commission): ${Object.entries(S.criteria).map(([k, v]) => { const d = critDef(k); return `${d.en} ${d.zero ? '>' : d.dir === 'min' ? '≥' : '≤'} ${v}`; }).join(', ')}.`);
  if (S.cross && S.cross.length) L.push(`Other markets: a candidate that passes here is run unchanged on ${S.cross.map(c => c.symbol || c.ask).join(', ')} (same timeframe, development dates only, that broker's costs); it needs a profit and PF ≥ ${S.crossPf || CROSS_PF} on EACH. Prefer rules in ATR / percent, not in this market's points.`);
  L.push('A strategy counts as FOUND only after the held-out part and the final gates: the noise ceiling rises with every trial of this search, so aimless variants make success harder.');
  const found = S.attempts.filter(a => a.passed && !a.similar);
  if (found.length) L.push(`Found so far: ${found.map(a => `#${a.n} ${a.title}`).join('; ')}.${wantOf(S) > found.length ? ` The user wants ${wantOf(S)} DIFFERENT strategies: use another entry logic now, entries at the same moments do not count.` : ''}`);
  L.push(`Budget: attempt ${A.length + 1} of ${S.limits.attempts}, ~${Math.round(left / 60000)} min left. Submit up to ${PER_TURN} attempts this turn: node ql.mjs attempt work/<name>.pine "<one-line logic>" [--grid '{"<input title>":[v1,v2],…}'] (a grid: up to ${GRID_MAX} parameter sets scored at once, each counts as a trial). Trials so far: ${S.trials || 0}.`);
  L.push(`Held-out openings used: ${S.holdLooks}/${HOLD_MAX}. A candidate with exactly the same trades as an earlier one does not spend an opening — but it also teaches nothing new: change the logic, not just the name.`);
  if (A.length) {
    const fam = {}; for (const a of A) fam[a.family || '?'] = (fam[a.family || '?'] || 0) + 1;
    const axes = {}; for (const a of A) for (const k of Object.keys(a.grid || {})) axes[k] = (axes[k] || 0) + 1;
    if (Object.keys(axes).length) L.push(`Grid axes already swept (attempts): ${Object.entries(axes).map(([k, v]) => `${k} ×${v}`).join(', ')}.`);
    L.push(`Logic families tried (attempts): ${Object.entries(fam).map(([k, v]) => `${k} ×${v}`).join(', ')}.`);
    const best = [...A].filter(a => a.dev).sort((a, b) => b.score - a.score).slice(0, 5);
    L.push('Closest so far (development data):');
    for (const a of best) L.push(`  #${a.n} ${a.title}${a.inputs && Object.keys(a.inputs).length ? ' ' + JSON.stringify(a.inputs) : ''} — ${a.logic} | ${a.gates.map(g => (g.ok ? '✓ ' : '✗ ') + g.text).join('; ')} | score ${a.score}${a.stage === 'hold-fail' ? ' | HELD-OUT: FAILED' : a.stage === 'hold-pass' || a.stage === 'validated' ? ' | HELD-OUT: PASSED' : a.stage === 'repaint' ? ' | REPAINTS — rejected' : a.stage === 'cross-fail' ? ` | OTHER MARKETS: ${a.fail}` : ''}`);
    const top = best.find(a => a.regDev);
    if (top) L.push(`Regimes of #${top.n} on development data (bar before entry; trend = efficiency ratio above its trailing median, volatility = ATR percentile, session = UTC hour): ${regimeLine(top.regDev)}. A regime filter (e.g. skip ranges, skip the volatile third, one session) is a legitimate variation — but it costs trades.`);
    L.push('Last attempts:');
    for (const a of A.slice(-8)) L.push(`  #${a.n} ${a.title}: ${a.error ? 'ERROR ' + a.error : a.fail && OPEN_STAGES.includes(a.stage) ? 'failed ' + a.fail : stageText(a.stage)}`);
  }
  L.push('Change the LOGIC when a family keeps failing on the same criterion; a parameter tweak of a failed idea is still an attempt and still counts in the multiple-testing correction.');
  return L.join('\n');
}
const A_ = S => S.attempts || [];
// only these stages may show their reason to Panda: the others would carry numbers of the held-out part
const OPEN_STAGES = ['dev-fail', 'dup', 'repaint', 'cross-fail'];
const iso = s => new Date(s * 1000).toISOString().slice(0, 10);
export function stageText(st) {
  return ({ 'dev-fail': 'failed on development data', 'dev-pass': 'passed development criteria — queued for the held-out check', repaint: 'repaints — rejected', dup: 'same trades as an earlier attempt — rejected', 'cross-fail': 'failed on other markets', 'hold-fail': 'held-out check FAILED', 'hold-pass': 'held-out check passed — full validation running', 'hold-spent': 'passed development criteria, but the held-out data is used up', validated: 'held out + full validation done', error: 'error' })[st] || st;
}
// a short logic family name for diversity stats: first word(s) of the title before a digit/colon
export function familyOf(title, logic) {
  const s = String(title || logic || '').replace(/^A?\d+\s*[·:.-]?\s*/i, '').toLowerCase();
  return (s.match(/[a-zа-яё]+(?:[ -][a-zа-яё]+)?/i) || ['?'])[0].slice(0, 24);
}

// how many different strategies to look for: 0 = until the budget ends (searches saved before this setting had stopOnPass)
export const wantOf = S => (Number.isInteger(S.want) ? S.want : S.stopOnPass === false ? 0 : 1);
// markets offered for the cross-check: related enough to share a mechanism, different enough to expose a fit to one price history
export function crossDefaults(symbol) {
  const s = String(symbol || '').toUpperCase(), not = l => l.filter(x => !s.startsWith(x.slice(0, l === FX ? 6 : 3))).slice(0, 2), FX = ['EURUSD', 'GBPUSD', 'XAUUSD'];
  if (/^(XAU|GOLD)/.test(s)) return ['XAGUSD', 'EURUSD'];
  if (/^XAG/.test(s)) return ['XAUUSD', 'EURUSD'];
  if (/USDT$|^(BTC|ETH|SOL|BNB|XRP)/.test(s)) return not(/USDT$/.test(s) ? ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] : ['BTCUSD', 'ETHUSD', 'XRPUSD']);
  if (/^(US30|US500|NAS|USTEC|US100|SPX|GER|DE40|UK100|JP225)/.test(s)) return /^(NAS|USTEC|US100)/.test(s) ? ['US500', 'US30'] : /^US500|^SPX/.test(s) ? ['NAS100', 'US30'] : ['US500', 'NAS100'];
  return not(FX);
}
export function crossGates(val, S) {
  return gates(val, { trades: Math.min(CROSS_TRADES, S.criteria.trades || CROSS_TRADES), net: 0, pf: S.crossPf || CROSS_PF });
}

// ── is the find proven? ──
// Daily results of one trial cut into PBO_BLOCKS equal parts of the development period: [sums…, sums of squares…].
// Any union of blocks has its Sharpe from these alone, so every trial of a search fits into 20 numbers.
export function blockStats(trades, from, to, days, B = PBO_BLOCKS) {
  const d0 = Math.floor(from / 86400), d1 = Math.floor((to - 1) / 86400), ds = days.filter(d => d >= d0 && d <= d1), by = new Map(), out = new Array(2 * B).fill(0);
  for (const t of trades) { const d = Math.floor(t.xt / 86400); by.set(d, (by.get(d) || 0) + t.net); }
  ds.forEach((d, i) => { const x = by.get(d); if (!x) return; const b = Math.floor(i * B / ds.length); out[b] += x; out[B + b] += x * x; });
  return out.map(x => +x.toPrecision(7));
}
// PBO of the search itself (Bailey, Borwein, López de Prado, Zhu: CSCV): on every choice of half of the blocks take the best trial,
// and look at its place among all trials on the other half. The share of choices where it lands in the lower half is the chance
// that "the best of what we tried" is an artefact of trying. Neighbour cells of ONE strategy cannot show this: on a flat plateau
// their order is random, whatever the edge is.
export function searchPBO(trials, B = PBO_BLOCKS) {
  const T = [...new Map(trials.filter(x => x && x.length === 2 * B && x.some(v => v)).map(x => [x.join(), x])).values()]; // copies are one trial here
  if (T.length < PBO_MIN_TRIALS) return { pbo: NaN, trials: T.length, splits: 0 };
  const sh = (x, m) => { let s = 0, q = 0; for (let b = 0; b < B; b++) if (m >> b & 1) { s += x[b]; q += x[B + b]; } return q > 0 ? s / Math.sqrt(q) : 0; }; // same order as the Sharpe ratio on equal day counts
  const all = (1 << B) - 1; let bad = 0, n = 0;
  for (let m = 1; m < all; m++) {
    let c = 0; for (let b = 0; b < B; b++) c += m >> b & 1; if (c !== B / 2) continue;
    let best = -1, bv = -Infinity; T.forEach((x, i) => { const v = sh(x, m); if (v > bv) { bv = v; best = i; } });
    const o = T.map(x => sh(x, all ^ m)), w = o[best]; let lo = 0, eq = 0; for (const v of o) { if (v < w) lo++; else if (v === w) eq++; }
    n++; if ((lo + eq / 2) / T.length <= 0.5) bad++;
  }
  return { pbo: bad / n, trials: T.length, splits: n };
}
// what the final gates need from a full validation report, kept with the attempt (the gates are recomputed as the search goes on)
export function proofStats(r, trialsNow) {
  const C = r.center, ann = r.bars.ann; if (!r.region || !C) return null;
  const n = Math.max(2, Math.round(C.years * ann)), by = new Map(); let p = 0;
  for (const [t, e] of C.equity) { const d = Math.floor(t / 86400); by.set(d, (by.get(d) || 0) + e - p); p = e; }
  const xs = [...by.values()], mu = p / n, sd = Math.sqrt((xs.reduce((a, x) => a + (x - mu) ** 2, 0) + (n - xs.length) * mu * mu) / (n - 1));
  const mom = k => (sd > 0 ? (xs.reduce((a, x) => a + ((x - mu) / sd) ** k, 0) + Math.max(0, n - xs.length) * (-mu / sd) ** k) / n : NaN);
  return { S: r.region.mean, years: C.years, ann, n, skew: +mom(3).toFixed(3), kurt: +mom(4).toFixed(3), otherTrials: Math.max(0, r.trials - trialsNow), median: r.cpcv && r.cpcv.paths.length ? r.cpcv.pathMedian : NaN, code: r.verdict.code, title: r.verdict.title };
}
// Deflated Sharpe as a probability. The standard error is that of the DAILY Sharpe (Mertens: skew and fat tails included), scaled to a year.
export function provenProb(st, N) {
  const D = deflated(st.S, 1, N, Math.sqrt(1 / st.years)), a = Math.sqrt(st.ann);
  return { N, sr0: D.sr0, prob: psr(st.S / a, st.n, D.sr0 / a, st.skew, st.kurt) };
}
export function finalGates(st, trials, P) {
  if (!st) return [{ k: 'report', ok: false, text: 'полная проверка не нашла устойчивого региона параметров' }];
  const D = provenProb(st, st.otherTrials + trials), p = x => (x * 100).toFixed(0) + '%', out = [];
  if (!['forward', 'check'].includes(st.code)) out.push({ k: 'report', ok: false, text: `полная проверка: ${st.title}` });
  out.push({ k: 'dsr', ok: D.prob >= DSR_MIN, text: `Deflated Sharpe: ${Number.isFinite(D.prob) ? p(D.prob) : '—'} (≥ ${p(DSR_MIN)}); Sharpe ${st.S.toFixed(2)}, порог шума ${D.sr0.toFixed(2)} при ${D.N} испытаниях` });
  out.push({ k: 'pbo', ok: P.pbo <= PBO_MAX, text: Number.isFinite(P.pbo) ? `PBO поиска ${p(P.pbo)} (≤ ${p(PBO_MAX)}), испытаний ${P.trials}` : `PBO поиска: мало разных испытаний (${P.trials} из ${PBO_MIN_TRIALS})` });
  out.push({ k: 'cpcv', ok: st.median > 0, text: `CPCV, медиана путей: Sharpe ${Number.isFinite(st.median) ? st.median.toFixed(2) : '—'} (> 0)` });
  return out;
}
// the Sharpe a find needs to be called proven on this much history after N trials (normal returns) — shown in the plan before the start
export function sharpeToProve(years, N, ann = 252) {
  const st = S => provenProb({ S, years, ann, n: Math.max(2, Math.round(years * ann)), skew: 0, kurt: 3 }, N).prob;
  if (!(years > 0) || st(40) < DSR_MIN) return null;
  let lo = 0, hi = 40; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (st(m) >= DSR_MIN) hi = m; else lo = m; } return hi;
}
// share of A's entries that B makes at the same moment: above SAME_ENTRIES the second find is the first one again
export const SAME_ENTRIES = 0.6;
export function entryOverlap(a, b) { if (!a || !b || !a.length || !b.length) return 0; const B = new Set(b), hit = a.filter(t => B.has(t)).length; return hit / Math.min(a.length, b.length); }

// guards of the «high win rate» preset: the classic ways to fake it (no real stop; averaging / pyramiding / grid)
// trades: the window's trades with net; a loss far larger than the typical one = no hard stop (loss in % of entry price, so a
// higher gold price does not look like a bigger loss); overlapping positions = averaging, pyramiding or a grid
// ATR(14, Wilder) by bar open time in seconds — the yardstick for loss sizes
function atrIndex(bars) {
  if (!bars || bars.length < 20) return null;
  const t = [], a = []; let atr = null, pc = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], tr = pc === null ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    atr = atr === null ? tr : (atr * 13 + tr) / 14; pc = b.close;
    t.push(Math.round((b.openTime ?? b.time * 1000) / 1000)); a.push(i >= 14 ? atr : null);
  }
  return et => { let lo = 0, hi = t.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (t[m] <= et) { k = m; lo = m + 1; } else hi = m - 1; } return k > 0 ? a[k - 1] : null; }; // ATR of the bar before entry: known at decision time
}
// high-win-rate guards. Partial closes of one position (same entry time and price) are one position; a loss is measured
// in ATR at entry, and scratch exits (breakeven / costs only, < 0.15 ATR) are not stop losses, so they do not shrink the typical loss.
export function guardFails(trades, bars = null) {
  const out = [], atrAt = atrIndex(bars);
  const size = t => { const mv = Math.abs(t.xp - t.ep), a = atrAt ? atrAt(t.et) : null; return a ? mv / a : mv / Math.abs(t.ep) * 100; };
  const scratch = atrAt ? 0.15 : 0.02; // ATR units, or % of price without bars
  const losses = trades.filter(t => t.net < 0 && t.ep).map(size).filter(v => Number.isFinite(v) && v >= scratch).sort((a, b) => a - b);
  if (losses.length >= 5) {
    // with a hard stop the large losses bunch at the stop: the worst one stays near the upper quartile. Without one the tail runs on.
    const q = losses[Math.floor((losses.length - 1) * 0.75)], worst = losses[losses.length - 1];
    if (q > 0 && worst > 3 * q && (!atrAt || worst > 4)) out.push({ k: 'stop', ok: false, v: worst / q, need: 3, text: `худший убыток ${atrAt ? worst.toFixed(1) + ' ATR, ' : ''}${(worst / q).toFixed(1)}× обычного крупного (≤ 3×): похоже, жёсткого стопа нет` });
  }
  const pos = new Map();
  for (const t of trades) { const k = `${t.et}|${t.ep}`, p = pos.get(k); if (p) p.xt = Math.max(p.xt, t.xt); else pos.set(k, { et: t.et, xt: t.xt }); }
  const s = [...pos.values()].sort((a, b) => a.et - b.et);
  let open = -Infinity;
  for (const p of s) { if (p.et < open) { out.push({ k: 'overlap', ok: false, v: null, need: null, text: 'несколько позиций одновременно (усреднение / пирамидинг / сетка)' }); break; } open = Math.max(open, p.xt); }
  return out;
}
// "TP ATR":[0.5,1] × "SL ATR":[1,2] → [{ "TP ATR":0.5, "SL ATR":1 }, …]
export function gridCells(grid) {
  const keys = Object.keys(grid || {}); let cells = [{}];
  for (const k of keys) { const vs = Array.isArray(grid[k]) ? grid[k] : [grid[k]]; cells = cells.flatMap(c => vs.map(v => ({ ...c, [k]: v }))); }
  return cells;
}

// ── market regime of each trade, from the bar BEFORE entry (known at decision time) ──
// trend: Kaufman efficiency ratio over 20 bars against its own trailing median (500 bars) — above = «тренд», below = «флэт»
// volatility: ATR(14) percentile in the trailing 500 bars — < 33 «тихо», > 67 «бурно», else «обычно»
// session: UTC hour of entry — Азия 0–7, Европа 7–13, США 13–21, вечер 21–24
export const REGIME_KEYS = { trend: ['тренд', 'флэт'], vol: ['тихо', 'обычно', 'бурно'], sess: ['Азия', 'Европа', 'США', 'вечер'] };
const W_ER = 20, W_LOOK = 500;
export function regimeIndex(bars) {
  if (!bars || bars.length < W_ER + 30) return null;
  const n = bars.length, t = new Array(n), er = new Float64Array(n).fill(NaN), atr = new Float64Array(n).fill(NaN);
  let a = null;
  for (let i = 0; i < n; i++) {
    const b = bars[i]; t[i] = Math.round((b.openTime ?? b.time * 1000) / 1000);
    const tr = i ? Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)) : b.high - b.low;
    a = a === null ? tr : (a * 13 + tr) / 14; if (i >= 14) atr[i] = a;
    if (i >= W_ER) { let path = 0; for (let k = i - W_ER + 1; k <= i; k++) path += Math.abs(bars[k].close - bars[k - 1].close); er[i] = path > 0 ? Math.abs(b.close - bars[i - W_ER].close) / path : 0; }
  }
  // trailing rank of x[i] among x[i-W_LOOK..i-1], computed only where asked
  const rank = (x, i) => { let lo = 0, eq = 0, cnt = 0; for (let k = Math.max(0, i - W_LOOK); k < i; k++) if (Number.isFinite(x[k])) { cnt++; if (x[k] < x[i]) lo++; else if (x[k] === x[i]) eq++; } return cnt >= 50 ? (lo + eq / 2) / cnt : NaN; }; // mid-rank: ties count half
  const memo = new Map();
  return et => {
    let lo = 0, hi = n - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (t[m] <= et) { k = m; lo = m + 1; } else hi = m - 1; }
    const i = k - 1; // the closed bar before the entry bar
    const h = new Date(et * 1000).getUTCHours(), sess = h < 7 ? 'Азия' : h < 13 ? 'Европа' : h < 21 ? 'США' : 'вечер';
    if (i < W_ER + 1) return { sess };
    if (!memo.has(i)) {
      const re = Number.isFinite(er[i]) ? rank(er, i) : NaN, ra = Number.isFinite(atr[i]) ? rank(atr, i) : NaN;
      memo.set(i, { trend: Number.isFinite(re) ? (re >= 0.5 ? 'тренд' : 'флэт') : undefined, vol: Number.isFinite(ra) ? (ra < 1 / 3 ? 'тихо' : ra > 2 / 3 ? 'бурно' : 'обычно') : undefined });
    }
    return { ...memo.get(i), sess };
  };
}
// net results by regime: { trend: { тренд: {n, win, pf, net}, … }, vol: …, sess: … }; trades need et and net
export function byRegime(trades, regimeOf) {
  if (!regimeOf || !trades || !trades.length) return null;
  const out = {};
  for (const [dim, keys] of Object.entries(REGIME_KEYS)) out[dim] = Object.fromEntries(keys.map(k => [k, { n: 0, w: 0, gw: 0, gl: 0, net: 0 }]));
  for (const tr of trades) {
    const r = regimeOf(tr.et);
    for (const dim of Object.keys(REGIME_KEYS)) { const c = r[dim] && out[dim][r[dim]]; if (!c) continue; c.n++; c.net += tr.net; if (tr.net > 0) { c.w++; c.gw += tr.net; } else c.gl -= tr.net; }
  }
  for (const dim of Object.keys(out)) for (const k of Object.keys(out[dim])) { const c = out[dim][k]; out[dim][k] = { n: c.n, win: c.n ? +(100 * c.w / c.n).toFixed(1) : null, pf: c.gl > 0 ? +(c.gw / c.gl).toFixed(2) : c.gw > 0 ? 'inf' : null, net: +c.net.toFixed(2) }; }
  return out;
}
// one line for the brief: where the money is made and lost (development data only)
export function regimeLine(R) {
  if (!R) return '';
  const parts = [];
  for (const [dim, m] of Object.entries(R)) parts.push(Object.entries(m).filter(([, c]) => c.n).map(([k, c]) => `${REGIME_EN[k]} ${c.n}tr net ${c.net} PF ${c.pf ?? '—'}`).join(', '));
  return parts.filter(Boolean).join(' | ');
}
const REGIME_EN = { 'тренд': 'trend', 'флэт': 'range', 'тихо': 'quiet', 'обычно': 'normal-vol', 'бурно': 'volatile', 'Азия': 'Asia', 'Европа': 'Europe', 'США': 'US', 'вечер': 'late' };
