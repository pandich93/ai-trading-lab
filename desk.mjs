// Pandich Lab — «Деск»: pure logic of the trading desk (no I/O, no clock unless passed in).
// A desk = one Pine strategy() on several markets. On every new closed bar of a market the pipeline runs:
//   Сканер (new entries/exits of the strategy on the bar that just closed) → Аналитик (market regime vs the backtest)
//   → Календарь (pause around important news) → Новостник (headline mood, info only unless the filter is on)
//   → Риск-менеджер (limits) → Казначей (position size from % risk) → Шеф (decision) → Исполнитель (signal / paper / MT5 demo).
// By default trading decisions are made by the rules of the strategy only. With ai.mode the Стратег (Claude) joins:
//   'trader' — no strategy: on bars where the market moved (prefilter) Claude decides long / short / wait with its own stop and target;
//   'filter' — the strategy gives the signal, Claude takes or skips it (and may move the stop / target).
// Limits, sizing, the news pause and the demo-only rule stay with the rules in both modes; Claude never sizes a trade.

export const AGENTS = ['news', 'calendar', 'scanner', 'analyst', 'risk', 'treasurer', 'executor', 'chief', 'strategist'];
export const AGENT_NAMES = { news: 'Новостник', calendar: 'Календарь', scanner: 'Сканер', analyst: 'Аналитик', risk: 'Риск-менеджер', treasurer: 'Казначей', executor: 'Исполнитель', chief: 'Шеф', strategist: 'Стратег' };
export const AI_MODES = ['off', 'trader', 'filter'];
export const AI_MODELS = ['opus', 'sonnet', 'haiku'];
export const MODES = ['signals', 'paper', 'mt5demo'];
export const MAX_MARKETS = 8;

// headline feeds of the news agent: macro / central banks / FX and gold desks / crypto (all RSS, checked 21.12.2026; Bloomberg answers via a redirect)
export const NEWS_FEEDS = [
  'https://feeds.bloomberg.com/markets/news.rss',
  'https://feeds.bloomberg.com/economics/news.rss',
  'https://www.investing.com/rss/news_1.rss',     // forex
  'https://www.investing.com/rss/news_95.rss',    // economic indicators
  'https://investinglive.com/feed',               // ex-ForexLive: FX, gold, rates squawk
  'https://www.fxstreet.com/rss/news',
  'https://www.federalreserve.gov/feeds/press_all.xml',
  'https://www.ecb.europa.eu/rss/press.html',
  'https://cointelegraph.com/rss',
];
const OLD_FEEDS = ['https://www.fxstreet.com/rss/news', 'https://cointelegraph.com/rss'];
export const DEFAULTS = {
  mode: 'paper',
  risk: {
    riskPct: 1,          // % of equity lost if the stop is hit
    maxOpen: 3,          // open positions on the whole desk
    maxPerSymbol: 1,     // open positions per symbol
    dailyLossPct: 3,     // the desk stops opening trades for the rest of the UTC day after this loss (% of equity at day start)
    dayWorstPct: 0,      // the worst case of the day: today's loss + what every open position loses at its stop + the new trade may not exceed this % of the equity at day start; 0 = off
    maxTradesDay: 10,    // entries per UTC day
    maxSpreadX: 3,       // skip when the spread now is wider than this × the usual spread (MT5 only; 0 = off)
    slMode: 'strategy',  // 'strategy' (strategy.exit stop / plot "SL", else ATR) | 'atr' | 'pct'
    slAtr: 1.5, slPct: 0.5,
    tpMode: 'strategy',  // 'strategy' (strategy.exit limit / plot "TP", else none) | 'r' | 'none'
    tpR: 2,
    followExits: true,   // close when the strategy itself exits (market exits, reversals)
    allowMinLot: false,  // if the minimum lot risks more than riskPct: false = skip, true = trade the minimum lot
    trailPips: 0,        // step trailing stop: 0 = off; N = once the price is N pips in profit the stop moves in steps of trailStep pips
    trailStep: 0,        // the step, pips (0 = same as trailPips)
    pipSize: 0,          // the price of one pip (0 = by the symbol: gold 0.1, silver 0.01, FX 0.0001, JPY pairs 0.01, everything else 1)
    trailShadow: 0,      // paper: also follow every trade with a trailing stop of N pips on the side (a twin that never trades), to compare the two exits; 0 = off
    minNetRR: 0,         // skip an entry whose reward / risk after commissions, at the live price, is below this; 0 = off
    flatAt: '',          // "HH:MM" UTC: every position still open at this time is closed at the market; '' = off
    sessionFrom: '', sessionTo: '', // optional UTC window "07:00"–"21:00" for new entries
  },
  analyst: { minPf: 0 },  // 0 = info only; e.g. 1.0 = skip setups in regimes where the backtest lost money
  news: {
    calendar: true, impact: ['High'], before: 30, after: 30, // minutes around an event of the symbol's currencies
    headlines: true, moodEvery: 30, moodFilter: false, moodBlock: 0.6, // filter: skip a long when mood ≤ −0.6 (short when ≥ +0.6)
    // macro and FX/gold desks first (Bloomberg, Investing.com, investingLive, FXStreet, the Fed, the ECB), then crypto
    feeds: [...NEWS_FEEDS],
  },
  ai: {
    mode: 'off', model: 'opus', lang: 'ru',
    wakeAtr: 1.0,      // trader: wake Claude when the close moved ≥ this × ATR(14) over the last 3 bars (0 = off)
    wakeVolX: 2.0,     // … or the bar's volume ≥ this × its 20-bar average (0 = off)
    wakeBreak: 20,     // … or the close broke the high / low of the previous N bars (0 = off)
    council: false,    // true: three roles (bull, bear, risk with a veto) + a judge = 4 calls per decision instead of 1
    cooldownBars: 3,   // trader: at least this many bars between two calls on one market
    perHour: 4, perDay: 30, // calls to Claude: the subscription's limit is spent per call
    bars: 120,         // closed bars shown to Claude
  },
  telegram: true,
  account: { start: 10000, currency: 'USD' },
  magic: 0, // MT5 demo: set from the desk id when 0
};

const num = (x, d, lo = -Infinity, hi = Infinity) => { const v = Number(x); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const bool = (x, d) => (x === undefined || x === null ? d : !!x);
const hhmm = x => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x || '')) ? String(x) : '');

// user settings → a clean config (unknown keys dropped, numbers clamped)
export function normConfig(spec = {}) {
  const r = { ...DEFAULTS.risk, ...(spec.risk || {}) }, a = { ...DEFAULTS.analyst, ...(spec.analyst || {}) }, n = { ...DEFAULTS.news, ...(spec.news || {}) };
  const markets = [];
  for (const m of Array.isArray(spec.markets) ? spec.markets : []) {
    const symbol = String(m && m.symbol || '').trim().toUpperCase(), interval = String(m && m.interval || '').trim();
    if (symbol && interval && !markets.some(x => x.symbol === symbol && x.interval === interval)) markets.push({ symbol, interval });
  }
  return {
    mode: MODES.includes(spec.mode) ? spec.mode : DEFAULTS.mode,
    markets: markets.slice(0, MAX_MARKETS),
    risk: {
      riskPct: num(r.riskPct, 1, 0.01, 10), maxOpen: Math.round(num(r.maxOpen, 3, 1, 20)), maxPerSymbol: Math.round(num(r.maxPerSymbol, 1, 1, 5)),
      dailyLossPct: num(r.dailyLossPct, 3, 0, 50), dayWorstPct: num(r.dayWorstPct, 0, 0, 50), flatAt: hhmm(r.flatAt), maxTradesDay: Math.round(num(r.maxTradesDay, 10, 1, 200)), maxSpreadX: num(r.maxSpreadX, 3, 0, 50),
      slMode: ['strategy', 'atr', 'pct'].includes(r.slMode) ? r.slMode : 'strategy', slAtr: num(r.slAtr, 1.5, 0.1, 20), slPct: num(r.slPct, 0.5, 0.01, 20),
      tpMode: ['strategy', 'r', 'none'].includes(r.tpMode) ? r.tpMode : 'strategy', tpR: num(r.tpR, 2, 0.1, 20),
      followExits: bool(r.followExits, true), allowMinLot: bool(r.allowMinLot, false), sessionFrom: hhmm(r.sessionFrom), sessionTo: hhmm(r.sessionTo),
      trailPips: num(r.trailPips, 0, 0, 100000), trailStep: num(r.trailStep, 0, 0, 100000), pipSize: num(r.pipSize, 0, 0, 100000),
      trailShadow: num(r.trailShadow, 0, 0, 100000), minNetRR: num(r.minNetRR, 0, 0, 10),
    },
    analyst: { minPf: num(a.minPf, 0, 0, 100) },
    news: {
      calendar: bool(n.calendar, true), impact: (Array.isArray(n.impact) ? n.impact : ['High']).filter(x => ['High', 'Medium', 'Low'].includes(x)),
      before: Math.round(num(n.before, 30, 0, 240)), after: Math.round(num(n.after, 30, 0, 240)),
      headlines: bool(n.headlines, true), moodEvery: Math.round(num(n.moodEvery, 30, 10, 720)), moodFilter: bool(n.moodFilter, false), moodBlock: num(n.moodBlock, 0.6, 0.1, 1),
      feeds: (Array.isArray(n.feeds) && n.feeds.join('|') !== OLD_FEEDS.join('|') ? n.feeds : DEFAULTS.news.feeds).map(String).filter(u => /^https:\/\/[^\s]+$/.test(u)).slice(0, 12),
    },
    ai: normAi(spec.ai), scouts: normScouts(spec.scouts),
    telegram: bool(spec.telegram, true),
    account: { start: num(spec.account && spec.account.start, 10000, 10, 1e9), currency: 'USD' },
  };
}

export function normAi(x = {}) {
  const a = { ...DEFAULTS.ai, ...(x || {}) };
  return {
    mode: AI_MODES.includes(a.mode) ? a.mode : 'off', model: AI_MODELS.includes(a.model) ? a.model : 'opus', lang: ['ru', 'en', 'uz'].includes(a.lang) ? a.lang : 'ru',
    council: bool(a.council, false), wakeAtr: num(a.wakeAtr, 1, 0, 10), wakeVolX: num(a.wakeVolX, 2, 0, 20), wakeBreak: Math.round(num(a.wakeBreak, 20, 0, 500)),
    cooldownBars: Math.round(num(a.cooldownBars, 3, 0, 100)), perHour: Math.round(num(a.perHour, 4, 1, 60)), perDay: Math.round(num(a.perDay, 30, 1, 500)),
    bars: Math.round(num(a.bars, 120, 40, 300)),
  };
}

// ───────── markets / currencies ─────────
const FX = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF', 'CNY', 'SEK', 'NOK', 'MXN', 'ZAR', 'TRY', 'SGD', 'HKD', 'PLN'];
const INDEX_CCY = [[/^(NAS|USTEC|US100|NDX|US30|DJ|DOW|US500|SPX|SP500|USOIL|WTI|OIL|XTI|BRENT|UKOIL|XBR)/, ['USD']], [/^(GER|DE40|DAX|EU50|STOXX|FRA40|ESP35)/, ['EUR']], [/^(UK100|FTSE)/, ['GBP']], [/^(JP225|JPN|NIKKEI)/, ['JPY']], [/^(AUS200|ASX)/, ['AUD']], [/^(HK50|HSI)/, ['HKD', 'CNY']]];
// a clean name without the broker's suffix: XAUUSDm → XAUUSD, EURUSD.raw → EURUSD, BTCUSDT stays
export function baseName(symbol) {
  const s = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = /^([A-Z]{6})(M|R|C|E|PRO|ECN|RAW|MICRO|MINI|GB|Z|I|X)?$/.exec(s);
  if (m && (FX.includes(m[1].slice(0, 3)) || FX.includes(m[1].slice(3)) || /^X(AU|AG|PT|PD)/.test(m[1]))) return m[1];
  return s;
}
// currencies whose news move the symbol (calendar "country" codes)
export function currenciesOf(symbol) {
  const s = baseName(symbol);
  if (/^X(AU|AG|PT|PD)/.test(s)) return ['USD'];
  if (/USDT$|USDC$|BUSD$|^BTC|^ETH|^SOL|^XRP|^BNB|^DOGE|^ADA|^LTC/.test(s)) return ['USD'];
  for (const [re, c] of INDEX_CCY) if (re.test(s)) return c;
  if (s.length === 6 && FX.includes(s.slice(0, 3)) && FX.includes(s.slice(3))) return [s.slice(0, 3), s.slice(3)];
  return ['USD'];
}
// short asset key for the headline mood: XAUUSDm → XAUUSD, BTCUSDT → BTC
export function assetKey(symbol) {
  const s = baseName(symbol);
  const c = /^(BTC|ETH|SOL|XRP|BNB|DOGE|ADA|LTC)/.exec(s);
  return c ? c[1] : s;
}

