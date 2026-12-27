// Pandich Lab — the scanner: market structure, liquidity, levels and the desk's rule-based scouts on several timeframes.
// Pure functions on closed bars. Everything a bar shows is computed from that bar and the bars before it, so nothing changes afterwards.
import { SCOUTS, scoutScan, scoutLevels, scoutFits, barExit, pivots, levelsOf, atrLast } from './desk.mjs';

export const SCAN = { rr: 2, stopAtr: { min: 0.2, max: 4 }, recent: 12, swing: 3 };
const ALL = SCOUTS.map(s => s.id);
// which family a scout belongs to — the words traders use for it
export const FAMILY = { sweep: 'liq', asia: 'liq', turtle: 'liq', fvg: 'smc', ob: 'smc', silver: 'smc', snr: 'snr', retest: 'snr', lbo: 'session', orb: 'session', nr7: 'other', squeeze: 'other', grail: 'other', rsi2: 'other' };
export const FAMILY_RU = { liq: 'Ликвидность', smc: 'SMC', snr: 'SNR', session: 'Сессии', other: 'Прочее' };

// Structure by closes. A swing is known L bars after its extreme. A close beyond the latest known swing breaks it:
// in the direction of the trend it is a BOS, against it a CHoCH. Wicks do not count.
export function structure(b, L = SCAN.swing) {
  const pv = pivots(b, L), hiAt = new Map(pv.hi.map(i => [i + L, i])), loAt = new Map(pv.lo.map(i => [i + L, i])), events = [];
  let hi = null, lo = null, trend = 0;
  for (let k = 0; k < b.length; k++) {
    if (hiAt.has(k)) { const i = hiAt.get(k); hi = { i, p: b[i].high, broken: false }; }
    if (loAt.has(k)) { const i = loAt.get(k); lo = { i, p: b[i].low, broken: false }; }
    const c = b[k].close;
    if (hi && !hi.broken && c > hi.p) { events.push({ type: trend < 0 ? 'CHoCH' : 'BOS', side: 'up', level: hi.p, i: k, pivot: hi.i }); trend = 1; hi.broken = true; }
    else if (lo && !lo.broken && c < lo.p) { events.push({ type: trend > 0 ? 'CHoCH' : 'BOS', side: 'down', level: lo.p, i: k, pivot: lo.i }); trend = -1; lo.broken = true; }
  }
  // dealing range: the latest known swing high and low, widened by what the price printed after them
  let range = null;
  if (hi && lo) {
    let top = hi.p, bot = lo.p;
    for (let k = Math.min(hi.i, lo.i); k < b.length; k++) { top = Math.max(top, b[k].high); bot = Math.min(bot, b[k].low); }
    if (top > bot) { const pos = (b[b.length - 1].close - bot) / (top - bot); range = { top, bot, eq: (top + bot) / 2, pos: +pos.toFixed(3), zone: pos > 0.55 ? 'premium' : pos < 0.45 ? 'discount' : 'equilibrium' }; }
  }
  return { trend: trend > 0 ? "up" : trend < 0 ? "down" : "none", last: events.length ? events[events.length - 1] : null, events, range };
}

