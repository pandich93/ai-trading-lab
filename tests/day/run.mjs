// Pandich Lab — «Дейтрейдеры»: the ported rules against the numbers the original prints for its own example
// (TSLA, Monday 2026-10-19; fixture and expected values from day-trader-skill, MIT, © 2026 Jake Schincariol).
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as DT from '../../daytrade.mjs';
const dir = path.dirname(fileURLToPath(import.meta.url));
// the fixtures (a stock's quotes, an extract of the House index) are not redistributed with the project: take them from day-trader-skill or save your own
if (!fs.existsSync(path.join(dir, 'fixtures/TSLA-60d5m.json.gz'))) { console.log('skipped: no tests/day/fixtures'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${got === undefined ? '' : ` — got ${JSON.stringify(got)}`}`); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);

const y = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'fixtures/TSLA-60d5m.json.gz'))).toString()).chart.result[0], q = y.indicators.quote[0];
const bars = y.timestamp.map((t, i) => ({ openTime: t * 1000, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] || 0 })).filter(b => b.close != null);
const cfg = DT.normConfig({ markets: ['TSLA'] }), at = hm => DT.nyToUtc('2026-10-19', DT.minOf(hm));

// the clock
eq('ny clock', DT.nyClock(Date.parse('2026-10-19T14:15:00Z')), { date: '2026-10-19', min: 615, sec: 0, dow: 1, year: 2026 });
eq('ny winter', DT.nyClock(Date.parse('2026-12-01T14:30:00Z')).min, 570);
eq('holiday', DT.tradingDay('2026-12-25').ok, false); eq('early close', DT.closeMin('2026-11-27'), 780); eq('cutoff early', DT.earlyCutoff('2026-11-27', 930), 750);

// trader-entry
const today = bars.filter(b => DT.nyClock(b.openTime).date === '2026-10-19');
let e = DT.evaluateEntry(today, at('10:12') , { cfg });
eq('10:12 waiting', [e.status, e.last.close, e.level, e.forming.bar_start], ['waiting', 361.68, 362.18, '10:10']);
e = DT.evaluateEntry(today, at('10:15'), { cfg });
eq('10:15 triggered', [e.status, e.trigger.time, e.trigger.price, e.trigger.bar_index, e.trigger.pct_over], ['triggered', '10:15', 364.18, 8, 0.55]);
eq('opening range', [e.opening_range.high, e.opening_range.low, e.opening_range.bars], [362.18, 354.47, 3]);
eq('09:40 forming', DT.evaluateEntry(today, at('09:40'), { cfg }).phase, 'forming');
eq('09:00 pre-open', DT.evaluateEntry(today, at('09:00'), { cfg }).phase, 'pre-open');
const ev = DT.evaluateEntry(today, at('10:40'), { cfg: { ...cfg, min_volume_x: 1 } });
eq('volume check moves the trigger', [ev.trigger.time, ev.trigger.price], ['10:35', 365.75]);
eq('sunday', DT.evaluateEntry(today, DT.nyToUtc('2026-10-18', 700), { cfg }).phase, 'closed');

// trader-exit
const p1 = DT.exitPlan({ entry: 364.18, orHigh: 362.18, orLow: 354.47, cfg: { ...cfg, target: '1R' }, date: '2026-10-19', entryMin: 615 });
eq('exit 1R', [p1.stop, p1.target, p1.risk_per_share, p1.reward_risk, p1.flat_by], [358.32, 370.04, 5.86, 1, '15:55']);
const p2 = DT.exitPlan({ entry: 364.18, orHigh: 362.18, orLow: 354.47, cfg });
eq('exit 2R default', p2.target, 375.9);
let thrown = ''; try { DT.exitPlan({ entry: 364.18, orHigh: 364.3, orLow: 364.2, cfg }); } catch (x) { thrown = x.message; } ok('stop above entry refused', /не ниже входа/.test(thrown), thrown);
thrown = ''; try { DT.exitPlan({ entry: 364.18, orHigh: 364.2, orLow: 364.0, cfg }); } catch (x) { thrown = x.message; } ok('tight stop refused', /0,05%/.test(thrown), thrown);

// trader-timemachine: the same draws as Python's random.Random(19)
const r = new DT.PyRandom(19); eq('MT19937 = CPython', [r.randint(-2, 2), r.randint(-2, 2), r.below(59), r.below(59)], [-2,2,7,32]);
const plan = { symbol: 'TSLA', date: '2026-10-19', entry: 364.18, stop: 358.32, target: 370.04, entry_bar: 8, stop_rule: 'or_mid', target_r: 1, risk_per_share: 5.86, setup: 'orb', entry_time: '10:15', flat_by: '15:55' };
const tm = DT.timeMachine(bars, plan, { cfg, nowMs: at('10:15') });
eq('pool', [tm.mc.pool_sessions, tm.mc.bars_left], [59, 69]);
eq('odds', [tm.mc.p_target, tm.mc.p_stop, tm.mc.p_neither, tm.mc.p_green].map(x => +x.toFixed(3)), [0.294, 0.255, 0.451, 0.517]);
eq('close', [tm.mc.median_close, tm.mc.p5_close, tm.mc.p95_close, tm.mc.avg_R], [364.36, 355.54, 373.54, 0.034]);
eq('history', [tm.history.sessions, tm.history.triggered, tm.history.target, tm.history.stop, tm.history.close, tm.history.avg_R], [59, 33, 13, 15, 5, -0.062]);
ok('verdict', /^Близко к монетке: цель первой 29\.4% против стопа первым 25\.5%\.$/.test(tm.verdict), tm.verdict);
ok('note neither', tm.notes.length === 1 && /45\.1%/.test(tm.notes[0]), tm.notes);

// trader-budget
const s = DT.sizeTrade(plan, cfg, { today: '2026-10-19' });
eq('size', [s.qty, s.bound_by, s.cost, s.max_loss, s.limits.map(l => l.units)], [8, 'max loss', 2913.44, 46.88, [8, 10, 10, 12]]);
eq('far stop refused', /больше вашего предела/.test(DT.sizeTrade({ ...plan, stop: 300 }, cfg).refusal), true);
const s2 = DT.sizeTrade(plan, cfg, { price: 366.48 }); eq('price ran up', [s2.qty, s2.reward_risk, /ниже вашего минимума/.test(s2.refusal)], [6, 0.44, true]);
const order = DT.bracketOrder(s); eq('bracket', [order.qty, order.take_profit_limit_price, order.stop_loss_stop_price, order.order_class], ['8', '370.04', '358.32', 'bracket']);
// FX: 0.01 lot of EURUSD = 1,000 EUR; without margin the cash limits decide, not the max loss
const fx = DT.sizeTrade({ symbol: 'EURUSD', date: '2026-10-19', entry: 1.17000, stop: 1.16900, target: 1.17200 }, cfg, { spec: { valuePerUnit: 100000, step: 0.01, min: 0.01, max: 200 }, tick: 0.00001 });
eq('fx no margin', [fx.qty, fx.bound_by, fx.max_loss], [0.03, 'position cap', 3]);
const fxm = DT.sizeTrade({ symbol: 'EURUSD', date: '2026-10-19', entry: 1.17000, stop: 1.16900, target: 1.17200 }, { ...cfg, allow_margin: true }, { spec: { valuePerUnit: 100000, step: 0.01, min: 0.01, max: 200 }, tick: 0.00001 });
eq('fx margin', [fxm.qty, fxm.bound_by, fxm.max_loss], [0.5, 'max loss', 50]);

// trader-risk
const acct = { cash: 5000, value: 0, held: {} };
let rk = DT.riskCheck(order, cfg, { acct, day: { entries: [], orders: 0 }, nowMs: at('10:15'), markets: ['TSLA'] });
eq('risk PASS', [rk.verdict, rk.max_loss, rk.reward_risk, rk.reasons], ['PASS', 46.88, 1, []]);
rk = DT.riskCheck(order, cfg, { acct, day: { entries: [{ symbol: 'A', side: 'buy', max_loss: 50 }, { symbol: 'B', side: 'buy', max_loss: 50 }, { symbol: 'C', side: 'buy', max_loss: 50 }], orders: 3 }, nowMs: at('10:15'), markets: ['TSLA'] });
ok('risk day limits', rk.verdict === 'BLOCK' && rk.reasons.some(x => /^дневной убыток/.test(x)) && rk.reasons.some(x => /^сделки/.test(x)), rk.reasons);
ok('risk window', DT.riskCheck(order, cfg, { acct, day: { entries: [] }, nowMs: at('15:40') }).reasons.some(x => /после 15:30/.test(x)));
ok('risk price ran up', DT.riskCheck(order, cfg, { acct, day: { entries: [] }, nowMs: at('10:52'), price: 366.48 }).reasons.some(x => /^убыток/.test(x) || /^прибыль к риску/.test(x)));
ok('risk duplicate', DT.riskCheck(order, cfg, { acct, day: { entries: [{ symbol: 'TSLA', side: 'buy', max_loss: 46.88 }] }, nowMs: at('10:20') }).reasons.some(x => /^повтор/.test(x)));
ok('risk cash', DT.riskCheck(order, cfg, { acct: { cash: 2000, value: 0, held: {} }, day: { entries: [] }, nowMs: at('10:20') }).reasons.some(x => /^наличные/.test(x)));

// trader-alerts
const rules = [{ id: 'opening-bell', type: 'opening_bell' }, ...DT.alertsFromPlan('TSLA', { ...p1, date: '2026-10-19' })], rang = {};
eq('alerts 10:16', DT.checkAlerts(rules, rang, { nowMs: at('10:16'), prices: { TSLA: 364.5 } }).map(a => a.id), ['opening-bell']);
eq('alerts target', DT.checkAlerts(rules, rang, { nowMs: at('11:00'), prices: { TSLA: 370.1 } }).map(a => a.id), ['tsla-plan-target']);
eq('alerts once', DT.checkAlerts(rules, rang, { nowMs: at('11:05'), prices: { TSLA: 371 } }).length, 0);
eq('alerts flat by', DT.checkAlerts(rules, rang, { nowMs: at('15:55'), prices: { TSLA: 366 } }).map(a => a.id), ['tsla-flat-by']);

// trader-scanner (daily closes), trader-news, trader-pelosi
const up = Array.from({ length: 40 }, (_, i) => 100 + i * 0.1); eq('breakout_20d', DT.findSetups(up).tags, ['breakout_20d']);
const dn = Array.from({ length: 40 }, (_, i) => 100 - i); ok('oversold', DT.findSetups(dn).tags.includes('oversold'));
eq('news tags', DT.newsTags('Fed holds rates, gold futures jump after CPI'), ['macro']);
eq('news touch', [DT.touches('Gold slips as dollar firms', 'XAUUSDM'), DT.touches('Gold slips as dollar firms', 'EURUSD'), DT.touches('ECB keeps rates', 'EURUSDm'), DT.touches('Bitcoin tops 50k', 'BTCUSD')], [true, false, true, true]);
// the zip of the House Clerk's index: read the stored / deflated entry by hand
const z = fs.readFileSync(path.join(dir, 'fixtures/2026FD.zip')); let xml = '';
for (let o = 0; o + 30 < z.length && z.readUInt32LE(o) === 0x04034b50;) { const m = z.readUInt16LE(o + 8), cs = z.readUInt32LE(o + 18), nl = z.readUInt16LE(o + 26), el = z.readUInt16LE(o + 28), name = z.slice(o + 30, o + 30 + nl).toString(), data = z.slice(o + 30 + nl + el, o + 30 + nl + el + cs); if (/\.xml$/i.test(name)) xml = (m === 8 ? zlib.inflateRawSync(data) : data).toString(); o += 30 + nl + el + cs; }
const ptr = DT.parsePtrIndex(xml, 'pelosi', 2026);
ok('pelosi index', ptr.length >= 1 && ptr.every(x => /Pelosi/.test(x.name) && /ptr-pdfs\/2026\/\d+\.pdf$/.test(x.url)), ptr.slice(0, 2));

console.log(`${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
