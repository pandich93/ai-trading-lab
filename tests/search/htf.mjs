#!/usr/bin/env node
// Auto-search and the higher timeframe: node tests/search/htf.mjs — a 4h filter must see the whole development period, or the attempt is rejected.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), rows = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, msg) => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
const day = t => new Date(t * 1000).toISOString().slice(0, 10);
const PINE = `//@version=6
strategy("Trend: 4H EMA side", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 10)
h = request.security(syminfo.tickerid, "240", ta.ema(close, 10)[1], lookahead = barmerge.lookahead_on)
if not na(h) and bar_index % 40 == 0
    strategy.entry("L", strategy.long)
if bar_index % 40 == 20
    strategy.close("L")
`;
async function first(max, port) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-htf-')), stateF = path.join(home, 's.json'), sh = path.join(home, 'claude.sh'), U = `http://127.0.0.1:${port}`;
  fs.writeFileSync(stateF, '{"account":"A"}'); fs.writeFileSync(path.join(home, 'p.pine'), PINE);
  fs.writeFileSync(sh, `#!/bin/bash\ncat > /dev/null\nmkdir -p work; cp '${home}/p.pine' work/H.pine; node ql.mjs attempt work/H.pine "4h side" >> '${home}/out' 2>&1\necho '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'\n`, { mode: 0o755 });
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '1', MOCK: '0', QL_PYTHON: `${process.execPath} ${path.join(ROOT, 'tests/broker/fake-bridge.mjs')}`, FAKE_MT5_STATE: stateF, FAKE_MAX_BARS: max, CLAUDE_BIN: sh } });
  const get = p => fetch(U + p).then(r => r.json());
  try {
    for (let i = 0; i < 60; i++) { try { if ((await get('/api/config')).mt5.ready) break; } catch { /* starting */ } await wait(300); }
    const r = await fetch(`${U}/api/search/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'htf', symbol: 'XAUUSDm', interval: '1h', minutes: 30, attempts: 3, want: 0, telegram: false, bars: 30000, cross: '', criteria: { pf: 100, trades: 5 } }) }).then(x => x.json());
    if (!r.ok) throw new Error(r.error);
    for (let i = 0; i < 160; i++) { try { const S = (await get(`/api/search/${r.search.id}`)).search, a = (S.attempts || [])[0]; if (a && a.stage !== 'running' || S.state === 'error') { await wait(1500); return { S, a, out: fs.existsSync(path.join(home, 'out')) ? fs.readFileSync(path.join(home, 'out'), 'utf8') : '' }; } } catch { /* busy */ } await wait(500); }
    return {};
  } finally { srv.kill(); }
}
const port = 39300 + Math.floor(Math.random() * 40) * 2;
const [full, cut] = await Promise.all([first('all:50000', port), first('all:50000,4h:3000', port + 1)]);
{ const { S, a } = full, t = a && a.eqDev && a.eqDev[0] && a.eqDev[0][0];
  check('the 4h filter works from the start of the development part', t && t - S.bars.devFrom < 20 * 86400, a ? `${a.stage} ${a.fail || a.error || ''}; data from ${day(S.bars.devFrom)}, first trade ${t ? day(t) : '—'}, ${a.dev && a.dev.n} trades` : JSON.stringify(S && S.note));
  check('full history: no complaint about it', a && !/история/.test(a.fail || ''), a && a.fail); }
{ const { S, a, out } = cut;
  check('the broker has less 4h history → rejected, with the date', a && a.stage === 'dev-fail' && /4h: история только с \d{4}-/.test(a.fail) && (S.failBy || {}).history === 1, a ? `${a.stage} ${a.fail || a.error}` : '—');
  check('Panda is told the reason', /история только с/.test(out || ''), (out || '').slice(0, 200)); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exit(rows.every(Boolean) ? 0 : 1);
