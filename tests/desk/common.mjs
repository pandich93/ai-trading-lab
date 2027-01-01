// Shared by the desk suites run.mjs, mt5.mjs and ai.mjs: the server under test and a standard desk. Not a suite itself.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
export const rows = [];
let last = Date.now(); // each line says how long it took since the one before
export const check = (name, ok, msg = '') => { const s = Math.round((Date.now() - last) / 1000); last = Date.now(); rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${String(msg).slice(0, 200)}${s ? ` (${s} s)` : ''}`); };
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const LIB = fs.readFileSync(path.join(ROOT, 'library', 'strat_ema_atr.pine'), 'utf8');
export function start(env, port) {
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), ...env } });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const U = `http://127.0.0.1:${port}`;
  const get = p => fetch(U + p).then(r => r.json()), post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
  return { srv, U, get, post, log: () => out, ready: async () => { for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/config')).ok) return true; } catch { /* starting */ } await wait(250); } return false; } };
}
export const desk = (over = {}) => ({ name: 'T', code: LIB, source: 'library', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '5m' }, { symbol: 'BTCUSDT', interval: '15m' }], account: { start: 10000 },
  risk: { riskPct: 1, maxOpen: 3, maxTradesDay: 10, ...(over.risk || {}) }, news: { calendar: true, headlines: true, ...(over.news || {}) }, analyst: over.analyst || { minPf: 0 }, telegram: false, ...Object.fromEntries(Object.entries(over).filter(([k]) => !['risk', 'news', 'analyst'].includes(k))) });

export function finish() {
  console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`);
  process.exit(rows.length && rows.every(Boolean) ? 0 : 1);
}