// ───────── time ─────────
export const dayKey = tSec => new Date(tSec * 1000).toISOString().slice(0, 10);
export function inSession(tSec, from, to) {
  if (!from || !to) return true;
  const d = new Date(tSec * 1000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const [fh, fm] = from.split(':').map(Number), [th, tm] = to.split(':').map(Number), a = fh * 60 + fm, b = th * 60 + tm;
  return a <= b ? m >= a && m < b : m >= a || m < b; // window across midnight
}

// the first moment strictly after tSec when the UTC clock shows hh:mm; null when the time is not set
export function flatAfter(tSec, at) {
  if (!at) return null;
  const [h, m] = at.split(':').map(Number), t = Math.floor(tSec / 86400) * 86400 + h * 3600 + m * 60;
  return t > tSec ? t : t + 86400;
}

// ───────── scanner ─────────
// The forming bar is replaced by a flat "stub" at its open: a market order placed by the strategy on the bar that just closed
// fills at the stub's open (next bar open, as in the backtest), but nothing the stub could "see" inside the bar leaks in.
export function stubBar(lastClosed, tfMs, open) {
  const t = lastClosed.openTime + tfMs, o = Number.isFinite(open) ? open : lastClosed.close;
  return { openTime: t, closeTime: t + tfMs - 1, open: o, high: o, low: o, close: o, volume: 0, stub: true };
}
export const trKey = t => `${t.entry_time}|${t.entry_id || ''}|${t.size > 0 ? 'L' : 'S'}`;
// what the strategy did at the stub's open: new entries and exits of earlier trades
export function stubActions(strategy, stubT) {
  const all = [...(strategy.closedtrades || []), ...(strategy.opentrades || [])];
  const entries = all.filter(t => t.entry_time === stubT).map(t => ({ key: trKey(t), side: t.size > 0 ? 'long' : 'short', entryId: t.entry_id || '', price: t.entry_price }));
  const exits = all.filter(t => t.exit_time === stubT && t.entry_time < stubT).map(t => ({ key: trKey(t), price: t.exit_price, exitId: t.exit_id || '' }));
  return { entries, exits };
}
// entries the strategy made after `after` (unix sec) on closed bars — seen too late (app was closed): logged, never traded
export function missedEntries(strategy, after, stubT) {
  return [...(strategy.closedtrades || []), ...(strategy.opentrades || [])].filter(t => t.entry_time > after && t.entry_time < stubT).map(t => ({ key: trKey(t), t: t.entry_time, side: t.size > 0 ? 'long' : 'short' }));
}
// exits of trades the desk mirrors, on closed bars since `after` (stop/limit inside a bar): paper mode copies the strategy's own exit
export function exitsSince(strategy, keys, after) {
  const set = new Set(keys);
  return (strategy.closedtrades || []).filter(t => t.exit_time && t.exit_time > after && set.has(trKey(t))).map(t => ({ key: trKey(t), t: t.exit_time, price: t.exit_price, exitId: t.exit_id || '' }));
}

// stop / target of the strategy for one entry: pending exit orders (strategy.exit stop/limit or loss/profit ticks),
// else the last value of a plot titled SL / TP (or desk_sl / desk_tp) on the signal bar
export function strategyBracket({ pending = [], series = [], entryId, side, fill, mintick, signalT }) {
  const dir = side === 'long' ? 1 : -1;
  let sl = null, tp = null;
  for (const o of pending) {
    if (o.category !== 'exit' || (o.from_entry && entryId && o.from_entry !== entryId)) continue;
    if (Number.isFinite(o.stop)) sl = o.stop; else if (Number.isFinite(o.loss) && mintick > 0) sl = fill - dir * o.loss * mintick;
    if (Number.isFinite(o.limit)) tp = o.limit; else if (Number.isFinite(o.profit) && mintick > 0) tp = fill + dir * o.profit * mintick;
  }
  const at = (titles) => {
    const s = series.find(x => titles.includes(String(x.title || '').toLowerCase()));
    if (!s) return null;
    const p = s.data.filter(d => d.t <= signalT && d.v !== null && Number.isFinite(d.v)).pop();
    return p && p.t === signalT ? p.v : null;
  };
  if (sl === null) sl = at(['desk_sl', 'sl', 'stop', 'stop loss']);
  if (tp === null) tp = at(['desk_tp', 'tp', 'target', 'take profit']);
  // a level on the wrong side of the fill is not a stop/target
  if (sl !== null && (sl - fill) * dir >= 0) sl = null;
  if (tp !== null && (tp - fill) * dir <= 0) tp = null;
  return { sl, tp };
}
// the desk's own stop / target when the strategy has none (or the user chose ATR / %)
export function resolveBracket({ risk, side, fill, atr, strat }) {
  const dir = side === 'long' ? 1 : -1;
  let sl = null, slFrom = '', tp = null, tpFrom = '';
  if (risk.slMode === 'strategy' && strat && strat.sl !== null) { sl = strat.sl; slFrom = 'стратегия'; }
  else if (risk.slMode === 'pct') { sl = fill * (1 - dir * risk.slPct / 100); slFrom = `${risk.slPct}%`; }
  else if (Number.isFinite(atr) && atr > 0) { sl = fill - dir * risk.slAtr * atr; slFrom = `${risk.slAtr} ATR`; }
  if (sl === null) return { sl: null, tp: null, slFrom: '', tpFrom: '', error: 'нет стопа: у стратегии нет стопа, а ATR ещё не посчитан' };
  const R = Math.abs(fill - sl);
  if (risk.tpMode === 'strategy' && strat && strat.tp !== null) { tp = strat.tp; tpFrom = 'стратегия'; }
  else if (risk.tpMode === 'r' || (risk.tpMode === 'strategy' && risk.slMode !== 'strategy')) { tp = fill + dir * risk.tpR * R; tpFrom = `${risk.tpR}R`; }
  return { sl, tp, slFrom, tpFrom, R };
}
export function atrLast(bars, len = 14) {
  if (!bars || bars.length < len + 1) return NaN;
  let a = null;
  for (let i = 1; i < bars.length; i++) { const b = bars[i], p = bars[i - 1]; const tr = Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)); a = a === null ? tr : (a * (len - 1) + tr) / len; }
  return a;
}

// ───────── analyst ─────────
const DIM_RU = { trend: 'тренд/флэт', vol: 'волатильность', sess: 'сессия' };
export const ANALYST_MIN_BASE = 30; // fewer backtest trades than this → no rating at all (a PF per regime on a handful of trades is noise)
export function analystScore(regime, base, minN = 15, baseN = Infinity) {
  if (!regime || !base) return { score: null, label: 'нет данных', text: 'режим рынка не определён' };
  if (baseN < ANALYST_MIN_BASE) return { score: null, label: 'мало данных', text: `${Object.values(regime).filter(Boolean).join(' · ')}. В бэктесте всего ${baseN} сделок — оценки режима не даю (нужно от ${ANALYST_MIN_BASE})`, regime };
  const parts = [], used = [];
  for (const dim of ['trend', 'vol', 'sess']) {
    const k = regime[dim]; if (!k) continue;
    const c = base[dim] && base[dim][k];
    if (!c || c.n < minN) { parts.push(`${k}: мало сделок (${c ? c.n : 0})`); continue; }
    const pf = c.pf === 'inf' ? 5 : c.pf === null ? 0 : c.pf;
    used.push({ pf, n: c.n }); parts.push(`${k}: PF ${c.pf ?? '—'} на ${c.n} сд.`);
  }
  const lbl = Object.values(regime).filter(Boolean).join(' · ');
  if (!used.length) return { score: null, label: 'мало данных', text: `${lbl}. В бэктесте ${parts.join(', ')}`, regime };
  const score = +(used.reduce((s, u) => s + u.pf * u.n, 0) / used.reduce((s, u) => s + u.n, 0)).toFixed(2);
  const label = score >= 1.3 ? 'сильный' : score >= 1 ? 'средний' : 'слабый';
  return { score, label, text: `${lbl}. В бэктесте ${parts.join(', ')} → ${label} (${score})`, regime };
}
export { DIM_RU };

// ───────── calendar ─────────
// events: [{title, country, t (unix sec), impact}]
export function calendarBlock(events, currencies, nowSec, cfg) {
  if (!cfg.calendar || !events || !events.length) return null;
  const set = new Set(currencies.concat(['ALL']));
  for (const e of events) {
    if (!cfg.impact.includes(e.impact) || !set.has(String(e.country).toUpperCase())) continue;
    const d = (e.t - nowSec) / 60;
    if (d <= cfg.before && d >= -cfg.after) return { ...e, minutes: Math.round(d) };
  }
  return null;
}
export function nextEvents(events, currencies, nowSec, impacts, limit = 3) {
  const set = new Set(currencies.concat(['ALL']));
  return (events || []).filter(e => e.t >= nowSec - 1800 && impacts.includes(e.impact) && set.has(String(e.country).toUpperCase())).sort((a, b) => a.t - b.t).slice(0, limit);
}
// ForexFactory-style weekly JSON → [{title, country, t, impact, forecast, previous}]
export function parseCalendar(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map(e => ({ title: String(e.title || '').slice(0, 120), country: String(e.country || '').toUpperCase(), t: Math.floor(Date.parse(e.date) / 1000), impact: String(e.impact || ''), forecast: e.forecast ?? '', previous: e.previous ?? '' }))
    .filter(e => Number.isFinite(e.t) && e.title);
}

// ───────── headlines ─────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const unEnt = s => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, k) => (ENT[k.toLowerCase()] ?? (k[0] === '#' ? String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) : m)));
export function parseRss(xml, source = '') {
  const items = [];
  for (const m of String(xml).matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)) {
    const it = m[0];
    const g = tag => { const r = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(it); return r ? unEnt(r[1]).replace(/<[^>]+>/g, '').trim() : ''; };
    const title = g('title').replace(/\s+/g, ' ');
    const t = Math.floor(Date.parse(g('pubDate') || g('published') || g('updated') || g('dc:date')) / 1000);
    if (title) items.push({ title: title.slice(0, 200), t: Number.isFinite(t) ? t : null, source });
  }
  return items;
}
// model answer → {assets: {KEY: {score, why}}, summary}; anything odd is dropped
export function parseMood(text, keys) {
  const s = String(text || ''); const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const out = { assets: {}, summary: String(j.summary || '').slice(0, 300) };
  for (const k of keys) {
    const v = j.assets && (j.assets[k] || j.assets[k.toLowerCase()]);
    if (!v) continue;
    const score = Math.max(-1, Math.min(1, Number(v.score)));
    if (Number.isFinite(score)) out.assets[k] = { score: +score.toFixed(2), why: String(v.why || '').slice(0, 200), n: Math.max(0, Math.round(Number(v.n) || 0)) };
  }
  return out;
}
export function moodPrompt(headlines, keys) {
  return [
    'You rate the news mood for traders. Do not use any tools. Answer with JSON only.',
    `Assets: ${keys.join(', ')}.`,
    'For each asset give a score from -1 (headlines clearly bearish for its price) to +1 (clearly bullish); 0 when the headlines say nothing about it. n = how many headlines were relevant. why = one short sentence in Russian.',
    'A currency pair is the price of the first currency in the second: EURUSD rises when the euro strengthens or the dollar weakens (a hawkish Fed, strong US data or risk-off dollar demand push it down; a hawkish ECB pushes it up). Gold (XAUUSD) usually rises on a weaker dollar, lower real yields, rate-cut expectations and geopolitical risk, and falls on the opposite. Count central-bank decisions and speeches, inflation, jobs and GDP data, tariffs and geopolitics. Crypto reacts to risk appetite, ETF flows and regulation.',
    'Format: {"assets": {"<ASSET>": {"score": 0.0, "n": 0, "why": "..."}}, "summary": "<one sentence in Russian>"}',
    'Headlines (newest first, UTC):',
    ...headlines.map(h => `- [${h.t ? new Date(h.t * 1000).toISOString().slice(5, 16).replace('T', ' ') : '?'}] ${h.title}`),
  ].join('\n');
}
export function moodBlock(mood, key, side, cfg) {
  if (!cfg.moodFilter || !mood || !mood.assets || !mood.assets[key]) return null;
  const s = mood.assets[key].score;
  if (side === 'long' && s <= -cfg.moodBlock) return { score: s, why: mood.assets[key].why };
  if (side === 'short' && s >= cfg.moodBlock) return { score: s, why: mood.assets[key].why };
  return null;
}

// ───────── risk manager ─────────
// state: { equity, dayStartEquity, dayPnl, dayTrades, halted, open: [{symbol}] }, now (unix sec), spread & usual spread (price units)
export function riskCheck(cfg, st, { symbol, now, spread, usualSpread }) {
  const r = cfg.risk, why = [];
  if (st.halted) why.push(`дневной лимит убытка достигнут (${r.dailyLossPct}%), новые входы — завтра`);
  const dw = dayWorst(cfg, st);
  if (dw && !dw.ok) why.push(dw.why);
  if (st.dayTrades >= r.maxTradesDay) why.push(`сегодня уже ${st.dayTrades} входов (лимит ${r.maxTradesDay})`);
  if (st.open.length >= r.maxOpen) why.push(`открыто ${st.open.length} из ${r.maxOpen} позиций`);
  const onSym = st.open.filter(p => p.symbol === symbol).length;
  if (onSym >= r.maxPerSymbol) why.push(`по ${symbol} уже открыто ${onSym} (лимит ${r.maxPerSymbol})`);
  if (!inSession(now, r.sessionFrom, r.sessionTo)) why.push(`вне окна торговли ${r.sessionFrom}–${r.sessionTo} UTC`);
  if (r.maxSpreadX > 0 && Number.isFinite(spread) && Number.isFinite(usualSpread) && usualSpread > 0 && spread > r.maxSpreadX * usualSpread)
    why.push(`спред ${+spread.toPrecision(3)} шире обычного ×${(spread / usualSpread).toFixed(1)} (лимит ×${r.maxSpreadX})`);
  return { ok: !why.length, why };
}
// the worst case of the day, account money: today's closed loss (a profit does not widen the limit) + every open position closed at its
// stop with both commissions + add (the new trade). A stop already in profit counts as zero. null = the limit is off
export function dayWorst(cfg, st, add = null) {
  const pct = cfg.risk.dayWorstPct;
  if (!(pct > 0) || !(st.dayStartEquity > 0)) return null;
  const limit = +(st.dayStartEquity * pct / 100).toFixed(2), lost = Math.max(0, -(st.dayPnl || 0));
  let open = 0;
  for (const p of st.open) {
    if (!Number.isFinite(p.sl) || !p.sl) return { ok: false, limit, used: null, why: `${p.symbol}: у позиции нет стопа, худший случай дня посчитать нельзя` };
    open += Math.max(0, -pnlOf(p, p.sl) + commOf(p, p.sl) + (p.entryComm || 0));
  }
  const used = +(lost + open).toFixed(2), total = used + (add || 0), ok = add === null ? used < limit : total <= limit + 0.005;
  return { ok, limit, used, why: ok ? '' : `худший случай дня ${total.toFixed(2)} USD (убыток ${lost.toFixed(2)}, открытый риск ${open.toFixed(2)}${add === null ? '' : `, новая сделка ${add.toFixed(2)}`}) ${add === null ? 'уже достиг лимита' : 'больше лимита'} ${limit.toFixed(2)} (${pct}%)` };
}
export function dailyHalt(cfg, st) {
  return cfg.risk.dailyLossPct > 0 && st.dayStartEquity > 0 && -st.dayPnl >= st.dayStartEquity * cfg.risk.dailyLossPct / 100;
}