// Resting liquidity: swing highs above the price and swing lows below it that no later bar has traded through.
// Two or more of them within 0.1 ATR are "equal highs / lows". Previous day and week extremes come from `days` (UTC days, hourly bars).
export function liquidity(b, a, hourly = [], extra = []) {
  const n = b.length - 1, px = b[n].close, from = Math.max(0, n - 300), pv = pivots(b), out = [];
  const add = (side, list) => {
    const raw = [];
    for (const i of list) {
      if (i < from) continue; const p = side === 'buy' ? b[i].high : b[i].low; let taken = false;
      for (let j = i + 1; j <= n && !taken; j++) taken = side === 'buy' ? b[j].high > p : b[j].low < p;
      if (!taken && (side === 'buy' ? p > px : p < px)) raw.push({ p, i });
    }
    raw.sort((x, y) => x.p - y.p);
    for (let k = 0; k < raw.length;) { let m = k + 1; while (m < raw.length && raw[m].p - raw[m - 1].p <= 0.1 * a) m++; const g = raw.slice(k, m); out.push({ side, p: side === 'buy' ? Math.max(...g.map(x => x.p)) : Math.min(...g.map(x => x.p)), n: g.length, kind: g.length > 1 ? (side === 'buy' ? 'EQH' : 'EQL') : 'swing', t: Math.floor(b[g[g.length - 1].i].openTime / 1000) }); k = m; }
  };
  add('buy', pv.hi); add('sell', pv.lo);
  for (const x of periodLevels(hourly, b[n].openTime)) if (x.side === 'buy' ? x.p > px : x.p < px) out.push(x);
  for (const x of extra) if (x.side === 'buy' ? x.p > px : x.p < px) out.push({ ...x });
  for (const x of out) x.dist = a > 0 ? +(Math.abs(x.p - px) / a).toFixed(1) : null;
  const near = s => out.filter(x => x.side === s).sort((x, y) => Math.abs(x.p - px) - Math.abs(y.p - px)).slice(0, 4);
  return { buy: near('buy'), sell: near('sell') };
}
// previous UTC day and previous ISO week (Monday start): high and low, kept only while the current period has not traded through them
export function periodLevels(hourly, now) {
  const DAY = 86400e3, day0 = Math.floor(now / DAY) * DAY, wk0 = day0 - ((new Date(day0).getUTCDay() + 6) % 7) * DAY, out = [];
  const ext = (f, t) => { let hi = -Infinity, lo = Infinity, k = 0; for (const x of hourly) if (x.openTime >= f && x.openTime < t && x.openTime <= now) { hi = Math.max(hi, x.high); lo = Math.min(lo, x.low); k++; } return k ? { hi, lo } : null; };
  // the previous day with bars (Monday looks back over the weekend)
  let pd = null, d = day0; for (let k = 0; k < 5 && !pd; k++) { d -= DAY; pd = ext(d, d + DAY); }
  const pw = ext(wk0 - 7 * DAY, wk0), curD = ext(day0, day0 + DAY), curW = ext(wk0, wk0 + 7 * DAY);
  const put = (prev, cur, tag, t) => { if (!prev) return; if (!cur || cur.hi <= prev.hi) out.push({ side: 'buy', p: prev.hi, n: 1, kind: tag + 'H', t }); if (!cur || cur.lo >= prev.lo) out.push({ side: 'sell', p: prev.lo, n: 1, kind: tag + 'L', t }); };
  put(pd, curD, 'PD', Math.floor(d / 1000)); put(pw, curW, 'PW', Math.floor((wk0 - 7 * DAY) / 1000));
  return out;
}
// support / resistance: prices where three or more swings turned (the same rule as the desk's «Уровни» scout), nearest to the price
export function snrLevels(b, a) {
  const n = b.length - 1, w = b.slice(-260, n - 1), px = b[n].close;
  const lv = levelsOf(w, pivots(w), 0.3 * a).filter(x => x.n >= 3).map(x => ({ p: x.p, n: x.n, side: x.p > px ? 'res' : 'sup', dist: a > 0 ? +(Math.abs(x.p - px) / a).toFixed(1) : null }));
  const near = s => lv.filter(x => x.side === s).sort((x, y) => Math.abs(x.p - px) - Math.abs(y.p - px)).slice(0, 2);
  return [...near('res'), ...near('sup')];
}

// Setups of one timeframe: the desk's scouts on each of the last `recent` closed bars, each one seen only with the bars up to its own.
// Entry = the next bar's open (for the bar that has just closed: its close, the open is not known yet), stop from the structure, target rr × risk.
export function setups(bars, tfMin, fmt, { recent = SCAN.recent, rr = SCAN.rr, band = SCAN.stopAtr } = {}) {
  const n = bars.length - 1, on = ALL.filter(i => scoutFits(i, tfMin)), out = [];
  for (let i = Math.max(150, n - recent + 1); i <= n; i++) {
    for (const p of scoutScan(bars.slice(0, i + 1), { on }, tfMin, fmt)) {
      const fresh = i === n, entry = fresh ? bars[i].close : bars[i + 1].open, lv = scoutLevels({ side: p.side, sl: p.sl, ids: [p.id] }, entry, rr, p.atr, band); if (lv.error) continue;
      let state = fresh ? 'new' : 'open', r = null;
      for (let j = i + 1; j <= n && state === 'open'; j++) { const x = barExit({ side: p.side, sl: lv.sl, tp: lv.tp }, bars[j], 0); if (x) { state = x.why === 'tp' ? 'target' : 'stop'; r = x.why === 'tp' ? rr : -1; } }
      out.push({ scout: p.id, family: FAMILY[p.id] || 'other', side: p.side, t: Math.floor(bars[i].openTime / 1000), age: n - i, entry, sl: lv.sl, tp: lv.tp, riskAtr: p.atr > 0 ? +(Math.abs(entry - lv.sl) / p.atr).toFixed(2) : null, level: p.level, state, r, why: p.why, en: p.en });
    }
  }
  return out;
}

