#!/usr/bin/env node
// Base of tested ideas: node tests/ideas/run.mjs — statuses worked out by hand, search in RU / EN, the size limit, then the real server (MOCK data):
// what Panda gets in chat, in a strategy turn, in Bar Replay and in an auto-search (nothing), the automatic record after a validation, edit and delete.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as I from '../../ideas.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), rows = [];
const check = (name, ok, msg = '') => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${msg ? ` — ${msg}` : ''}`); };
const st = t => I.statusOf(I.normTest(t));

// ── statuses by the numbers ──
const cases = [
  ['interval includes zero', { n: 500, v: 0.01, lo: -0.1, hi: 0.12 }, 'none'], ['interval above zero', { n: 500, v: 0.2, lo: 0.05, hi: 0.35 }, 'cand'], ['a minus', { n: 500, v: -0.2, lo: -0.3, hi: -0.1 }, 'none'],
  ['99 trades decide nothing', { n: 99, v: 0.5, lo: 0.2, hi: 0.8 }, 'few'], ['100 trades are enough', { n: 100, v: 0.5, lo: 0.2, hi: 0.8 }, 'cand'], ['no trade count', { v: 0.5, lo: 0.2 }, 'few'],
  ['random entries do as well: t = 3.2 does not help', { n: 774, v: 0.247, t: 3.2, rand: 6.6 }, 'none'], ['better than random and t ≥ 2', { n: 774, v: 0.247, t: 3.2, rand: 1.9 }, 'cand'], ['t below 2', { n: 300, v: 0.09, t: 1.1 }, 'none'],
  ['a plus without any proof', { n: 300, v: 0.09 }, 'none'], ['validator: forward', { n: 300, v: 1, verdict: 'forward' }, 'cand'], ['validator: no edge, whatever the plus', { n: 300, v: 1, lo: 0.2, verdict: 'no' }, 'none'], ['validator: not judged', { n: 300, v: 1, verdict: 'na' }, 'few'],
  ['held-out part passed', { n: 196, v: 0.4, held: { n: 98, v: 2.1, ok: true } }, 'held'], ['held-out with 29 trades does not count', { n: 196, v: 0.4, lo: -0.1, held: { n: 29, v: 2.1, ok: true } }, 'none'], ['held-out failed', { n: 196, v: 0.4, lo: 0.1, held: { n: 98, v: 0.7, ok: false } }, 'cand'],
];
const bad = cases.filter(([, t, want]) => st(t) !== want); check(`status from numbers, ${cases.length} cases`, !bad.length, bad.map(b => `${b[0]}: ${st(b[1])}`).join('; '));
const x0 = { id: 'x', name: 'x', words: 'a, b' }; I.edit(x0, { name: 'y', status: 'held', tests: [{ n: 1e4, v: 9, lo: 9 }] });
check('a hand edit cannot touch numbers or status', x0.name === 'y' && !x0.tests.length && !('status' in x0));

// ── search ──
const mk = (id, name, words, tests, extra = {}) => I.normIdea({ id, name, words, tests, at: '2026-01-02', ...extra });
const T = (symbol, tf, o = {}) => ({ symbol, tf, from: '2020', to: '2026-12', n: 500, v: 0.01, lo: -0.1, hi: 0.12, ...o });
const B = [mk('lon', 'Пробой Лондона', ['london breakout'], [T('XAUUSDm', '15m', { v: 0.77 })], { rule: 'закрытие за азиатским диапазоном' }), mk('ob', 'Ретест зоны', ['ордер блок', 'order block'], [T('EURUSDm', '15m')]), mk('fvg', 'Возврат в FVG', ['fvg'], [T('BTCUSDm', '5m')]), mk('lvl', 'Отбой', ['отбой уровень'], [T('XAUUSDm', '1h')])];
const ids = q => I.mentioned(B, q, 'XAUUSDm').map(x => x.id).join();
const Q = [['проверь пробой Лондона на золоте M15', 'lon'], ['Does a London breakout work on gold?', 'lon'], ['сделай стратегию по ордер-блокам', 'ob'], ['проверь отбой от уровня 4000', 'lvl'], ['проверь стратегию по FVG', 'fvg'], ['проверь пробой канала на золоте', ''], ['проверь открытие Лондона', ''], ['проверь золото M15', '']];
const qb = Q.filter(([q, w]) => ids(q) !== w); check(`ideas named in a message, ${Q.length} phrases`, !qb.length, qb.map(([q]) => `${q} → ${ids(q) || 'nothing'}`).join('; '));
check('drawing FVG zones is not a test request, a strategy is', !I.wantsTest('нарисуй зоны FVG', 'build') && I.wantsTest('проверь вход от FVG', 'build') && I.wantsTest('', 'research'));
check('search by words finds the rule text too', I.find(B, 'азиатский диапазон').map(x => x.id).join() === 'lon' && !I.find(B, 'renko heikin').length);
const many = Array.from({ length: 200 }, (_, i) => mk(`m${i}`, `Идея с длинным названием номер ${i}`, [], [T(i === 150 ? 'XAUUSDm' : 'EURUSDm', '15m')])), br = I.brief(many, 'XAUUSD');
check('the short list stays under 1500 tokens, this market first, the rest is counted', I.estTokens(br) <= 1500 && br.split('\n')[1].includes('номер 150') && /\+\d+ more/.test(br), `${I.estTokens(br)} tokens, ${br.split('\n').length} lines`);

// ── auto-search: which attempts repeat an idea ──
const S = { attempts: [{ n: 1, title: 'London breakout: v1', logic: 'range break' }, { n: 2, title: 'EMA cross', logic: 'x' }, { n: 3, title: 'Z', logic: 'order block retest' }] };
check('attempts that repeat a tested idea are named for the user', JSON.stringify(I.searchMatches(B, S).map(m => [m.id, m.ns])) === '[["lon",[1]],["ob",[3]]]');

// ── the server ──
const SECRET = '0.77'; // a number of the base that must never reach an auto-search
const leaks = t => /(?<![\d.])0\.77(?!\d)/.test(t); // SECRET as a number of its own: a random attempt may show Sharpe 10.779
const wait = ms => new Promise(r => setTimeout(r, ms));
async function boot(bin, home, extra = {}) {
  const port = 39100 + Math.floor(Math.random() * 700), log = path.join(home, 'fake.log'); fs.writeFileSync(log, '');
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_IDEAS_MOCK: '1', QL_PYTHON: '/bin/false', CLAUDE_BIN: bin, FAKE_LOG: log, ...extra }, stdio: 'ignore' });
  const U = `http://127.0.0.1:${port}`; for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(300); }
  return { srv, U, log: () => fs.readFileSync(log, 'utf8'), clear: () => fs.writeFileSync(log, ''), post: (p, b, h = {}) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) }).then(r => r.text()), get: p => fetch(U + p).then(r => r.json()) };
}
const seedHome = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-ideas-')); fs.mkdirSync(path.join(h, 'data'), { recursive: true }); fs.writeFileSync(path.join(h, 'data', 'ideas.json'), JSON.stringify({ v: 1, ideas: B })); return h; };
async function chat() {
  const home = seedHome(), s = await boot(path.join(HERE, 'fake-claude.sh'), home);
  try {
    const say = async (text, mode, more = {}) => { s.clear(); await s.post('/api/chat', { sessionId: `t${Math.random().toString(36).slice(2, 8)}`, text, mode, symbol: 'XAUUSD', interval: '15m', limit: 300, ...more }); return s.log(); };
    let L = await say('проверь пробой Лондона на золоте M15'); const P = L.split('=== COMMANDS')[0];
    check('chat: the earlier result stands in the message Panda gets', /ideas tested before.*first line/s.test(P) && P.includes('Пробой Лондона') && P.includes(SECRET) && /no edge found/.test(P) && !/Ideas already tested/.test(P));
    check('ql.mjs ideas: match and honest "not tested"', /Tested before, 1 match/.test(L) && /Nothing in the base matches «heikin renko»/.test(L));
    L = await say('пересечение средних', 'test'); check('strategy turn: the short list is there', /Ideas already tested/.test(L) && /Пробой Лондона: XAUUSDm 15m/.test(L));
    L = await say('нарисуй зоны FVG', 'build'); check('indicator turn: nothing extra', !/tested before\.|Ideas already tested/.test(L.split('=== COMMANDS')[0]));
    L = await say('проверь пробой Лондона', 'test', { replayUntil: Math.floor(Date.now() / 1000) - 86400 }); check('Bar Replay: neither the message nor the command shows the base', !leaks(L) && /Bar Replay is on/.test(L));
    await say('validate me', 'test'); let r = await s.get('/api/ideas'), x = r.list.find(i => i.key === 'EMA cross idea');
    check('a finished validation is recorded with its rule, period and status', x && x.rule.startsWith('EMA fast crosses') && x.tests.length === 1 && x.tests[0].symbol === 'XAUUSD' && /^\d{4}-\d\d-\d\d$/.test(x.tests[0].to) && ['none', 'few', 'cand'].includes(x.status), x && `${x.status}, ${x.tests[0].n} trades, Sharpe ${x.tests[0].v}`);
    await say('validate me', 'test'); r = await s.get('/api/ideas'); check('a repeat updates its row, no copy', r.list.filter(i => i.key === 'EMA cross idea').length === 1 && r.list.find(i => i.key === 'EMA cross idea').tests.length === 1 && r.list.length === 5);
    const e = JSON.parse(await s.post('/api/ideas-save', { id: 'lon', reason: 'моя причина', status: 'held', tests: [] })); check('edit keeps the numbers', e.ok && e.idea.reason === 'моя причина' && e.idea.status === 'none' && e.idea.tests.length === 1);
    check('another site cannot edit or delete', /forbidden/.test(await s.post('/api/ideas-delete', { id: 'lon' }, { origin: 'https://evil.example' })));
    const d = JSON.parse(await s.post('/api/ideas-delete', { id: 'ob' })); r = await s.get('/api/ideas');
    check('delete: gone from the list and the file, kept in ideas_deleted.jsonl', d.ok && !r.list.some(i => i.id === 'ob') && !fs.readFileSync(path.join(home, 'data', 'ideas.json'), 'utf8').includes('"ob"') && fs.readFileSync(path.join(home, 'data', 'ideas_deleted.jsonl'), 'utf8').includes('"ob"'));
  } finally { s.srv.kill(); }
}
async function search() {
  const home = seedHome(), s = await boot(path.join(HERE, 'fake-claude-search.sh'), home);
  try {
    const r = JSON.parse(await s.post('/api/search/start', { task: 'range ideas', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 2, stopOnPass: false, telegram: false, bars: 5000, criteria: { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' } })), id = r.search.id;
    let v = null, live = null; for (let i = 0; i < 150; i++) { v = (await s.get(`/api/search/${id}`)).search; if (v.state === 'running' && v.attempts.length) live = live || v; if (['done', 'stopped', 'error'].includes(v.state)) break; await wait(300); }
    const L = s.log();
    check('auto-search ran', v && v.attempts.length >= 1, v && `${v.state}, ${v.attempts.length} attempts`);
    check('auto-search: no number and no name from the base in the brief or by command', L.includes('=== PROMPT') && !leaks(L) && !/tested before|already tested|Пробой Лондона|no edge found/i.test(L) && /Auto-search turn: only/.test(L));
    check('while it runs the matches are hidden, after the end the user sees them', (!live || !live.known.length) && v.known.some(k => k.id === 'lon' && k.ns.length), JSON.stringify(v.known.map(k => [k.id, k.ns])));
  } finally { s.srv.kill(); }
}
async function edges() {
  const h1 = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-ideas-')), a = await boot('/bin/false', h1); try { const r = await a.get('/api/ideas'); check('an empty base works', r.ok && !r.list.length); } finally { a.srv.kill(); }
  const h2 = seedHome(); fs.writeFileSync(path.join(h2, 'data', 'ideas.json'), '{"v":1,"ide'); const b = await boot('/bin/false', h2);
  try { const r = await b.get('/api/ideas'); check('a damaged file is set aside, not overwritten', r.ok && !r.list.length && fs.readdirSync(path.join(h2, 'data')).some(f => f.startsWith('ideas.json.broken-'))); } finally { b.srv.kill(); }
}
for (const [n, f] of Object.entries({ chat, search, edges })) f[Symbol.for('p')] = f().catch(e => check(`${n} ran`, false, e.message));
await Promise.all([chat, search, edges].map(f => f[Symbol.for('p')]));
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exit(rows.every(Boolean) ? 0 : 1);