// ───────── treasurer ─────────
// spec: { valuePerUnit (account money per 1.0 price move per 1 lot/unit), min, max, step, units: 'lot'|'unit' }
export function floorStep(x, step) { if (!(step > 0)) return x; const k = Math.floor(x / step + 1e-9); return +(k * step).toFixed(Math.max(0, Math.ceil(-Math.log10(step)) + 1)); }
export function sizePosition({ equity, riskPct, entry, sl, spec, allowMinLot }) {
  const dist = Math.abs(entry - sl);
  if (!(dist > 0)) return { ok: false, why: 'стоп совпадает с ценой входа' };
  if (!(spec && spec.valuePerUnit > 0)) return { ok: false, why: 'нет данных о стоимости пункта инструмента' };
  const riskMoney = equity * riskPct / 100, perLot = dist * spec.valuePerUnit;
  let qty = floorStep(riskMoney / perLot, spec.step);
  if (spec.max > 0) qty = Math.min(qty, spec.max);
  const u = spec.units === 'lot' ? 'лот' : 'ед.';
  if (!(qty >= (spec.min || 0)) || qty <= 0) {
    const minRisk = (spec.min || spec.step) * perLot, minPct = equity > 0 ? minRisk / equity * 100 : Infinity;
    if (!allowMinLot) return { ok: false, why: `минимальный объём ${spec.min || spec.step} ${u} рискует ${minPct.toFixed(2)}% > ${riskPct}% — стоп слишком широкий для счёта` };
    qty = spec.min || spec.step;
  }
  if (spec.minNotional > 0 && qty * entry < spec.minNotional) return { ok: false, why: `объём ${qty} меньше минимальной суммы сделки ${spec.minNotional}` };
  return { ok: true, qty, riskMoney: +(qty * perLot).toFixed(2), riskPctReal: equity > 0 ? +(qty * perLot / equity * 100).toFixed(2) : null, units: spec.units };
}
// the same trade at the price it really gets: the size may only go down (a price closer to the stop must not inflate the volume and its
// commission), and the trade is refused when the price is already beyond a level or the reward no longer pays for the costs
export function sizeLive(plan, { side, entry, sl, tp = null, spec, commPct = 0, minNetRR = 0, allowMinLot = false }) {
  const dir = side === 'long' ? 1 : -1, dist = (entry - sl) * dir, hasTp = tp !== null && Number.isFinite(tp);
  if (!(dist > 0)) return { ok: false, why: 'цена уже за стопом — вход опоздал' };
  if (hasTp && !((tp - entry) * dir > 0)) return { ok: false, why: 'цена уже у тейка — вход опоздал' };
  const comm = 2 * entry * commPct / 100, netRR = hasTp ? +(((tp - entry) * dir - comm) / (dist + comm)).toFixed(2) : null;
  if (minNetRR > 0 && netRR !== null && netRR < minNetRR) return { ok: false, netRR, why: `R:R после комиссий ${netRR} < ${minNetRR}` };
  const v = spec.valuePerUnit;
  let qty = Math.min(plan.qty, floorStep(plan.riskMoney / (dist * v), spec.step));
  if (!(qty >= (spec.min || 0)) || qty <= 0) {
    if (!allowMinLot) return { ok: false, netRR, why: `по живой цене стоп шире: минимальный объём ${spec.min || spec.step} рискует больше плана` };
    qty = spec.min || spec.step;
  }
  if (spec.minNotional > 0 && qty * entry < spec.minNotional) return { ok: false, netRR, why: `объём ${qty} меньше минимальной суммы сделки ${spec.minNotional}` };
  return { ok: true, qty, riskMoney: +(qty * dist * v).toFixed(2), netRR };
}
// Binance spot: quantity step from the price (no exchangeInfo call), 1 unit of price = 1 quote currency
export function unitSpec(price) {
  const step = price >= 10000 ? 1e-5 : price >= 1000 ? 1e-4 : price >= 100 ? 1e-3 : price >= 1 ? 0.01 : 1;
  return { valuePerUnit: 1, min: step, max: 0, step, units: 'unit', minNotional: 5 };
}

// ───────── paper account ─────────
// position: { side, qty, entry, sl, tp, valuePerUnit, commPct }
export function pnlOf(p, exitPrice) { const dir = p.side === 'long' ? 1 : -1; return (exitPrice - p.entry) * dir * p.qty * p.valuePerUnit; }
export function commOf(p, price) { return p.commPct > 0 ? Math.abs(price * p.qty * p.valuePerUnit) * p.commPct / 100 : 0; }
// the whole cost of a round trip in price units: the spread once, the commission (percent of the price) on both sides
export function roundTrip(price, spread = 0, commPct = 0) { return (spread > 0 ? spread : 0) + (commPct > 0 ? 2 * Math.abs(price) * commPct / 100 : 0); }
// desks saved before 22.12.2026: a closed trade's net and R left out the commission paid at the entry (only the balance had it), and the
// "twins" of a market without a spread had no cost at all. One pass over a stored desk; the balance is not touched — it was right.
export const COST_V = 2;
export function upgradeCosts(d, dayKeyOf) {
  if (d.costV === COST_V) return null;
  let n = 0, sum = 0; const res = new Map((d.setups || []).map(s => [s.id, s]));
  for (const c of d.closed || []) {
    const e = Number(c.entryComm) || 0; if (!(e > 0)) continue;
    c.net = +(c.net - e).toFixed(2); c.r = c.riskMoney > 0 ? +(c.net / c.riskMoney).toFixed(2) : null; n++; sum += e;
    const s = res.get(c.sid); if (s && s.result) { s.result.net = c.net; s.result.r = c.r; }
    if (d.day && dayKeyOf(c.xt) === d.day.key) d.day.pnl = +(d.day.pnl - e).toFixed(2);
  }
  for (const s of (d.aiState && d.aiState.shadows) || []) {
    const mk = (d.mk || {})[s.k], w = Math.abs(s.entry - s.sl);
    if (mk && mk.commPct > 0 && w > 0) s.cost = +((s.cost || 0) + roundTrip(s.entry, 0, mk.commPct) / w).toFixed(3);
  }
  d.costV = COST_V;
  return { n, sum: +sum.toFixed(2) };
}
// SL/TP on a closed bar (Bid bars; long exits at Bid, short exits at Ask = Bid + spread). Both levels in one bar → stop (worst case).
export function barExit(p, bar, spread = 0) {
  const dir = p.side === 'long' ? 1 : -1, sh = p.side === 'short' ? spread : 0;
  const lo = bar.low + sh, hi = bar.high + sh, op = bar.open + sh;
  const hitSl = p.sl !== null && (dir > 0 ? lo <= p.sl : hi >= p.sl), hitTp = p.tp !== null && (dir > 0 ? hi >= p.tp : lo <= p.tp);
  if (hitSl) return { why: 'sl', price: dir > 0 ? Math.min(op, p.sl) : Math.max(op, p.sl) }; // a gap through the stop fills at the open
  if (hitTp) return { why: 'tp', price: dir > 0 ? Math.max(op, p.tp) : Math.min(op, p.tp) };
  return null;
}
// SL/TP on a live quote
export function quoteExit(p, q) {
  if (!q || !Number.isFinite(q.bid)) return null;
  const px = p.side === 'long' ? q.bid : (Number.isFinite(q.ask) && q.ask > 0 ? q.ask : q.bid);
  if (p.sl !== null && (p.side === 'long' ? px <= p.sl : px >= p.sl)) return { why: 'sl', price: px };
  if (p.tp !== null && (p.side === 'long' ? px >= p.tp : px <= p.tp)) return { why: 'tp', price: px };
  return null;
}
export function equityOf(balance, positions, priceOf) {
  let u = 0; for (const p of positions) { const px = priceOf(p); if (Number.isFinite(px)) u += pnlOf(p, px); }
  return balance + u;
}
export const EXIT_RU = { sl: 'стоп', tp: 'тейк', strategy: 'выход стратегии', manual: 'закрыта вручную', broker: 'закрыта брокером', reverse: 'разворот стратегии', trail: 'трейлинг-стоп', flat: 'закрытие по времени' };

// ───────── summary for the UI / Panda ─────────
export function stats(closed) {
  const n = closed.length, w = closed.filter(c => c.net > 0), gw = w.reduce((s, c) => s + c.net, 0), gl = -closed.filter(c => c.net <= 0).reduce((s, c) => s + c.net, 0);
  return { n, win: n ? +(100 * w.length / n).toFixed(1) : null, pf: gl > 0 ? +(gw / gl).toFixed(2) : gw > 0 ? 'inf' : null, net: +closed.reduce((s, c) => s + c.net, 0).toFixed(2) };
}