// ───── FU method (candle terms used by some SMC traders): FU, ATT FU, x3, Negation, HCS, doji and big-wick levels, UK trading hours.
// The candle definitions are the method's. Every number below is OUR assumption — change them here only.
// Nothing here is a proven edge: on XAUUSDm 2021–2024 the 50% wick entry lost after the spread (see FU_TEST).
export const FU = {
  doji: 0.1,      // pure doji: body ≤ 10% of the candle's range
  bigWick: 1,     // big wick: wick ≥ 1 ATR
  look: 20,       // HCS: the earlier FU is at most 20 bars back
  negGap: 2,      // Negation: the opposite FU comes at most 2 bars after the FU
  life: 10,       // the 50% limit lives 10 bars
  rr: 2,          // target of the limit variant
  recent: 12,     // bars shown
  // the method's hours, UK time: [from, to) → tag
  hours: [[13, 14, 'best'], [15, 16, 'good'], [7, 9, 'good'], [2, 3, 'good'], [4, 5, 'good'], [17, 18, 'good'], [19, 20, 'good'], [14, 15, 'cooling'], [20, 24, 'caution'], [0, 1, 'caution'], [10, 13, 'caution']],
};
export const FU_TEST = 'edge NOT proven — XAUUSDm 2021–2024, limit at 50% of the FU wick, after the spread: M15 PF 0.51 (2493 trades), H1 PF 0.64 (1403 trades), no variant passed; HCS / Negation themselves were not tested';
const top = x => Math.max(x.open, x.close), bot = x => Math.min(x.open, x.close);
// One closed candle against the one before it. FU: the wick goes beyond the previous extreme and the candle closes back inside the previous candle's body.
// ATT FU (weaker): the same sweep, but the close is back inside the previous range only, not inside its body. x3: both extremes taken, close inside the previous body.
export function fuAt(b, i) {
  if (i < 1) return null;
  const p = b[i - 1], x = b[i], up = x.high > p.high, dn = x.low < p.low, inBody = x.close >= bot(p) && x.close <= top(p), inRange = x.close >= p.low && x.close <= p.high;
  if (up && dn) return inBody ? { kind: 'x3', side: 'both' } : null;
  if (up && inRange && x.high > top(x)) return { kind: inBody ? 'FU' : 'ATT', side: 'short' };
  if (dn && inRange && x.low < bot(x)) return { kind: inBody ? 'FU' : 'ATT', side: 'long' };
  return null;
}
// FU events of the last bars and the two confirmations the method asks for before any trade:
// Negation = an FU against a complete FU that came 1–2 bars earlier and closes beyond that FU's open;
// HCS = an FU on the same side as an earlier FU whose wick it retests without breaking it (that wick end is the "true stop").
// The limit variant: entry at 50% of the signal candle's wick, stop at the true stop, target rr × risk; followed on the later closed bars.
export function fuScan(b, { recent = FU.recent } = {}) {
  const n = b.length - 1, from = Math.max(1, n - recent - FU.look), ev = new Map(), events = [], signals = [];
  for (let i = from; i <= n; i++) { const e = fuAt(b, i); if (e) ev.set(i, e); }
  const T = i => Math.floor(b[i].openTime / 1000);
  let last = null;
  for (let k = Math.max(from, n - recent + 1); k <= n; k++) {
    const e = ev.get(k); if (!e) continue;
    events.push({ kind: e.kind, side: e.side, t: T(k), age: n - k });
    if (e.kind === 'FU') last = { side: e.side, t: T(k), age: n - k };
    if (e.side === 'both') continue;
    const x = b[k], sh = e.side === 'short', opp = sh ? 'long' : 'short';
    let sig = null;
    for (let i = k - 1; i >= Math.max(from, k - FU.negGap) && !sig; i--) { const q = ev.get(i); if (q && q.kind === 'FU' && q.side === opp && (sh ? x.close < b[i].open : x.close > b[i].open)) sig = { kind: 'NEG', ref: i, ts: sh ? x.high : x.low }; }
    for (let i = k - 1; i >= Math.max(from, k - FU.look) && !sig; i--) {
      const q = ev.get(i); if (!q || q.side !== e.side) continue;
      let held = true; for (let j = i + 1; j <= k && held; j++) held = sh ? b[j].high <= b[i].high : b[j].low >= b[i].low;
      if (held && (sh ? x.high >= top(b[i]) : x.low <= bot(b[i]))) sig = { kind: 'HCS', ref: i, ts: sh ? b[i].high : b[i].low };
      break; // only the nearest earlier FU of this side counts
    }
    if (!sig) continue;
    const entry = sh ? (x.high + top(x)) / 2 : (x.low + bot(x)) / 2, risk = Math.abs(sig.ts - entry); if (!(risk > 0)) continue;
    const tp = sh ? entry - FU.rr * risk : entry + FU.rr * risk;
    let state = k === n ? 'new' : 'pending', fill = -1;
    for (let j = k + 1; j <= n && (state === 'pending' || state === 'open'); j++) {
      const y = b[j];
      if (state === 'pending') { if (sh ? y.high >= entry : y.low <= entry) { state = 'open'; fill = j; } else if (j - k >= FU.life) { state = 'expired'; break; } }
      if (state === 'open') { if (sh ? y.high >= sig.ts : y.low <= sig.ts) state = 'stop'; else if (j > fill && (sh ? y.low <= tp : y.high >= tp)) state = 'target'; }
    }
    signals.push({ kind: sig.kind, side: e.side, fu: e.kind, t: T(k), age: n - k, ref: T(sig.ref), entry, sl: sig.ts, tp, state });
  }
  if (!last) for (let i = n; i >= from && !last; i--) { const e = ev.get(i); if (e && e.kind === 'FU') last = { side: e.side, t: T(i), age: n - i }; }
  return { last, events, signals };
}
// The method's "major liquidity": the end of a big wick and the outer edge of a pure doji (a small candle sitting inside the previous candle's wick),
// kept while no later bar has traded through it. Same shape as the liquidity rows.
export function fuLevels(b, a) {
  const n = b.length - 1, from = Math.max(1, n - 300), out = [];
  const put = (i, side, p, kind) => { for (let j = i + 1; j <= n; j++) if (side === 'buy' ? b[j].high > p : b[j].low < p) return; out.push({ side, p, n: 1, kind, t: Math.floor(b[i].openTime / 1000) }); };
  for (let i = from; i < n; i++) {
    const x = b[i], p = b[i - 1], rg = x.high - x.low;
    if (a > 0 && x.high - top(x) >= FU.bigWick * a) put(i, 'buy', x.high, 'WICK');
    if (a > 0 && bot(x) - x.low >= FU.bigWick * a) put(i, 'sell', x.low, 'WICK');
    if (rg > 0 && Math.abs(x.close - x.open) <= FU.doji * rg) {
      if (x.low >= top(p) && x.high <= p.high) put(i, 'buy', x.high, 'DOJI');
      else if (x.high <= bot(p) && x.low >= p.low) put(i, 'sell', x.low, 'DOJI');
    }
  }
  return out;
}
// the method's trading hours are in UK time (with summer time)
const UK_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function ukWindow(tSec) {
  const [h, m] = UK_HOUR.format(new Date(tSec * 1000)).split(':').map(Number), w = FU.hours.find(([f, t]) => h >= f && h < t);
  return { uk: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, tag: w ? w[2] : 'none' };
}

