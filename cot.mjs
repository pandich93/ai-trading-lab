// Pandich Lab — COT for the office «Дейтрейдеры»: who holds what in the futures on gold, bitcoin and currencies (CFTC, Commitments of Traders).
// Background only: nothing here is read by the entry, the stop, the size or the risk check. Pure functions; the office does the fetching and the storing.
//
// Source: the CFTC's public reporting API, futures only, no key and no personal data. Gold = the Disaggregated report, Managed Money;
// currencies and CME bitcoin = Traders in Financial Futures, Leveraged Funds + Asset Managers. Spare source: the CFTC's text files (the last report only).
// Since 16 December 2026 there are two reports a week, 15:30 New York: Wednesday (positions of Monday) and Friday (positions of Wednesday); a holiday moves them.
import { nyClock, nyToUtc } from './daytrade.mjs';

const DAY = 86400e3, API = 'https://publicreporting.cftc.gov/resource', TXT = 'https://www.cftc.gov/dea/newcot';
export const YEARS = 3, MIN_REPORTS = 100, STALE_DAYS = 8, EXTREME = 10;
export const SETS = {
  metal: { id: '72hh-3qpy', txt: 'f_disagg.txt', f: ['m_money_positions_long_all', 'm_money_positions_short_all'] },
  fin: { id: 'gpe5-46if', txt: 'FinFutWk.txt', f: ['lev_money_positions_long', 'lev_money_positions_short', 'asset_mgr_positions_long', 'asset_mgr_positions_short'] },
};
export const CODES = {
  XAU: { code: '088691', set: 'metal', name: 'Золото' }, BTC: { code: '133741', set: 'fin', name: 'Биткоин' },
  EUR: { code: '099741', set: 'fin' }, GBP: { code: '096742', set: 'fin' }, JPY: { code: '097741', set: 'fin' }, AUD: { code: '232741', set: 'fin' },
  CAD: { code: '090741', set: 'fin' }, CHF: { code: '092741', set: 'fin' }, NZD: { code: '112741', set: 'fin' },
};
const iso = t => new Date(t).toISOString().slice(0, 10), dayOf = d => Date.parse(`${d}T00:00:00Z`);

// The futures are quoted against the dollar. EURUSD = the euro as is; USDJPY = the yen turned over; a cross = both currencies, each on its own.
export function legsOf(symbol) {
  const s = String(symbol).toUpperCase().replace(/^GOLD/, 'XAUUSD').replace(/^XBT/, 'BTC'), a = s.slice(0, 3), b = s.slice(3, 6), usd = /^(USD|UST)/;
  const A = CODES[a], B = CODES[b];
  if (A && usd.test(b)) return [{ cur: a, ...A, inv: false }];
  if (a === 'USD' && B) return [{ cur: b, ...B, inv: true }];
  if (A && B) return [{ cur: a, ...A, inv: false, cross: true }, { cur: b, ...B, inv: false, cross: true }];
  return [];
}
export const codesOf = markets => [...new Map(markets.flatMap(legsOf).map(l => [l.code, l])).values()];

// the newest report that should be out by now: its release time and the day its positions are of
export function expected(now) {
  for (let i = 0; i < 9; i++) {
    const c = nyClock(now - i * DAY), at = nyToUtc(c.date, 15 * 60 + 30);
    if ((c.dow === 3 || c.dow === 5) && at <= now) return { at, data: iso(dayOf(c.date) - 2 * DAY) };
  }
  return null;
}
// the release day by the schedule for positions of that day: the first Wednesday or Friday two or more days later (a holiday can move it)
export function released(date) {
  for (let i = 2; i < 9; i++) { const t = dayOf(date) + i * DAY, dow = new Date(t).getUTCDay(); if (dow === 3 || dow === 5) return iso(t); }
  return null;
}
// S = { at, err, rows: { code: [...] }, full: { code: 1 } }; full = the three years came from the API (the text files give the last report only)
const full = (S, code) => !!(S.full && S.full[code] && (S.rows[code] || []).length);
const lastOf = rows => (rows && rows.length ? rows[rows.length - 1][0] : '');
// Ask only when something is missing: once an hour for two days after a release, then every six hours (a late or skipped report).
export function due(S, markets, now) {
  const need = codesOf(markets); if (!need.length) return false;
  const e = expected(now), late = need.some(l => !full(S, l.code) || (e && lastOf(S.rows[l.code]) < e.data));
  if (!late) return false;
  if (e && (S.at || 0) < e.at) return true; // the first look right after a release
  const have = need.every(l => full(S, l.code));
  return now - (S.at || 0) >= (have && e && now - e.at > 2 * DAY ? 6 : 1) * 3600e3;
}

// what to ask for: a market without history gets three years, the rest only the last days (with an overlap: the CFTC corrects reports)
export function requests(S, markets, now) {
  const out = [];
  for (const set of Object.keys(SETS)) {
    const legs = codesOf(markets).filter(l => l.set === set), fresh = legs.filter(l => !full(S, l.code)), known = legs.filter(l => full(S, l.code));
    const ask = (list, since) => { if (list.length) out.push({ set, codes: list.map(l => l.code), url: `${API}/${SETS[set].id}.json?${new URLSearchParams({
      $select: ['report_date_as_yyyy_mm_dd', 'cftc_contract_market_code', 'open_interest_all', ...SETS[set].f].join(','),
      $where: `cftc_contract_market_code in(${list.map(l => `'${l.code}'`).join(',')}) and report_date_as_yyyy_mm_dd >= '${iso(since())}T00:00:00.000'`, $order: 'report_date_as_yyyy_mm_dd', $limit: '5000' })}` }); };
    ask(fresh, () => now - (YEARS * 365.25 + 14) * DAY);
    ask(known, () => Math.min(...known.map(l => dayOf(lastOf(S.rows[l.code])))) - 10 * DAY);
  }
  return out;
}
export const textUrl = set => `${TXT}/${SETS[set].txt}`;

