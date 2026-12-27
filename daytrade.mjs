// Pandich Lab — «Дейтрейдеры»: pure logic of the day-trading office (no I/O, no clock unless passed in).
//
// The rules are a port of day-trader-skill by Jake Schincariol (https://github.com/Jakeschincariol/day-trader-skill, MIT License,
// Copyright (c) 2026 Jake Schincariol): the same pipeline, the same numbers, the same order of checks.
//   Сканер (scan.py) → Новости (news.py) → Вход (entry.py) → Выход (exit.py) → Машина времени (timemachine.py)
//   → Бюджет (size.py) → Риск (check.py) → Брокер (ticket.py);  Алерты (alerts.py) while a trade is open.
// What is different here, and only because the markets are not US stocks:
//   · bars come from the Lab (MT5 / Binance), not from Yahoo;
//   · "one share" is one volume step of the symbol (0.01 lot), its dollar value comes from the broker's contract;
//   · prices round to the symbol's tick instead of the cent;
//   · the "US stock ticker" asset check is replaced by "a market of this office".
// The session stays the New York one of the original: 9:30–16:00, NYSE holidays and early closes, long side only.

import { usDst } from './desk.mjs';

// ───────── the rules a user sets once: trader-budget/config.example.json, unchanged ─────────
export const CONFIG = {
  budget: 5000, cash_buffer_pct: 10, max_position_pct: 75, max_order_usd: 4000, min_order_usd: 5,
  max_loss_per_trade_usd: 50, max_daily_loss_usd: 150, max_trades_per_day: 3, max_orders_per_day: 10, min_reward_risk: 1.0,
  require_stop: true, no_entries_before: '09:45', no_entries_after: '15:30', flat_by: '15:55',
  paper: true, blocked: [], allow_margin: false, allow_short: false,
  // the choices the skills leave to the user on every run (their defaults)
  or_minutes: 15, stop: 'or-mid', target: '2R', min_volume_x: 0, replays: 10000, seed: 19, window: 2, move_pct: 3,
  // the office itself
  markets: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD'], confirm: 'auto', telegram: true,
  stocks: [], member: 'pelosi', sec_user_agent: '',
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const num = (x, d, lo = -Infinity, hi = Infinity) => { const v = Number(x); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
export function normConfig(x = {}) {
  const c = { ...CONFIG, ...(x && typeof x === 'object' ? x : {}) }, hm = (v, d) => (v === null || v === '' ? null : HHMM.test(String(v)) ? String(v) : d);
  const syms = a => [...new Set((Array.isArray(a) ? a : String(a || '').split(/[\s,;]+/)).map(s => String(s).trim().toUpperCase()).filter(s => /^[A-Z0-9._#-]{1,24}$/.test(s)))];
  return {
    budget: num(c.budget, 5000, 10, 1e9), cash_buffer_pct: num(c.cash_buffer_pct, 10, 0, 99), max_position_pct: num(c.max_position_pct, 75, 0, 100000),
    max_order_usd: num(c.max_order_usd, 4000, 0, 1e9), min_order_usd: num(c.min_order_usd, 5, 0, 1e9),
    max_loss_per_trade_usd: num(c.max_loss_per_trade_usd, 50, 0, 1e9), max_daily_loss_usd: num(c.max_daily_loss_usd, 150, 0, 1e9),
    max_trades_per_day: Math.round(num(c.max_trades_per_day, 3, 0, 1000)), max_orders_per_day: Math.round(num(c.max_orders_per_day, 10, 0, 1000)),
    min_reward_risk: num(c.min_reward_risk, 1, 0, 100), require_stop: c.require_stop !== false,
    no_entries_before: hm(c.no_entries_before, '09:45'), no_entries_after: hm(c.no_entries_after, '15:30'), flat_by: hm(c.flat_by, '15:55') || '15:55',
    paper: true, // this office never sends an order to a real account
    blocked: syms(c.blocked), allow_margin: !!c.allow_margin, allow_short: false,
    or_minutes: [5, 10, 15, 30, 60].includes(Number(c.or_minutes)) ? Number(c.or_minutes) : 15,
    stop: /^(or-mid|or-low|pct:\d+(\.\d+)?)$/.test(String(c.stop)) ? String(c.stop) : 'or-mid',
    target: /^(\d+(\.\d+)?)R$/.test(String(c.target)) ? String(c.target) : '2R',
    min_volume_x: num(c.min_volume_x, 0, 0, 100), replays: Math.round(num(c.replays, 10000, 100, 100000)), seed: Math.round(num(c.seed, 19, 0, 2 ** 31)), window: Math.round(num(c.window, 2, 0, 10)),
    move_pct: num(c.move_pct, 3, 0.1, 100),
    markets: syms(c.markets).slice(0, 12), confirm: c.confirm === 'manual' ? 'manual' : 'auto', telegram: c.telegram !== false,
    stocks: syms(c.stocks).slice(0, 12), member: String(c.member || 'pelosi').replace(/[^A-Za-z' -]/g, '').slice(0, 40) || 'pelosi',
    sec_user_agent: String(c.sec_user_agent || '').replace(/[\r\n]/g, ' ').trim().slice(0, 120),
  };
}

// ───────── the New York clock and the NYSE calendar (entry.py / check.py) ─────────
export const NYSE_HOLIDAYS = {
  '2026-01-01': "New Year's Day", '2026-01-19': 'Martin Luther King, Jr. Day', '2026-02-16': "Washington's Birthday", '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Independence Day (observed)', '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving Day', '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day", '2027-01-18': 'Martin Luther King, Jr. Day', '2027-02-15': "Washington's Birthday", '2027-03-26': 'Good Friday',
  '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth (observed)', '2027-07-05': 'Independence Day (observed)', '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving Day', '2027-12-24': 'Christmas Day (observed)',
};
export const NYSE_EARLY_CLOSE = { '2026-11-27': 'day after Thanksgiving', '2026-12-24': 'Christmas Eve', '2027-11-26': 'day after Thanksgiving' };
export const CALENDAR_YEARS = [2026, 2027];
export const OPEN_MIN = 9 * 60 + 30, CLOSE_MIN = 16 * 60, EARLY_MIN = 13 * 60, BAR_MIN = 5, SESSION_BARS = 78;
const DAY_MS = 86400e3;
const nyOff = t => (usDst(t) ? 4 : 5) * 3600e3;
// utc ms → New York wall clock: { date: 'YYYY-MM-DD', min: minutes since midnight, sec, dow: 0 = Sunday }
export function nyClock(t) {
  const loc = t - nyOff(t), d = new Date(loc);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), sec: d.getUTCSeconds(), dow: d.getUTCDay(), year: d.getUTCFullYear() };
}
// New York date + minutes → utc ms (the session hours are never inside a DST switch)
export function nyToUtc(date, min) { const guess = Date.parse(`${date}T00:00:00Z`) + min * 60e3; return guess + nyOff(guess + 5 * 3600e3); }
export const hhmm = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const minOf = s => (HHMM.test(String(s || '')) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : null);
export function tradingDay(date) {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow === 6) return { ok: false, why: 'суббота' };
  if (dow === 0) return { ok: false, why: 'воскресенье' };
  if (NYSE_HOLIDAYS[date]) return { ok: false, why: `праздник NYSE: ${NYSE_HOLIDAYS[date]}` };
  return { ok: true, why: '' };
}
export const closeMin = date => (NYSE_EARLY_CLOSE[date] ? EARLY_MIN : CLOSE_MIN);
// a cutoff on an early-close day moves up with the close: 15:30 becomes 12:30 before a 1:00 p.m. close
export function earlyCutoff(date, min) { const c = closeMin(date); if (min < c) return min; const moved = min - (CLOSE_MIN - c); return moved > OPEN_MIN ? moved : c; }
export function nextOpen(date) {
  let t = Date.parse(`${date}T12:00:00Z`);
  for (let i = 0; i < 14; i++) { t += DAY_MS; const d = new Date(t).toISOString().slice(0, 10); if (tradingDay(d).ok) return d; }
  return null;
}

// ───────── bars: the Lab's { openTime (utc ms), open, high, low, close, volume } → sessions of 5-minute slots ─────────
// One session = the 78 five-minute bars from 9:30 to 16:00 New York time of one date (timemachine.py parse_bars / split_sessions).
export function splitSessions(bars, nowMs = Infinity, step = BAR_MIN) {
  const days = new Map(), stepMs = step * 60e3;
  for (const b of bars) {
    if (b.openTime % stepMs || !(b.close > 0) || b.openTime + stepMs > nowMs) continue; // off the grid, no price, not complete yet
    const c = nyClock(b.openTime), m = c.min - OPEN_MIN;
    if (m < 0 || m >= SESSION_BARS * BAR_MIN) continue;
    let d = days.get(c.date); if (!d) days.set(c.date, d = {});
    d[m / step] = { t: b.openTime, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume || 0, slot: m / step, start: hhmm(c.min) };
  }
  return days;
}
// full sessions (all 78 bars) of trading days strictly before the plan's date, oldest first
export function fullSessions(days, before) {
  const full = [], short = [];
  for (const d of [...days.keys()].sort()) {
    if (d >= before || !tradingDay(d).ok) continue;
    const s = days.get(d), n = Object.keys(s).length;
    if (n === SESSION_BARS) full.push([d, Array.from({ length: SESSION_BARS }, (_, i) => s[i])]); else short.push({ date: d, bars: n });
  }
  return { full, short };
}

// ───────── prices on the symbol's tick ─────────
const dec = tick => Math.max(0, Math.min(8, Math.round(-Math.log10(tick))));
export const roundTick = (x, tick) => +(Math.round(x / tick + 1e-9) * tick).toFixed(dec(tick));          // half up
export const floorTick = (x, tick) => +(Math.floor(+(x / tick).toFixed(4)) * tick).toFixed(dec(tick));     // away from a long's entry
export const fmt = (x, tick) => (Number.isFinite(x) ? x.toFixed(dec(tick)) : '—');
const usd = x => `$${(+x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ───────── trader-entry: the opening range and the first closed bar above it (entry.py evaluate) ─────────
// bars: today's 5-minute bars of one market (the Lab's format). Returns the status at nowMs:
//   waiting | triggered | expired | no-data, with phase pre-open | forming | open | after-cutoff | after-close | closed.
export function evaluateEntry(bars, nowMs, { cfg = CONFIG, setup = 'orb', level = null, tick = 0.01 } = {}) {
  const orMin = cfg.or_minutes || 15, nOr = orMin / BAR_MIN, now = nyClock(nowMs), date = now.date, nowMin = now.min + now.sec / 60;
  const res = { setup, side: 'buy', date, or_minutes: orMin, status: 'waiting', phase: '', reason: '', opening_range: null, level: null, trigger: null, last: null, forming: null, bars_closed: 0 };
  const td = tradingDay(date);
  if (!td.ok) return Object.assign(res, { status: 'no-data', phase: 'closed', reason: `NYSE сегодня закрыта (${td.why})`, next_open: nextOpen(date) });
  const close = closeMin(date), before = minOf(cfg.no_entries_before) ?? OPEN_MIN, cutoff = earlyCutoff(date, minOf(cfg.no_entries_after) ?? close), orEnd = OPEN_MIN + orMin;
  Object.assign(res, { opens: hhmm(OPEN_MIN), closes: hhmm(close), early_close: NYSE_EARLY_CLOSE[date] || null, no_entries_before: hhmm(before), no_entries_after: hhmm(cutoff) });
  const day = splitSessions(bars, Infinity).get(date) || {}, closed = [];
  for (const k of Object.keys(day).map(Number).sort((a, b) => a - b)) {
    const b = day[k], end = OPEN_MIN + (k + 1) * BAR_MIN; b.end = end;
    if (end > close) continue;
    if (b.t + BAR_MIN * 60e3 <= nowMs) closed.push(b); else if (b.t <= nowMs) res.forming = { bar_start: b.start, closes: hhmm(end), price: roundTick(b.c, tick) };
  }
  res.bars_closed = closed.length; res._bars = closed;
  if (nowMin < OPEN_MIN) return Object.assign(res, { phase: 'pre-open', reason: `сессия Нью-Йорка открывается в 9:30${setup === 'orb' ? `, диапазон первых ${orMin} минут будет готов в ${hhmm(orEnd)}` : ''}` });
  const orBars = closed.filter(b => b.slot < nOr), avgVol = orBars.length ? orBars.reduce((s, b) => s + b.v, 0) / orBars.length : null;
  if (orBars.length) res.opening_range = { high: roundTick(Math.max(...orBars.map(b => b.h)), tick), low: roundTick(Math.min(...orBars.map(b => b.l)), tick), minutes: orMin, bars: orBars.length, of: nOr, complete: nowMin >= orEnd, avg_volume: Math.round(avgVol) };
  let lvl;
  if (setup === 'orb') {
    if (nowMin < orEnd) return Object.assign(res, { phase: 'forming', reason: `закрыто ${orBars.length} из ${nOr} баров диапазона, он будет готов в ${hhmm(orEnd)}` });
    if (!orBars.length) return Object.assign(res, { status: 'no-data', phase: 'open', reason: 'нет баров диапазона открытия' });
    lvl = Math.max(...orBars.map(b => b.h));
  } else lvl = Number(level);
  res.level = roundTick(lvl, tick);
  const first = setup === 'orb' ? nOr : 0, minX = cfg.min_volume_x > 0 ? cfg.min_volume_x : null, thin = [];
  let trig = null;
  for (const b of closed) {
    if (b.slot < first || b.end < before || b.end > cutoff) continue;
    if (b.c > lvl) { const vx = avgVol ? b.v / avgVol : null; if (minX && (vx === null || vx < minX)) { thin.push(b); continue; } trig = b; break; }
  }
  const last = closed[closed.length - 1] || null;
  if (last) res.last = { bar_start: last.start, close: roundTick(last.c, tick), vs_level_pct: +(100 * (last.c / lvl - 1)).toFixed(2) };
  if (trig) {
    const vx = avgVol ? trig.v / avgVol : null;
    res.trigger = { time: hhmm(trig.end), bar_start: trig.start, bar_index: trig.slot, price: roundTick(trig.c, tick), volume: trig.v, volume_x: vx === null ? null : +vx.toFixed(2), pct_over: +(100 * (trig.c / lvl - 1)).toFixed(2), t: trig.t + BAR_MIN * 60e3 };
    return Object.assign(res, { status: 'triggered', phase: nowMin < close ? 'open' : 'after-close', minutes_since: Math.floor(nowMin - trig.end),
      reason: `бар ${trig.start} закрылся выше ${setup === 'orb' ? 'максимума диапазона' : 'уровня'}` });
  }
  if (!closed.length) return Object.assign(res, { status: 'no-data', phase: 'open', reason: `за ${date} баров ещё нет` });
  if (nowMin >= cutoff) return Object.assign(res, { status: 'expired', phase: nowMin >= close ? 'after-close' : 'after-cutoff',
    reason: `не было закрытия выше ${fmt(res.level, tick)} до ${hhmm(cutoff)}, последнего времени для входа${close !== CLOSE_MIN ? ' (короткий день, закрытие в 13:00)' : ''}` });
  res.phase = 'open';
  const gap = lvl - last.c;
  if (last.c > lvl && thin.includes(last)) res.reason = `бар ${last.start} закрылся выше на объёме ${(last.v / avgVol).toFixed(2)}x от диапазона, меньше нужных ${minX}x`;
  else if (last.c > lvl && last.end < before) res.reason = `бар ${last.start} закрылся выше, но входов нет до ${hhmm(before)}`;
  else res.reason = `последнее закрытие ${fmt(roundTick(last.c, tick), tick)} (бар ${last.start}), на ${fmt(Math.abs(gap), tick)} ${gap >= 0 ? 'ниже' : 'выше'} максимума диапазона ${fmt(res.level, tick)} (${(100 * (last.c / lvl - 1)).toFixed(2)}%)`;
  return res;
}

// ───────── trader-exit: the stop and the target, set before the entry (exit.py compute) ─────────
export class PlanError extends Error {}
export function exitPlan({ entry, orHigh, orLow, cfg = CONFIG, tick = 0.01, date = null, entryMin = null }) {
  const e = roundTick(entry, tick), f = x => fmt(x, tick);
  if (!(e > 0)) throw new PlanError('цена входа должна быть выше нуля');
  const sm = String(cfg.stop || 'or-mid'); let raw, label, detail = '', stop_rule;
  if (sm === 'or-mid' || sm === 'or-low') {
    if (!(orHigh > orLow)) throw new PlanError('для стопа нужен диапазон открытия');
    if (sm === 'or-mid') { raw = (orHigh + orLow) / 2; label = 'середина диапазона открытия'; detail = `(${f(orHigh)} + ${f(orLow)}) / 2`; stop_rule = 'or_mid'; }
    else { raw = orLow; label = 'минимум диапазона открытия'; stop_rule = 'or_low'; }
  } else { const p = Number(sm.slice(4)); raw = e * (1 - p / 100); label = `${p}% под входом`; stop_rule = 'pct'; }
  const stop = floorTick(raw, tick);
  if (stop >= e) throw new PlanError(`стоп ${f(stop)} (${label}) не ниже входа ${f(e)}: у лонга стоп стоит под входом`);
  if (stop <= 0) throw new PlanError('стоп получился не выше нуля');
  const risk = +(e - stop).toFixed(dec(tick)), floorRisk = e * 0.05 / 100;
  if (risk < floorRisk) throw new PlanError(`стоп на ${f(risk)} под входом, это меньше 0,05% цены (${f(floorRisk)} при ${f(e)}): спред и обычный шум выбьют его. Нужен стоп шире`);
  const R = Number(String(cfg.target || '2R').replace(/R$/i, '')) || 2, target = roundTick(e + R * risk, tick);
  if (target <= e) throw new PlanError(`цель ${f(target)} не выше входа ${f(e)}`);
  const rr = +((target - e) / risk).toFixed(2);
  let flat = minOf(cfg.flat_by) ?? 955, flat_note = '';
  if (date) { const c = closeMin(date); if (flat >= c) { flat -= CLOSE_MIN - c; flat_note = 'сдвинуто из-за короткого дня (закрытие в 13:00)'; } }
  if (entryMin !== null && entryMin >= flat) throw new PlanError(`вход в ${hhmm(entryMin)} не раньше времени закрытия позиций ${hhmm(flat)}: держать сделку некогда`);
  return { entry: e, stop, stop_rule, stop_label: label, stop_detail: detail, target, target_r: R, target_label: `${R}R`, risk_per_share: risk, reward_risk: rr, flat_by: hhmm(flat), flat_note };
}

// ───────── trader-timemachine: 10,000 replays of the rest of the session + the same rule on every past session ─────────
// Python's random.Random(seed): MT19937 seeded with init_by_array, randint and choice through _randbelow (getrandbits with rejection).
// Ported bit for bit so the same plan, data and seed give the numbers the original prints.
export class PyRandom {
  constructor(seed = 0) { const mt = this.mt = new Uint32Array(624); this.i = 624;
    mt[0] = 19650218; for (let i = 1; i < 624; i++) { const x = mt[i - 1] ^ (mt[i - 1] >>> 30); mt[i] = (Math.imul(1812433253, x) + i) >>> 0; }
    const key = []; let s = Math.abs(Math.trunc(seed)); do { key.push(s % 4294967296 >>> 0); s = Math.floor(s / 4294967296); } while (s > 0);
    let i = 1, j = 0;
    for (let k = Math.max(624, key.length); k; k--) { const x = mt[i - 1] ^ (mt[i - 1] >>> 30); mt[i] = ((mt[i] ^ Math.imul(x, 1664525)) + key[j] + j) >>> 0; i++; j++; if (i >= 624) { mt[0] = mt[623]; i = 1; } if (j >= key.length) j = 0; }
    for (let k = 623; k; k--) { const x = mt[i - 1] ^ (mt[i - 1] >>> 30); mt[i] = ((mt[i] ^ Math.imul(x, 1566083941)) - i) >>> 0; i++; if (i >= 624) { mt[0] = mt[623]; i = 1; } }
    mt[0] = 0x80000000; }
  u32() { const mt = this.mt;
    if (this.i >= 624) { let k = 0;
      for (; k < 227; k++) { const y = (mt[k] & 0x80000000) | (mt[k + 1] & 0x7fffffff); mt[k] = mt[k + 397] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0); }
      for (; k < 623; k++) { const y = (mt[k] & 0x80000000) | (mt[k + 1] & 0x7fffffff); mt[k] = mt[k - 227] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0); }
      const y = (mt[623] & 0x80000000) | (mt[0] & 0x7fffffff); mt[623] = mt[396] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0); this.i = 0; }
    let y = mt[this.i++]; y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18; return y >>> 0; }
  below(n) { const k = 32 - Math.clz32(n); let r = this.u32() >>> (32 - k); while (r >= n) r = this.u32() >>> (32 - k); return r; }
  randint(a, b) { return a + this.below(b - a + 1); }
  choice(a) { return a[this.below(a.length)]; }
}
// pool[i] = every past session's bar i as (o, h, l, c) / bar i-1's close, in date order
export function buildPool(sessions) {
  const pool = Array.from({ length: SESSION_BARS }, () => []);
  for (const [, D] of sessions) for (let i = 1; i < SESSION_BARS; i++) { const pc = D[i - 1].c; pool[i].push([D[i].o / pc, D[i].h / pc, D[i].l / pc, D[i].c / pc]); }
  return pool;
}
const pctl = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
// Monte Carlo replays of bars k+1..last: stop first, then target; a bar that touches both counts as the stop
export function simulate(pool, { entry, stop, target, k, last, replays = 10000, seed = 19, window = 2, tick = 0.01 }) {
  const risk = entry - stop, rTarget = +(((target - entry) / risk).toFixed(4));
  const slot = (rng, i) => (window === 0 ? i : Math.min(SESSION_BARS - 1, Math.max(1, i + rng.randint(-window, window))));
  let rng = new PyRandom(seed), nT = 0, nS = 0, green = 0, sumR = 0; const closes = new Float64Array(replays);
  for (let n = 0; n < replays; n++) {
    let p = entry, out = 0;
    for (let i = k + 1; i <= last; i++) {
      const row = rng.choice(pool[slot(rng, i)]);
      if (!out) { if (p * row[2] <= stop) out = -1; else if (p * row[1] >= target) out = 1; }
      p *= row[3];
    }
    closes[n] = p;
    if (out > 0) { nT++; green++; sumR += rTarget; } else if (out < 0) { nS++; sumR -= 1; } else { if (p > entry) green++; sumR += (p - entry) / risk; }
  }
  const srt = Float64Array.from(closes).sort();
  // percentile bands per bar for the fan chart: a second run of 2,000 paths, same seed
  rng = new PyRandom(seed); const BAND = 2000, nb = last - k + 1, cols = Array.from({ length: nb }, () => new Float64Array(BAND));
  for (let n = 0; n < BAND; n++) { let p = entry; cols[0][n] = p; for (let i = k + 1; i <= last; i++) { p *= rng.choice(pool[slot(rng, i)])[3]; cols[i - k][n] = p; } }
  const bands = cols.map(c => { c.sort(); return [0.05, 0.25, 0.5, 0.75, 0.95].map(q => roundTick(pctl(c, q), tick)); });
  return { replays, seed, window, bars_left: last - k, p_target: +(nT / replays).toFixed(4), p_stop: +(nS / replays).toFixed(4), p_neither: +((replays - nT - nS) / replays).toFixed(4),
    p_green: +(green / replays).toFixed(4), median_close: roundTick(pctl(srt, 0.5), tick), p5_close: roundTick(pctl(srt, 0.05), tick), p95_close: roundTick(pctl(srt, 0.95), tick),
    avg_R: +(sumR / replays).toFixed(3), r_at_target: rTarget, bands };
}
const ruleStop = (rule, oh, ol, entry, tick) => floorTick(rule.stop_rule === 'or_mid' ? (oh + ol) / 2 : rule.stop_rule === 'or_low' ? ol : entry * (1 - rule.stop_pct / 100), tick);
// the plan's rule on every past full session: what really happened
export function historyReplay(sessions, rule, last, tick = 0.01) {
  const n = rule.or_minutes / BAR_MIN, trades = [];
  for (const [d, D] of sessions) {
    let oh = -Infinity, ol = Infinity; for (let i = 0; i < n; i++) { oh = Math.max(oh, D[i].h); ol = Math.min(ol, D[i].l); }
    let kk = -1; for (let i = n; i <= last; i++) if (D[i].c > oh) { kk = i; break; }
    if (kk < 0) continue;
    const e = roundTick(D[kk].c, tick), s = ruleStop(rule, oh, ol, e, tick), risk = e - s; if (!(risk > 0)) continue;
    const t = roundTick(e + rule.target_r * risk, tick); let oc = null;
    for (let i = kk + 1; i <= last; i++) { if (D[i].l <= s) { oc = 'stop'; break; } if (D[i].h >= t) { oc = 'target'; break; } }
    const R = oc === 'target' ? (t - e) / risk : oc === 'stop' ? -1 : (D[last].c - e) / risk;
    trades.push({ date: d, time: hhmm(OPEN_MIN + BAR_MIN * (kk + 1)), entry: e, stop: s, target: t, outcome: oc || 'close', R: +R.toFixed(2) });
  }
  const cnt = o => trades.filter(x => x.outcome === o).length;
  return { sessions: sessions.length, triggered: trades.length, target: cnt('target'), stop: cnt('stop'), close: cnt('close'), green: trades.filter(x => x.R > 0).length,
    avg_R: trades.length ? +(trades.reduce((a, x) => a + x.R, 0) / trades.length).toFixed(3) : null, rule, trades };
}
export const MIN_SESSIONS = 20;
const lean = mc => { const pt = mc.p_target, ps = mc.p_stop; if (pt + ps <= 0) return null; const r = mc.r_at_target || 1, share = pt / (pt + ps), even = 1 / (1 + r); return { d: share - even, share, even }; };
export function tmVerdict(mc) {
  const lv = lean(mc), until = mc.until || '16:00', p1 = x => (100 * x).toFixed(1);
  if (!lv) return `Ни один повтор не дошёл ни до цели, ни до стопа к ${until}: всё решает цена в ${until}.`;
  const r = mc.r_at_target || 1, oneR = Math.abs(r - 1) < 0.005, a = Math.abs(lv.d);
  const head = a < 0.05 ? (oneR ? 'Близко к монетке' : 'Близко к безубытку') : a < 0.15 ? (lv.d > 0 ? 'Склоняется к цели' : 'Склоняется к стопу') : (lv.d > 0 ? 'Сильно к цели' : 'Сильно к стопу');
  const odds = `цель первой ${p1(mc.p_target)}% против стопа первым ${p1(mc.p_stop)}%`;
  return oneR ? `${head}: ${odds}.` : `${head}: при ${+r.toFixed(2)}R цель должна прийти первой в ${(100 * lv.even).toFixed(0)}% повторов с развязкой, пришла в ${(100 * lv.share).toFixed(0)}% (${odds}).`;
}
export function tmNotes(mc) {
  const notes = [], lv = lean(mc), until = mc.until || '16:00';
  if (mc.p_neither > 0.40 && lv) notes.push(`${(100 * mc.p_neither).toFixed(1)}% повторов не дошли ни до цели, ни до стопа к ${until}: их решает цена в ${until}.`);
  if (lv && Math.abs(lv.d) >= 0.05 && mc.avg_R && (mc.avg_R > 0) !== (lv.d > 0)) notes.push(`Средний R при этом ${mc.avg_R > 0 ? '+' : ''}${mc.avg_R.toFixed(3)}: повторы без развязки тянут его в другую сторону.`);
  return notes;
}
// bars: ~60 days of 5-minute bars; plan: { date, entry, stop, target, entry_bar, stop_rule, target_r, risk_per_share }
export function timeMachine(bars, plan, { cfg = CONFIG, nowMs = Infinity, tick = 0.01, until = null } = {}) {
  const k = plan.entry_bar, end = closeMin(plan.date), untilMin = until === null ? end : until;
  if ((untilMin - OPEN_MIN) % BAR_MIN || untilMin > end) throw new PlanError('время окончания повтора должно быть на сетке 5 минут и не позже закрытия');
  const last = (untilMin - OPEN_MIN) / BAR_MIN - 1;
  if (last <= k) throw new PlanError(`до ${hhmm(untilMin)} после входа нечего повторять`);
  const { full, short } = fullSessions(splitSessions(bars, nowMs), plan.date);
  if (full.length < MIN_SESSIONS) throw new PlanError(`до ${plan.date} только ${full.length} полных сессий в данных, машине времени нужно минимум ${MIN_SESSIONS}`);
  const mc = simulate(buildPool(full), { entry: plan.entry, stop: plan.stop, target: plan.target, k, last, replays: cfg.replays, seed: cfg.seed, window: cfg.window, tick });
  Object.assign(mc, { until: hhmm(untilMin), pool_sessions: full.length, pool_from: full[0][0], pool_to: full[full.length - 1][0] });
  const rule = { setup: 'orb', or_minutes: cfg.or_minutes || 15, stop_rule: plan.stop_rule, target_r: plan.target_r, stop_pct: +(100 * plan.risk_per_share / plan.entry).toFixed(4) };
  const history = historyReplay(full, rule, last, tick);
  return { mc, history, verdict: tmVerdict(mc), notes: tmNotes(mc), short_left_out: short.length };
}

// ───────── trader-budget: whole volume steps inside four limits (size.py size_trade) ─────────
// spec: { valuePerUnit: account money per 1.0 of price per 1.0 of volume, step, min, max } — a US stock is { 1, 1, 1 }.
// One "share" of the original is one volume step here: its risk is risk × valuePerUnit × step, its cost is price × valuePerUnit × step.
const micro = x => Math.round(Number(x) * 1e6);
const unitsFor = (usdAmt, per) => { const u = micro(usdAmt), p = micro(per); return p <= 0 || u <= 0 ? 0 : Math.floor(u / p); };
export const STOCK = { valuePerUnit: 1, step: 1, min: 1, max: 1e9 };
export const volDec = step => Math.max(0, Math.min(8, Math.ceil(-Math.log10(step) - 1e-9)));
export function sizeTrade(plan, cfg, { price = null, cash = null, spec = STOCK, tick = 0.01, today = null } = {}) {
  const sym = String(plan.symbol || '').toUpperCase(), f = x => fmt(x, tick);
  if ((plan.side || 'buy') !== 'buy') throw new PlanError('этот набор считает только лонги (buy)');
  if (today && plan.date && plan.date !== today) throw new PlanError(`план на ${plan.date}, а в Нью-Йорке сегодня ${today}: нужен новый план`);
  if (cfg.blocked.includes(sym)) throw new PlanError(`${sym} в вашем списке запрещённых`);
  const budget = cfg.budget; if (!(budget > 0)) throw new PlanError('не задан бюджет');
  const entryPlan = roundTick(plan.entry, tick), stop = roundTick(plan.stop, tick), target = roundTick(plan.target, tick);
  let ref = entryPlan, refFrom = 'plan';
  if (price !== null && roundTick(price, tick) > entryPlan) { ref = roundTick(price, tick); refFrom = 'price'; }
  if (stop >= ref) throw new PlanError(`стоп ${f(stop)} не ниже входа ${f(ref)}`);
  if (target <= ref) throw new PlanError(`цель ${f(target)} не выше входа ${f(ref)}: движение уже случилось. Пропустить или строить новый план`);
  const step = spec.step > 0 ? spec.step : 1, vpu = spec.valuePerUnit > 0 ? spec.valuePerUnit : 1;
  const riskT = Math.round((ref - stop) / tick), rewardT = Math.round((target - ref) / tick), risk = +(riskT * tick).toFixed(dec(tick));
  const riskUnit = risk * vpu * step, costUnit = ref * vpu * step; // money per one volume step
  const buffer = +(budget * cfg.cash_buffer_pct / 100).toFixed(2); let available = budget - buffer, cashNote = `бюджет ${usd(budget)} минус запас ${usd(buffer)}`;
  if (cash !== null && cash - buffer < available - 0.005) { available = cash - buffer; cashNote = `наличные ${usd(cash)} минус запас ${usd(buffer)}`; }
  available = Math.max(+available.toFixed(2), 0);
  const limits = [];
  if (cfg.max_loss_per_trade_usd) limits.push({ name: 'max loss', ru: 'убыток на сделку', usd: cfg.max_loss_per_trade_usd, units: unitsFor(cfg.max_loss_per_trade_usd, riskUnit), how: `${usd(cfg.max_loss_per_trade_usd)} / ${usd(riskUnit)} риска на шаг объёма` });
  if (!cfg.allow_margin) {
    if (cfg.max_position_pct) { const cap = +(budget * cfg.max_position_pct / 100).toFixed(2); limits.push({ name: 'position cap', ru: 'предел позиции', usd: cap, units: unitsFor(cap, costUnit), how: `${cfg.max_position_pct}% от ${usd(budget)} = ${usd(cap)} / ${usd(costUnit)}` }); }
    if (cfg.max_order_usd) limits.push({ name: 'max order', ru: 'предел ордера', usd: cfg.max_order_usd, units: unitsFor(cfg.max_order_usd, costUnit), how: `${usd(cfg.max_order_usd)} / ${usd(costUnit)}` });
    limits.push({ name: 'cash', ru: 'наличные', usd: available, units: unitsFor(available, costUnit), how: `${cashNote} = ${usd(available)} / ${usd(costUnit)}` });
  }
  let units = Math.max(0, Math.min(...limits.map(l => l.units)));
  if (spec.max > 0) units = Math.min(units, Math.floor(spec.max / step + 1e-9));
  const bound = limits.find(l => l.units === units) || limits[0]; for (const l of limits) l.binds = l === bound;
  const minUnits = Math.max(1, Math.ceil((spec.min || step) / step - 1e-9));
  if (units < minUnits) units = 0;
  const qty = +(units * step).toFixed(volDec(step)), cost = +(units * costUnit).toFixed(2), loss = +(units * riskUnit).toFixed(2), rr = +(rewardT / riskT).toFixed(2);
  let refusal = null;
  if (units === 0) refusal = bound.name === 'max loss'
    ? `минимальный объём ${spec.min || step} рискует ${usd(riskUnit * minUnits)} (вход ${f(ref)} минус стоп ${f(stop)}), это больше вашего предела ${usd(cfg.max_loss_per_trade_usd)} на сделку. Ордера нет`
    : `минимальный объём ${spec.min || step} ${sym} стоит ${usd(costUnit * minUnits)}, это больше лимита «${bound.ru}» (${bound.how}). Ордера нет`;
  else if (cfg.min_reward_risk && rewardT < cfg.min_reward_risk * riskT - 1e-9) refusal = `прибыль к риску ${rr.toFixed(2)} (цель ${f(target)}, вход ${f(ref)}, стоп ${f(stop)}) ниже вашего минимума ${cfg.min_reward_risk}. Ордера нет`;
  else if (cost < (cfg.min_order_usd || 0) - 0.005) refusal = `объём ${qty} ${sym} стоит ${usd(cost)}, меньше минимального ордера ${usd(cfg.min_order_usd)}. Ордера нет`;
  return { symbol: sym, side: 'buy', setup: plan.setup || 'orb', date: plan.date, entry_time: plan.entry_time || '', entry_plan: entryPlan, entry: ref, entry_from: refFrom, stop, target,
    risk_per_share: risk, reward_risk: rr, limits, units, qty, bound_by: bound.name, bound_ru: bound.ru, cost, max_loss: loss, flat_by: plan.flat_by || cfg.flat_by, refusal };
}
// ONE bracket order in the shape of the original's orders.json (numbers as strings, the plan as notes)
export function bracketOrder(s, tick = 0.01) {
  return { symbol: s.symbol, side: 'buy', qty: String(s.qty), type: 'market', time_in_force: 'day', order_class: 'bracket',
    take_profit_limit_price: fmt(s.target, tick), stop_loss_stop_price: fmt(s.stop, tick),
    why: `пробой диапазона открытия по ${s.symbol}: объём ${s.qty}, решил лимит «${s.bound_ru}» (${usd(s.max_loss)} на стопе)`,
    plan: { entry: s.entry_plan, stop: s.stop, target: s.target, risk_per_share: s.risk_per_share, max_loss: s.max_loss, setup: s.setup, entry_time: s.entry_time, flat_by: s.flat_by } };
}
export const fingerprint = o => JSON.stringify([o.symbol, o.side, o.qty, o.type, o.time_in_force, o.order_class, o.take_profit_limit_price, o.stop_loss_stop_price]);

// ───────── trader-risk: PASS or BLOCK for one entry order (check.py check, the entry branch) ─────────
// acct: { cash, value: money in open positions, held: { SYM: money } }; day: { entries: [{ symbol, side, max_loss }], orders: n }
export function riskCheck(order, cfg, { acct, day, nowMs, price = null, spec = STOCK, tick = 0.01, markets = [] }) {
  const reasons = [], warns = [], info = [], sym = String(order.symbol || '').toUpperCase(), q = Number(order.qty), f = x => fmt(x, tick);
  const plan = order.plan || {}, vpu = spec.valuePerUnit > 0 ? spec.valuePerUnit : 1;
  if (!sym) reasons.push('формат: нет символа');
  if (order.side !== 'buy') reasons.push(order.side === 'sell' ? 'шорт: продажа без позиции, шорты выключены' : 'формат: сторона должна быть buy');
  if (!(q > 0)) reasons.push('формат: нет объёма');
  if (order.order_class === 'bracket' && (order.take_profit_limit_price == null || order.stop_loss_stop_price == null)) reasons.push('формат: брекет-ордеру нужны и стоп-лосс, и тейк-профит');
  if (markets.length && !markets.includes(sym)) reasons.push(`актив: ${sym} не входит в рынки этого офиса`);
  const planEntry = Number(plan.entry) || null, cands = [planEntry, price].filter(p => p > 0), ref = cands.length ? roundTick(Math.max(...cands), tick) : null;
  if (price > 0 && planEntry && price > planEntry + tick) info.push(`${sym}: цена ${f(ref)} выше входа по плану ${f(planEntry)}, риск считается от ${f(ref)}`);
  const value = ref && q > 0 ? q * ref * vpu : null;
  if (cfg.blocked.includes(sym)) reasons.push(`запрет: ${sym} в вашем списке запрещённых`);
  if (value !== null && !cfg.allow_margin) {
    if (value < (cfg.min_order_usd || 0) - 0.01) reasons.push(`размер: ${usd(value)} меньше минимального ордера ${usd(cfg.min_order_usd)}`);
    if (cfg.max_order_usd && value > cfg.max_order_usd + 0.01) reasons.push(`размер: ${usd(value)} больше предела ордера ${usd(cfg.max_order_usd)}`);
    const total = acct.cash + acct.value, bufferUsd = total * cfg.cash_buffer_pct / 100, after = acct.cash - value;
    if (after < -0.01) reasons.push(`наличные: нужно ${usd(value)}, а есть ${usd(acct.cash)}; это была бы маржа (заёмные деньги)`);
    else if (after < bufferUsd - 0.01) reasons.push(`наличные: останется ${usd(Math.max(after, 0))}, меньше запаса ${cfg.cash_buffer_pct}% (${usd(bufferUsd)})`);
    const posAfter = (acct.held[sym] || 0) + value, lim = total * (cfg.max_position_pct || 100) / 100;
    if (total > 0 && posAfter > lim + 0.01) reasons.push(`позиция: ${sym} станет ${usd(posAfter)}, ${(100 * posAfter / total).toFixed(1)}% счёта, больше предела ${cfg.max_position_pct}%`);
  }
  let maxLoss = null, riskPs = null, rr = null;
  const stop = Number(order.stop_loss_stop_price) || Number(plan.stop) || null, target = Number(order.take_profit_limit_price) || Number(plan.target) || null;
  if (!stop) { if (cfg.require_stop) reasons.push('стоп: стопа нет. Он нужен каждому входу'); }
  else if (ref) {
    if (stop >= ref - tick / 2) reasons.push(`стоп: стоп ${f(stop)} должен быть ниже входа ${f(ref)}`);
    else {
      const riskT = Math.round((ref - stop) / tick); riskPs = +(riskT * tick).toFixed(dec(tick)); maxLoss = +(q * riskPs * vpu).toFixed(2);
      if (cfg.max_loss_per_trade_usd && maxLoss > cfg.max_loss_per_trade_usd + 0.01) reasons.push(`убыток: объём ${q} × риск ${f(riskPs)} = ${usd(maxLoss)} на стопе, больше предела ${usd(cfg.max_loss_per_trade_usd)} на сделку`);
      if (target) {
        if (target <= ref + tick / 2) reasons.push(`цель: цель ${f(target)} должна быть выше входа ${f(ref)}`);
        else { rr = +(Math.round((target - ref) / tick) / riskT).toFixed(2); if (cfg.min_reward_risk && rr < cfg.min_reward_risk - 1e-9) reasons.push(`прибыль к риску: ${rr.toFixed(2)} (цель ${f(target)}, вход ${f(ref)}, стоп ${f(stop)}) ниже минимума ${cfg.min_reward_risk}`); }
      } else if (cfg.min_reward_risk) reasons.push('прибыль к риску: нет цели, не с чем сравнить');
    }
  }
  const entries = day.entries || [], used = entries.reduce((a, r) => a + (Number(r.max_loss) || 0), 0);
  if (cfg.max_daily_loss_usd && maxLoss !== null && used + maxLoss > cfg.max_daily_loss_usd + 0.01) reasons.push(`дневной убыток: сегодня под риском уже ${usd(used)}, с этой сделкой ${usd(used + maxLoss)}, больше дневного предела ${usd(cfg.max_daily_loss_usd)}`);
  if (cfg.max_trades_per_day && entries.length >= cfg.max_trades_per_day) reasons.push(`сделки: сегодня уже ${entries.length} входов, ваш предел ${cfg.max_trades_per_day} в день`);
  reasons.push(...windowCheck(nowMs, cfg));
  if (entries.some(r => r.symbol === sym && r.side === order.side)) reasons.push(`повтор: buy ${sym} сегодня уже был`);
  if (cfg.max_orders_per_day && (day.orders || 0) >= cfg.max_orders_per_day) reasons.push(`дневной лимит: сегодня уже ${day.orders} ордеров, ваш предел ${cfg.max_orders_per_day}`);
  if (stop && ref && riskPs) {
    info.push(`вход ${f(ref)}, стоп ${f(stop)}, цель ${target ? f(target) : 'нет'}: риск ${f(riskPs)} на единицу`);
    info.push(`убыток на стопе ${usd(maxLoss)} (предел ${usd(cfg.max_loss_per_trade_usd)}), прибыль к риску ${rr === null ? 'н/д' : rr.toFixed(2)} (минимум ${cfg.min_reward_risk})`);
  }
  info.push(`сегодня до этой сделки: ${entries.length} из ${cfg.max_trades_per_day || '∞'} входов, ${usd(used)} из ${cfg.max_daily_loss_usd ? usd(cfg.max_daily_loss_usd) : '∞'} дневного убытка`);
  return { symbol: sym, verdict: reasons.length ? 'BLOCK' : 'PASS', reasons, warnings: warns, info, entry_ref: ref, stop, target, risk_per_share: riskPs, max_loss: maxLoss, reward_risk: rr, value_usd: value === null ? null : +value.toFixed(2), fingerprint: fingerprint(order) };
}
// reasons an entry cannot be placed now (New York time)
export function windowCheck(nowMs, cfg) {
  const before = minOf(cfg.no_entries_before), afterRaw = minOf(cfg.no_entries_after);
  if (before === null && afterRaw === null) return [];
  const c = nyClock(nowMs), td = tradingDay(c.date), stamp = `${c.date} ${hhmm(c.min)}`;
  if (!td.ok) return [`окно: рынок сегодня закрыт (${td.why}, ${stamp} Нью-Йорк)`];
  const close = closeMin(c.date);
  if (c.min < OPEN_MIN || c.min >= close) return [`окно: рынок закрыт (${stamp} Нью-Йорк; сессия ${hhmm(OPEN_MIN)}–${hhmm(close)})`];
  const after = afterRaw !== null && close === EARLY_MIN ? afterRaw - 180 : afterRaw;
  if (before !== null && c.min < before) return [`окно: новых входов нет до ${hhmm(before)} Нью-Йорка (сейчас ${hhmm(c.min)})`];
  if (after !== null && c.min > after) return [`окно: новых входов нет после ${hhmm(after)} Нью-Йорка (сейчас ${hhmm(c.min)})`];
  return [];
}

// ───────── trader-alerts: stop, target, flat by the close, the opening bell, a move from yesterday's close ─────────
export function alertsFromPlan(sym, plan, tick = 0.01) {
  const id = sym.toLowerCase();
  return [
    { id: `${id}-plan-stop`, symbol: sym, type: 'stop', price: plan.stop, note: `стоп по плану: ${plan.stop_label}`, date: plan.date },
    { id: `${id}-plan-target`, symbol: sym, type: 'target', price: plan.target, note: `цель по плану: ${plan.target_label}`, date: plan.date },
    { id: `${id}-flat-by`, symbol: sym, type: 'time', at: plan.flat_by, label: 'закрыть до конца сессии', date: plan.date },
  ];
}
// each rule rings once: rang = { id: 'YYYY-MM-DD' }. prices: { SYM: last }, prev: { SYM: yesterday's close }
export function checkAlerts(rules, rang, { nowMs, prices = {}, prev = {}, tick = {} }) {
  const c = nyClock(nowMs), td = tradingDay(c.date), out = [];
  for (const r of rules) {
    if (r.date && r.date !== c.date) continue;
    if (rang[r.id] === c.date || (rang[r.id] && r.type !== 'time' && r.type !== 'opening_bell' && r.type !== 'pct_move')) continue;
    const p = prices[r.symbol], tk = tick[r.symbol] || 0.01; let text = null;
    if ((r.type === 'target' || r.type === 'above') && p >= r.price) text = `${r.symbol} ${fmt(p, tk)}: цена на уровне ${fmt(r.price, tk)} или выше (${r.note || 'цель'})`;
    else if ((r.type === 'stop' || r.type === 'below') && p > 0 && p <= r.price) text = `${r.symbol} ${fmt(p, tk)}: цена на уровне ${fmt(r.price, tk)} или ниже (${r.note || 'стоп'})`;
    else if (r.type === 'pct_move' && p > 0 && prev[r.symbol] > 0) { const m = 100 * (p / prev[r.symbol] - 1); if (Math.abs(m) >= r.pct) text = `${r.symbol} ${m >= 0 ? '+' : ''}${m.toFixed(2)}% от вчерашнего закрытия (порог ${r.pct}%)`; }
    else if (r.type === 'time' && td.ok && c.min >= minOf(r.at)) text = `${hhmm(minOf(r.at))} Нью-Йорка: ${r.label || 'время'}${r.symbol ? ` (${r.symbol})` : ''}`;
    else if (r.type === 'opening_bell' && td.ok && c.min >= OPEN_MIN && c.min < closeMin(c.date)) text = 'Сессия Нью-Йорка открыта (9:30)';
    if (text) { rang[r.id] = c.date; out.push({ id: r.id, type: r.type, symbol: r.symbol || null, text }); }
  }
  return out;
}

// ───────── trader-scanner: the pre-market scan on daily closes (scan.py find_setups) ─────────
export const SETUPS = { breakout_20d: 'пробой 20-дневного максимума закрытий', bull_flag: 'бычий флаг', reclaim_ma20: 'вернулся выше 20-дневной средней', oversold: 'перепродан (RSI ниже 30)', oversold_bounce: 'отскок от перепроданности' };
export function rsi(closes, n = 14) {
  if (closes.length < n + 1) return null;
  const g = [], lo = []; for (let i = 1; i < closes.length; i++) { g.push(Math.max(0, closes[i] - closes[i - 1])); lo.push(Math.max(0, closes[i - 1] - closes[i])); }
  let ag = g.slice(0, n).reduce((a, x) => a + x, 0) / n, al = lo.slice(0, n).reduce((a, x) => a + x, 0) / n;
  for (let i = n; i < g.length; i++) { ag = (ag * (n - 1) + g[i]) / n; al = (al * (n - 1) + lo[i]) / n; }
  return al ? 100 - 100 / (1 + ag / al) : 100;
}
export function findSetups(c) {
  if (c.length < 30) return null;
  const n = c.length, last = c[n - 1], sum = a => a.reduce((x, y) => x + y, 0);
  const hi20 = Math.max(...c.slice(n - 21, n - 1)), ma20 = sum(c.slice(n - 20)) / 20, ma20Prev = sum(c.slice(n - 21, n - 1)) / 20;
  const run = c[n - 6] / c[n - 16] - 1, rng5 = (Math.max(...c.slice(n - 5)) - Math.min(...c.slice(n - 5))) / last, r = rsi(c), rPrev = rsi(c.slice(0, -1)), tags = [];
  if (last > hi20) tags.push('breakout_20d');
  if (run > 0.10 && rng5 < 0.05) tags.push('bull_flag');
  if (c[n - 2] < ma20Prev && last > ma20) tags.push('reclaim_ma20');
  if (r !== null && r < 30) tags.push('oversold');
  if (rPrev !== null && rPrev < 30 && last > c[n - 2]) tags.push('oversold_bounce');
  return { tags, rsi: r, high20: hi20, ma20, run_pct: run * 100, range5_pct: rng5 * 100 };
}

// ───────── trader-news: tags of a headline (news.py KEYWORDS) and which markets it touches ─────────
export const NEWS_TAGS = [
  ['earnings', /\bearnings\b|\bresults\b|\bEPS\b|\bguidance\b|\bforecast\b/i], ['analyst', /\bupgrade[sd]?\b|\bdowngrade[sd]?\b|price target|\boutperform\b|\bunderperform\b/i],
  ['legal', /\blawsuit\b|\bsued\b|\bprobe\b|\binvestigation\b|\bSEC charges\b|\bantitrust\b|\bjudge\b|\bcourt\b/i], ['deal', /\bacqui(?:re|res|red|sition)\b|\bmerger\b|\bbuyout\b|\btakeover\b|\bdeal\b/i],
  ['capital', /\bdividend\b|\bbuyback\b|\brepurchase\b|\bstock split\b|\boffering\b/i], ['people', /\bCEO\b|\bCFO\b|\bresign|\bsteps down\b|\bappoint/i],
  ['risk', /\brecall\b|\bbankrupt|\bdefault\b|\bdelist|\bhack|\bbreach\b|\boutage\b/i], ['halt', /\bhalt(?:s|ed)?\b|\btrading (?:pause|suspen)/i],
  ['regulatory', /\bFDA\b|\bapproval\b|\bapproves\b|\bclinical\b|\bFTC\b|\bDOJ\b/i], ['macro', /\bFed\b|\bFOMC\b|\bCPI\b|\binflation\b|\bjobs report\b|\bpayrolls\b|\btariffs?\b|\bfutures\b/i],
];
export const newsTags = title => NEWS_TAGS.filter(([, re]) => re.test(title)).map(([k]) => k);
// words that tie a headline to a market (the original asks Yahoo per ticker; a currency, gold or bitcoin has no ticker feed)
const TOUCH = { XAU: /\bgold\b|\bbullion\b|\bXAU/i, XAG: /\bsilver\b|\bXAG/i, BTC: /\bbitcoin\b|\bBTC\b|\bcrypto/i, ETH: /\bether(eum)?\b|\bETH\b/i,
  EUR: /\beuro\b|\bEUR\b|\bECB\b|\beurozone\b/i, GBP: /\bpound\b|\bsterling\b|\bGBP\b|\bBoE\b|Bank of England/i, JPY: /\byen\b|\bJPY\b|\bBoJ\b|Bank of Japan/i,
  AUD: /\baussie\b|\bAUD\b|\bRBA\b/i, CAD: /\bloonie\b|\bCAD\b|Bank of Canada/i, CHF: /\bfranc\b|\bCHF\b|\bSNB\b/i, NZD: /\bkiwi\b|\bNZD\b|\bRBNZ\b/i,
  USD: /\bdollar\b|\bUSD\b|\bFed\b|\bFOMC\b|\bTreasur/i };
export function touches(title, symbol) {
  const s = symbol.toUpperCase(), keys = Object.keys(TOUCH).filter(k => s.includes(k));
  if (!keys.length) return new RegExp(`\\b${s.replace(/[^A-Z0-9]/g, '')}\\b`, 'i').test(title);
  const own = keys.filter(k => k !== 'USD'); // a pair is touched by its own currency; the dollar alone touches everything, so it counts only for USD-only names
  return (own.length ? own : keys).some(k => TOUCH[k].test(title));
}

// ───────── trader-pelosi: the House Clerk's yearly index (ptr.py index) ─────────
// xml: the <YEAR>FD.xml of https://disclosures-clerk.house.gov/public_disc/financial-pdfs/<YEAR>FD.zip
export function parsePtrIndex(xml, member, year) {
  const out = [], want = String(member || '').toLowerCase(), tag = (s, k) => { const m = s.match(new RegExp(`<${k}>([^<]*)</${k}>`)); return m ? m[1].trim() : ''; };
  for (const m of String(xml).matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const s = m[1], type = tag(s, 'FilingType'), last = tag(s, 'Last'), first = tag(s, 'First'), doc = tag(s, 'DocID'), fd = tag(s, 'FilingDate');
    if (type !== 'P' || !doc || (want && !`${first} ${last}`.toLowerCase().includes(want))) continue;
    const dm = fd.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), date = dm ? `${dm[3]}-${dm[1].padStart(2, '0')}-${dm[2].padStart(2, '0')}` : fd;
    out.push({ doc, name: `${first} ${last}`.trim(), district: tag(s, 'StateDst'), filed: date, url: `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${doc}.pdf` });
  }
  return out.sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : 0));
}

// ───────── trader-analyst: quarters from SEC companyfacts (facts.py, the quarterly table only) ─────────
const REV = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'];
function quarterly(facts, names, unit) {
  const by = new Map();
  for (const n of names) {
    const rows = (((facts.facts || {})['us-gaap'] || {})[n] || {}).units?.[unit] || [];
    for (const r of rows) { if (!r.start || !r.end) continue; const days = (Date.parse(r.end) - Date.parse(r.start)) / DAY_MS; if (days < 80 || days > 100) continue; const p = by.get(r.end); if (!p || (r.filed || '') >= (p.filed || '')) by.set(r.end, { end: r.end, val: r.val, filed: r.filed, form: r.form }); }
    if (by.size) break;
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}
export function quarters(facts, n = 5) {
  const rev = quarterly(facts, REV, 'USD'), ni = quarterly(facts, ['NetIncomeLoss'], 'USD'), eps = quarterly(facts, ['EarningsPerShareDiluted'], 'USD/shares');
  const at = (a, end) => a.find(x => x.end === end), yoy = (a, x) => { const t = Date.parse(x.end) - 365 * DAY_MS, p = a.find(y => Math.abs(Date.parse(y.end) - t) < 12 * DAY_MS); return p && p.val ? +(100 * (x.val / p.val - 1)).toFixed(1) : null; };
  return rev.slice(-n).map(r => ({ end: r.end, form: r.form, revenue: r.val, revenue_yoy: yoy(rev, r), net_income: at(ni, r.end)?.val ?? null, net_income_yoy: at(ni, r.end) ? yoy(ni, at(ni, r.end)) : null, eps: at(eps, r.end)?.val ?? null }));
}
