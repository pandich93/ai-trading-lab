// Tested ideas: what has already been tested, on which market / timeframe / period, and how it ended (data/ideas.json, only on this PC).
// Pure logic, no files and no network: the status of a test is computed here from its numbers, never written by Panda.
import { assetKey } from './desk.mjs';

export const MIN_TRADES = 100;       // fewer trades decide nothing (the same bar as the validator's "for a decision")
export const HELD_TRADES = 30;       // held-out part: the auto-search default
export const BRIEF_TOKENS = 1500;
export const STATUS = {
  held: { ru: 'прошла закрытую часть', en: 'passed the held-out part (not proof, watch it forward)' },
  cand: { ru: 'кандидат', en: 'candidate, not proven' },
  none: { ru: 'нет перевеса', en: 'no edge found' },
  few: { ru: 'мало данных', en: 'too little data to judge' },
};
const RANK = ['held', 'cand', 'none', 'few'];
const num = x => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

// one test: { symbol, tf, from, to, n, nMax, unit, v, lo, hi, ci, t, pf, rand, verdict, held: { n, v, unit, ok }, note, at, job }
//   v = result after costs (R per trade, pips per trade or the region's Sharpe), rand = % of random entries that did no worse
export function statusOf(t) {
  const h = t.held;
  if (h && h.ok === true && num(h.n) >= HELD_TRADES && num(h.v) > 0) return 'held';
  if (!(num(t.n) >= MIN_TRADES)) return 'few';
  if (t.verdict) return ['forward', 'check'].includes(t.verdict) ? 'cand' : t.verdict === 'na' ? 'few' : 'none';
  if (!(num(t.v) > 0)) return 'none';
  if (num(t.rand) !== null && num(t.rand) > 5) return 'none';           // no better than random entries: the market paid, not the rule
  if (num(t.lo) !== null) return num(t.lo) > 0 ? 'cand' : 'none';
  if (num(t.t) !== null) return num(t.t) >= 2 ? 'cand' : 'none';
  return num(t.rand) !== null ? 'cand' : 'none';                         // a plus with nothing to show it is not luck stays unproven
}
export const ideaStatus = x => { const s = (x.tests || []).map(statusOf); return RANK.find(r => s.includes(r)) || 'few'; };

const str = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = x => (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(x || '')) ? String(x) : '');
export function normTest(t = {}) {
  const o = { symbol: str(t.symbol, 40), tf: str(t.tf, 8), from: day(t.from), to: day(t.to), unit: str(t.unit || 'R', 12), note: str(t.note, 300), at: day(t.at) };
  for (const k of ['n', 'nMax', 'v', 'lo', 'hi', 'ci', 't', 'pf', 'rand', 'trials']) if (num(t[k]) !== null) o[k] = num(t[k]);
  if (t.verdict) o.verdict = str(t.verdict, 12);
  if (t.job) o.job = str(t.job, 40);
  if (t.held && typeof t.held === 'object') o.held = { n: num(t.held.n), v: num(t.held.v), unit: str(t.held.unit || 'PF', 12), ok: t.held.ok === true, from: day(t.held.from), to: day(t.held.to) };
  return o;
}
export function normIdea(x = {}) {
  return { id: String(x.id || '').replace(/[^\w-]/g, '').slice(0, 40), name: str(x.name, 120), rule: str(x.rule, 600), reason: str(x.reason, 600), source: str(x.source, 200),
    words: (Array.isArray(x.words) ? x.words : String(x.words || '').split(/[,;\n]/)).map(w => str(w, 60)).filter(Boolean).slice(0, 30),
    key: str(x.key, 160), origin: ['lab', 'search'].includes(x.origin) ? x.origin : 'manual', at: day(x.at), tests: (Array.isArray(x.tests) ? x.tests : []).map(normTest) };
}