// one timeframe: structure, range, liquidity, levels, setups. bars = closed bars only.
export function scanTf(bars, tf, tfMin, { fmt = x => String(+x.toFixed(3)), hourly = [] } = {}) {
  if (!bars || bars.length < 160) return { tf, missing: true, bars: bars ? bars.length : 0 };
  const b = bars.slice(-600), a = atrLast(b.slice(-300)), last = b[b.length - 1], s = structure(b);
  const ev = s.last ? { ...s.last, t: Math.floor(b[s.last.i].openTime / 1000), age: b.length - 1 - s.last.i } : null;
  return { tf, last: Math.floor(last.openTime / 1000), close: last.close, atr: a, trend: s.trend, event: ev, range: s.range, liq: liquidity(b, a, hourly, fuLevels(b, a)), snr: snrLevels(b, a), setups: setups(bars.slice(-1700), tfMin, fmt), fu: fuScan(b), tfSec: Math.round(tfMin * 60) };
}
// what the timeframes say together
export function confluence(frames) {
  const ok = frames.filter(f => !f.missing), tr = ok.map(f => f.trend), live = ok.flatMap(f => f.setups.filter(s => s.state === 'new' || s.state === 'open').map(s => ({ ...s, tf: f.tf })));
  const bias = tr.length && tr.every(x => x === 'up') ? 'up' : tr.length && tr.every(x => x === 'down') ? 'down' : 'mixed';
  const sides = new Set(live.map(s => s.side));
  return { bias, live: live.length, conflict: sides.size > 1, withBias: live.filter(s => (s.side === 'long' ? 'up' : 'down') === bias).length };
}