// ───────── Стратег (Claude): when to wake it, what it sees, what it may answer ─────────
const emaOf = (xs, len) => { const k = 2 / (len + 1); let e = null; for (const x of xs) e = e === null ? x : e + (x - e) * k; return e; };
function rsiOf(xs, len = 14) {
  if (xs.length < len + 1) return NaN;
  let g = 0, l = 0;
  for (let i = 1; i <= len; i++) { const d = xs[i] - xs[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= len; l /= len;
  for (let i = len + 1; i < xs.length; i++) { const d = xs[i] - xs[i - 1]; g = (g * (len - 1) + Math.max(0, d)) / len; l = (l * (len - 1) + Math.max(0, -d)) / len; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

// trader mode: is this closed bar worth a call? (the last element of bars is the bar that just closed)
export function aiWake(bars, ai) {
  const n = bars ? bars.length : 0, why = [], en = [];
  if (n < Math.max(30, (ai.wakeBreak || 0) + 2)) return { wake: false, why, en, atr: NaN };
  const last = bars[n - 1], atr = atrLast(bars.slice(-300));
  if (ai.wakeAtr > 0 && atr > 0) { const mv = (last.close - bars[n - 4].close) / atr; if (Math.abs(mv) >= ai.wakeAtr) { why.push(`ход ${mv > 0 ? '+' : ''}${mv.toFixed(1)} ATR за 3 бара`); en.push(`the close moved ${mv > 0 ? '+' : ''}${mv.toFixed(1)} ATR over 3 bars`); } }
  if (ai.wakeVolX > 0) { const vs = bars.slice(n - 21, n - 1).map(b => b.volume || 0), avg = vs.reduce((s, v) => s + v, 0) / vs.length; if (avg > 0 && last.volume >= ai.wakeVolX * avg) { why.push(`объём ×${(last.volume / avg).toFixed(1)} к среднему`); en.push(`volume ×${(last.volume / avg).toFixed(1)} its 20-bar average`); } }
  if (ai.wakeBreak > 0) {
    const prev = bars.slice(n - 1 - ai.wakeBreak, n - 1), hh = Math.max(...prev.map(b => b.high)), ll = Math.min(...prev.map(b => b.low));
    if (last.close > hh) { why.push(`пробой максимума ${ai.wakeBreak} баров`); en.push(`the close broke the ${ai.wakeBreak}-bar high`); } else if (last.close < ll) { why.push(`пробой минимума ${ai.wakeBreak} баров`); en.push(`the close broke the ${ai.wakeBreak}-bar low`); }
  }
  return { wake: why.length > 0, why, en, atr };
}

export function aiFeatures(bars) {
  const c = bars.map(b => b.close), n = bars.length, last = bars[n - 1];
  const p20 = bars.slice(-21, -1);
  return {
    close: last.close, ema20: emaOf(c.slice(-300), 20), ema50: emaOf(c.slice(-400), 50), rsi14: rsiOf(c.slice(-200), 14), atr14: atrLast(bars.slice(-300)),
    hi20: p20.length ? Math.max(...p20.map(b => b.high)) : NaN, lo20: p20.length ? Math.min(...p20.map(b => b.low)) : NaN,
    chg20: n > 21 ? (last.close / bars[n - 21].close - 1) * 100 : NaN,
  };
}

const LANG_EN = { ru: 'Russian', en: 'English', uz: 'Uzbek (Latin script)' };
// Price levels never come from the model: the desk offers stop candidates S1–S4 per side (ATR multiples and the 20-bar structure)
// and targets as R multiples of the chosen stop; Claude picks ids. A structure stop closer than 0.3 ATR or farther than 5 ATR is not offered.
export const TARGET_R = { T1: 1.5, T2: 2, T3: 3 };
export function aiCandidates(f) {
  const out = { long: {}, short: {} }, a = f.atr14, c = f.close;
  if (!(a > 0)) return out;
  const ok = d => d >= 0.3 * a && d <= 5 * a;
  for (const [id, m] of [['S1', 1], ['S2', 1.5], ['S3', 2]]) { out.long[id] = { p: c - m * a, note: `${m} ATR` }; out.short[id] = { p: c + m * a, note: `${m} ATR` }; }
  if (Number.isFinite(f.lo20) && ok(c - (f.lo20 - 0.1 * a))) out.long.S4 = { p: f.lo20 - 0.1 * a, note: 'below the 20-bar low' };
  if (Number.isFinite(f.hi20) && ok((f.hi20 + 0.1 * a) - c)) out.short.S4 = { p: f.hi20 + 0.1 * a, note: 'above the 20-bar high' };
  return out;
}
// Evidence the model must cite (ids are checked; a trade or a skip without a valid citation is not accepted)
export function aiEvidence(o, f) {
  const d = o.digits ?? 2, P = v => (Number.isFinite(v) ? Number(v).toFixed(d) : 'n/a'), E = [];
  E.push({ id: 'BARS', text: `the table of ${o.show} closed bars above` });
  E.push({ id: 'E1', text: `trend: close ${P(f.close)} is ${f.close >= f.ema20 ? 'above' : 'below'} EMA20 ${P(f.ema20)}; EMA20 is ${f.ema20 >= f.ema50 ? 'above' : 'below'} EMA50 ${P(f.ema50)}` });
  E.push({ id: 'E2', text: `momentum: RSI14 ${Number.isFinite(f.rsi14) ? f.rsi14.toFixed(1) : 'n/a'}; change over 20 bars ${Number.isFinite(f.chg20) ? f.chg20.toFixed(2) + '%' : 'n/a'}` });
  E.push({ id: 'E3', text: `range: previous 20 bars high ${P(f.hi20)}, low ${P(f.lo20)}; ATR14 ${P(f.atr14)}` });
  if (o.wakeWhy && o.wakeWhy.length) E.push({ id: 'E4', text: `trigger: ${o.wakeWhy.join('; ')}` });
  if (o.regime) E.push({ id: 'E5', text: `market regime: ${o.regime}${o.regimeStats ? ` — ${o.regimeStats}` : ''}` });
  if (o.events && o.events.length) E.push({ id: 'E6', text: `upcoming high-impact news: ${o.events.join('; ')}` });
  if (o.mood) E.push({ id: 'E7', text: `headline mood for this asset: ${o.mood}` });
  if (o.tm) E.push({ id: 'E8', text: `time machine: ${o.tm}` });
  return E;
}
// The common part of every prompt: the market, the bars, the evidence, the offered levels.
// o: { mode, label, interval, bars (closed, last = just closed), show, digits, time(bar) → label, blind, regime, regimeStats, wakeWhy[], signal{side,sl,tp,title}, events[], mood, lang }
export function aiContext(o) {
  const f = aiFeatures(o.bars), d = o.digits ?? 2, P = v => (Number.isFinite(v) ? Number(v).toFixed(d) : 'n/a');
  const rows = o.bars.slice(-o.show).map(b => `${o.time(b)},${P(b.open)},${P(b.high)},${P(b.low)},${P(b.close)},${Math.round(b.volume || 0)}`).join('\n');
  const ev = aiEvidence(o, f), cand = aiCandidates(f), L = [];
  L.push(`Market: ${o.label}, timeframe ${o.interval}. Bars are closed; the last row is the bar that has just closed. A trade, if any, opens at the next bar's open ≈ the last close (${P(f.close)}).`);
  L.push(`Columns: ${o.blind ? 'hour_utc' : 'time_utc'},open,high,low,close,volume`);
  L.push(rows);
  L.push(`Evidence (cite by id):`);
  for (const e of ev) L.push(`${e.id}: ${e.text}`);
  if (o.mode === 'filter') {
    const s = o.signal;
    L.push(`The desk's strategy${s.title ? ` "${s.title}"` : ''} gives a ${s.side.toUpperCase()} signal now${Number.isFinite(s.sl) ? `, stop ${P(s.sl)}` : ''}${Number.isFinite(s.tp) ? `, target ${P(s.tp)}` : ''}. Its levels are fixed; the only question is TAKE or SKIP.${s.note ? ` The signal comes from rule-based scouts: ${s.note}.` : ''}`);
  } else {
    for (const side of ['long', 'short']) {
      const c = cand[side], ids = Object.keys(c);
      L.push(`Stop candidates for a ${side.toUpperCase()}: ${ids.length ? ids.map(k => `${k} ${P(c[k].p)} (${c[k].note})`).join(', ') : 'none'}.`);
    }
    L.push(`Target candidates: ${Object.entries(TARGET_R).map(([k, r]) => `${k} = ${r}R from the chosen stop`).join(', ')}. Prices are never invented: levels are picked by id.`);
  }
  return { text: L.join('\n'), evidence: ev.map(e => e.id), cand, f, lang: LANG_EN[o.lang] || 'Russian' };
}
const HEAD = `You are on a paper/demo trading desk. Judge only from the data in this message; do not rely on any memory of this market.`;
const decisionJson = (mode, lang) => (mode === 'filter'
  ? `{"action":"take"|"skip","for":"<≤200 chars, in ${lang}>","against":"<≤200 chars, in ${lang}>","evidence":["E1",…],"confidence":<0..1>,"why":"<one short sentence in ${lang}>"}`
  : `{"action":"long"|"short"|"wait","stop":"S1"|"S2"|"S3"|"S4"|null,"target":"T1"|"T2"|"T3"|null,"for":"<≤200 chars, in ${lang}>","against":"<≤200 chars, in ${lang}>","evidence":["E1",…],"confidence":<0..1>,"why":"<one short sentence in ${lang}>"}`);
// one Strategist, one call: it argues both sides itself, then decides
export function aiPrompt(o) {
  const c = aiContext(o), L = [HEAD, `You are the Strategist.`, c.text];
  L.push(`Before deciding, state the strongest argument FOR the trade and the strongest argument AGAINST it, each citing evidence ids. If the case against is at least as strong, do not trade.`);
  if (o.mode === 'filter') L.push(`Decide: TAKE or SKIP the strategy's signal.`);
  else L.push(`Decide: LONG, SHORT or WAIT. Waiting is a good answer when there is no clear edge — most bars have none. The desk sizes the position from a fixed % risk.`);
  L.push(`Answer with ONE JSON object and nothing else: ${decisionJson(o.mode, c.lang)}`);
  return { ...c, text: L.join('\n') };
}

// The council: three roles in separate calls (each sees only the data, not the others), then a judge who reads them.
// Roles may support, oppose or abstain and must cite evidence; the Risk role can veto. Levels come from the same candidates.
export const COUNCIL = {
  trader: [
    { id: 'bull', name: 'Бык', brief: 'Make the strongest data-based case for a LONG now (pick a stop and a target by id), or abstain if there is none.' },
    { id: 'bear', name: 'Медведь', brief: 'Make the strongest data-based case for a SHORT now (pick a stop and a target by id), or abstain if there is none.' },
    { id: 'risk', name: 'Риск', brief: 'You protect the capital. Look for reasons NOT to trade now (noise, late entry, news, stretched move, stops inside the noise). Answer "veto" only for a concrete, cited reason; otherwise "ok".' },
  ],
  filter: [
    { id: 'bull', name: 'Адвокат', brief: "Make the strongest data-based case for TAKING the strategy's signal, or abstain if there is none." },
    { id: 'bear', name: 'Скептик', brief: "Make the strongest data-based case for SKIPPING the strategy's signal, or abstain if there is none." },
    { id: 'risk', name: 'Риск', brief: 'You protect the capital. Answer "veto" only for a concrete, cited reason not to take this trade now; otherwise "ok".' },
  ],
};
export function aiRolePrompt(o, role) {
  const c = aiContext(o), L = [HEAD, `Your role: ${role.brief}`, c.text];
  if (role.id === 'risk') L.push(`Answer with ONE JSON object and nothing else: {"stance":"veto"|"ok","argument":"<≤300 chars, in ${c.lang}>","evidence":["E1",…]}`);
  else if (o.mode === 'filter') L.push(`Answer with ONE JSON object and nothing else: {"stance":"support"|"abstain","argument":"<≤300 chars, in ${c.lang}>","evidence":["E1",…]}`);
  else L.push(`Answer with ONE JSON object and nothing else: {"stance":"support"|"abstain","stop":"S1"|"S2"|"S3"|"S4"|null,"target":"T1"|"T2"|"T3"|null,"argument":"<≤300 chars, in ${c.lang}>","evidence":["E1",…]}`);
  return { ...c, text: L.join('\n') };
}
export function parseRole(text, mode, role, evidenceIds = [], cand = null) {
  const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return { error: 'ответ не JSON' };
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return { error: 'ответ не JSON' }; }
  const st = String(j.stance || '').toLowerCase().trim(), okSt = role.id === 'risk' ? ['veto', 'ok'] : ['support', 'abstain'];
  if (!okSt.includes(st)) return { error: `непонятная позиция «${String(j.stance || '').slice(0, 20)}»` };
  const ev = Array.isArray(j.evidence) ? j.evidence.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [];
  const bad = ev.filter(x => !evidenceIds.includes(x));
  if (bad.length) return { error: `ссылки на несуществующие доказательства: ${bad.slice(0, 3).join(', ')}` };
  const out = { role: role.id, stance: st, argument: String(j.argument || '').replace(/\s+/g, ' ').trim().slice(0, 320), evidence: ev };
  if ((st === 'support' || st === 'veto') && (!ev.length || !out.argument)) return { error: 'позиция без аргумента и ссылок' };
  if (st === 'support' && mode !== 'filter') {
    const side = role.id === 'bull' ? 'long' : 'short', sp = String(j.stop || '').toUpperCase().trim(), tg = String(j.target || '').toUpperCase().trim();
    if (!cand || !cand[side] || !cand[side][sp]) return { error: `стоп «${sp || '—'}» не из предложенных` };
    if (!TARGET_R[tg]) return { error: `тейк «${tg || '—'}» не из предложенных` };
    out.stop = sp; out.target = tg;
  }
  return out;
}
export function aiJudgePrompt(o, roles, opinions) {
  const c = aiContext(o), L = [HEAD, `You are the Judge of the desk's council. Three roles gave their opinions independently. Name the strongest argument for and against, then decide. You may not invent price levels: for a trade, use the stop and target ids proposed by the role that argued for that side.`, c.text, `Opinions:`];
  for (const r of roles) { const x = opinions[r.id]; L.push(`${r.id.toUpperCase()} (${r.brief.split('.')[0]}): ${x ? `${x.stance}${x.stop ? ` stop ${x.stop}, target ${x.target}` : ''} — ${x.argument || '—'} [${(x.evidence || []).join(', ')}]` : 'no valid answer'}`); }
  L.push(`Answer with ONE JSON object and nothing else: ${decisionJson(o.mode, c.lang)}`);
  return { ...c, text: L.join('\n') };
}
// deterministic acceptance of the council's decision (the judge cannot override it): a trade needs the judge,
// the supporting role of that side with the same levels, and no veto from Risk; anything else is wait / skip
export function councilVerdict(mode, judge, opinions) {
  if (!judge || judge.error) return { action: mode === 'filter' ? 'skip' : 'wait', reason: `судья: ${judge ? judge.error : 'нет ответа'}` };
  const risk = opinions.risk;
  const trade = mode === 'filter' ? judge.action === 'take' : judge.action === 'long' || judge.action === 'short';
  if (!trade) return { action: judge.action, reason: null };
  if (!risk || risk.error) return { action: mode === 'filter' ? 'skip' : 'wait', reason: 'Риск не дал ответа' };
  if (risk.stance === 'veto') return { action: mode === 'filter' ? 'skip' : 'wait', reason: `вето Риска: ${risk.argument}` };
  const sup = mode === 'filter' ? opinions.bull : judge.action === 'long' ? opinions.bull : opinions.bear;
  if (!sup || sup.error || sup.stance !== 'support') return { action: mode === 'filter' ? 'skip' : 'wait', reason: 'судья выбрал сторону, которую никто не поддержал' };
  if (mode !== 'filter' && (sup.stop !== judge.stop || sup.target !== judge.target)) return { action: 'wait', reason: 'судья взял не те уровни, что предложила роль' };
  return { action: judge.action, reason: null };
}

// strict reading of the answer: anything malformed, unsupported or uncited is not a decision (the caller treats it as wait / skip)
export function parseAiDecision(text, mode, evidenceIds = [], cand = null) {
  const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return { error: 'ответ не JSON' };
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return { error: 'ответ не JSON' }; }
  const act = String(j.action || '').toLowerCase().trim();
  const ok = mode === 'filter' ? ['take', 'skip'] : ['long', 'short', 'wait'];
  if (!ok.includes(act)) return { error: `непонятное действие «${String(j.action || '').slice(0, 20)}»` };
  const clip = x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const ev = Array.isArray(j.evidence) ? j.evidence.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [];
  const bad = ev.filter(x => !evidenceIds.includes(x));
  if (bad.length) return { error: `ссылки на несуществующие доказательства: ${bad.slice(0, 3).join(', ')}` };
  const conf = Number(j.confidence);
  const out = { action: act, for: clip(j.for), against: clip(j.against), evidence: ev, conf: Number.isFinite(conf) ? Math.max(0, Math.min(1, +conf.toFixed(2))) : null, why: clip(j.why) };
  if (act !== 'wait' && !ev.length) return { error: 'решение без ссылок на доказательства' };
  if ((act === 'long' || act === 'short' || act === 'take') && (!out.for || !out.against)) return { error: 'нет аргумента «за» или «против»' };
  if (act === 'long' || act === 'short') {
    const st = String(j.stop || '').toUpperCase().trim(), tg = String(j.target || '').toUpperCase().trim();
    if (!cand || !cand[act] || !cand[act][st]) return { error: `стоп «${st || '—'}» не из предложенных` };
    if (!TARGET_R[tg]) return { error: `тейк «${tg || '—'}» не из предложенных` };
    out.stop = st; out.target = tg;
  }
  return out;
}

// the chosen ids → prices (risk from the real fill: the next bar's open)
export function aiLevels(dec, cand, fill) {
  const side = dec.action, dir = side === 'long' ? 1 : -1, c = cand[side][dec.stop], r = TARGET_R[dec.target];
  const risk = (fill - c.p) * dir;
  if (!(risk > 0)) return { error: 'стоп оказался не с той стороны от цены входа' };
  const note = c.note === 'below the 20-bar low' ? 'под минимумом 20 баров' : c.note === 'above the 20-bar high' ? 'над максимумом 20 баров' : c.note;
  return { sl: c.p, tp: fill + dir * r * risk, slFrom: `${dec.stop} · ${note}`, tpFrom: `${dec.target} · ${r}R` };
}

// R of a finished trade (gross, without costs): (exit − entry) × dir / |entry − stop|
export const rOf = (side, entry, sl, exit) => { const risk = Math.abs(entry - sl); return risk > 0 ? +(((exit - entry) * (side === 'long' ? 1 : -1)) / risk).toFixed(3) : null; };
// the same distances, the other direction: the "coin flip" twin of a trade
export const mirrorOf = (side, fill, sl, tp) => ({ side: side === 'long' ? 'short' : 'long', sl: fill + (fill - sl), tp: Number.isFinite(tp) ? fill + (fill - tp) : null });

// is the Strategist better than chance? a = its trades' R, b = the comparison's R (mirror twins, or the signals it skipped)
// paired: mean of (a − b) / 2 (the edge over a coin flip at the same moments); unpaired: mean(a) − mean(b). 95% CI by bootstrap (seeded).
export function aiScore(a, b, { paired = false, seed = 7 } = {}) {
  const mean = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const r3 = v => (v === null || !Number.isFinite(v) ? null : +v.toFixed(3));
  const out = { n: a.length, nb: b.length, avgR: r3(mean(a)), sumR: r3(a.reduce((s, x) => s + x, 0)), win: a.length ? +(100 * a.filter(x => x > 0).length / a.length).toFixed(1) : null, avgB: r3(mean(b)), edge: null, lo: null, hi: null, verdict: 'мало данных' };
  let rnd = seed; const R = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const boot = f => { const xs = []; for (let k = 0; k < 1000; k++) xs.push(f()); xs.sort((p, q) => p - q); return [xs[25], xs[974]]; };
  if (paired) {
    const d = a.map((x, i) => (x - b[i]) / 2).filter(Number.isFinite);
    out.edge = r3(mean(d));
    if (d.length >= 10) [out.lo, out.hi] = boot(() => mean(d.map(() => d[Math.floor(R() * d.length)]))).map(r3);
  } else {
    out.edge = a.length && b.length ? r3(mean(a) - mean(b)) : null;
    if (a.length >= 10 && b.length >= 10) [out.lo, out.hi] = boot(() => mean(a.map(() => a[Math.floor(R() * a.length)])) - mean(b.map(() => b[Math.floor(R() * b.length)]))).map(r3);
  }
  const n = paired ? a.length : Math.min(a.length, b.length);
  if (n >= 300 && out.lo !== null) out.verdict = out.lo > 0 ? 'лучше случая' : out.hi < 0 ? 'хуже случая' : 'не отличается от случая';
  else if (n >= 30 && out.lo !== null) out.verdict = out.lo > 0 ? 'предварительно лучше случая' : out.hi < 0 ? 'предварительно хуже случая' : 'пока не отличается от случая';
  else if (n >= 10) out.verdict = 'рано судить';
  return out;
}

// blind history for the backtest: no symbol, no dates, prices and volumes rescaled (the model can't look up what happened next)
export function blindBars(bars, seed = 1) {
  let s = seed; const R = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const last = bars[bars.length - 1].close, target = 50 + R() * 450, k = target / last, kv = 0.3 + R() * 2.7;
  return { k, bars: bars.map(b => ({ openTime: b.openTime, open: b.open * k, high: b.high * k, low: b.low * k, close: b.close * k, volume: (b.volume || 0) * kv })) };
}

const REG_EN = { 'тренд': 'trend', 'флэт': 'range', 'тихо': 'quiet volatility', 'обычно': 'normal volatility', 'бурно': 'high volatility', 'Азия': 'Asian session', 'Европа': 'European session', 'США': 'US session', 'вечер': 'late US session' };
export const regimeEn = r => (r ? Object.values(r).filter(Boolean).map(x => REG_EN[x] || x).join(', ') : null);
export const regimeRu = r => (r ? Object.values(r).filter(Boolean).join(' · ') : null);

// ───── helpers for the scouts: time zones (US / EU daylight saving) and indicators (Wilder RSI, EMA, ADX)
const DAY_MS = 86400e3;
const nthSunday = (y, m, k) => { const d1 = new Date(Date.UTC(y, m, 1)).getUTCDay(); return Date.UTC(y, m, 1 + ((7 - d1) % 7) + 7 * (k - 1)); };
const lastSunday = (y, m) => { const l = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, l.getUTCDate() - l.getUTCDay()); };
// US: 2nd Sunday of March 02:00 EST → 1st Sunday of November 02:00 EDT; EU: last Sunday of March → last Sunday of October, 01:00 UTC
export const usDst = t => { const y = new Date(t).getUTCFullYear(); return t >= nthSunday(y, 2, 2) + 7 * 3600e3 && t < nthSunday(y, 10, 1) + 6 * 3600e3; };
export const euDst = t => { const y = new Date(t).getUTCFullYear(); return t >= lastSunday(y, 2) + 3600e3 && t < lastSunday(y, 9) + 3600e3; };
// UTC time of hh:mm New York local time on the New York day that contains t
export function nyAt(t, hh, mm) { const off = (usDst(t) ? 4 : 5) * 3600e3, loc = t - off, day = loc - (((loc % DAY_MS) + DAY_MS) % DAY_MS); return day + (hh * 60 + mm) * 60e3 + off; }
const smaL = (x, n, end = x.length) => { if (end < n) return NaN; let s = 0; for (let i = end - n; i < end; i++) s += x[i]; return s / n; };
function emaSer(x, n) { const k = 2 / (n + 1), o = new Array(x.length).fill(NaN); if (x.length < n) return o; let e = smaL(x, n, n); o[n - 1] = e; for (let i = n; i < x.length; i++) { e = x[i] * k + e * (1 - k); o[i] = e; } return o; }
function rsiSer(x, n) {
  const o = new Array(x.length).fill(NaN); if (x.length <= n) return o;
  let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = x[i] - x[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < x.length; i++) { const d = x[i] - x[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  return o;
}
function adxSer(b, n = 14) {
  const L = b.length, adx = new Array(L).fill(NaN), pdi = new Array(L).fill(NaN), mdi = new Array(L).fill(NaN), dxs = [];
  let tr = 0, pd = 0, md = 0, ax = NaN;
  for (let i = 1; i < L; i++) {
    const up = b[i].high - b[i - 1].high, dn = b[i - 1].low - b[i].low, p = up > dn && up > 0 ? up : 0, m = dn > up && dn > 0 ? dn : 0;
    const t = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close));
    if (i <= n) { tr += t; pd += p; md += m; if (i < n) continue; } else { tr = tr - tr / n + t; pd = pd - pd / n + p; md = md - md / n + m; }
    const P = tr > 0 ? 100 * pd / tr : 0, M = tr > 0 ? 100 * md / tr : 0, dx = P + M > 0 ? 100 * Math.abs(P - M) / (P + M) : 0;
    pdi[i] = P; mdi[i] = M;
    if (Number.isNaN(ax)) { dxs.push(dx); if (dxs.length === n) ax = dxs.reduce((s, v) => s + v, 0) / n; } else ax = (ax * (n - 1) + dx) / n;
    adx[i] = ax;
  }
  return { adx, pdi, mdi };
}

// ───── Time Machine (idea from the MIT-licensed day-trader-skill "trader-timemachine", code our own): before a scout's setup is taken,
// how would its exact stop and target have played out on this market at this time of day?
// (1) replays: n paths from the market's own bars of the same UTC time of day (±2 bars) over the pool (up to `days` days); each bar's
//     open/high/low/close is a ratio to the bar before it, scaled to the current price; in a bar the stop is checked before the target;
//     a replay lasts one day of bars. The bars are drawn independently, so the replays carry the volatility of the hour, not its trend.
// (2) history: how this scout did on this market within ±1 hour of the same UTC hour (from scoutStats byHour).
export function timeMachine(bars, { side, fill, sl, tp, tfMin, t, n = 2000, days = 60, seed = 19, byHour = null }) {
  const dir = side === 'long' ? 1 : -1, risk = (fill - sl) * dir, R = (tp - fill) * dir / risk, tf = tfMin * 60e3;
  if (!(risk > 0) || !(R > 0) || !bars || bars.length < 50) return null;
  const from = bars[bars.length - 1].openTime - days * DAY_MS, slots = Math.round(1440 / tfMin), pool = Array.from({ length: slots }, () => []);
  let d0 = Infinity;
  for (let j = 1; j < bars.length; j++) {
    const b = bars[j], p = bars[j - 1]; if (b.openTime < from || b.openTime - p.openTime !== tf || !(p.close > 0)) continue;
    d0 = Math.min(d0, b.openTime);
    pool[Math.floor((b.openTime % DAY_MS) / tf) % slots].push([b.open / p.close, b.high / p.close, b.low / p.close, b.close / p.close]);
  }
  const poolDays = Number.isFinite(d0) ? +((bars[bars.length - 1].openTime - d0) / DAY_MS).toFixed(1) : 0;
  if (poolDays < 5) return null;
  let s = seed >>> 0; const rnd = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const slot0 = Math.floor((t % DAY_MS) / tf) % slots;
  let hitT = 0, hitS = 0, sumR = 0;
  for (let k = 0; k < n; k++) {
    let p = fill, out = 0;
    for (let st = 0; st < slots && !out; st++) {
      let row = null;
      for (let tries = 0; tries < 6 && !row; tries++) { const q = pool[(slot0 + st + Math.floor(rnd() * 5) - 2 + slots * 2) % slots]; if (q.length) row = q[Math.floor(rnd() * q.length)]; }
      if (!row) continue;
      const lo = p * row[2], hi = p * row[1];
      if (dir > 0 ? lo <= sl : hi >= sl) out = -1; else if (dir > 0 ? hi >= tp : lo <= tp) out = 1;
      p *= row[3];
    }
    if (out > 0) { hitT++; sumR += R; } else if (out < 0) { hitS++; sumR -= 1; } else sumR += (p - fill) * dir / risk;
  }
  const be = 1 / (1 + R), res = hitT + hitS, share = res ? hitT / res : null, gap = share === null ? null : share - be;
  const verdict = share === null ? 'нет развязок' : Math.abs(gap) < 0.05 ? 'около безубытка' : gap > 0 ? (gap >= 0.15 ? 'сильно к тейку' : 'склоняется к тейку') : (gap <= -0.15 ? 'сильно к стопу' : 'склоняется к стопу');
  let hist = null;
  if (byHour) { const h = new Date(t).getUTCHours(); let hn = 0, hw = 0, hr = 0; for (const dh of [-1, 0, 1]) { const x = byHour[(h + dh + 24) % 24]; if (x) { hn += x[0]; hw += x[1]; hr += x[2]; } } hist = { n: hn, win: hn ? +(100 * hw / hn).toFixed(0) : null, avgR: hn ? +(hr / hn).toFixed(2) : null }; }
  return { n, R: +R.toFixed(2), pT: +(100 * hitT / n).toFixed(1), pS: +(100 * hitS / n).toFixed(1), pN: +(100 * (n - res) / n).toFixed(1), share: share === null ? null : +(100 * share).toFixed(1), be: +(100 * be).toFixed(1), avgR: +(sumR / n).toFixed(2), verdict, poolDays, hist };
}
export const tmTextRu = x => `Машина времени (${x.n} повторов по ${x.poolDays} дн. этого часа): тейк первым ${x.pT}%, стоп первым ${x.pS}%, не закрылась за сутки ${x.pN}%; из развязок к тейку ${x.share ?? '—'}% при безубытке ${x.be}% — ${x.verdict}${x.hist ? `. Этот разведчик в эти часы на истории: ${x.hist.n} сд.${x.hist.n ? `, ${x.hist.win}% прибыльных, ${x.hist.avgR}R в среднем` : ''}` : ''}`;
export const tmTextEn = x => `${x.n} replays of this setup's stop and target from ${x.poolDays} days of this market's bars at this time of day: target first ${x.pT}%, stop first ${x.pS}%, open after a day ${x.pN}%; of the resolved ones ${x.share ?? 'n/a'}% hit the target vs ${x.be}% needed to break even${x.hist ? `; this scout at these hours on history: ${x.hist.n} trades${x.hist.n ? `, ${x.hist.win}% winners, ${x.hist.avgR}R average` : ''}` : ''}`;

// ───── scouts: rule-based setup finders (ICT, levels, liquidity). Each one looks at the bar that has just closed and either proposes an entry
// (side + protective stop from the structure) or stays silent. The rules are fixed — nothing is fitted to a market — so their history check is honest.
// Sources of the rules: the ICT "2022 model" (sweep → displacement → fair value gap), order blocks, the Asian range sweep (Judas swing),
// classic support/resistance rejection and break-and-retest; ICT Silver Bullet; Raschke–Connors Turtle Soup and Holy Grail (Street Smarts, 1995);
// the London breakout of the Asian range; the New York opening range breakout (Zarattini, Barbon, Aziz 2023–24); Crabel's NR7 (1990);
// the TTM squeeze (Carter); Connors' RSI(2). Where a source exits without a stop or by time, here it gets the structure stop and rr × risk.
// Entry: next bar's open. Target: rr × risk.
export const SCOUTS = [
  { id: 'sweep', name: 'Ликвидность', en: 'liquidity sweep' },
  { id: 'asia', name: 'Азия', en: 'Asian range sweep (Judas swing)', maxTf: 60 },
  { id: 'fvg', name: 'FVG', en: 'fair value gap retest' },
  { id: 'ob', name: 'Ордер-блок', en: 'order block retest' },
  { id: 'snr', name: 'Уровни', en: 'support/resistance rejection' },
  { id: 'retest', name: 'Пробой-ретест', en: 'break and retest' },
  { id: 'silver', name: 'Silver Bullet', en: 'ICT Silver Bullet (sweep + FVG in the NY hour windows)', maxTf: 5 },
  { id: 'turtle', name: 'Turtle Soup', en: 'Turtle Soup (failed 20-bar breakout)' },
  { id: 'lbo', name: 'Пробой Лондона', en: 'London breakout of the Asian range', minTf: 5, maxTf: 30 },
  { id: 'orb', name: 'Открытие NY', en: 'New York opening range breakout', maxTf: 15 },
  { id: 'nr7', name: 'NR7', en: 'NR7 narrow-range breakout' },
  { id: 'squeeze', name: 'Сжатие', en: 'TTM squeeze breakout' },
  { id: 'grail', name: 'Holy Grail', en: 'Holy Grail (ADX trend, pullback to EMA20)' },
  { id: 'rsi2', name: 'RSI(2)', en: 'Connors RSI(2) pullback' },
];
const SCOUT_IDS = SCOUTS.map(s => s.id);
// bars a scout scan gets: structure scouts use the last 260, session scouts look back up to a day of M1 bars (Asian range, NY open)
export const SCOUT_LOOK = 1500;
export const scoutFits = (id, tfMin) => { const s = SCOUTS.find(x => x.id === id) || {}; return tfMin <= (s.maxTf || Infinity) && tfMin >= (s.minTf || 0); };
export const scoutName = id => (SCOUTS.find(s => s.id === id) || { name: id }).name;
export function normScouts(x) {
  const s = x && typeof x === 'object' ? x : {};
  const on = [...new Set((Array.isArray(s.on) ? s.on : []).filter(i => SCOUT_IDS.includes(i)))];
  const g = s.gate && typeof s.gate === 'object' ? s.gate : {}, gd = s.guard && typeof s.guard === 'object' ? s.guard : {};
  return { on, rr: num(s.rr, 2, 1, 5), minAgree: Math.round(num(s.minAgree, 1, 1, 3)),
    // the board: scouts on several timeframes of each market at once; old desks keep board = false and work as before
    board: bool(s.board, false), tfs: [...new Set((Array.isArray(s.tfs) ? s.tfs : []).map(String).filter(t => BOARD_TFS.includes(t)))].slice(0, 3),
    gate: { on: bool(g.on, false), minPf: num(g.minPf, 1.15, 0.5, 5), minN: Math.round(num(g.minN, 80, 10, 5000)), halves: bool(g.halves, true), unprovenRisk: num(g.unprovenRisk, 0.25, 0, 10),
      // strict: only a proven plus may trade (also on a desk without the board); days: how much history the gate asks for
      strict: bool(g.strict, false), days: Math.round(num(g.days, 365, 30, 3650)) }, // % of equity for a combination whose 95% interval includes 0 (0 = the desk's usual risk)
    guard: { on: bool(gd.on, true), n: Math.round(num(gd.n, 30, 10, 500)), minPf: num(gd.minPf, 0.9, 0, 5), maxDdR: num(gd.maxDdR, 10, 1, 1000) },
    // the stop's distance from the entry in ATR of the setup's timeframe: outside the band the setup is skipped (old desks keep 0.2–4)
    stopAtr: stopBand(s.stopAtr) };
}
function stopBand(x) {
  const b = x && typeof x === 'object' ? x : {}, min = num(b.min, 0.2, 0.1, 10), max = num(b.max, 4, 0.2, 20);
  return max > min ? { min, max } : { min: 0.2, max: 4 };
}
export const BOARD_TFS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
// swing points: a high above the L highs on both sides (confirmed L bars later); same for lows
export function pivots(b, L = 3) {
  const hi = [], lo = [];
  for (let i = L; i < b.length - L; i++) {
    let h = true, l = true;
    for (let j = 1; j <= L && (h || l); j++) { if (b[i].high <= b[i - j].high || b[i].high < b[i + j].high) h = false; if (b[i].low >= b[i - j].low || b[i].low > b[i + j].low) l = false; }
    if (h) hi.push(i); if (l) lo.push(i);
  }
  return { hi, lo };
}
// levels: swing prices that sit within tol of each other; touches = how many swings made the level
export function levelsOf(b, pv, tol) {
  const pts = [...pv.hi.map(i => ({ p: b[i].high, i })), ...pv.lo.map(i => ({ p: b[i].low, i }))].sort((x, y) => x.p - y.p), out = [];
  let g = [];
  const flush = () => { if (g.length >= 2) out.push({ p: g.reduce((s, x) => s + x.p, 0) / g.length, n: g.length, last: Math.max(...g.map(x => x.i)) }); g = []; };
  for (const x of pts) { if (g.length && x.p - g[g.length - 1].p > tol) flush(); g.push(x); }
  flush(); return out;
}
// the long side of every scout on bars b (last = just closed); the short side runs the same code on mirrored prices
function scoutLongs(b, on, tfMin, full) {
  const n = b.length - 1, c = b[n], a = atrLast(b.slice(-300)), out = [];
  if (!(a > 0) || n < 120) return out;
  const pv = pivots(b), wickLo = Math.min(c.open, c.close) - c.low, rng = c.high - c.low, up = c.close > c.open;
  const want = id => on.includes(id);
  if (want('sweep')) { // sell-side liquidity: an untaken swing low of the last 60 bars is pierced and the bar closes back above it
    let lvl = null;
    for (const i of pv.lo) {
      if (i < n - 60 || i > n - 4) continue;
      const L = b[i].low; let taken = false;
      for (let j = i + 1; j < n; j++) if (b[j].low < L) { taken = true; break; }
      if (!taken && c.low < L && c.close > L && (lvl === null || L < lvl)) lvl = L;
    }
    if (lvl !== null && wickLo >= 0.3 * a && lvl - c.low <= 1.5 * a) out.push({ id: 'sweep', sl: c.low - 0.1 * a, level: lvl, en: `swept the untaken swing low at {L} and closed back above it`, ru: 'снял ликвидность под минимумом {L} и закрылся выше' });
  }
  if (want('asia') && tfMin <= 60) { // Asian range 00–07 UTC; in 07–12 UTC a bar wicks below its low and closes back inside — the first time today
    const dt = new Date(c.openTime), h = dt.getUTCHours(), day0 = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
    if (h >= 7 && h < 12) {
      let lo = Infinity, hi = -Infinity, k = 0, first = true, ext = c.low;
      const f = full || b, fn = f.length - 1;
      for (let j = fn; j >= 0 && f[j].openTime >= day0; j--) {
        const hh = new Date(f[j].openTime).getUTCHours();
        if (hh < 7) { lo = Math.min(lo, f[j].low); hi = Math.max(hi, f[j].high); k++; }
      }
      if (k >= Math.max(4, Math.round(240 / tfMin)) && hi - lo >= 0.5 * a) {
        for (let j = fn - 1; j >= 0 && f[j].openTime >= day0 + 7 * 3600e3; j--) { if (f[j].low < lo && f[j].close > lo) first = false; ext = Math.min(ext, f[j].low); }
        if (first && c.low < lo && c.close > lo && lo - ext <= 2 * a) out.push({ id: 'asia', sl: ext - 0.1 * a, level: lo, en: `swept the Asian session low at {L} in the London hours and closed back inside the range`, ru: 'снял минимум азиатской сессии {L} и вернулся в диапазон' });
      }
    }
  }
  if (want('fvg')) { // bullish fair value gap left by a displacement candle within the last 30 bars; the first return into it that holds
    for (let i = n - 1; i >= Math.max(2, n - 30); i--) {
      const bot = b[i - 2].high, top = b[i].low, mid = b[i - 1];
      if (!(top - bot >= 0.25 * a) || !(mid.close - mid.open >= 0.8 * a)) continue;
      let touched = false; for (let j = i + 1; j < n; j++) if (b[j].low <= top) { touched = true; break; }
      if (touched) continue;
      if (c.low <= top && c.close > bot && c.close >= c.open) out.push({ id: 'fvg', sl: Math.min(bot, c.low) - 0.2 * a, level: top, en: `first return into the bullish fair value gap {B}–{L} left by a displacement candle; the bar held above the gap's bottom`, ru: 'первый возврат в бычий FVG {B}–{L}, бар удержался', bot });
      break;
    }
  }
  if (want('ob')) { // bullish order block: the last down candle before a displacement that closed above the previous swing high; the first return into it
    for (let i = n - 2; i >= Math.max(5, n - 40); i--) {
      if (!(b[i].close < b[i].open)) continue;
      const ph = pv.hi.filter(x => x < i - 0 && x >= i - 40).pop(); if (ph === undefined) continue;
      let brk = -1; for (let j = i + 1; j <= Math.min(n - 1, i + 3); j++) if (b[j].close > b[ph].high && b[j].close - b[i].low >= 2 * a) { brk = j; break; }
      if (brk < 0) continue;
      const top = b[i].high, bot = b[i].low;
      let touched = false; for (let j = brk + 1; j < n; j++) if (b[j].low <= top) { touched = true; break; }
      if (touched) break;
      if (c.low <= top && c.close > (top + bot) / 2) out.push({ id: 'ob', sl: Math.min(bot, c.low) - 0.2 * a, level: top, en: `first return into the bullish order block {B}–{L} (the last down candle before the displacement that broke the swing high); the bar closed in its upper half or above`, ru: 'первый возврат в бычий ордер-блок {B}–{L}', bot });
      break;
    }
  }
  if (want('snr') || want('retest')) {
    const lv = levelsOf(b.slice(0, n - 2), pivots(b.slice(0, n - 2)), 0.3 * a);
    if (want('snr')) { // a level made by 3+ swings; the bar dips to it and is rejected with a long lower wick
      const S = lv.filter(x => x.n >= 3 && c.low <= x.p + 0.15 * a && c.low >= x.p - 0.5 * a && c.close > x.p + 0.1 * a && b[n - 1].close > x.p).sort((x, y) => y.n - x.n)[0];
      if (S && up && rng > 0 && wickLo >= 0.4 * rng) out.push({ id: 'snr', sl: Math.min(c.low, S.p) - 0.3 * a, level: S.p, en: `rejection from the support level {L} (made by ${S.n} swing points): long lower wick, bullish close`, ru: `отбой от поддержки {L} (касаний: ${S.n})` });
    }
    if (want('retest')) { // a level was broken upward by a strong close within the last 15 bars; the first pullback to it holds
      for (const R of lv) {
        let brk = -1;
        for (let j = n - 15; j <= n - 2; j++) { if (j < 11) continue; if (b[j].close > R.p + 0.2 * a && b[j].close - b[j].open >= 0.6 * a && b[j - 1].close <= R.p + 0.1 * a) { brk = j; break; } }
        if (brk < 0) continue;
        let ok = true; for (let j = brk + 1; j < n; j++) if (b[j].low <= R.p + 0.2 * a || b[j].close < R.p) { ok = false; break; }
        if (ok && c.low <= R.p + 0.2 * a && c.close > R.p + 0.1 * a && up) { out.push({ id: 'retest', sl: Math.min(c.low, R.p) - 0.3 * a, level: R.p, en: `the level {L} was broken upward by a strong close ${n - brk} bars ago; first pullback to it held with a bullish close`, ru: `пробой уровня {L} ${n - brk} бар. назад, первый ретест удержан` }); break; }
      }
    }
  }
  // ── sessions (time windows in UTC / New York local time with US daylight saving) ──
  const f = full || b, fn = f.length - 1, tf = tfMin * 60e3, t = c.openTime;
  const span = (t0, t1) => { let lo = Infinity, hi = -Infinity, k = 0, op = null, cl = null; for (let j = fn; j >= 0 && f[j].openTime >= t0; j--) if (f[j].openTime < t1) { lo = Math.min(lo, f[j].low); hi = Math.max(hi, f[j].high); k++; op = f[j].open; if (cl === null) cl = f[j].close; } return { lo, hi, k, op, cl }; };
  const firstOut = (t0, r) => { for (let j = fn - 1; j >= 0 && f[j].openTime >= t0; j--) if (f[j].close > r.hi || f[j].close < r.lo) return false; return true; };
  if (want('lbo') && tfMin >= 5 && tfMin <= 30) { // London breakout: range 00:00 UTC → London 08:00 local; the first close outside it in the next 4 hours (one per day)
    const day0 = t - (t % DAY_MS), lo0 = day0 + (euDst(t) ? 7 : 8) * 3600e3;
    if (t >= lo0 && t < lo0 + 4 * 3600e3) {
      const r = span(day0, lo0);
      if (r.k >= Math.round((lo0 - day0) / tf * 0.8) && r.hi - r.lo >= 2 * a && r.hi - r.lo <= 12 * a && c.close > r.hi && firstOut(lo0, r))
        out.push({ id: 'lbo', sl: Math.max(r.lo, c.close - 3.5 * a) - 0.1 * a, level: r.hi, bot: r.lo, en: 'London breakout: first close above the Asian range high {L} after the London open (range low {B})', enS: 'London breakout: first close below the Asian range low {L} after the London open (range high {B})', ru: 'пробой Лондона: первое закрытие выше максимума Азии {L}', ruS: 'пробой Лондона: первое закрытие ниже минимума Азии {L}' });
    }
  }
  if (want('orb') && tfMin <= 15 && 15 % tfMin === 0) { // NY opening range breakout (Zarattini–Aziz): the 09:30–09:45 range, trade only in the direction it closed
    const o = nyAt(t, 9, 30), wd = new Date(o - (usDst(t) ? 4 : 5) * 3600e3).getUTCDay(), orEnd = o + 15 * 60e3;
    if (wd >= 1 && wd <= 5 && t >= orEnd && t < o + 120 * 60e3) {
      const r = span(o, orEnd);
      if (r.k >= 15 / tfMin && r.cl > r.op && r.hi - r.lo >= 0.5 * a && c.close > r.hi && firstOut(orEnd, r))
        out.push({ id: 'orb', sl: Math.max(r.lo, c.close - 3.5 * a) - 0.1 * a, level: r.hi, bot: r.lo, en: 'New York opening range (09:30–09:45) closed up; first close above its high {L}', enS: 'New York opening range (09:30–09:45) closed down; first close below its low {L}', ru: 'диапазон открытия Нью-Йорка закрылся вверх, первое закрытие выше {L}', ruS: 'диапазон открытия Нью-Йорка закрылся вниз, первое закрытие ниже {L}' });
    }
  }
  if (want('silver') && tfMin <= 5) { // ICT Silver Bullet: inside 03–04 / 10–11 / 14–15 NY a sweep of the 30-bar low before the window, then the first bullish FVG (body ≥ 1 ATR)
    for (const h0 of [3, 10, 14]) {
      const w0 = nyAt(t, h0, 0); if (t < w0 || t >= w0 + 3600e3) continue;
      let s = fn; while (s > 0 && f[s - 1].openTime >= w0) s--;
      if (s < 31 || fn - s < 4) break;
      let L = Infinity; for (let j = s - 30; j < s; j++) L = Math.min(L, f[j].low);
      let sw = -1; for (let j = s; j <= fn - 3; j++) if (f[j].low < L) { sw = j; break; }
      if (sw < 0) break;
      for (let i = sw + 2; i <= fn - 1; i++) {
        const bot = f[i - 2].high, top = f[i].low, mid = f[i - 1];
        if (!(top - bot >= 0.1 * a && mid.close - mid.open >= a)) continue;
        let touched = false; for (let j = i + 1; j < fn; j++) if (f[j].low <= top) { touched = true; break; }
        if (!touched && c.low <= top && c.close > bot) { let ext = Infinity; for (let j = sw; j <= fn; j++) ext = Math.min(ext, f[j].low); out.push({ id: 'silver', sl: ext - 0.1 * a, level: top, bot, en: 'Silver Bullet window: the low before the window was swept, then the first return into the bullish fair value gap {B}–{L}', enS: 'Silver Bullet window: the high before the window was swept, then the first return into the bearish fair value gap {L}–{B}', ru: 'окно Silver Bullet: снят минимум перед окном, первый возврат в бычий FVG {B}–{L}', ruS: 'окно Silver Bullet: снят максимум перед окном, первый возврат в медвежий FVG {L}–{B}' }); }
        break;
      }
      break;
    }
  }
  // ── classic price patterns and indicator setups on the last 260 bars ──
  if (want('turtle')) { // Raschke–Connors Turtle Soup: a new 20-bar low while the earlier 20-bar low is 4+ bars old, the bar closes back above it
    let L = Infinity, iL = -1; for (let j = n - 20; j < n; j++) if (b[j].low <= L) { L = b[j].low; iL = j; }
    if (iL >= 0 && iL <= n - 4 && c.low < L && c.close > L && L - c.low <= 2 * a)
      out.push({ id: 'turtle', sl: c.low - 0.1 * a, level: L, en: 'Turtle Soup: a new 20-bar low under the earlier low {L} (4+ bars old), closed back above it', enS: 'Turtle Soup: a new 20-bar high over the earlier high {L} (4+ bars old), closed back below it', ru: 'Turtle Soup: новый 20-барный минимум под прошлым {L}, закрытие обратно выше', ruS: 'Turtle Soup: новый 20-барный максимум над прошлым {L}, закрытие обратно ниже' });
  }
  const cl = b.map(x => x.close), e20 = (want('squeeze') || want('grail')) ? emaSer(cl, 20) : null;
  if (want('rsi2')) { // Connors RSI(2): above SMA200, RSI(2) drops under 10 (first bar), close under SMA5
    const r = rsiSer(cl.slice(-120), 2), m = r.length - 1, s200 = smaL(cl, 200), s5 = smaL(cl, 5);
    if (c.close > s200 && r[m] < 10 && r[m - 1] >= 10 && c.close < s5) {
      let lo = Infinity; for (let j = n - 4; j <= n; j++) lo = Math.min(lo, b[j].low);
      out.push({ id: 'rsi2', sl: lo - 0.2 * a, level: s200, en: 'RSI(2) fell under 10 while price is above SMA200 {L} and under SMA5: a pullback in an uptrend', enS: 'RSI(2) rose over 90 while price is below SMA200 {L} and over SMA5: a bounce in a downtrend', ru: 'RSI(2) ниже 10 над SMA200 {L}, цена под SMA5 — откат в росте', ruS: 'RSI(2) выше 90 под SMA200 {L}, цена над SMA5 — отскок в падении' });
    }
  }
  if (want('squeeze')) { // TTM squeeze: Bollinger(20, 2) inside Keltner(EMA20 ± 1.5 ATR20) for 6+ bars, fires now with momentum up
    const sq = i => { const mid = smaL(cl, 20, i + 1); let v = 0, tr = 0; for (let j = i - 19; j <= i; j++) { v += (cl[j] - mid) ** 2; tr += Math.max(b[j].high - b[j].low, Math.abs(b[j].high - b[j - 1].close), Math.abs(b[j].low - b[j - 1].close)); } const sd = Math.sqrt(v / 20); tr /= 20; return mid + 2 * sd < e20[i] + 1.5 * tr && mid - 2 * sd > e20[i] - 1.5 * tr; };
    const mom = i => { let hh = -Infinity, ll = Infinity; for (let j = i - 19; j <= i; j++) { hh = Math.max(hh, b[j].high); ll = Math.min(ll, b[j].low); } return cl[i] - ((hh + ll) / 2 + smaL(cl, 20, i + 1)) / 2; };
    if (!sq(n) && [1, 2, 3, 4, 5, 6].every(k => sq(n - k)) && mom(n) > 0 && mom(n) > mom(n - 1) && c.close > c.open) {
      let lo = Infinity; for (let j = n - 6; j <= n; j++) lo = Math.min(lo, b[j].low);
      out.push({ id: 'squeeze', sl: lo - 0.1 * a, level: c.close, en: 'squeeze fired: Bollinger Bands sat inside the Keltner Channel for 6+ bars and broke out with momentum up', enS: 'squeeze fired: Bollinger Bands sat inside the Keltner Channel for 6+ bars and broke out with momentum down', ru: 'сжатие выстрелило: Боллинджер 6+ баров внутри Кельтнера, импульс вверх', ruS: 'сжатие выстрелило: Боллинджер 6+ баров внутри Кельтнера, импульс вниз' });
    }
  }
  if (want('nr7')) { // Crabel NR7: the previous bar has the narrowest range of the last 7; this bar closes above its high
    const s = b[n - 1], R = s.high - s.low; let nr = R > 0;
    for (let j = n - 7; j < n - 1 && nr; j++) if (b[j].high - b[j].low <= R) nr = false;
    if (nr && c.close > s.high && c.close > c.open)
      out.push({ id: 'nr7', sl: Math.min(s.low, c.low) - 0.1 * a, level: s.high, bot: s.low, en: 'NR7: the previous bar had the narrowest range of 7 ({B}–{L}); this bar closed above its high', enS: 'NR7: the previous bar had the narrowest range of 7 ({L}–{B}); this bar closed below its low', ru: 'NR7: прошлый бар — самый узкий из 7, закрытие выше его максимума {L}', ruS: 'NR7: прошлый бар — самый узкий из 7, закрытие ниже его минимума {L}' });
  }
  if (want('grail')) { // Raschke Holy Grail: ADX(14) ≥ 30 and +DI > −DI, the first touch of EMA20 in 5 bars, then a close above that bar's high
    const d = adxSer(b, 14), p = n - 1;
    let first = true; for (let j = p - 5; j < p; j++) if (b[j].low <= e20[j]) { first = false; break; }
    if (first && d.adx[p] >= 30 && d.pdi[p] > d.mdi[p] && b[p].low <= e20[p] && c.close > b[p].high) {
      const ax = d.adx[p].toFixed(0);
      out.push({ id: 'grail', sl: Math.min(b[p].low, c.low) - 0.1 * a, level: e20[p], en: `Holy Grail: ADX(14) ${ax} with +DI over −DI; first pullback to EMA20 {L}, then a close above the pullback bar's high`, enS: `Holy Grail: ADX(14) ${ax} with −DI over +DI; first rally to EMA20 {L}, then a close below the rally bar's low`, ru: `Holy Grail: ADX ${ax}, тренд вверх; первый откат к EMA20 {L} и закрытие выше бара отката`, ruS: `Holy Grail: ADX ${ax}, тренд вниз; первый откат к EMA20 {L} и закрытие ниже бара отката` });
    }
  }
  return out.map(p => ({ ...p, atr: a }));
}
const mirrorBars = b => b.map(x => ({ openTime: x.openTime, open: -x.open, high: -x.low, low: -x.high, close: -x.close, volume: x.volume }));
const SHORT_EN = [[/swing low/g, 'swing high'], [/closed back above/g, 'closed back below'], [/session low/g, 'session high'], [/bullish/g, 'bearish'], [/above the gap's bottom/g, "below the gap's top"], [/down candle/g, 'up candle'], [/broke the swing high/g, 'broke the swing low'], [/upper half or above/g, 'lower half or below'], [/support level/g, 'resistance level'], [/lower wick/g, 'upper wick'], [/broken upward/g, 'broken downward'], [/pullback/g, 'bounce']];
const SHORT_RU = [[/под минимумом/g, 'над максимумом'], [/закрылся выше/g, 'закрылся ниже'], [/минимум азиатской/g, 'максимум азиатской'], [/бычий/g, 'медвежий'], [/от поддержки/g, 'от сопротивления']];
// proposals on the bar that has just closed: [{ id, side, sl, level, why (ru), en, atr }]
export function scoutScan(bars, cfg, tfMin = 5, fmt = x => String(+x.toFixed(3))) {
  const on = ((cfg && cfg.on) || []).filter(i => scoutFits(i, tfMin)); if (!on.length || !bars || bars.length < 150) return [];
  const b = bars.slice(-260), out = [], sess = on.some(i => ['asia', 'lbo', 'orb', 'silver'].includes(i));
  const full = sess && bars.length > 260 ? bars.slice(-SCOUT_LOOK) : null;
  const txt = (s, p, neg) => s.replace('{L}', fmt(neg ? -p.level : p.level)).replace('{B}', p.bot !== undefined ? fmt(neg ? -p.bot : p.bot) : '');
  for (const p of scoutLongs(b, on, tfMin, full)) out.push({ id: p.id, side: 'long', sl: p.sl, level: p.level, atr: p.atr, why: txt(p.ru, p, false), en: txt(p.en, p, false) });
  for (const p of scoutLongs(mirrorBars(b), on, tfMin, full && mirrorBars(full))) {
    let en = txt(p.enS || p.en, p, true), ru = txt(p.ruS || p.ru, p, true);
    if (!p.enS) for (const [re, s] of SHORT_EN) en = en.replace(re, s);
    if (!p.ruS) for (const [re, s] of SHORT_RU) ru = ru.replace(re, s);
    out.push({ id: p.id, side: 'short', sl: -p.sl, level: -p.level, atr: p.atr, why: ru, en });
  }
  return out;
}
// one decision from the bar's proposals: both sides at once → none; several scouts on one side → one entry with the widest stop
export function scoutPick(props, cfg) {
  if (!props.length) return null;
  const sides = new Set(props.map(p => p.side)); if (sides.size > 1) return { conflict: true, props };
  if (props.length < ((cfg && cfg.minAgree) || 1)) return { few: true, props };
  const side = props[0].side, sl = side === 'long' ? Math.min(...props.map(p => p.sl)) : Math.max(...props.map(p => p.sl));
  return { side, sl, ids: props.map(p => p.id), props, why: props.map(p => `${scoutName(p.id)}: ${p.why}`).join('; '), en: props.map(p => p.en).join('; ') };
}
// stop / target of a scout entry measured from the real fill; risk must sit inside the band (ATR of the setup's timeframe, default 0.2–4)
export function scoutLevels(pick, fill, rr, atr, band) {
  const dir = pick.side === 'long' ? 1 : -1, risk = (fill - pick.sl) * dir, lo = band && band.min > 0 ? band.min : 0.2, hi = band && band.max > lo ? band.max : 4;
  if (!(risk > 0)) return { error: 'стоп разведчика оказался не с той стороны от цены входа' };
  if (atr > 0 && (risk < lo * atr || risk > hi * atr)) return { error: `стоп разведчика ${(risk / atr).toFixed(1)} ATR от входа — вне ${lo}–${hi} ATR`, band: risk < lo * atr ? 'narrow' : 'wide' };
  return { sl: pick.sl, tp: fill + dir * rr * risk, slFrom: pick.ids.map(scoutName).join(' + '), tpFrom: `${rr}R`, R: rr };
}
// history check of every scout on its own (fixed rules, entry at the next open, stop/target on the following bars, spread and both commissions as a cost in R)
export function scoutStats(bars, cfg, tfMin, spread = 0, commPct = 0) {
  const st = {}, busy = {}, all = { ...cfg, on: SCOUT_IDS.filter(i => scoutFits(i, tfMin)) };
  for (const id of all.on) { st[id] = { n: 0, win: 0, gp: 0, gl: 0, sumR: 0, h: Array.from({ length: 24 }, () => [0, 0, 0]) }; busy[id] = -1; }
  for (let i = 200; i < bars.length - 2; i++) {
    const props = scoutScan(bars.slice(Math.max(0, i - SCOUT_LOOK + 1), i + 1), all, tfMin); if (!props.length) continue;
    for (const p of props) {
      if (i <= busy[p.id]) continue;
      const fill = bars[i + 1].open, lv = scoutLevels({ side: p.side, sl: p.sl, ids: [p.id] }, fill, cfg.rr || 2, p.atr, cfg.stopAtr); if (lv.error) continue;
      let r = null, j = i + 1;
      for (; j < bars.length; j++) { const x = barExit({ side: p.side, sl: lv.sl, tp: lv.tp }, bars[j], 0); if (x) { r = rOf(p.side, fill, lv.sl, x.price); break; } }
      if (r === null) continue;
      r -= roundTrip(fill, spread, commPct) / Math.abs(fill - lv.sl);
      const s = st[p.id], hh = s.h[new Date(bars[i].openTime).getUTCHours()]; s.n++; s.sumR += r; hh[0]++; hh[2] = +(hh[2] + r).toFixed(3); if (r > 0) { s.win++; s.gp += r; hh[1]++; } else s.gl -= r; busy[p.id] = j;
    }
  }
  const out = {};
  for (const [id, s] of Object.entries(st)) out[id] = { n: s.n, win: s.n ? +(100 * s.win / s.n).toFixed(1) : null, pf: s.gl > 0 ? +(s.gp / s.gl).toFixed(2) : s.gp > 0 ? 99 : null, avgR: s.n ? +(s.sumR / s.n).toFixed(3) : null, sumR: +s.sumR.toFixed(2), byHour: s.h };
  return out;
}

// ───── step trailing stop, in pips. One pip by the symbol (broker suffixes such as XAUUSDm or EURUSD.a are ignored).
const PIP_CCY = 'EUR|GBP|USD|AUD|NZD|CAD|CHF|JPY|SEK|NOK|DKK|SGD|HKD|MXN|ZAR|TRY|PLN|CNH';
export function pipOf(symbol, override = 0) {
  if (override > 0) return override;
  const s = String(symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (/^XAU/.test(s)) return 0.1;
  if (/^XAG/.test(s)) return 0.01;
  const m = s.match(new RegExp(`^(${PIP_CCY})(${PIP_CCY})`));
  if (m) return m[2] === 'JPY' ? 0.01 : 0.0001;
  return 1;
}
// The stop's new level for a position at this price, or null when it should not move. A ladder from the entry: once the price is
// trailPips in profit the stop goes to the entry, then every trailStep pips further the stop follows by trailStep. Never loosens.
export function trailStop(p, price, risk) {
  if (!risk || !(risk.trailPips > 0) || !Number.isFinite(price) || !Number.isFinite(p.entry)) return null;
  const pip = pipOf(p.symbol, risk.pipSize), dist = risk.trailPips * pip, step = (risk.trailStep > 0 ? risk.trailStep : risk.trailPips) * pip;
  const dir = p.side === 'long' ? 1 : -1, gain = (price - p.entry) * dir;
  if (!(step > 0) || gain < dist - 1e-9) return null;
  const k = Math.floor((gain - dist) / step + 1e-9), sl = p.entry + dir * k * step;
  if (p.sl !== null && p.sl !== undefined && (sl - p.sl) * dir <= step * 1e-6) return null;
  if ((price - sl) * dir <= 0) return null;
  return sl;
}

// ───── the scouts' board: several timeframes, an edge gate from history, one decision (Claude or a fixed rule)
const pfOf = rs => { let gp = 0, gl = 0; for (const r of rs) { if (r > 0) gp += r; else gl -= r; } return gl > 0 ? +(gp / gl).toFixed(2) : gp > 0 ? 99 : null; };
// every scout's trades on history (fixed rules, entry at the next open, the spread and both commissions as a cost in R), with the bar index of the entry
export function scoutTrades(...a) { const g = scoutTradesGen(...a); let x; do x = g.next(); while (!x.done); return x.value; }
// the same, but the event loop gets a turn every 300 bars: years of history must not freeze the server
export async function scoutTradesAsync(...a) { const g = scoutTradesGen(...a); let x; for (;;) { x = g.next(); if (x.done) return x.value; await new Promise(r => setImmediate(r)); } }
function* scoutTradesGen(bars, cfg, tfMin, spread = 0, commPct = 0) {
  const out = {}, busy = {}, all = { ...cfg, on: SCOUT_IDS.filter(i => scoutFits(i, tfMin)) };
  for (const id of all.on) { out[id] = []; busy[id] = -1; }
  for (let i = 200; i < bars.length - 2; i++) {
    if (i % 300 === 0) yield;
    const props = scoutScan(bars.slice(Math.max(0, i - SCOUT_LOOK + 1), i + 1), all, tfMin); if (!props.length) continue;
    for (const p of props) {
      if (i <= busy[p.id]) continue;
      const fill = bars[i + 1].open, lv = scoutLevels({ side: p.side, sl: p.sl, ids: [p.id] }, fill, cfg.rr || 2, p.atr, cfg.stopAtr); if (lv.error) continue;
      let r = null, j = i + 1;
      for (; j < bars.length; j++) { const x = barExit({ side: p.side, sl: lv.sl, tp: lv.tp }, bars[j], 0); if (x) { r = rOf(p.side, fill, lv.sl, x.price); break; } }
      if (r === null) continue;
      r -= roundTrip(fill, spread, commPct) / Math.abs(fill - lv.sl);
      out[p.id].push({ i, r: +r.toFixed(3) }); busy[p.id] = j;
    }
  }
  return out;
}
// the gate: a scout may trade on this market and timeframe only with PF ≥ minPf, n ≥ minN and (halves) PF > 1 in both halves of the history.
// lo … hi is the 95% interval of the average R; when it includes 0 the edge is not proven and the combination trades at a reduced risk.
// strict: dozens of combinations are tried at once, so the plus must hold at 3 standard errors, and without it the combination does not trade
export const scoutGate = (bars, cfg, tfMin, spread = 0, commPct = 0) => gateOf(scoutTrades(bars, cfg, tfMin, spread, commPct), bars, cfg);
export const scoutGateAsync = async (bars, cfg, tfMin, spread = 0, commPct = 0) => gateOf(await scoutTradesAsync(bars, cfg, tfMin, spread, commPct), bars, cfg);
function gateOf(tr, bars, cfg) {
  const g = cfg.gate || {}, mid = Math.floor((200 + bars.length) / 2), out = {};
  for (const [id, xs] of Object.entries(tr)) {
    const rs = xs.map(x => x.r), a = xs.filter(x => x.i < mid).map(x => x.r), b = xs.filter(x => x.i >= mid).map(x => x.r);
    const pf = pfOf(rs), pf1 = pfOf(a), pf2 = pfOf(b), n = rs.length;
    const fail = [];
    if (n < (g.minN || 80)) fail.push(`сделок ${n} < ${g.minN || 80}`);
    if (!(pf >= (g.minPf || 1.15))) fail.push(`PF ${pf ?? '—'} < ${g.minPf || 1.15}`);
    if (g.halves !== false && !(pf1 > 1 && pf2 > 1)) fail.push(`PF по половинам ${pf1 ?? '—'} / ${pf2 ?? '—'}`);
    const mean = n ? rs.reduce((s, x) => s + x, 0) / n : null, se = n > 1 ? Math.sqrt(rs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) / n) : null;
    const lo = se !== null ? +(mean - 1.96 * se).toFixed(3) : null, hi = se !== null ? +(mean + 1.96 * se).toFixed(3) : null;
    const proven = se !== null && (g.strict ? mean - 3 * se > 0 : lo > 0);
    if (g.strict && !proven) fail.push('плюс не доказан');
    out[id] = { n, pf, pf1, pf2, avgR: n ? +mean.toFixed(3) : null, lo, hi, proven, allowed: !fail.length, why: fail.join('; ') };
  }
  return out;
}
// one timeframe's context line: trend by EMA 20/50, RSI, volatility, the 20-bar change
export function tfContext(bars) {
  const f = aiFeatures(bars), trend = f.close > f.ema50 && f.ema20 > f.ema50 ? 'up' : f.close < f.ema50 && f.ema20 < f.ema50 ? 'down' : 'flat';
  return { trend, rsi: f.rsi14 !== null ? Math.round(f.rsi14) : null, atrPct: f.atr14 && f.close ? +(100 * f.atr14 / f.close).toFixed(2) : null, chg20: f.chg20 !== null && f.chg20 !== undefined ? +(+f.chg20).toFixed(2) : null };
}
const TREND_RU = { up: 'вверх', down: 'вниз', flat: 'боковик' };
// the board from frames [{ tf, bars (closed only, no later than now), fresh (its last bar closed just now) }]
export function boardBuild(frames, { cfg, gate = {}, off = {}, fill, spread = 0, commPct = 0, fmt = x => String(+x.toFixed(5)) }) {
  const ctx = [], items = [];
  frames.forEach((fr, n) => {
    if (!fr.bars || fr.bars.length < 150) { ctx.push({ id: `T${n + 1}`, tf: fr.tf, missing: true }); return; }
    ctx.push({ id: `T${n + 1}`, tf: fr.tf, last: Math.floor(fr.bars[fr.bars.length - 1].openTime / 1000), ...tfContext(fr.bars) });
    if (!fr.fresh) return; // a setup exists at the close of its own bar only
    const tfMin = fr.tfMin;
    for (const p of scoutScan(fr.bars, { ...cfg, on: cfg.on.filter(i => scoutFits(i, tfMin)) }, tfMin, fmt)) {
      const lv = scoutLevels({ side: p.side, sl: p.sl, ids: [p.id] }, fill, cfg.rr || 2, p.atr, cfg.stopAtr); if (lv.error) continue;
      const combo = `${p.id}|${fr.tf}`, gx = gate[fr.tf] && gate[fr.tf][p.id];
      const allowed = cfg.gate && cfg.gate.on ? !!(gx && gx.allowed) && !off[combo] : !off[combo];
      items.push({ id: '', tf: fr.tf, scout: p.id, side: p.side, sl: lv.sl, tp: lv.tp, atr: p.atr, riskAtr: +(Math.abs(fill - lv.sl) / p.atr).toFixed(2), why: p.why, en: p.en, combo, allowed,
        pf: gx ? gx.pf : null, n: gx ? gx.n : null, halves: gx ? [gx.pf1, gx.pf2] : null, avgR: gx ? gx.avgR ?? null : null, lo: gx ? gx.lo ?? null : null, hi: gx ? gx.hi ?? null : null, proven: !!(gx && gx.proven), costR: +(roundTrip(fill, spread, commPct) / Math.abs(fill - lv.sl)).toFixed(2), off: off[combo] ? off[combo].why : null });
    }
  });
  items.forEach((x, i) => { x.id = `B${i + 1}`; });
  for (const x of items) x.agree = new Set(items.filter(y => y.side === x.side).map(y => y.tf)).size;
  return { ctx, items, allowed: items.filter(x => x.allowed).map(x => x.id) };
}
// without Claude: the allowed setup with the best gate PF; both sides allowed at once → no trade
export function boardRulePick(board) {
  const al = board.items.filter(x => x.allowed); if (!al.length) return { none: true };
  if (new Set(al.map(x => x.side)).size > 1) return { conflict: true };
  return { item: [...al].sort((a, b) => (b.pf || 0) - (a.pf || 0) || b.agree - a.agree)[0] };
}
const SCOUT_EN = id => (SCOUTS.find(s => s.id === id) || { en: id }).en;
export function boardPrompt(board, { label, entryTf, hour, extra = [], lang = 'ru' }) {
  const L = [];
  L.push(`You are the desk's Strategist. This is the SCOUTS BOARD for ${label} at the close of the ${entryTf} bar (hour ${hour} UTC).`);
  L.push('Rule-based scouts scanned several timeframes. Only ALLOWED setups may be traded: they passed an edge gate on this market\'s own history after the spread and both commissions. Passing is not proof: when the 95% interval of the average R includes 0, the edge is unproven. Context-only setups are information. Stops and targets are fixed by the setup; you choose one setup or wait.');
  L.push('', 'Timeframes:');
  for (const c of board.ctx) L.push(c.missing ? `${c.id} ${c.tf}: no data` : `${c.id} ${c.tf}: trend ${c.trend}, RSI ${c.rsi ?? 'n/a'}, ATR ${c.atrPct ?? 'n/a'}% of price, 20-bar change ${c.chg20 ?? 'n/a'}%`);
  L.push('', 'Setups:');
  for (const x of board.items) L.push(`${x.id} [${x.allowed ? 'ALLOWED' : 'context'}] ${x.tf} ${SCOUT_EN(x.scout)} ${x.side.toUpperCase()}: ${x.en}. Stop ${x.riskAtr} ATR(${x.tf}) from entry, target ${x.tp !== null ? '2R' : 'none'}. History on this market: ${x.n !== null ? `PF ${x.pf ?? 'n/a'} on ${x.n} trades, halves ${x.halves ? x.halves.join(' / ') : 'n/a'}${x.avgR !== null && x.lo !== null ? `, average ${x.avgR}R after costs, 95% interval ${x.lo} … ${x.hi}${x.proven ? '' : ' (unproven)'}` : ''}` : 'not checked'}; round-trip cost now ${x.costR}R${x.off ? `; switched off live: ${x.off}` : ''}. Same-side setups on ${x.agree} timeframe(s).`);
  if (!board.items.length) L.push('none');
  const ev = extra.map((t, i) => ({ id: `E${i + 1}`, t }));
  if (ev.length) { L.push('', 'Other evidence:'); for (const e of ev) L.push(`${e.id}: ${e.t}`); }
  L.push('', `ALLOWED: ${board.allowed.join(', ') || 'none'}`);
  L.push(`Answer with JSON only: {"action":"take"|"wait","setup":"<an ALLOWED id or null>","for":"...","against":"...","evidence":["ids you rely on"],"confidence":0..1}`);
  L.push(`Rules: take only an ALLOWED id; cite evidence ids that exist above; give one argument for and one against; when the board is mixed or thin, wait. Write "for" and "against" in ${({ ru: 'Russian', en: 'English', uz: 'Uzbek' })[lang] || 'Russian'}.`);
  return { text: L.join('\n'), evidence: [...board.ctx.map(c => c.id), ...board.items.map(x => x.id), ...ev.map(e => e.id)] };
}
export function parseBoard(text, board, evidenceIds = []) {
  const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return { error: 'ответ не JSON' };
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return { error: 'ответ не JSON' }; }
  const act = String(j.action || '').toLowerCase().trim();
  if (!['take', 'wait'].includes(act)) return { error: `непонятное действие «${String(j.action || '').slice(0, 20)}»` };
  const clip = x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const ev = Array.isArray(j.evidence) ? j.evidence.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [];
  const bad = ev.filter(x => !evidenceIds.includes(x));
  if (bad.length) return { error: `ссылки на несуществующие доказательства: ${bad.slice(0, 4).join(', ')}` };
  const dec = { action: act, for: clip(j.for), against: clip(j.against), evidence: ev, conf: Number.isFinite(+j.confidence) ? Math.max(0, Math.min(1, +j.confidence)) : null };
  dec.why = act === 'take' ? dec.for : dec.against;
  if (act === 'wait') return dec;
  const id = String(j.setup || '').trim().toUpperCase();
  if (!board.allowed.includes(id)) return { error: board.items.some(x => x.id === id) ? `сетап ${id} не разрешён воротами` : `сетапа «${id.slice(0, 12)}» нет на доске` };
  if (!ev.length) return { error: 'решение без ссылок на доказательства' };
  if (!dec.for || !dec.against) return { error: 'нет аргумента «за» или «против»' };
  return { ...dec, setup: id, item: board.items.find(x => x.id === id) };
}
// the live guard: a combination that keeps losing on the forward is switched to context-only
export function guardCheck(rs, guard) {
  if (!guard || !guard.on || !rs.length) return null;
  let cum = 0, peak = 0, dd = 0; for (const r of rs) { cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); }
  if (dd >= guard.maxDdR) return `просадка ${dd.toFixed(1)}R ≥ ${guard.maxDdR}R`;
  if (rs.length >= guard.n) { const pf = pfOf(rs.slice(-guard.n)); if (pf !== null && pf < guard.minPf) return `PF ${pf} за последние ${guard.n} сделок < ${guard.minPf}`; }
  return null;
}
// the forward result in R: mean, bootstrap 95% interval and a plain verdict
export function expectancy(rs, seed = 11) {
  const n = rs.length, mean = n ? rs.reduce((s, x) => s + x, 0) / n : null, out = { n, avgR: mean !== null ? +mean.toFixed(3) : null, sumR: +rs.reduce((s, x) => s + x, 0).toFixed(2), pf: pfOf(rs), lo: null, hi: null };
  if (n >= 10) {
    let z = seed; const R = () => ((z = (z * 9301 + 49297) % 233280) / 233280), xs = [];
    for (let k = 0; k < 1000; k++) { let t = 0; for (let i = 0; i < n; i++) t += rs[Math.floor(R() * n)]; xs.push(t / n); }
    xs.sort((p, q) => p - q); out.lo = +xs[25].toFixed(3); out.hi = +xs[974].toFixed(3);
  }
  out.verdict = n < 30 ? 'мало сделок — плюс не доказан' : out.lo > 0 ? 'плюс' : out.hi < 0 ? 'минус' : 'плюс не доказан';
  return out;
}
export const boardTrendRu = t => TREND_RU[t] || t;
