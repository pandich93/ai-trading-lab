#!/usr/bin/env node
// Runs the test suites that need no account, no broker and no internet: node tests/all.mjs [--only day] [--jobs 3] [--chrome PATH] [--shard 1/3]
// Each suite starts its own server on synthetic data. A suite that fails is run once more on its own: the browser suites depend on timing.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..'), arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
// left out, with the reason; run them by hand when you touch that part
const SKIP = {
  'pine/run.mjs': 'needs Binance data', 'agent/web.mjs': 'needs the real Claude Code CLI',
  'pine/cases.mjs': '', 'pine/ref.mjs': '', 'broker/fake-bridge.mjs': '', 'agent/fake-api.mjs': '', 'desk/common.mjs': '', // parts of other suites
};
// rough seconds of the slow suites, to share the suites evenly between machines (--shard 1/3); any other counts as 15
const SECONDS = { 'desk/daylimit.mjs': 190, 'desk/run.mjs': 110, 'desk/ai.mjs': 110, 'search/run.mjs': 90, 'desk/costs.mjs': 60, 'search/history.mjs': 55, 'search/ui.py': 55, 'mobile/ui.py': 45 };
const only = arg('--only', ''), chrome = arg('--chrome', ''), jobs = +arg('--jobs', Math.max(1, Math.min(3, os.cpus().length - 1))), LIMIT = 6 * 60e3;
const all = fs.readdirSync(HERE, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d => fs.readdirSync(path.join(HERE, d.name)).filter(f => /\.(mjs|py)$/.test(f)).map(f => `${d.name}/${f}`)).filter(f => f.includes(only)).sort();
const [part, parts] = arg('--shard', '1/1').split('/').map(Number), load = Array(parts).fill(0), shares = load.map(() => []), cost = f => SECONDS[f] || 15;
for (const f of all.filter(f => !(f in SKIP)).sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) { const i = load.indexOf(Math.min(...load)); load[i] += cost(f); shares[i].push(f); } // the longest first, each to the machine with the least so far
const list = shares[part - 1] || [], left = part === 1 ? all.filter(f => SKIP[f]) : [], started = Date.now(), times = [];

function run(f) {
  return new Promise(res => {
    const py = f.endsWith('.py'), file = path.join('tests', f), t0 = Date.now(), takesChrome = py && chrome && fs.readFileSync(path.join(ROOT, file), 'utf8').includes('--chrome');
    const p = spawn(py ? process.env.PYTHON || 'python3' : process.execPath, [file, ...(takesChrome ? ['--chrome', chrome] : [])], { cwd: ROOT, env: { ...process.env, QL_TEST_OFFLINE: '1', PYTHONIOENCODING: 'utf-8' } });
    let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    const kill = setTimeout(() => { out += `\nstopped after ${LIMIT / 60e3} minutes`; p.kill('SIGKILL'); }, LIMIT);
    p.on('error', e => { out += e.message; clearTimeout(kill); res({ f, ok: false, out, s: 0 }); });
    p.on('close', code => { clearTimeout(kill); res({ f, ok: code === 0, out, s: Math.round((Date.now() - t0) / 1000) }); });
  });
}
const last = r => r.out.trim().split('\n').pop().slice(0, 100), queue = [...list], failed = [], skipped = [];
await Promise.all(Array.from({ length: jobs }, async () => { for (let f; (f = queue.shift());) { const r = await run(f); times.push(r); const sk = r.ok && /^skipped/.test(last(r)); console.log(`${sk ? '–' : r.ok ? '✓' : '…'} ${f} (${r.s} s) ${last(r)}`); if (sk) skipped.push(f); else if (!r.ok) { failed.push(r); for (const l of r.out.split('\n').filter(x => /^(✗|FAIL)/.test(x)).slice(0, 5)) console.log(`    ${l.slice(0, 260)}`); } } }));
const bad = [];
for (const r of failed) { const again = await run(r.f); times.push(again); console.log(`${again.ok ? '✓' : '✗'} ${r.f}: ${again.ok ? 'passed on the second run' : 'failed twice'}`); if (!again.ok) { bad.push(r.f); console.log(again.out.trim().split('\n').slice(-40).join('\n')); } }
for (const f of left) console.log(`– ${f}: not run, ${SKIP[f]}`);
console.log(`\ntook ${Math.round((Date.now() - started) / 1000)} s; slowest: ${times.sort((a, b) => b.s - a.s).slice(0, 5).map(r => `${r.f} ${r.s} s`).join(', ')}`);
console.log(`\n${list.length - skipped.length - bad.length}/${list.length - skipped.length} suites passed, ${skipped.length + left.length} not run${bad.length ? `; failed: ${bad.join(', ')}` : ''}`);
process.exit(bad.length || !list.length ? 1 : 0);