// ───── output: the text Panda reads, the card the chat shows, the drawings
const NAME = id => (SCOUTS.find(s => s.id === id) || { name: id, en: id });
const utc = t => new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ');
const sg = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(2);
// history of one scout on one timeframe → one honest line
export function statLine(g) {
  if (!g || !g.n) return 'no history trades';
  const ci = g.lo !== null && g.lo !== undefined ? ` [${sg(g.lo)}, ${sg(g.hi)}]` : '';
  return `n=${g.n}, avg ${sg(g.avgR)}R${ci} after costs — ${g.n < 30 ? 'too few trades to judge' : g.proven ? 'plus on history' : g.avgR > 0 ? 'edge NOT proven (interval includes 0)' : 'edge NOT proven (minus)'}`;
}
export function scanText({ symbol, frames, stats = {}, notes = [], fmt }) {
  const L = [], ok = frames.filter(f => !f.missing), c = confluence(frames);
  L.push(`SCAN ${symbol} — closed bars only, nothing here changes after the bar. A setup is a place where a rule fired, not advice to enter.`);
  L.push('', 'STRUCTURE (a close beyond a confirmed swing; wicks do not count)');
  for (const f of frames) {
    if (f.missing) { L.push(`${f.tf}: not enough bars (${f.bars})`); continue; }
    const e = f.event, r = f.range;
    L.push(`${f.tf}: ${f.trend === 'none' ? 'no break yet' : f.trend.toUpperCase()}${e ? ` — ${e.type} ${e.side} through ${fmt(e.level)}, ${e.age} bars ago` : ''}${r ? ` · range ${fmt(r.bot)}–${fmt(r.top)}, EQ ${fmt(r.eq)}, price at ${Math.round(r.pos * 100)}% = ${r.zone}` : ''} · ATR ${fmt(f.atr)} · last closed bar ${utc(f.last)} UTC`);
  }
  if (ok.length > 1) L.push(`Together: ${c.bias === 'mixed' ? 'timeframes disagree (' + ok.map(f => `${f.tf} ${f.trend}`).join(', ') + ')' : `all ${c.bias}`}`);
  L.push('', 'LIQUIDITY not taken yet (EQH/EQL = equal highs/lows, PDH/PDL = previous day, PWH/PWL = previous week; distance in ATR of that timeframe)');
  for (const f of ok) {
    const one = x => `${fmt(x.p)} ${x.kind}${x.n > 1 ? ` ×${x.n}` : ''} (${x.dist} ATR)`;
    L.push(`${f.tf} above: ${f.liq.buy.map(one).join(', ') || 'none in view'} | below: ${f.liq.sell.map(one).join(', ') || 'none in view'}`);
  }
  L.push('', 'LEVELS (SNR: 3+ swings turned at the price)');
  for (const f of ok) L.push(`${f.tf}: ${f.snr.map(x => `${x.side === 'res' ? 'resistance' : 'support'} ${fmt(x.p)} ×${x.n} (${x.dist} ATR)`).join(', ') || 'none near'}`);
  const all = ok.flatMap(f => f.setups.map(s => ({ ...s, tf: f.tf }))), live = all.filter(s => s.state === 'new' || s.state === 'open'), done = all.filter(s => s.state === 'stop' || s.state === 'target');
  L.push('', `SETUPS (fixed rules of the desk's scouts; entry = open of the next bar; stop from the structure; target ${SCAN.rr}R)`);
  if (!live.length) L.push(`No live setup on ${ok.map(f => f.tf).join(', ')}.`);
  else {
    L.push('TF | method | side | entry | stop | target | state | signal bar UTC | why | history, 1 year');
    for (const s of live) L.push(`${s.tf} | ${NAME(s.scout).en} [${s.family}] | ${s.side.toUpperCase()} | ${fmt(s.entry)}${s.state === 'new' ? ' (≈ last close; the real entry is the next open)' : ''} | ${fmt(s.sl)} | ${fmt(s.tp)} | ${s.state === 'new' ? 'NEW: fired on the bar that has just closed' : `open, ${s.age} bars ago`} | ${utc(s.t)} | ${s.en} | ${stats[s.tf] ? statLine(stats[s.tf][s.scout]) : 'history not shown'}`);
    if (c.conflict) L.push('Both sides are live at once: that is a conflict, not two trades.');
  }
  if (done.length) L.push(`Already finished in the last ${SCAN.recent} bars: ${done.map(s => `${s.tf} ${NAME(s.scout).en} ${s.side} ${s.state === 'target' ? `hit the target (+${SCAN.rr}R)` : 'stopped (−1R)'}`).join('; ')}.`);
  const fuLive = ok.flatMap(f => f.fu.signals.filter(s => s.state === 'new' || s.state === 'pending' || s.state === 'open').map(s => ({ ...s, tf: f.tf })));
  L.push('', `FU METHOD (the method's definitions on closed candles; thresholds are our assumptions; ${FU_TEST})`);
  for (const f of ok) L.push(`${f.tf}: last complete FU ${f.fu.last ? `${f.fu.last.side.toUpperCase()}, ${f.fu.last.age} bars ago` : 'none in view'}${f.fu.events.length ? ` · last ${FU.recent} bars: ${f.fu.events.map(e => `${e.kind}${e.side === 'both' ? '' : ' ' + e.side} ${utc(e.t)}`).join(', ')}` : ''}`);
  if (!fuLive.length) L.push('No live HCS / Negation. By the method itself that means: no trade.');
  else {
    L.push('TF | confirmation | side | limit at 50% of the wick | true stop | target ' + FU.rr + 'R | state | signal bar UTC');
    for (const s of fuLive) L.push(`${s.tf} | ${s.kind === 'NEG' ? 'Negation' : 'HCS'} (${s.fu === 'ATT' ? 'ATT FU' : 'FU'}) | ${s.side.toUpperCase()} | ${fmt(s.entry)} | ${fmt(s.sl)} | ${fmt(s.tp)} | ${s.state === 'new' ? 'NEW: fired on the bar that has just closed, limit not placed yet' : s.state === 'pending' ? `limit waiting, ${s.age} of ${FU.life} bars` : `limit filled, in the trade, ${s.age} bars ago`} | ${utc(s.t)}`);
  }
  const fuDone = ok.flatMap(f => f.fu.signals.filter(s => s.state === 'stop' || s.state === 'target' || s.state === 'expired').map(s => `${f.tf} ${s.kind === 'NEG' ? 'Negation' : 'HCS'} ${s.side} ${s.state === 'target' ? `hit the target (+${FU.rr}R)` : s.state === 'stop' ? 'stopped (−1R)' : 'limit never filled'}`));
  if (fuDone.length) L.push(`Finished in the last ${FU.recent} bars: ${fuDone.join('; ')}.`);
  if (ok.length) { const f0 = ok[0], w = ukWindow(f0.last + (f0.tfSec || 0)); L.push(`UK time at the last close: ${w.uk} — the method's window: ${w.tag === 'none' ? 'not in its list' : w.tag}. The claim about hours is NOT confirmed: in our test the 13–14 and 15–16 hours gave the same result as the others (p = 0.53).`); }
  L.push('WICK / DOJI in the liquidity block = the "major liquidity" (end of a wick ≥ 1 ATR, pure doji). Our test: such levels are taken as often as any level at the same distance (H1, 20 bars: 57% vs 61%), not "80% almost at once".');
  for (const n of notes) L.push('', n);
  return L.join('\n');
}
// what the chat card and the journal keep
export function scanCardData({ symbol, frames, stats = {}, drawn = 0 }) {
  return { symbol, at: Date.now(), rr: SCAN.rr, drawn, bias: confluence(frames).bias,
    frames: frames.map(f => f.missing ? { tf: f.tf, missing: true } : { tf: f.tf, trend: f.trend, event: f.event ? { type: f.event.type, side: f.event.side, level: f.event.level, age: f.event.age } : null, zone: f.range ? f.range.zone : null, pos: f.range ? f.range.pos : null,
      setups: f.setups.filter(s => s.state === 'new' || s.state === 'open').map(s => { const g = stats[f.tf] && stats[f.tf][s.scout]; return { scout: s.scout, name: NAME(s.scout).name, family: s.family, side: s.side, entry: s.entry, sl: s.sl, tp: s.tp, state: s.state, age: s.age, why: s.why, hist: g && g.n ? { n: g.n, avgR: g.avgR, proven: !!g.proven } : null }; })
        .concat(f.fu.signals.filter(s => s.state === 'new' || s.state === 'pending' || s.state === 'open').map(s => ({ scout: s.kind === 'NEG' ? 'neg' : 'hcs', name: s.kind === 'NEG' ? 'Negation' : 'HCS', family: 'fu', fu: true, side: s.side, entry: s.entry, sl: s.sl, tp: s.tp, state: s.state, age: s.age, why: 'Лимит на 50% фитиля свечи FU, стоп за фитилём', hist: null }))) }) };
}
// drawings for one timeframe: the broken level, the range middle, the nearest liquidity and levels, live setups as long / short boxes
export function scanDraw(f, tfSec) {
  if (!f || f.missing) return [];
  const out = [], line = (price, text, color, dash) => out.push({ type: 'hline', price, text, color, ...(dash ? { dash } : {}) });
  if (f.event) line(f.event.level, `${f.event.type} ${f.event.side === 'up' ? '↑' : '↓'} ${f.tf}`, f.event.side === 'up' ? '#089981' : '#F23645');
  if (f.range) line(f.range.eq, `EQ 50% ${f.tf}`, '#787B86', 'dashed');
  for (const x of f.liq.buy.slice(0, 2)) line(x.p, `BSL ${x.kind}${x.n > 1 ? ' ×' + x.n : ''}`, '#F7A600', 'dotted');
  for (const x of f.liq.sell.slice(0, 2)) line(x.p, `SSL ${x.kind}${x.n > 1 ? ' ×' + x.n : ''}`, '#F7A600', 'dotted');
  for (const x of f.snr) line(x.p, `${x.side === 'res' ? 'R' : 'S'} ×${x.n}`, '#2962FF');
  for (const s of f.setups.filter(x => x.state === 'new' || x.state === 'open').slice(0, 4)) out.push({ type: s.side, t1: s.t + tfSec, t2: s.t + 25 * tfSec, entry: s.entry, tp: s.tp, sl: s.sl, text: NAME(s.scout).name });
  for (const s of f.fu.signals.filter(x => x.state === 'new' || x.state === 'pending' || x.state === 'open').slice(0, 2)) out.push({ type: s.side, t1: s.t + tfSec, t2: s.t + 25 * tfSec, entry: s.entry, tp: s.tp, sl: s.sl, text: s.kind === 'NEG' ? 'Negation 50%' : 'HCS 50%' });
  return out;
}