// ── search: words of the user's language, endings ignored; a market name is not an idea ──
const STOP = new Set('и в на по от до из за с со к о об не или the a an of on in to for with and or is it my me i это что как мне мой моя если есть ли проверь проверить протестируй протестировать тест тесты сделай сделать стратегия стратегию стратегии strategy test check validate backtest бэктест идея идею идеи idea работает торговля торговать trade trading entry вход входа входить'.split(' '));
const MARKET = { золот: 'XAU', gold: 'XAU', серебр: 'XAG', silver: 'XAG', биткоин: 'BTC', биток: 'BTC', bitcoin: 'BTC', евро: 'EURUSD', фунт: 'GBPUSD', йен: 'USDJPY', иен: 'USDJPY' };
const TF_RE = /^(?:[mhd]\d{1,3}|\d{1,3}(?:m|h|d|м|ч)|м\d{1,2}|н\d{1,2})$/i;
export const stem = w => (/[а-я]/.test(w) ? (w.length > 7 ? w.slice(0, 6) : w.length > 5 ? w.slice(0, 5) : w.length > 4 ? w.slice(0, 4) : w) : w.replace(/(ings?|outs?|ed|s)$/, (m, _a, at) => (at >= 4 ? '' : m)));
const raw = s => String(s || '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/).filter(Boolean);
const isMarket = w => Object.keys(MARKET).some(k => w.startsWith(k)) || /^(xau|xag|btc|eth|eur|gbp|usd|jpy|aud|nzd|cad|chf)[a-z]{0,8}$/.test(w);
export const tokens = s => [...new Set(raw(s).filter(w => !STOP.has(w) && !isMarket(w) && !TF_RE.test(w)).map(stem))];
const common = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
const has = (set, w) => set.has(w) || (w.length >= 4 && [...set].some(x => x.length >= 4 && common(x, w) >= Math.max(4, Math.min(x.length, w.length) - 1))); // уровня / уровень, блок / блокам

export function find(list, q) {
  const Q = tokens(q); if (!Q.length) return [];
  return list.map(x => {
    const name = new Set(tokens(x.name)), words = new Set(tokens((x.words || []).join(' '))), rule = new Set(tokens(`${x.rule} ${x.reason}`));
    let s = 0, hit = 0; for (const w of Q) { const a = has(name, w) ? 3 : has(words, w) ? 2 : has(rule, w) ? 1 : 0; s += a; if (a) hit++; }
    return { x, s: hit / Q.length >= 0.5 ? s : 0 };
  }).filter(r => r.s >= 2).sort((a, b) => b.s - a.s).map(r => r.x);
}
// ideas named in a free text: every word of one alias (or of the name) stands in it
export function mentioned(list, text, symbol = '') {
  const T = new Set(tokens(text)); if (!T.size) return [];
  const own = symbol ? assetKey(symbol) : '', far = x => (own && !(x.tests || []).some(t => assetKey(t.symbol) === own) ? 1 : 0);
  return list.map(x => ({ x, k: Math.max(0, ...[x.name, ...(x.words || [])].map(a => { const A = tokens(a); return A.length && A.every(w => has(T, w)) && (A.length > 1 || A[0].length >= 3) ? A.length : 0; })) }))
    .filter(r => r.k).sort((a, b) => b.k - a.k || far(a.x) - far(b.x)).map(r => r.x);
}
// does the message ask for a test (a request to draw FVG zones must not get a lecture about FVG entries)
export const TEST_MODES = ['test', 'research', 'video', 'web'];
export const wantsTest = (text, mode) => TEST_MODES.includes(mode) || /провер|тест|стратег|прибыл|зараб|перевес|работает ли|торгова|test|strateg|profit|edge|does .* work|tekshir|sina|foyda|daromad/i.test(String(text || ''));

// ── text for Panda ──
const f = (v, d = 3) => (num(v) === null ? '—' : `${v > 0 ? '+' : ''}${+Number(v).toFixed(d)}`);
export function testLine(t) {
  const b = [`${t.symbol} ${t.tf} ${t.from || '?'}…${t.to || '?'}`, `${t.n ?? '?'}${t.nMax ? `–${t.nMax}` : ''} trades`, `${f(t.v)} ${t.unit}${num(t.lo) !== null ? ` [${f(t.lo)}, ${f(t.hi)}] ${t.ci || 95}%` : ''}`];
  if (num(t.pf) !== null) b.push(`PF ${t.pf}`);
  if (num(t.t) !== null) b.push(`t ${t.t}`);
  if (num(t.rand) !== null) b.push(`random entries no worse in ${t.rand}% of runs`);
  if (t.held) b.push(`held-out: ${t.held.n} trades, ${t.held.unit} ${t.held.v}, ${t.held.ok ? 'passed' : 'failed'}`);
  return `${b.join(', ')} → ${STATUS[statusOf(t)].en}`;
}
export function details(x) {
  return [`• ${x.name} (${x.id}${x.at ? `, ${x.at}` : ''}): ${STATUS[ideaStatus(x)].en}`, x.rule && `  rule tested: ${x.rule}`, ...(x.tests || []).map(t => `  - ${testLine(t)}${t.note ? ` (${t.note})` : ''}`), x.reason && `  why: ${x.reason}`, x.source && `  source: ${x.source}`].filter(Boolean).join('\n');
}
export const REPEAT_RULE = 'A repeat is allowed when the market, timeframe, period or entry logic differs: say in one line what is different. If nothing differs, give the earlier result first and ask whether to repeat.';
export function answer(list, q) {
  if (!list.length) return 'The base of tested ideas is empty.';
  if (!String(q || '').trim()) return `${brief(list, '')}\nDetails: node ql.mjs ideas <words>`;
  const r = find(list, q);
  if (!r.length) return `Nothing in the base matches «${str(q, 100)}» (${list.length} ideas in all): not tested before, as far as the app knows.`;
  return [`Tested before, ${r.length} match(es) for «${str(q, 100)}»:`, ...r.slice(0, 6).map(details), REPEAT_RULE].join('\n');
}
// upper estimate: Cyrillic about 2 letters per token, the rest about 3
export const estTokens = s => { const c = (String(s).match(/[а-яё]/gi) || []).length; return Math.ceil(c / 2 + (String(s).length - c) / 3); };
const oneLine = (x, key) => {
  const own = (x.tests || []).filter(t => key && assetKey(t.symbol) === key), T = own.length ? own : x.tests || [];
  return `- ${x.name}: ${T.slice(0, 5).map(t => `${t.symbol} ${t.tf} ${f(t.v, 2)} ${t.unit}, ${STATUS[statusOf(t)].en}`).join('; ')}`;
};
// a short list for the start of a turn: this market first; what does not fit is counted, not dropped silently
export function brief(list, symbol, max = BRIEF_TOKENS) {
  if (!list.length) return '';
  const key = symbol ? assetKey(symbol) : '', near = x => (x.tests || []).some(t => assetKey(t.symbol) === key) ? 0 : 1;
  const A = [...list].sort((a, b) => near(a) - near(b) || RANK.indexOf(ideaStatus(a)) - RANK.indexOf(ideaStatus(b)));
  const head = '[Ideas already tested (after costs; the app computes the status). Details: node ql.mjs ideas <words>.', L = []; let used = estTokens(head) + 40;
  for (const x of A) { const l = oneLine(x, key), c = estTokens(l) + 1; if (used + c > max) break; L.push(l); used += c; }
  return `${head}\n${L.join('\n')}${L.length < A.length ? `\n(+${A.length - L.length} more in the base)` : ''}]`;
}

// ── a finished full validation → one test of one idea (the same script on the same market and timeframe updates its row) ──
const iso = s => new Date(s * 1000).toISOString().slice(0, 10);
export function record(list, { report: r, key, idea = null, rule = '', origin = 'lab', held = null, now = Date.now() }) {
  const R = r.region, C = r.center, at = new Date(now).toISOString().slice(0, 10), title = String(r.meta.title || key).replace(/^I\d+\s+/, '');
  const t = normTest({ symbol: r.meta.symbol, tf: r.meta.interval, from: iso(r.bars.from), to: iso(r.bars.to), n: C ? C.n : 0, unit: 'Sharpe', v: R ? R.mean : null, lo: R ? R.mean - 1.96 * R.se : null, hi: R ? R.mean + 1.96 * R.se : null,
    ci: 95, pf: C && Number.isFinite(C.pf) ? +C.pf.toFixed(2) : null, verdict: r.verdict.code, trials: r.trials, held, at, note: (r.gates || []).filter(g => g.status === 'fail').map(g => g.label).join('; ') });
  for (const k of ['v', 'lo', 'hi']) if (k in t) t[k] = +t[k].toFixed(2);
  let x = list.find(i => i.key && i.key === key);
  if (!x) {
    x = normIdea({ id: `i${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, key, origin, name: (idea && idea.name) || title, words: [title], source: origin === 'search' ? 'Автопоиск' : idea ? 'Исследование' : 'Проверка стратегии' });
    list.push(x);
  }
  if (!x.rule) x.rule = str(rule || (idea ? [idea.entry, idea.exit].filter(Boolean).join(' · ') : ''), 600);
  x.at = at;
  const i = x.tests.findIndex(o => o.symbol === t.symbol && o.tf === t.tf); if (i >= 0) x.tests[i] = t; else x.tests.push(t);
  return x;
}
// what the user may change by hand: the words, never the numbers or the status
export function edit(x, b) { const y = normIdea({ ...x, ...Object.fromEntries(['name', 'rule', 'reason', 'words'].filter(k => k in b).map(k => [k, b[k]])) }); if (!y.name) throw new Error('Нужно название'); return Object.assign(x, y); }
export const view = x => ({ ...x, status: ideaStatus(x), tests: (x.tests || []).map(t => ({ ...t, status: statusOf(t) })) });
// after an auto-search ended: which of its attempts repeat an idea of the base (for the user's screen only, Panda never sees it)
export function searchMatches(list, S) {
  const by = new Map();
  for (const a of S.attempts || []) for (const x of mentioned(list.filter(i => i.key !== a.title), `${a.title} ${a.logic || ''}`)) { if (!by.has(x.id)) by.set(x.id, { id: x.id, name: x.name, status: ideaStatus(x), ns: [] }); by.get(x.id).ns.push(a.n); }
  return [...by.values()].slice(0, 12);
}