// → [{ code, row: [date, open interest, funds long, funds short, managers long, managers short] }]
export function parseApi(set, text) {
  const j = JSON.parse(text); if (!Array.isArray(j)) throw new Error('CFTC ответила не таблицей');
  return j.map(x => ({ code: String(x.cftc_contract_market_code || '').trim(), row: [String(x.report_date_as_yyyy_mm_dd || '').slice(0, 10), +x.open_interest_all, ...SETS[set].f.map(k => (x[k] === undefined || x[k] === null || x[k] === '' ? NaN : +x[k]))] })).filter(good);
}
const good = x => /^\d{4}-\d\d-\d\d$/.test(x.row[0]) && x.row[1] > 0 && x.row.slice(2).every(v => Number.isFinite(v) && v >= 0);
// The text files have no header, so a line counts only when its own sums agree: longs + spreads of all groups = reportable, reportable + the rest = open interest.
export function parseText(set, text, codes) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const v = (line.match(/"[^"]*"|[^,]+/g) || []).map(s => s.replace(/^"|"$/g, '').trim()), code = v[3]; if (!codes.includes(code)) continue;
    const n = i => Number(v[i - 1]), sum = a => a.reduce((s, i) => s + n(i), 0); // 1-based, as in the CFTC's list of variables
    const [longs, tot, rest, take] = set === 'fin' ? [[9, 11, 12, 14, 15, 17, 18, 20], 21, 23, [15, 16, 12, 13]] : [[9, 11, 13, 14, 16, 17, 19], 20, 22, [14, 15]];
    if (sum(longs) !== n(tot) || n(tot) + n(rest) !== n(8)) throw new Error('формат текстового отчёта CFTC изменился');
    out.push({ code, row: [String(v[2]).slice(0, 10), n(8), ...take.map(n)] });
  }
  return out.filter(good);
}
// newer numbers win, the order is by date, nothing older than the window; returns the codes that got a new report
export function merge(S, list, now, api = false) {
  const from = iso(now - (YEARS * 365.25 + 30) * DAY), fresh = [];
  for (const code of new Set(list.map(x => x.code))) {
    const was = lastOf(S.rows[code]), m = new Map((S.rows[code] || []).map(r => [r[0], r]));
    for (const x of list) if (x.code === code) m.set(x.row[0], x.row);
    S.rows[code] = [...m.values()].filter(r => r[0] >= from).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (api) S.full = { ...S.full, [code]: 1 };
    if (lastOf(S.rows[code]) > was) fresh.push(code);
  }
  return fresh;
}

const share = (r, i, inv) => (Number.isFinite(r[i]) && Number.isFinite(r[i + 1]) ? (inv ? -1 : 1) * 100 * (r[i] - r[i + 1]) / r[1] : null);
const r1 = x => (x === null || x === undefined ? null : Math.round(x * 10) / 10 + 0);
// net position of the funds in % of open interest, its change and its place in the range of three years (0 = the lowest, 100 = the highest)
export function measure(rows, inv = false) {
  if (!rows || !rows.length) return null;
  const last = rows[rows.length - 1], from = iso(dayOf(last[0]) - YEARS * 365.25 * DAY), w = rows.filter(r => r[0] >= from), xs = w.map(r => share(r, 2, inv)), x = xs[xs.length - 1];
  const prev = w[w.length - 2], week = [...w].reverse().find(r => dayOf(last[0]) - dayOf(r[0]) >= 6 * DAY), lo = Math.min(...xs), hi = Math.max(...xs), n = w.length;
  const place = n >= MIN_REPORTS && hi > lo ? Math.round(100 * (x - lo) / (hi - lo)) : null;
  return { date: last[0], released: released(last[0]), n, net: r1(x), dPrev: prev ? r1(x - share(prev, 2, inv)) : null, dWeek: week ? r1(x - share(week, 2, inv)) : null, place, managers: r1(share(last, 4, inv)),
    extreme: place === null ? null : place <= EXTREME ? 'low' : place >= 100 - EXTREME ? 'high' : null };
}
export function table(S, markets) {
  return markets.flatMap(symbol => { const L = legsOf(symbol); return L.length ? L.map(l => ({ symbol, cur: l.cross ? l.cur : null, inv: l.inv, group: l.set, full: full(S, l.code), ...(measure(S.rows[l.code], l.inv) || { net: null }) })) : [{ symbol, none: true }]; });
}
export const stale = (date, now) => !!date && now - dayOf(date) > STALE_DAYS * DAY;
const sg = x => (x === null ? '—' : `${x > 0 ? '+' : ''}${x}`);
export function line(rows) {
  const L = rows.filter(r => Number.isFinite(r.net)); if (!L.length) return '';
  return `Отчёт COT, позиции на ${L[0].date.split('-').reverse().slice(0, 2).join('.')}: ${L.map(r => `${r.symbol}${r.cur ? ` (${r.cur})` : ''} фонды ${sg(r.net)}% от открытого интереса${r.place === null ? ', мало данных для сравнения' : `, место ${r.place} из 100 за 3 года`}`).join('; ')}. Справка, не сигнал`;
}
