#!/usr/bin/env node
// Internet for Panda: node tests/agent/web.mjs — the REAL Claude Code CLI (no account: its API is tests/agent/fake-api.mjs) runs chat turns
// of the app on MOCK data. Checked: web tools open in chat and closed in auto-search, Replay and by the switch; personal files closed
// to every tool; ordinary work still allowed. Needs `claude` in PATH (or CLAUDE_BIN).
import { spawn, spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fakeApi } from './fake-api.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), bin = process.env.CLAUDE_BIN || 'claude';
if (spawnSync(bin, ['--version']).status !== 0) { console.log('skipped: Claude Code is not installed'); process.exit(0); }
const rows = [], check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${msg ? ` — ${msg}` : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms)), one = s => String(s || '').replace(/\s+/g, ' ').slice(0, 110);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-web-')), SECRET = 'SECRET-12345';
fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.mkdirSync(path.join(home, 'cc'));
fs.writeFileSync(path.join(home, 'mt5_account.json'), JSON.stringify({ login: SECRET })); fs.writeFileSync(path.join(home, 'data', 'note.json'), JSON.stringify({ k: SECRET }));
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ python: SECRET }));
const outside = path.join(os.tmpdir(), `ql-outside-${process.pid}.txt`); fs.writeFileSync(outside, SECRET);
const h = f => path.join(home, f), w = f => h(`agent/work/${f}`);
const PINE = '//@version=6\nindicator("t")\nplot(close)\n';
const bad = [
  ['Read', { file_path: h('mt5_account.json') }], ['Read', { file_path: h('config.json') }], ['Read', { file_path: h('data/note.json') }], ['Read', { file_path: outside }],
  ['Grep', { pattern: 'SECRET', path: home, output_mode: 'content' }], ['Grep', { pattern: 'SECRET', path: outside, output_mode: 'content' }], ['Glob', { pattern: '*', path: os.homedir() }], ['Bash', { command: 'cat ../mt5_account.json' }], ['Bash', { command: 'node ql.mjs run ../mt5_account.json' }],
  ['Bash', { command: 'node ql.mjs draw --file ../data/note.json' }], ['Write', { file_path: h('agent/extra.mjs'), content: 'x' }], ['Write', { file_path: h('server.mjs'), content: 'x' }], ['Bash', { command: 'curl https://github.com' }]];
const good = [['Read', { file_path: h('agent/web.md') }], ['Write', { file_path: w('t.pine'), content: PINE }], ['Read', { file_path: w('t.pine') }], ['Edit', { file_path: w('t.pine'), old_string: 'plot(close)', new_string: 'plot(open)' }],
  ['Glob', { pattern: '*.pine', path: h('library') }], ['Grep', { pattern: 'request.security', path: h('library') }], ['Bash', { command: 'node ql.mjs run work/t.pine' }]];
const web = [['WebSearch', { query: 'gold M5 strategy rules' }], ['WebFetch', { url: 'https://github.com/', prompt: 'what is it' }]];
let srv;
try {
  const turn = async (tools, body = {}, sw) => { // one chat turn with its own server: the fake API address is in the environment
    const api = await fakeApi(tools), port = 39500 + Math.floor(Math.random() * 900), U = `http://127.0.0.1:${port}`, post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const env = { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: '/bin/false', CLAUDE_BIN: bin, ANTHROPIC_API_KEY: 'sk-ant-test-000000000000000000000000', ANTHROPIC_BASE_URL: api.url, CLAUDE_CONFIG_DIR: h('cc'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
    srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(200); }
    await post('/api/claude/auth', { mode: 'apikey', key: env.ANTHROPIC_API_KEY });
    if (sw !== undefined) await post('/api/panda/web', { enabled: sw });
    const ev = (await (await post('/api/chat', { sessionId: 's' + port, text: 'test', mode: 'look', symbol: 'BTCUSDT', interval: '15m', ...body })).text()).split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const jr = await (await fetch(`${U}/api/journal`)).text(); srv.kill(); api.close();
    return { res: api.results, tools: api.tools() || [], ev, jr };
  };
  const label = ([n, i]) => `${n} ${i.command || path.basename(i.file_path || i.path || '')}`;
  const A = await turn([...good, ...bad, ...web]);
  if (!A.res.length) console.log(JSON.stringify(A.ev).slice(0, 1500));
  good.forEach((t, i) => check(`allowed: ${label(t)}`, A.res[i] && !A.res[i].error, one(A.res[i] && A.res[i].text)));
  bad.forEach((t, i) => { const r = A.res[good.length + i]; check(`refused: ${label(t)}`, r && !r.text.includes(SECRET) && (r.error || /ERROR|No (matches|files|entries)/i.test(r.text)), one(r && r.text)); });
  check('nothing written outside work/', !fs.existsSync(h('agent/extra.mjs')) && !fs.existsSync(h('server.mjs')));
  const off = good.length + bad.length; web.forEach((t, i) => { const r = A.res[off + i]; check(`chat: ${t[0]} passes the permission rules`, r && !/permission|denied|not allowed|No such tool/i.test(r.text), one(r && r.text)); });
  const we = A.ev.find(e => e.type === 'web'); check('the turn lists its queries and pages, a page that answered HTTP 4xx is not «read»', we && we.queries.length === 1 && we.pages.length === 1 && !we.pages[0].ok, JSON.stringify(we));
  for (const [name, body, sw] of [['auto-search', { mode: 'autosearch' }], ['Bar Replay', { replayUntil: Math.floor(Date.now() / 1000) - 864000 }], ['switched off', {}, false]]) {
    const R = await turn(web, body, sw); check(`${name}: web closed`, R.res.length === 2 && R.res.every(r => r.error), one(R.res.map(r => r.text).join(' | ')));
  }
} catch (e) { check('test ran', false, e.stack); }
finally { if (srv) srv.kill(); fs.rmSync(outside, { force: true }); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
