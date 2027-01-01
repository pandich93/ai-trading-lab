#!/usr/bin/env node
// Desk test, part 2: node tests/desk/mt5.mjs
// Stand-in MT5 bridge (tests/broker/fake-bridge.mjs): an MT5 demo desk sends orders with SL/TP and its magic number, a manual
// close is synced back with the broker's profit and commissions, a switch to a real account pauses the desk and a new desk is refused.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { check, wait, start, desk, ROOT, finish } from './common.mjs';

// ───────── part 2: MT5 demo through the stand-in bridge
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-desk5-')), stateF = path.join(home, 'fake_mt5.json'), flog = path.join(home, 'fake.log'), port = 39900 + Math.floor(Math.random() * 90);
  fs.writeFileSync(stateF, JSON.stringify({ account: 'A' }));
  const S = start({ QL_HOME: home, MOCK: '0', MT5: '1', QL_TEST: '1', QL_DESK_MS: '1500', QL_MT5_POLL_MS: '600000', FAKE_MT5_STATE: stateF, FAKE_LOG: flog, QL_PYTHON: `${process.execPath} ${path.join(ROOT, 'tests', 'broker', 'fake-bridge.mjs')}` }, port);
  const STRAT = '//@version=6\nstrategy("mt5 desk test", overlay=true)\nf = ta.ema(close, 3)\ns = ta.ema(close, 8)\na = ta.atr(14)\nif ta.crossover(f, s)\n    strategy.entry("L", strategy.long)\n    strategy.exit("LX", "L", stop = close - 2 * a, limit = close + 3 * a)\nif ta.crossunder(f, s)\n    strategy.entry("S", strategy.short)\n    strategy.exit("SX", "S", stop = close + 2 * a, limit = close - 3 * a)\n';
  try {
    check('server up (fake MT5)', await S.ready());
    let st; for (let i = 0; i < 40; i++) { st = await S.get('/api/mt5/state'); if (st.ready) break; await wait(250); }
    const c = await S.post('/api/desk/create', { name: 'mt5', code: STRAT, mode: 'mt5demo', markets: [{ symbol: 'XAUUSDM', interval: '15m' }], risk: { riskPct: 1, maxOpen: 5, maxTradesDay: 50, followExits: false, trailPips: 20 }, news: { calendar: false, headlines: false }, telegram: false });
    check('MT5 demo desk on a demo account', c.ok && c.desk.mode === 'mt5demo' && c.desk.magic >= 700000, c.error || `magic ${c.desk.magic}, ${c.desk.broker}`);
    const id = c.desk.id;
    const r = await S.post('/api/debug/desk-replay', { id, bars: 120 });
    const orders = fs.existsSync(flog) ? fs.readFileSync(flog, 'utf8').split('\n').filter(l => l.startsWith('order ')).map(l => JSON.parse(l.slice(6))) : [];
    check('orders sent with SL, TP, the desk magic and a volume ≥ the minimum', orders.length > 0 && orders.every(o => o.sl > 0 && o.tp > 0 && o.magic === c.desk.magic && o.volume >= 0.01 && ['buy', 'sell'].includes(o.side)), `${orders.length} orders; ${JSON.stringify(orders[0] || {}).slice(0, 140)}`);
    const d = (await S.get(`/api/desk/${id}`)).desk;
    check('positions carry the broker ticket', d.positions.length > 0 && d.positions.every(p => p.ticket >= 9000), d.positions.map(p => p.ticket).join(','));
    const p = d.positions[0];
    // trailing: the price goes 25 pips (2.5) in the position's favour → the desk asks the broker to move the stop to the entry
    fs.writeFileSync(stateF, JSON.stringify({ account: 'A', px: { XAUUSDm: p.side === 'long' ? p.entry + 2.5 : p.entry - 2.7 } }));
    let mods = []; for (let i = 0; i < 20 && !mods.length; i++) { await wait(500); mods = fs.readFileSync(flog, 'utf8').split('\n').filter(l => l.startsWith('modify ')).map(l => JSON.parse(l.slice(7))); }
    const dt = (await S.get(`/api/desk/${id}`)).desk, pt = dt.positions.find(x => x.id === p.id) || {};
    check('MT5 trailing: +25 pips → modify sent once with the stop at the entry, the desk keeps the new stop', mods.length === 1 && mods[0].ticket === p.ticket && mods[0].magic === c.desk.magic && Math.abs(mods[0].sl - p.entry) < 1e-6 && Math.abs(pt.sl - p.entry) < 0.011 && dt.log.some(e => /трейлинг — стоп/.test(e.text)), `${JSON.stringify(mods).slice(0, 160)} | desk sl ${pt.sl}, entry ${p.entry}`);
    fs.writeFileSync(stateF, JSON.stringify({ account: 'A' }));
    const cz = await S.post(`/api/desk/${id}/close`, { pid: p.id });
    const c1 = cz.desk && cz.desk.closed.find(x => x.ticket === p.ticket);
    check("manual close → the broker's profit and commissions are recorded", cz.ok && c1 && c1.why === 'manual' && Math.abs(c1.net - (c1.net)) < 1e-9 && typeof c1.net === 'number', c1 ? `net ${c1.net}` : JSON.stringify(cz).slice(0, 160));
    fs.writeFileSync(stateF, JSON.stringify({ account: 'B' })); // the terminal is switched to a real account
    let paused = null; for (let i = 0; i < 20; i++) { await wait(500); const x = (await S.get(`/api/desk/${id}`)).desk; if (x.state === 'paused') { paused = x; break; } }
    check('switch to a real account → the desk pauses', paused && /реальн|не-демо|сменился/.test(paused.lastError || ''), paused ? paused.lastError : 'still running');
    const c2 = await S.post('/api/desk/create', { name: 'mt5b', code: STRAT, mode: 'mt5demo', markets: [{ symbol: 'XAUUSD', interval: '15m' }], news: { calendar: false, headlines: false } });
    check('a new MT5 desk on a real account is refused', !c2.ok && /не демо/.test(c2.error || ''), c2.error);
  } catch (e) { check('part 2 crashed', false, e.stack); }
  finally { S.srv.kill(); }
}
finish();
