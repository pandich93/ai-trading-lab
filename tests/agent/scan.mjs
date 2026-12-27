#!/usr/bin/env node
// The scanner: node tests/agent/scan.mjs — rules on synthetic bars (structure by closes, range, liquidity, no look-ahead, the same
// setups as the desk's scouts), then a chat turn on MOCK data where a stand-in Claude Code runs `node ql.mjs scan`.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { structure, liquidity, periodLevels, scanTf, setups, scanText, scanDraw, scanCardData, statLine, SCAN, FU, fuAt, fuScan, fuLevels, ukWindow } from '../../scan.mjs';
import { SCOUTS, scoutScan, scoutLevels, scoutFits } from '../../desk.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const rows = [], check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${msg ? ` — ${msg}` : ''}`); };
const H = 3600e3, T0 = Date.UTC(2026, 10, 2); // a Monday
// bars from closes: small bodies, wicks of 0.2 unless given
const mk = (closes, wick = {}) => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { openTime: T0 + i * H, open: o, close: c, high: Math.max(o, c) + (wick[i]?.up ?? 0.2), low: Math.min(o, c) - (wick[i]?.dn ?? 0.2), volume: 1 }; });
const zig = (from, legs) => { const out = [from]; for (const [to, n] of legs) { const a = out[out.length - 1]; for (let k = 1; k <= n; k++) out.push(a + (to - a) * k / n); } return out; };
{
  // up 100→110, back to 105, up to 116 (closes above the 110 swing = BOS up), back to 112, down to 103 (closes under the 105 swing = CHoCH down)
  const c = zig(100, [[110, 6], [105, 5], [116, 7], [112, 5], [103, 6], [104, 4]]), b = mk(c), s = structure(b);
  check('structure: BOS up, then CHoCH down, by closes', s.events.length === 2 && s.events[0].type === 'BOS' && s.events[0].side === 'up' && s.events[1].type === 'CHoCH' && s.events[1].side === 'down' && s.trend === 'down', s.events.map(e => `${e.type} ${e.side} @${e.level.toFixed(1)}`).join(', '));
  // the same path, but the second rise only wicks above 110 and closes below it: no break
  const c2 = zig(100, [[110, 6], [105, 5], [109.5, 5], [108, 4]]), b2 = mk(c2, { 16: { up: 2 } }), s2 = structure(b2);
  check('structure: a wick through the swing is not a break', b2[16].high > 110.2 && s2.events.length === 0, `high ${b2[16].high}, events ${s2.events.length}`);
  const pre = structure(mk(zig(100, [[110, 6], [105, 5], [116, 7], [112, 5], [115, 3]])));
  check('range: price in the upper part = premium, with the 50% level', pre.range && pre.range.zone === 'premium' && Math.abs(pre.range.eq - (pre.range.top + pre.range.bot) / 2) < 1e-9, JSON.stringify(pre.range));
  // every event known at bar k is the same when later bars are added
  let same = true; for (let k = 20; k < b.length; k++) { const a = structure(b.slice(0, k)).events, f = s.events.filter(e => e.i < k); if (JSON.stringify(a) !== JSON.stringify(f)) same = false; }
  check('structure: later bars never change an earlier event', same);
}
{
  // two swing highs at the same price above the market, one swing low below
  const c = zig(100, [[110, 6], [104, 5], [110, 5], [103, 6], [106, 5]]), b = mk(c), L = liquidity(b, 1, []);
  check('liquidity: equal highs above, a swing low below', L.buy[0] && L.buy[0].kind === 'EQH' && L.buy[0].n === 2 && L.sell[0] && Math.abs(L.sell[0].p - (103 - 0.2)) < 1e-9, JSON.stringify([L.buy[0], L.sell[0]]));
  const b2 = mk([...c, 108, 111, 109]), L2 = liquidity(b2, 1, []);
  check('liquidity: a level that was traded through is gone', !L2.buy.some(x => x.kind === 'EQH'), JSON.stringify(L2.buy));
  const hrs = []; for (let i = 0; i < 24 * 9; i++) hrs.push({ openTime: T0 + i * H, high: 100 + (i === 24 * 7 + 5 ? 9 : 1), low: 100 - (i === 24 * 7 + 6 ? 7 : 1) }); // Monday of week 2 = day 7
  const pl = periodLevels(hrs, T0 + (24 * 8 + 3) * H);
  check('previous day high / low; a week level traded through this week is gone', pl.some(x => x.kind === 'PDH' && x.p === 109) && pl.some(x => x.kind === 'PDL' && x.p === 93) && !pl.some(x => /^PW/.test(x.kind)), pl.map(x => `${x.kind} ${x.p}`).join(', '));
  const pm = periodLevels(hrs, T0 + (24 * 7 + 3) * H);
  check('Monday: previous week high / low, previous day = the last day with bars', pm.some(x => x.kind === 'PWH' && x.p === 101) && pm.some(x => x.kind === 'PWL' && x.p === 99) && pm.some(x => x.kind === 'PDH'), pm.map(x => `${x.kind} ${x.p}`).join(', '));
}
{
  // a noisy market: setups must equal the desk's scouts bar by bar, and must not depend on later bars
  let seed = 11, p = 2650; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280), b = [];
  for (let i = 0; i < 1400; i++) { const o = p; p *= 1 + (rnd() - 0.5) * 0.005 + Math.sin(i / 37) * 0.0007; b.push({ openTime: T0 + i * 900e3, open: o, close: p, high: Math.max(o, p) * (1 + rnd() * 0.0012), low: Math.min(o, p) * (1 - rnd() * 0.0012), volume: 1 }); }
  const on = SCOUTS.map(s => s.id).filter(i => scoutFits(i, 15)); let n = 0, bad = 0, late = 0;
  for (let k = 900; k <= b.length; k += 7) {
    const w = b.slice(0, k), fresh = setups(w, 15, undefined).filter(s => s.state === 'new'), desk = scoutScan(w, { on }, 15).filter(x => !scoutLevels({ side: x.side, sl: x.sl, ids: [x.id] }, w[k - 1].close, SCAN.rr, x.atr, SCAN.stopAtr).error);
    n += desk.length; if (JSON.stringify(fresh.map(s => [s.scout, s.side, s.sl])) !== JSON.stringify(desk.map(x => [x.id, x.side, x.sl]))) bad++;
    // seen 5 bars later: the same setups with the same stop, now 5 bars old
    if (k + 5 <= b.length) { const old = setups(b.slice(0, k + 5), 15, undefined).filter(s => s.age === 5); for (const x of fresh) if (!old.some(s => s.scout === x.scout && s.side === x.side && s.sl === x.sl && s.t === x.t) && !scoutLevels({ side: x.side, sl: x.sl, ids: [x.scout] }, b[k].open, SCAN.rr, 0, SCAN.stopAtr).error) late++; }
  }
  check('setups on the closed bar = the desk\'s scouts on the same bars', n > 10 && bad === 0, `${n} setups compared, ${bad} bars differ`);
  check('a setup keeps its bar, side and stop when later bars arrive', late === 0, `${late} changed`);
  const f1 = scanTf(b, '15m', 15), f2 = scanTf(b, '15m', 15);
  check('two scans of the same bars are equal', JSON.stringify(f1) === JSON.stringify(f2));
  const live = f1.setups.filter(s => s.state === 'new' || s.state === 'open'), txt = scanText({ symbol: 'TEST', frames: [f1, { tf: '4h', missing: true, bars: 10 }], fmt: x => x.toFixed(2) });
  check('text: structure, liquidity, levels, setups; a short timeframe is named', ['STRUCTURE', 'LIQUIDITY', 'LEVELS', 'SETUPS', '4h: not enough bars'].every(x => txt.includes(x)) && (live.length ? txt.includes('| entry |') : txt.includes('No live setup')), `${live.length} live`);
  const tp = f1.setups.every(s => Math.abs(Math.abs(s.tp - s.entry) - SCAN.rr * Math.abs(s.entry - s.sl)) < 1e-6 && (s.side === 'long' ? s.sl < s.entry : s.sl > s.entry));
  check('every setup: stop on the right side, target = 2R', tp, `${f1.setups.length} setups`);
  const dr = scanDraw(f1, 900); check('drawings: lines with labels, live setups as boxes', dr.length > 0 && dr.every(d => d.type === 'hline' ? Number.isFinite(d.price) && d.text : ['long', 'short'].includes(d.type) && d.t2 > d.t1), dr.map(d => d.text || d.type).join(', ').slice(0, 120));
  check('history line says when the edge is not proven', /NOT proven/.test(statLine({ n: 120, avgR: 0.04, lo: -0.1, hi: 0.18, proven: false })) && /too few/.test(statLine({ n: 12, avgR: 0.5, lo: -0.2, hi: 1.2, proven: false })) && /plus on history/.test(statLine({ n: 200, avgR: 0.2, lo: 0.05, hi: 0.35, proven: true })));
}
{
  // ── FU method: candles given as [open, high, low, close]
  const cb = rowsIn => rowsIn.map(([open, high, low, close], i) => ({ openTime: T0 + i * H, open, high, low, close, volume: 1 }));
  const prev = [100, 102, 99, 101]; // body 100–101, range 99–102
  const kind = c => { const e = fuAt(cb([prev, c]), 1); return e ? `${e.kind} ${e.side}` : 'none'; };
  check('FU: wick above the previous high, close back inside the previous body', kind([101, 103, 100.4, 100.5]) === 'FU short' && kind([100.5, 101.5, 98, 100.8]) === 'FU long');
  check('ATT FU: the same sweep, close inside the previous range but outside its body', kind([101, 103, 100.9, 101.5]) === 'ATT short' && kind([100, 100.5, 98, 99.5]) === 'ATT long');
  check('x3: both extremes taken, close inside the previous body', kind([100.5, 103, 98, 100.6]) === 'x3 both');
  check('not an FU: a close beyond the previous extreme, or no new extreme', kind([101, 103.5, 100.9, 103]) === 'none' && kind([100.5, 101.9, 99.5, 100.6]) === 'none');
  const flat = k => Array.from({ length: k }, () => [100.5, 100.8, 100.2, 100.5]);
  // HCS short: an FU short (high 103), then lower candles, then a second FU short whose wick (102.6) comes back into the first wick (101–103) and holds under it
  const hcs = cb([...flat(3), prev, [101, 103, 100.4, 100.5], [100.5, 101.2, 99.8, 100.2], [100.2, 101, 99.9, 100.9], [100.9, 102.6, 100.1, 100.4], ...flat(1)]);
  const h1 = fuScan(hcs.slice(0, 8)), sg1 = h1.signals[0];
  check('HCS: a second FU retests the first wick; limit at 50% of its wick, true stop = the first wick end, target 2R', h1.signals.length === 1 && sg1.kind === 'HCS' && sg1.side === 'short' && sg1.state === 'new' && Math.abs(sg1.entry - (102.6 + 100.9) / 2) < 1e-9 && sg1.sl === 103 && Math.abs(sg1.tp - (sg1.entry - FU.rr * (103 - sg1.entry))) < 1e-9, JSON.stringify(sg1));
  check('HCS: no signal when the first wick was broken before the second FU', fuScan(cb([...flat(3), prev, [101, 103, 100.4, 100.5], [100.5, 103.4, 100.3, 103.2], [103.2, 103.3, 100.2, 100.6], [100.6, 102.6, 100.1, 100.4]])).signals.filter(x => x.kind === 'HCS' && x.ref === Math.floor((T0 + 4 * H) / 1000)).length === 0);
  // Negation long: an FU short, and on the next candle an FU long that closes above the open of the FU short
  const ng = fuScan(cb([...flat(3), [100, 102, 99.6, 101.6], [101.2, 102.8, 100.2, 100.4], [100.4, 101.9, 99.9, 101.5]]));
  check('Negation: an opposite FU within two candles that closes beyond the FU\'s open', ng.signals.length === 1 && ng.signals[0].kind === 'NEG' && ng.signals[0].side === 'long' && ng.signals[0].sl === 99.9, JSON.stringify(ng.signals));
  // the limit: waits, fills, stops; and expires after FU.life bars
  const run = tail => fuScan(cb([...flat(3), prev, [101, 103, 100.4, 100.5], [100.5, 101.2, 99.8, 100.2], [100.2, 101, 99.9, 100.9], [100.9, 102.6, 100.1, 100.4], ...tail]), { recent: 30 }).signals.find(x => x.kind === 'HCS').state;
  check('limit: waiting → filled → target, stop first inside the fill bar, expires after its life', run([[100.4, 101, 100, 100.6]]) === 'pending' && run([[100.4, 101.8, 100.3, 101.5]]) === 'open' && run([[100.4, 101.8, 100.3, 101.5], [101.5, 101.6, 98, 98.5]]) === 'target' && run([[100.4, 103.1, 97, 98]]) === 'stop' && run(Array.from({ length: FU.life }, () => [100.4, 100.9, 100, 100.5])) === 'expired', [run([[100.4, 101, 100, 100.6]]), run([[100.4, 103.1, 97, 98]])].join(', '));
  // no look-ahead: what a scan saw at bar k (events and signals up to k) does not depend on later bars except the state of a signal
  const long = cb(Array.from({ length: 260 }, (_, i) => { const m = 100 + 6 * Math.sin(i / 7) + 3 * Math.sin(i / 2.3), o = m + Math.sin(i * 1.7), c = m + Math.cos(i * 2.1), w = 0.3 + Math.abs(Math.sin(i * 3.3)) * 2; return [o, Math.max(o, c) + w, Math.min(o, c) - w * Math.abs(Math.cos(i * 1.3)), c]; }));
  let same = true, seen = 0; const strip = x => x.map(({ kind, side, t, entry, sl, tp }) => ({ kind, side, t, entry, sl, tp }));
  for (let k = 60; k < long.length - 1; k++) { const a = fuScan(long.slice(0, k + 1)), bfull = fuScan(long.slice(0, k + 6)); const t0 = Math.floor(long[k - FU.recent + 6].openTime / 1000), tk = Math.floor(long[k].openTime / 1000), cut = x => strip(x.filter(z => z.t >= t0 && z.t <= tk)); seen += cut(a.signals).length; if (JSON.stringify(cut(a.signals)) !== JSON.stringify(cut(bfull.signals)) || JSON.stringify(a.events.filter(z => z.t >= t0).map(z => z.kind + z.side + z.t)) !== JSON.stringify(bfull.events.filter(z => z.t >= t0 && z.t <= tk).map(z => z.kind + z.side + z.t))) same = false; }
  check('FU: later bars never change an earlier event or signal (only its state)', same && seen > 0, `${seen} signal views compared`);
  // levels: a 2.5-wide upper wick with ATR 1 = WICK above; a small candle inside that wick = DOJI; both go when traded through
  const lvb = cb([...flat(3), [100.5, 103.2, 100.3, 100.7], [102, 102.6, 101.6, 102.05], [102, 102.1, 100.2, 100.4], ...flat(2)]), lv = fuLevels(lvb, 1);
  check('levels: the end of a big wick and a pure doji inside the previous wick', lv.some(x => x.kind === 'WICK' && x.side === 'buy' && x.p === 103.2) && lv.some(x => x.kind === 'DOJI' && x.side === 'buy' && x.p === 102.6), JSON.stringify(lv.map(x => [x.kind, x.side, x.p])));
  check('levels: gone once a later bar trades through them; shown in the liquidity block while they stand', fuLevels(cb([...lvb.map(x => [x.open, x.high, x.low, x.close]), [100.5, 103.6, 100.4, 103.5], ...flat(1)]), 1).filter(x => x.side === 'buy').length === 0 && liquidity(lvb, 1, [], lv).buy.some(x => x.kind === 'WICK'));
  check('UK hours follow summer time', ukWindow(Date.UTC(2026, 6, 1, 12, 30) / 1000).tag === 'best' && ukWindow(Date.UTC(2026, 11, 1, 13, 30) / 1000).tag === 'best' && ukWindow(Date.UTC(2026, 11, 1, 12, 30) / 1000).tag === 'caution' && ukWindow(Date.UTC(2026, 11, 1, 9, 30) / 1000).tag === 'none');
  // text and card
  const fr = { tf: '15m', tfSec: 900, last: Math.floor(hcs[7].openTime / 1000), close: 100.4, atr: 1, trend: 'none', event: null, range: null, liq: { buy: [], sell: [] }, snr: [], setups: [], fu: h1 };
  const tx = scanText({ symbol: 'XAUUSDm', frames: [fr], fmt: x => x.toFixed(2) }), cd = scanCardData({ symbol: 'XAUUSDm', frames: [fr] });
  check('text: the FU block says the edge is not proven and shows the HCS limit', /FU METHOD[^\n]*edge NOT proven/.test(tx) && /15m \| HCS \(FU\) \| SHORT \| 101\.75 \| 103\.00 \| 99\.25/.test(tx) && /claim about hours is NOT confirmed/.test(tx), tx.split('\n').find(l => /\| HCS/.test(l)));
  check('card: the HCS row is marked as FU method', cd.frames[0].setups.length === 1 && cd.frames[0].setups[0].fu === true && cd.frames[0].setups[0].name === 'HCS' && scanDraw(fr, 900).some(d => d.type === 'short' && /HCS/.test(d.text)));
}
// ── a chat turn on MOCK data
const port = 39400 + Math.floor(Math.random() * 90), home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-scan-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: '/bin/false', CLAUDE_BIN: path.join(HERE, 'fake-claude-scan.sh') }, stdio: 'ignore' });
const U = `http://127.0.0.1:${port}`;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 300)); }
  const turn = async body => (await (await fetch(U + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'scan-' + Math.random().toString(36).slice(2), text: 'scan', mode: 'scan', symbol: 'BTCUSDT', interval: '15m', ...body }) })).text()).split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const ev = await turn({}), reply = ev.filter(e => e.type === 'text').map(e => e.text).join(''), sec = n => (reply.split('== ' + n)[1] || '').split('\n== ')[0].trim();
  check('scan: the chart\'s timeframe and two higher ones', /^SCAN BTCUSDT/.test(sec('scan')) && ['15m:', '1h:', '4h:'].every(x => sec('scan').includes('\n' + x)), sec('scan').split('\n').slice(2, 5).join(' / ').slice(0, 200));
  check('a second scan on the same bar gives the same answer', sec('scan') === sec('again') && sec('scan').length > 300);
  const cards = ev.filter(e => e.type === 'scan'), draws = ev.filter(e => e.type === 'draw'), clears = ev.filter(e => e.type === 'draw-clear');
  check('the chat gets a card for every scan', cards.length === 5 && cards[0].scan.frames.length === 3 && cards[4].scan.list && cards[4].scan.list.length >= 1, `${cards.length} cards`);
  check('--draw: older Panda drawings removed, new ones sent', /Drawn on the chart/.test(sec('draw')) && draws.length === 1 && clears.length === 1 && draws[0].items.length > 0 && draws[0].items.every(d => d.style.agent), `${draws[0] ? draws[0].items.length : 0} objects`);
  check('--draw for another symbol draws nothing and says why', /Nothing drawn: the chart shows BTCUSDT/.test(sec('other')), sec('other').slice(0, 100));
  check('--watchlist: one line per market', /^WATCHLIST SCAN/.test(sec('list')) && /\nBTCUSDT: 15m /.test(sec('list')), sec('list').split('\n')[1]?.slice(0, 140));
  const jr = await (await fetch(`${U}/api/journal`)).json(); const one = await (await fetch(`${U}/api/journal/${jr.list[0].id}`)).json();
  check('the journal keeps the scan card', JSON.stringify(one).includes('"k":"scan"'));
  // Bar Replay: nothing after the cursor
  const k = await (await fetch(`${U}/api/klines?symbol=BTCUSDT&interval=15m`)).json(), cur = k.bars[k.bars.length - 300].time;
  const rp = (await turn({ replayUntil: cur })).filter(e => e.type === 'text').map(e => e.text).join(''), s1 = (rp.split('== scan')[1] || '').split('\n== ')[0];
  const lastBars = [...s1.matchAll(/last closed bar (\d\d-\d\d \d\d:\d\d) UTC/g)].map(m => m[1]), curIso = new Date(cur * 1000).toISOString().slice(5, 16).replace('T', ' ');
  check('Bar Replay: every timeframe ends at the cursor, history hidden', lastBars.length === 3 && lastBars.every(x => x <= curIso) && !/History \d/.test(s1), `cursor ${curIso}, last bars ${lastBars.join(', ')}`);
} catch (e) { check('chat turn ran', false, e.stack); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
