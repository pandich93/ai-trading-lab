#!/usr/bin/env node
// Auto-search and a slow terminal: node tests/search/history.mjs — silver is opened for the first time and the bridge is silent while MT5 downloads it.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), rows = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, msg) => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
async function app(slow, waitMs, f) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-hist-')), port = 39400 + Math.floor(Math.random() * 90), stateF = path.join(home, 's.json'), U = `http://127.0.0.1:${port}`; fs.writeFileSync(stateF, '{"account":"A"}');
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '1', MOCK: '0', QL_PYTHON: `${process.execPath} ${path.join(ROOT, 'tests/broker/fake-bridge.mjs')}`, FAKE_MT5_STATE: stateF, FAKE_SLOW: `XAGUSDm:${slow}`, QL_HISTORY_WAIT_MS: String(waitMs), CLAUDE_BIN: path.join(HERE, 'fake-claude-search.sh'), FAKE_LOG: path.join(home, 'log') } });
  const get = p => fetch(U + p).then(r => r.json()), post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
  try {
    for (let i = 0; i < 60; i++) { try { if ((await get('/api/config')).mt5.ready) break; } catch { /* starting */ } await wait(300); }
    const id = (await post('/api/search/start', { task: 'random entries', symbol: 'XAUUSDm', interval: '1h', minutes: 30, attempts: 3, want: 0, telegram: false, bars: 3000, cross: 'XAGUSD,EURUSD', criteria: { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' } })).search.id;
    const until = async (ok, sec) => { let S; for (let i = 0; i < sec * 2; i++) { S = (await get(`/api/search/${id}`)).search; if (ok(S)) break; await wait(500); } return S; };
    await f({ id, get, post, until });
  } finally { srv.kill(); }
}
const ended = S => ['done', 'error', 'stopped', 'limit'].includes(S.state), loaded = S => S.feed.some(x => /^Данные:/.test(x.text));
await app(26000, 120000, async ({ until }) => {
  const S = await until(x => loaded(x) || ended(x), 90);
  check('a first download longer than 20 s is waited for, and the screen says so', loaded(S) && S.cross[0].bars > 500 && S.cross[1].bars > 500 && S.feed.some(x => /MT5 загружает историю XAGUSDm/.test(x.text)), `${S.state} ${S.note}; ${S.feed.map(x => x.text).join(' | ').slice(0, 300)}`);
});
await app(20000, 12000, async ({ id, post, until }) => {
  const S = await until(ended, 60);
  check('a terminal that stays silent: the error names the market and what to do', S.state === 'error' && /MT5 не отдал историю XAGUSDm/.test(S.note), S.note);
  await wait(10000); await post(`/api/search/${id}/resume`); const R = await until(x => loaded(x) || (ended(x) && x.note !== S.note), 60);
  check('«Продолжить» loads the other markets again, it does not skip them', loaded(R) && R.cross.every(c => c.bars > 500), `${R.state} ${R.note}; ${R.cross.map(c => `${c.symbol} ${c.bars}`).join(', ')}`);
});
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exit(rows.every(Boolean) ? 0 : 1);
