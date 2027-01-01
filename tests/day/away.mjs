#!/usr/bin/env node
// «Дейтрейдеры» after a break: node tests/day/away.mjs (synthetic 5m candles, no fixtures)
// An open paper position, the candles move while nobody watches, the office looks again with the price beyond a level.
// The trade must end as the candles say (the level, or the open after a gap; the stop first), never at the price of the return.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as DT from '../../daytrade.mjs'; import { createDayOffice } from '../../dayoffice.mjs';
const rows = [], check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${msg ? ` — ${String(msg).slice(0, 200)}` : ''}`); };
const DAY = '2026-10-19', at = (hm, day = DAY) => DT.nyToUtc(day, DT.minOf(hm)), BAR = 300e3;

// candles: {'HH:MM': [open, high, low, close]}, every other bar is flat at 2000
async function run(name, { bars = {}, price = 2000, back = '11:00', backDay = DAY, noBars = false, then = null }, want) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-day-away-')); let now = at('10:00'), px = price;
  const D = { dir, now: () => now, mock: true, digits: () => 2, telegram: async () => {},
    bars: async (s, tf, n) => {
      if (noBars) throw new Error('no history');
      if (tf !== '5m') return [];
      const out = [], set = Object.fromEntries(Object.entries(bars).map(([k, v]) => [at(k), v]));
      for (let t = Math.floor(now / BAR) * BAR; out.length < n; t -= BAR) { const [o, h, l, c] = set[t] || [2000, 2000.5, 1999.5, 2000]; out.unshift({ openTime: t, open: o, high: h, low: l, close: c, volume: 1 }); }
      return out;
    },
    quotes: async syms => syms.map(s => ({ symbol: s, price: px, bid: px, ask: px })), spec: async () => ({ valuePerUnit: 1, step: 1, min: 1, max: 1e9, digits: 2 }),
    fetchText: async () => { throw new Error('offline'); }, fetchBuf: async () => { throw new Error('offline'); } };
  const file = path.join(dir, 'office.json');
  const seedOffice = createDayOffice(D), view = seedOffice.view();
  const O = { v: 1, cfg: { ...view.cfg, markets: ['XAUUSD'] }, state: 'running', created: now, account: { start: 5000, balance: 5000 }, closed: [], day: { date: DAY, entries: [], orders: 1, pnl: 0, scanned: true, start: 5000 }, mk: { XAUUSD: { symbol: 'XAUUSD', tick: 0.01, done: true, spec: { valuePerUnit: 1, step: 1, min: 1, max: 0 } } }, agents: {}, log: [], setups: [], tickets: [], alerts: { rang: {} }, news: { at: 9e15, items: [], seen: {}, err: {} }, pelosi: { at: 9e15, list: [], seen: {}, err: null }, analyst: { at: 9e15, rows: {}, note: '' }, equity: [], lastError: null,
    positions: [{ id: 'p1', sid: 's1', symbol: 'XAUUSD', side: 'long', qty: 1, entry: 2000, sl: 1990, tp: 2020, et: at('10:00') / 1000, seen: at('10:02'), valuePerUnit: 1, max_loss: 10, flat_by: '15:55', date: DAY }] };
  fs.writeFileSync(file, JSON.stringify(O));
  now = at(back, backDay); const o = createDayOffice(D);
  await o.tick(); let v = o.view();
  if (then !== null) { px = then; now += 5000; await o.tick(); v = o.view(); }
  const c = v.closed[0], got = c ? [c.why, c.exit] : ['open'];
  check(name, JSON.stringify(got) === JSON.stringify(want), `${got.join(' ')}, wanted ${want.join(' ')}`);
  fs.rmSync(dir, { recursive: true, force: true });
  return { c, v };
}

await run('target passed while closed: booked at the target', { bars: { '10:20': [2000, 2025, 1999, 2022] }, price: 2050 }, ['target', 2020]);
await run('stop first, then a rally above the target: it is a stop', { bars: { '10:15': [2000, 2001, 1985, 1995], '10:30': [1995, 2030, 1994, 2028] }, price: 2050 }, ['stop', 1990]);
await run('a gap over the target: the open of that bar', { bars: { '10:20': [2030, 2035, 2028, 2031] }, price: 2050 }, ['target', 2030]);
await run('stop hit and the price came back: still a stop', { bars: { '10:20': [2000, 2001, 1985, 2000] }, price: 2000 }, ['stop', 1990]);
await run('the closing time passed while closed: the open at 15:55', { back: '16:30', bars: { '15:55': [2005, 2006, 2004, 2005] }, price: 2050 }, ['flat', 2005]);
const n = await run('the next day: closed at 15:55 of its own day, today\'s result untouched', { back: '10:00', backDay: '2026-10-20', bars: { '15:55': [1996, 1997, 1995, 1996] }, price: 2050 }, ['flat', 1996]);
check('… and the exit time and the day result say so', n.c && n.c.xt === at('15:55') / 1000 && n.v.day.pnl === 0 && n.v.account.balance === 4996, n.c && `${n.c.xt} ${n.v.day.pnl} ${n.v.account.balance}`);
await run('nothing was hit: the position stays', { price: 2001 }, ['open']);
await run('no candles: the quote alone does not close it', { noBars: true, price: 2050 }, ['open']);
await run('a few seconds later a live quote closes it as before', { price: 2001, then: 2026 }, ['target', 2026]);

console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exit(rows.every(Boolean) ? 0 : 1);
