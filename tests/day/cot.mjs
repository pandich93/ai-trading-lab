// Pandich Lab — COT of the office «Дейтрейдеры»: node tests/day/cot.mjs. No network: the CFTC is played by a function.
// The numbers of the first block are real rows of the CFTC (14, 16 and 21 December 2026); the shares were worked out by hand from them.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as COT from '../../cot.mjs'; import * as DT from '../../daytrade.mjs'; import { createDayOffice } from '../../dayoffice.mjs';
let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${got === undefined ? '' : ` — got ${JSON.stringify(got)}`}`); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);
const DAY = 86400e3, ny = (d, hm) => DT.nyToUtc(d, DT.minOf(hm)), iso = t => new Date(t).toISOString().slice(0, 10);

// 1) real rows
const gold = [['2026-12-14', 364820, 132002, 24373], ['2026-12-16', 365321, 131231, 24321], ['2026-12-21', 370718, 129294, 23643]];
const yen = [['2026-12-16', 373225, 84988, 112737, 74713, 107585], ['2026-12-21', 371632, 84589, 102809, 81728, 110167]];
{
  const g = COT.measure(gold), up = COT.measure(yen, false), j = COT.measure(yen, true);
  eq('gold: (129294 − 23643) / 370718 = 28.5%', [g.date, g.net, g.dPrev, g.dWeek, g.managers], ['2026-12-21', 28.5, -0.8, -1, null]);
  eq('yen future: (84589 − 102809) / 371632 = −4.9%', [up.net, up.dPrev, up.managers], [-4.9, 2.5, -7.7]);
  eq('USDJPY has the opposite sign of the yen future', [j.net, j.dPrev, j.managers], [4.9, -2.5, 7.7]);
  eq('few reports: no place', [g.place, g.extreme, g.n], [null, null, 3]);
}
// 2) markets
eq('direct', COT.legsOf('EURUSDm').map(l => [l.cur, l.code, l.inv]), [['EUR', '099741', false]]);
eq('dollar first', ['USDJPY', 'USDCAD.r', 'USDCHFc'].map(s => { const [l] = COT.legsOf(s); return [l.cur, l.inv]; }), [['JPY', true], ['CAD', true], ['CHF', true]]);
eq('a cross is two currencies', COT.legsOf('EURJPY').map(l => [l.cur, l.inv]), [['EUR', false], ['JPY', false]]);
eq('gold and bitcoin', ['XAUUSDm', 'GOLD', 'BTCUSD', 'BTCUSDT'].map(s => COT.legsOf(s)[0].code), ['088691', '088691', '133741', '133741']);
eq('no report', ['TSLA', 'USDTRY', 'XAGUSD', 'US30'].map(s => COT.legsOf(s).length), [0, 0, 0, 0]);
eq('a cross in the table', COT.table({ rows: { '099741': yen, '097741': yen } }, ['EURJPY', 'TSLA']).map(r => [r.symbol, r.cur ?? null, r.net ?? null]), [['EURJPY', 'EUR', -4.9], ['EURJPY', 'JPY', -4.9], ['TSLA', null, null]]);
// 3) the place in three years
{
  const mk = (n, f, step = 7) => Array.from({ length: n }, (_, i) => [iso(Date.parse('2026-12-21') - (n - 1 - i) * step * DAY), 1000, 500 + f(i), 500]);
  eq('the highest = 100, an extreme', (m => [m.place, m.extreme, m.net])(COT.measure(mk(120, i => i))), [100, 'high', 11.9]);
  eq('turned over it is the lowest', (m => [m.place, m.extreme, m.net])(COT.measure(mk(120, i => i), true)), [0, 'low', -11.9]);
  eq('90 and 10 are extremes, 89 and 11 are not', [90, 10, 89, 11].map(x => COT.measure(mk(121, i => (i === 120 ? x : i % 101))).extreme), ['high', 'low', null, null]);
  eq('100 reports are enough, 99 are not', [100, 99].map(n => COT.measure(mk(n, i => i % 50)).place !== null), [true, false]);
  eq('older than three years does not count', COT.measure([['2020-01-07', 1000, 999, 0], ...mk(120, i => i)]).place, 100);
  eq('always the same position: no place, no division by zero', COT.measure(mk(120, () => 5)).place, null);
  eq('twice a week: the week-ago report is not the previous one', (m => [m.dPrev, m.dWeek])(COT.measure([['2026-12-14', 100, 50, 10], ['2026-12-16', 100, 50, 20], ['2026-12-21', 100, 50, 25]])), [-5, -15]);
}
// 4) the schedule (New York, daylight saving included)
{
  const e = COT.expected;
  eq('Wednesday 15:29 → still the report of Friday', e(ny('2026-12-16', '15:29')).data, '2026-12-09');
  eq('Wednesday 15:30 → positions of Monday', [e(ny('2026-12-16', '15:30')).data, e(ny('2026-12-16', '15:30')).at], ['2026-12-14', Date.parse('2026-12-16T20:30:00Z')]);
  eq('Friday → positions of Wednesday; in summer an hour earlier by UTC', [e(ny('2027-07-09', '16:00')).data, e(ny('2027-07-09', '16:00')).at], ['2027-07-07', Date.parse('2027-07-09T19:30:00Z')]);
  eq('release days', ['2026-12-14', '2026-12-16', '2026-12-08'].map(COT.released), ['2026-12-16', '2026-12-18', '2026-12-11']);
  const S = { at: 0, full: { '088691': 1 }, rows: { '088691': gold.slice(0, 1) } }, t = ny('2026-12-16', '15:40');
  eq('nothing to ask when the last report is here', COT.due(S, ['XAUUSD'], t), false);
  const f = ny('2026-12-18', '15:31');
  eq('after the release: ask, then once an hour, after two days every six hours', [COT.due(S, ['XAUUSD'], f), COT.due({ ...S, at: f }, ['XAUUSD'], f + 59 * 60e3), COT.due({ ...S, at: f }, ['XAUUSD'], f + 3600e3), COT.due({ ...S, at: f + 49 * 3600e3 }, ['XAUUSD'], f + 54 * 3600e3), COT.due({ ...S, at: f + 49 * 3600e3 }, ['XAUUSD'], f + 55 * 3600e3)], [true, false, true, false, true]);
  eq('stocks only: never', COT.due({ at: 0, rows: {} }, ['TSLA'], f), false);
  eq('older than 8 days = outdated', [COT.stale('2026-12-14', Date.parse('2026-12-21T12:00Z')), COT.stale('2026-12-14', Date.parse('2026-12-22T01:00Z'))], [false, true]);
}
// 5) requests and answers
const api = (set, code, r) => ({ report_date_as_yyyy_mm_dd: `${r[0]}T00:00:00.000`, cftc_contract_market_code: code, open_interest_all: String(r[1]), ...Object.fromEntries(COT.SETS[set].f.map((k, i) => [k, String(r[2 + i])])) });
{
  const now = Date.parse('2026-12-27T12:00Z'), q = COT.requests({ full: { '088691': 1 }, rows: { '088691': gold } }, ['XAUUSD', 'EURUSD', 'USDJPY', 'TSLA'], now), u = q.map(x => decodeURIComponent(x.url.replace(/\+/g, ' ')));
  eq('one request a table', q.map(x => x.set), ['metal', 'fin']);
  ok('gold: only the last days', /72hh-3qpy/.test(u[0]) && /'088691'/.test(u[0]) && /2026-12-11T/.test(u[0]), u[0]);
  ok('currencies: three years, both codes', /gpe5-46if/.test(u[1]) && /'099741','097741'/.test(u[1]) && /2023-12-1\dT/.test(u[1]), u[1]);
  ok('nothing about the user in the request', !/token|key|mail|user/i.test(q.map(x => x.url).join()), u);
  const S = { rows: {} }, body = JSON.stringify(gold.map(r => api('metal', '088691', r)));
  eq('answer → rows, the news is reported once', [COT.merge(S, COT.parseApi('metal', body), now), COT.merge(S, COT.parseApi('metal', body), now), S.rows['088691']], [['088691'], [], gold]);
  COT.merge(S, [{ code: '088691', row: ['2026-12-16', 365321, 131000, 24321] }], now); eq('a correction replaces the row', S.rows['088691'][1][2], 131000);
  eq('broken rows are dropped', COT.parseApi('metal', JSON.stringify([{ ...api('metal', '088691', gold[0]), m_money_positions_short_all: undefined }, { ...api('metal', '088691', gold[0]), open_interest_all: '0' }])).length, 0);
  let e = ''; try { COT.parseApi('metal', '{"error":true}'); } catch (x) { e = x.message; } ok('an error page is not a table', /не таблицей/.test(e), e);
}
// 6) the spare text files: a line is read only when its sums agree
{
  const g = [10, 20, 5, 6, 7, 129294, 23643, 3, 11, 12, 4], tot = 10 + 5 + 7 + 129294 + 3 + 11 + 4, oi = 370718;
  const L = [`"GOLD - COMMODITY EXCHANGE INC."`, 261221, '2026-12-21', '088691', 'CMX', '00', '088', oi, ...g, tot, 1, oi - tot, 1].join(', ');
  eq('gold line', COT.parseText('metal', `"OTHER, WITH A COMMA", 1, 2026-12-21, 000000\r\n${L}\r\n`, ['088691']), [{ code: '088691', row: gold[2] }]);
  const f = [100, 200, 3, 81728, 110167, 5, 84589, 102809, 6, 7, 8, 9], ft = 100 + 3 + 81728 + 5 + 84589 + 6 + 7 + 9;
  const F = [`"JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE"`, 261221, '2026-12-21', '097741', 'CME', '00', '097', 371632, ...f, ft, 1, 371632 - ft, 1].join(',');
  eq('yen line', COT.parseText('fin', F, ['097741']), [{ code: '097741', row: yen[1] }]);
  // two real lines: the yen of 21 December 2026 and a gas contract of 20 October 2026
  const real = (name, d, code, xs) => [`"${name}"`, 261221, d, code, 'CME ', '00', '097 ', ...xs].join(',');
  eq('a real line of FinFutWk.txt', COT.parseText('fin', real('JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE', '2026-12-21', '097741', [371632, 94210, 88396, 3276, 81728, 110167, 16084, 84589, 102809, 8184, 50530, 865, 368, 338969, 330149, 32663, 41483]), ['097741'])[0].row, yen[1]);
  eq('a real line of f_disagg.txt', COT.parseText('metal', real('CIG ROCKIES BASIS - ICE FUTURES ENERGY DIV', '2026-10-20', 'X', [450924, 404344, 134622, 206, 193648, 12741, 10140, 94207, 2313, 6954, 2037, 2072, 438770, 441640, 12154, 9284]), ['X'])[0].row, ['2026-10-20', 450924, 10140, 94207]);
  let e = ''; try { COT.parseText('fin', F.replace('84589', '84590'), ['097741']); } catch (x) { e = x.message; } ok('shifted columns are refused', /формат/.test(e), e);
}
// 7) the office: the report on a new release, the site down, and the trades are the same with COT and without it
function office({ cot, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cot-')), start }) {
  let now = start; const asked = [];
  const bar = i => { const t = Date.parse('2026-12-20T00:00Z') + i * 300e3, w = 4000 + 12 * Math.sin(i / 37) + 6 * Math.sin(i / 11) + i * 0.02; return { openTime: t, open: w, high: w + 2.5, low: w - 2.5, close: w + 1.2, volume: 100 }; };
  const upTo = () => Math.floor((now - Date.parse('2026-12-20T00:00Z')) / 300e3);
  const o = createDayOffice({ dir, now: () => now, mock: true, cot: !!cot, digits: () => 2, telegram: async () => {}, spec: async () => ({ valuePerUnit: 1, step: 0.01, min: 0.01, max: 1e9, digits: 2 }),
    bars: async (s, tf, n) => (tf === '1d' ? Array.from({ length: 60 }, (_, i) => ({ openTime: now - (60 - i) * DAY, close: 3900 + i })) : Array.from({ length: Math.min(n, upTo() + 1) }, (_, i, k = upTo() - Math.min(n, upTo() + 1) + 1 + i) => bar(k))),
    quotes: async syms => syms.map(symbol => { const p = bar(upTo()).close; return { symbol, price: p, bid: p, ask: p, prevClose: 4000, chgPct: 0 }; }),
    fetchText: async u => { if (!/cftc/.test(u)) throw new Error('offline'); asked.push(u); return cot(u, now); }, fetchBuf: async () => { throw new Error('offline'); } });
  const post = (sub, body) => new Promise(res => o.handle({ method: 'POST' }, {}, new URL(`http://x/api/dayoffice/${sub}`), { sendJSON: (_r, _c, j) => res(j), readBody: async () => body, localOrigin: () => true, sseSink: () => () => {} }));
  return { o, asked, dir, post, set: t => { now = t; }, async run(to, step = 60e3) { for (; now <= to; now += step) { await o.tick(); await new Promise(r => setImmediate(r)); } } };
}
const answer = rows => u => { if (/72hh/.test(u)) return JSON.stringify(rows.map(r => api('metal', '088691', r))); throw new Error('HTTP 503'); };
{
  const start = ny('2026-12-23', '15:25'), t = office({ start, cot: (u, now) => answer(now < ny('2026-12-23', '16:20') ? gold.slice(0, 2) : gold)(u) });
  await t.post('settings', { cfg: { markets: ['XAUUSD'], confirm: 'auto', telegram: false } }); await t.post('start', {});
  await t.run(ny('2026-12-23', '18:30'));
  const v = t.o.view(), L = v.log.filter(e => e.agent === 'analyst');
  eq('the office shows the new report', [v.analyst.cot.rows.length, v.analyst.cot.rows[0].date, v.analyst.cot.rows[0].net, v.analyst.cot.err], [1, '2026-12-21', 28.5, null]);
  eq('two journal lines: the history, then the release', L.map(e => (e.text.match(/^Отчёт COT, позиции на (\S+): XAUUSD /) || [])[1]), ['16.12', '21.12']);
  ok('a reference, not advice', L.every(e => /Справка, не сигнал/.test(e.text) && !/покупай|продавай|разворот/i.test(e.text)), L);
  ok('no request for tickers', !v.log.some(e => /SEC|тикеры акций/.test(e.text)) && !v.analyst.note, v.analyst.note);
  ok('once an hour until it is out, then silence', t.asked.length === 3, t.asked.length);
  { const f = path.join(t.dir, 'office.json'), j = JSON.parse(fs.readFileSync(f, 'utf8')); j.analyst = { at: Date.now(), rows: {}, note: 'Добавьте тикеры акций США' }; fs.writeFileSync(f, JSON.stringify(j)); }
  const again = office({ start: ny('2026-12-23', '18:40'), dir: t.dir, cot: () => { throw new Error('HTTP 503'); } });
  eq('the old request for tickers is gone after the update', again.o.view().analyst.note, '');
  eq('the history is on the disk', [again.o.view().analyst.cot.rows[0].net, JSON.parse(fs.readFileSync(path.join(t.dir, 'cot.json'), 'utf8')).rows['088691'].length], [28.5, 3]);
  await again.run(ny('2026-12-23', '18:45')); eq('nothing is asked again after a restart', again.asked.length, 0);
  again.set(ny('2027-01-04', '10:00')); await again.run(ny('2027-01-04', '10:03')); const w = again.o.view().analyst.cot;
  eq('the site is down: the old numbers, the reason, the mark', [w.rows[0].net, w.err, w.rows[0].stale, again.asked.length], [28.5, 'HTTP 503', true, 2]);
}
// the API is down and only the text file answers: the last report is shown at once, the three years are asked for again an hour later
{
  const start = ny('2026-12-26', '12:00'), g = [10, 20, 5, 6, 7, 129294, 23643, 3, 11, 12, 4], tot = 129334, txt = ['"GOLD - COMMODITY EXCHANGE INC."', 261221, '2026-12-21', '088691', 'CMX', '00', '088', 370718, ...g, tot, 1, 370718 - tot, 1].join(',');
  const t = office({ start, cot: (u, now) => { if (/newcot/.test(u)) return txt; if (now < start + 30 * 60e3) throw new Error('timeout'); return answer(gold)(u); } });
  await t.post('settings', { cfg: { markets: ['XAUUSD'], telegram: false } }); await t.post('start', {}); await t.run(start + 10 * 60e3);
  let r = t.o.view().analyst.cot.rows[0]; eq('one report from the text file', [r.net, r.n, r.full, t.asked.length], [28.5, 1, false, 2]);
  await t.run(start + 70 * 60e3); r = t.o.view().analyst.cot.rows[0];
  eq('the history came later', [r.net, r.n, r.full, /2023-12/.test(decodeURIComponent(t.asked[2]))], [28.5, 3, true, true]);
}
{
  const cfg = { markets: ['XAUUSD'], confirm: 'auto', telegram: false, allow_margin: true }, start = ny('2026-12-21', '08:50'), end = ny('2026-12-23', '16:10'), res = [];
  for (const cot of [null, answer(gold), answer([['2026-12-21', 1000, 0, 1000], ...gold.slice(0, 2)]), () => { throw new Error('down'); }]) {
    const t = office({ start, cot }); await t.post('settings', { cfg }); await t.post('start', {}); await t.run(end); const v = t.o.view();
    res.push({ asked: t.asked.length, n: v.closed.length, trades: JSON.stringify([v.closed, v.positions, v.account].map(x => JSON.parse(JSON.stringify(x, (k, y) => (k === 'id' ? undefined : y))))) });
  }
  ok('the office traded in the test', res[0].n >= 1, res[0].n);
  ok('the same trades without COT, with it, with the opposite numbers, with the site down', res.every(r => r.trades === res[0].trades), res.map(r => r.n));
  ok('COT was really read in the other runs', res[0].asked === 0 && res.slice(1).every(r => r.asked > 0), res.map(r => r.asked));
  const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  ok('the rules do not know about COT', !/cot\.mjs|COT/.test(src('daytrade.mjs')));
}
console.log(`${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
