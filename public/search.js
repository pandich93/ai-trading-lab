/* Pandich Lab — «Автопоиск»: the plan form, the live progress screen and the result cards.
   Panda writes strategies turn after turn on the server; this page only shows the score. The window can be closed:
   the search keeps running, the topbar chip reopens it, and the end is announced in Telegram (if set up) and here. */
(() => {
'use strict';
const A = window.QLApp; if (!A || A.EMBED) return;
const { S, esc, api, log } = A;
const $ = id => document.getElementById(id);
const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
let CAT = null, cur = null, timer = null, lastStates = new Map();
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };
const n2 = (v, d = 2) => (v === null || v === undefined || v === '' ? '—' : v === 'inf' ? '∞' : Number(v).toFixed(d));

// on the phone api() throws when the PC refuses or is away; on the PC it returns { ok: false }
const post = async (p, b) => { try { return await api(p, b); } catch (e) { return { ok: false, error: e.message }; } };
const arm = b => { if (window.QLArm) return window.QLArm(b); if (b.dataset.arm) return true; b.dataset.arm = 1; b.textContent = T('Точно?'); setTimeout(() => { delete b.dataset.arm; b.textContent = T('Удалить'); }, 3000); return false; };
// criteria: `key~` = the same measure with the opposite direction
const critOf = k => { const b = k.replace('~', ''), d = CAT && CAT.criteria[b]; return d ? { ...d, dir: k === b ? d.dir : d.dir === 'min' ? 'max' : 'min' } : null; };
const critName = k => { const d = critOf(k); return d ? T(d.label) : k === 'dir' ? T('направление') : k === 'history' ? T('короткая история старшего ТФ') : k === 'stop' ? T('нет жёсткого стопа') : k === 'overlap' ? T('несколько позиций сразу') : k; };
async function catalog() { if (!CAT) CAT = await fetch('/api/search').then(r => r.json()); return CAT; }

// ── plan: the three questions as choices + budget + criteria; nothing runs before «Запустить» ──
async function plan(text, info, src = {}) {
  const c = await catalog(), m = $('modal'), box = $('modalBox'); if (!m || !box) return;
  const sym = (info && info.symbol) || S.symbol, tf = (info && info.interval) || S.interval;
  const chips = (name, opts, def) => `<div class="sr-chips" data-name="${name}">${opts.map(([v, l]) => `<button type="button" class="ind-btn sr-chip${v === def ? ' on' : ''}" data-v="${esc(v)}">${esc(T(l))}</button>`).join('')}</div>`;
  const P0 = c.presets.normal, dvs = c.devShares || [0.7];
  const row = ([k, d]) => `<div class="sr-crit${d.alt ? ' alt' : ''}" data-c="${k}" data-g="${d.group || 'profit'}"><label><input type="checkbox" data-k="${k}"> <span>${esc(T(d.label))}</span></label>
    ${d.zero ? `<span></span><span></span><label class="sr-hz"><input type="checkbox" data-h="${k}" aria-label="${esc(T('На отложенных'))}: ${esc(T(d.label))}"></label>`
    : `${d.alt ? `<button type="button" class="ind-btn sr-op" data-op="${d.dir}" title="${esc(T('Не меньше или не больше'))}">${d.dir === 'min' ? '≥' : '≤'}</button>` : `<span class="sr-op">${d.dir === 'min' ? '≥' : '≤'}</span>`}<input type="number" data-v="${k}" step="${d.step}" value="${d.def ?? d.rec ?? ''}" aria-label="${esc(T('Разработка'))}: ${esc(T(d.label))}"><input type="number" data-h="${k}" step="${d.step}" placeholder="—" aria-label="${esc(T('На отложенных'))}: ${esc(T(d.label))}">`}
    <div class="muted sr-hint">${esc(T(d.hint))}</div></div>`;
  const all = Object.entries(c.criteria), G = Object.entries(c.groups || { profit: 'Критерии' });
  const crit = G.map(([g, name]) => `<details class="sr-grp" data-g="${g}"><summary><b>${esc(T(name))}</b> <span class="muted" data-noi18n></span></summary><div class="sr-crits">${all.filter(([, d]) => (d.group || 'profit') === g).map(row).join('')}</div></details>`).join('');
  // the base: the selected script on the chart, an attached .pine, or just the idea in the text
  const bases = [['', 'Новые идеи (без основы)']];
  // every script on the chart can be the base, the selected one first (no need to select it before opening the plan)
  const onChart = [];
  if (src.selected && src.selected.code) onChart.push(src.selected);
  (src.chart || []).forEach(x => { if (x && x.code && !onChart.some(y => y.id === x.id)) onChart.push(x); });
  onChart.forEach((x, i) => bases.push([`script:${i}`, `${T('Скрипт на графике')}: ${x.name}`]));
  (src.files || []).forEach((f, i) => bases.push([`file:${i}`, `${T('Файл')}: ${f.name}`]));
  bases.push(['idea', 'Вариации идеи из текста']);
  const defBase = src.files && src.files.length ? 'file:0' : src.selected && src.selected.code ? 'script:0' : '';
  box.classList.add('sr-plan');
  box.innerHTML = `<h3>${esc(T('Автопоиск стратегий'))} <span class="muted" data-noi18n>${esc(sym)} ${esc(tf)}</span></h3>
    <div class="muted sr-hint">${esc(T('Panda будет сама писать и переписывать стратегии, а приложение — проверять каждую. Конец истории отложен: его открывают только для кандидатов, прошедших все критерии, и не больше 5 раз. Окно можно закрыть — поиск продолжится.'))}</div>
    <label class="sr-lbl">${esc(T('Что искать'))}</label><textarea id="srTask" rows="2">${esc(text || '')}</textarea>
    <label class="sr-lbl">${esc(T('Что гонять'))}</label>${chips('base', bases, defBase)}
    <label class="sr-lbl">${esc(T('Цель'))}</label>${chips('preset', [['normal', 'Обычная'], ['winrate', 'Высокий винрейт (90%)']], 'normal')}
    <div class="muted sr-hint sr-wr hidden">${esc(T('Винрейт 90% легко получить крошечным тейком и огромным стопом — и терять деньги. Поэтому вместе с винрейтом всегда проверяются PF, чистая прибыль и «средний убыток / средний выигрыш ≤ 6», у каждой сделки должен быть стоп, без усреднения и сетки.'))}</div>
    <label class="sr-lbl">${esc(T('В какую сторону торговать?'))}</label>${chips('direction', [['both', 'Лонг и шорт (рекомендую)'], ['long', 'Только лонг'], ['short', 'Только шорт']], 'both')}
    <label class="sr-lbl">${esc(T('Стиль'))}</label>${chips('style', [['', 'Любой'], ['trend', 'Тренд'], ['mean reversion', 'Возврат к среднему'], ['breakout', 'Пробой'], ['session', 'Сессии']], '')}
    <div class="sr-row"><label class="sr-lbl">${esc(T('Время'))}</label><select id="srMin">${[[30, '30 мин'], [60, '1 час'], [120, '2 часа'], [240, 'до 4 часов'], [480, 'до 8 часов']].map(([v, l]) => `<option value="${v}"${v === 120 ? ' selected' : ''}>${esc(T(l))}</option>`).join('')}</select>
      <label class="sr-lbl">${esc(T('Попыток, максимум'))}</label><input id="srAtt" type="number" min="3" max="300" value="60">
      <label class="sr-lbl">${esc(T('Модель'))}</label><select id="srModel">${(c.models || []).map(x => `<option${x === 'sonnet' ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
    <label class="sr-lbl">${esc(T('Сколько разных стратегий найти?'))}</label>${chips('want', [['1', '1 (рекомендую)'], ...Array.from({ length: (c.wantMax || 5) - 1 }, (_, i) => [String(i + 2), String(i + 2)]), ['0', 'Искать, пока есть время']], '1')}
    <label class="sr-lbl">${esc(T('Проверить на других рынках'))}</label>
    <div class="sr-cross"><label><input type="checkbox" id="srCrossOn" checked> ${esc(T('Да (рекомендую)'))}</label><input id="srCross" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-label="${esc(T('Рынки через запятую, до 3'))}"><span class="muted">PF ≥</span><input id="srCrossPf" type="number" min="1" max="3" step="0.05" value="${c.crossPf || 1.1}" aria-label="PF"></div>
    <div class="muted sr-hint">${esc(T('Кандидат с теми же настройками обязан заработать на каждом из этих рынков за те же даты. До 3 рынков через запятую. Отключите, если идея по смыслу работает только на одном рынке.'))}</div>
    <div class="sr-row"><label class="sr-lbl">${esc(T('История, баров'))}</label><input id="srBars" type="number" min="2000" max="${c.maxBars || 50000}" step="1000" value="20000"><span class="muted sr-hint" id="srSpan" data-noi18n></span></div>
    <div class="muted sr-hint" id="srNeed" data-noi18n></div>
    <label class="sr-lbl">${esc(T('Сколько истории отложить'))}</label>${chips('dev', dvs.map(v => [String(v), `${Math.round((1 - v) * 100)}%${v === (c.devShare || 0.7) ? ' ' + T('(рекомендую)') : ''}`]), String(c.devShare || 0.7))}
    <div class="muted sr-hint" id="srHoldHint" data-noi18n></div>
    <div class="sr-crit sr-crit-h"><span class="sr-lbl">${esc(T('Критерии после издержек'))}</span><span></span><span class="muted">${esc(T('Разработка'))}</span><span class="muted">${esc(T('Отложенные'))}</span></div>
    <div class="muted sr-hint" id="srOnN" data-noi18n></div><div class="sr-crits" id="srOn"></div><div id="srIssues" data-noi18n></div>
    <input id="srFind" class="sr-find" type="search" autocomplete="off" placeholder="${esc(T('Найти критерий'))}: ${all.length}" aria-label="${esc(T('Найти критерий'))}"><div id="srAllC">${crit}</div><div class="muted sr-hint hidden" id="srNone">${esc(T('Такого критерия нет.'))}</div>
    <div class="muted sr-hint">${esc(T('«Доказана» — только если после отложенных данных вероятность Deflated Sharpe не ниже 95%, PBO поиска не выше 50% и медиана путей CPCV в плюсе. Остальное останется кандидатом.'))}</div>
    <label class="sr-chk"><input type="checkbox" id="srTg" checked> ${esc(T('Сообщить в Telegram, когда закончится (если настроен)'))}</label>
    <div class="muted sr-hint">${esc(T('Каждая попытка тратит лимит вашей подписки Claude. Найденное — повод для форвард-теста на демо, а не для реального счёта.'))}</div>
    <div class="modal-actions"><button class="btn ghost" id="srCancel">${esc(T('Отмена'))}</button><button class="btn" id="srGo">${esc(T('Запустить'))}</button></div>`;
  m.classList.remove('hidden');
  const rowOf = k => box.querySelector(`.sr-crit[data-c="${k}"]`), home = r => box.querySelector(`.sr-grp[data-g="${r.dataset.g}"] .sr-crits`), rowsAll = [...box.querySelectorAll('.sr-crit[data-c]')];
  const setOp = (r, dir) => { const b = r.querySelector('button.sr-op'); if (b) { b.dataset.op = dir; b.textContent = dir === 'min' ? '≥' : '≤'; } };
  const keyOf = r => { const b = r.querySelector('button.sr-op'), k = r.dataset.c; return b && b.dataset.op !== c.criteria[k].dir ? k + '~' : k; };
  // the criteria that are on stand first; the rest wait in their groups
  const count = () => {
    const on = rowsAll.filter(r => r.querySelector('input[data-k]').checked);
    $('srOnN').textContent = `${T('Включено критериев')}: ${on.length}`;
    box.querySelectorAll('.sr-grp').forEach(g => { const n = on.filter(r => r.dataset.g === g.dataset.g).length; g.querySelector('summary span').textContent = `${rowsAll.filter(r => r.dataset.g === g.dataset.g).length}${n ? ` · ${T('включено')} ${n}` : ''}`; });
  };
  const setCrit = P => {
    rowsAll.forEach(r => {
      const k = r.dataset.c, on = k in P.criteria, inp = r.querySelector('input[data-v]'), h = r.querySelector('input[data-h]'), hv = (P.hold || {})[k];
      r.querySelector('input[data-k]').checked = on; setOp(r, c.criteria[k].dir); if (on && inp) inp.value = P.criteria[k];
      if (h.type === 'checkbox') h.checked = hv !== undefined; else h.value = hv ?? '';
      h.disabled = !on; if (!on) home(r).append(r);
    });
    Object.keys(P.criteria).forEach(k => $('srOn').append(rowOf(k))); count();
  };
  rowsAll.forEach(r => {
    const cb = r.querySelector('input[data-k]'), b = r.querySelector('button.sr-op');
    cb.addEventListener('change', () => {
      r.querySelector('input[data-h]').disabled = !cb.checked;
      if (cb.checked && r.parentElement !== $('srOn')) { const g = r.closest('.sr-grp'), y = g.getBoundingClientRect().top; $('srOn').append(r); box.scrollTop += g.getBoundingClientRect().top - y; } // the list under the finger stays where it is
      count();
    });
    if (b) b.addEventListener('click', () => { setOp(r, b.dataset.op === 'min' ? 'max' : 'min'); hint(); });
  });
  $('srFind').addEventListener('input', () => {
    const q = $('srFind').value.trim().toLowerCase(); let hits = 0;
    box.querySelectorAll('.sr-grp').forEach(g => { let n = 0; g.querySelectorAll('.sr-crit').forEach(r => { const ok = !q || r.textContent.toLowerCase().includes(q); r.classList.toggle('hidden', !ok); if (ok) n++; }); hits += n; g.classList.toggle('hidden', !!q && !n); g.open = !!q && n > 0; });
    const above = q && [...$('srOn').children].some(r => r.textContent.toLowerCase().includes(q)); $('srNone').textContent = above ? T('Этот критерий уже включён, он в списке выше.') : T('Такого критерия нет.'); $('srNone').classList.toggle('hidden', !q || hits > 0);
  });
  const lockCrit = keys => box.querySelectorAll('.sr-crit input[data-k]').forEach(cb => { cb.disabled = keys.includes(cb.dataset.k); });
  setCrit(P0);
  box.querySelectorAll('.sr-chips').forEach(g => g.querySelectorAll('.sr-chip').forEach(b => b.onclick = () => {
    g.querySelectorAll('.sr-chip').forEach(x => x.classList.toggle('on', x === b));
    if (g.dataset.name === 'preset') { const P = (c.presets || {})[b.dataset.v]; if (P) { setCrit(P); lockCrit(P.locked || []); } box.querySelector('.sr-wr').classList.toggle('hidden', b.dataset.v !== 'winrate'); }
  }));
  // history span and the held-out trade minimum, updated as the numbers change
  const tfSec = (x => { const m = String(x).match(/^(\d+)([smhdwM]?)$/); if (!m) return 3600; const k = { '': 60, s: 1, m: 60, h: 3600, d: 86400, w: 604800, M: 2592000 }[m[2]]; return +m[1] * k; })(tf);
  const allWeek = /USDT$|BTC|ETH/i.test(sym); // crypto trades 24/7, the rest ~5 × 23 h a week
  const spanTxt = bars => { const sec = bars * tfSec, wk = sec / (allWeek ? 7 * 86400 : 5 * 23 * 3600), d = sec / (allWeek ? 86400 : 23 * 3600); return wk >= 8 ? `≈ ${(wk / 4.35).toFixed(wk >= 44 ? 0 : 1)} ${T('мес.')}` : wk >= 1.5 ? `≈ ${wk.toFixed(1)} ${T('нед.')}` : `≈ ${d.toFixed(1)} ${T('торг. дн.')}`; };
  const picked = n => (box.querySelector(`.sr-chips[data-name="${n}"] .sr-chip.on`) || {}).dataset?.v ?? '';
  let needT = 0;
  const lists = () => {
    const criteria = {}, holdC = {};
    rowsAll.forEach(r => {
      const k = keyOf(r), on = r.querySelector('input[data-k]').checked, inp = r.querySelector('input[data-v]'), h = r.querySelector('input[data-h]');
      criteria[k] = on ? (inp ? Number(inp.value) : 0) : ''; holdC[k] = !on ? '' : h.type === 'checkbox' ? (h.checked ? 0 : '') : h.value === '' ? '' : Number(h.value);
    });
    return { criteria, holdC };
  };
  const hint = () => {
    const bars = Math.max(2000, Math.min(c.maxBars || 50000, +$('srBars').value || 20000)), dv = +picked('dev') || c.devShare || 0.7, cb = box.querySelector('.sr-crit input[data-k="trades"]');
    const tmin = cb && cb.checked ? Math.max(1, +box.querySelector('input[data-v="trades"]').value || 0) : 30, hmin = Math.max(10, cb && cb.checked ? +box.querySelector('input[data-h="trades"]').value || 30 : 30), exp = Math.round(tmin * (1 - dv) / dv);
    $('srSpan').textContent = `${spanTxt(bars)} · ${T('разработка')} ${spanTxt(Math.round(bars * dv))}, ${T('отложено')} ${spanTxt(Math.round(bars * (1 - dv)))}`;
    $('srHoldHint').textContent = `${T('На отложенных нужно')} ≥ ${hmin} ${T('сделок')}. ${T('Стратегия с минимумом сделок на разработке')} (${tmin}) ${T('сделает там около')} ${exp}.${exp < hmin ? ` ${T('Этого мало: увеличьте минимум сделок или отложенную часть.')}` : ''}`;
    // how good a find must be to count as proven on this much history — said before hours are spent
    clearTimeout(needT); needT = setTimeout(async () => {
      const years = bars * tfSec / (allWeek ? 7 * 86400 : 5 * 23 * 3600) / 52.18, L = lists(), strip = o => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')));
      fetch(`/api/search/check?${new URLSearchParams({ symbol: sym, direction: picked('direction'), years: years.toFixed(3), dev: dv, criteria: strip(L.criteria), hold: strip(L.holdC) })}`).then(x => x.json()).then(q => { const e = $('srIssues'); if (e && q.ok) e.innerHTML = q.issues.map(x => `<div class="sr-iss${x.hard ? ' hard' : ''}">${esc(x.text)}</div>`).join(''); }).catch(() => {});
      const att = Math.max(3, +$('srAtt').value || 60);
      const r = await fetch(`/api/search/hints?symbol=${encodeURIComponent(sym)}&years=${years.toFixed(3)}&trials=${att + 9}`).then(x => x.json()).catch(() => null), el = $('srNeed'); if (!el || !r || !r.ok) return;
      el.textContent = r.sharpe === null ? T('На такой короткой истории доказать перевес нельзя ни при каком результате: увеличьте число баров или таймфрейм.')
        : `${T('Чтобы находка считалась доказанной на такой истории, нужен Sharpe примерно от')} ${r.sharpe}.${r.sharpe > 3 ? ` ${T('Это нереалистично много: увеличьте число баров или возьмите таймфрейм старше.')}` : ''}`;
      el.classList.toggle('neg', r.sharpe === null || r.sharpe > 3);
    }, 250);
  };
  fetch(`/api/search/hints?symbol=${encodeURIComponent(sym)}`).then(x => x.json()).then(r => { const e = $('srCross'); if (e && r.ok && !e.value) e.value = r.cross.join(', '); }).catch(() => {});
  ['srBars', 'srAtt'].forEach(id => $(id).addEventListener('input', hint)); box.querySelectorAll('.sr-crit[data-c] input').forEach(x => { x.addEventListener('input', hint); x.addEventListener('change', hint); });
  box.querySelectorAll('.sr-chip').forEach(x => x.addEventListener('click', () => setTimeout(hint)));
  hint();
  const close = () => { m.classList.add('hidden'); box.classList.remove('sr-plan'); };
  $('srCancel').onclick = close;
  $('srGo').onclick = async () => {
    const pick = picked, { criteria, holdC } = lists();
    const bk = pick('base');
    const base = bk.startsWith('script:') ? { kind: 'script', name: onChart[+bk.slice(7)].name, code: onChart[+bk.slice(7)].code } : bk.startsWith('file:') ? { kind: 'file', name: src.files[+bk.slice(5)].name, code: src.files[+bk.slice(5)].code } : bk === 'idea' ? { kind: 'idea', name: T('идея из текста') } : null;
    const body = { task: $('srTask').value.trim(), base, preset: pick('preset') || 'normal', symbol: sym, interval: tf, direction: pick('direction'), style: pick('style'), minutes: +$('srMin').value, attempts: +$('srAtt').value, model: $('srModel').value, bars: Math.max(2000, Math.min(c.maxBars || 50000, +$('srBars').value || 20000)), criteria, holdCriteria: holdC, devShare: +pick('dev') || undefined, want: +pick('want'), cross: $('srCrossOn').checked ? $('srCross').value : '', crossPf: +$('srCrossPf').value || undefined, telegram: $('srTg').checked };
    if (!body.task) { $('srTask').focus(); return; }
    $('srGo').disabled = true;
    const r = await post('/api/search/start', body);
    if (!r.ok) { $('srGo').disabled = false; log('Автопоиск: ' + r.error, 'error'); alertIn(box, r.error); box.querySelector('.sr-err').scrollIntoView({ block: 'center' }); return; }
    close(); log(`Автопоиск запущен: ${body.task}`); open(r.search.id);
  };
}
function alertIn(box, text) { let e = box.querySelector('.sr-err'); if (!e) { e = document.createElement('div'); e.className = 'sr-err'; box.querySelector('.modal-actions').before(e); } e.textContent = text; }

// ── progress screen ──
function panel() {
  let p = $('srPanel'); if (p) return p;
  p = document.createElement('div'); p.id = 'srPanel'; p.className = 'sr-panel hidden';
  p.innerHTML = '<div class="sr-box"><div class="sr-head"><b id="srTitle"></b><div class="spacer"></div><span id="srBtns"></span><button class="tb-btn icon" id="srClose" title="Закрыть (поиск продолжится)">✕</button></div><div id="srBody" class="sr-body"></div></div>';
  document.body.appendChild(p);
  $('srClose').onclick = () => { p.classList.add('hidden'); cur = null; };
  p.addEventListener('click', e => { if (e.target === p) { p.classList.add('hidden'); cur = null; } });
  return p;
}
const whyTxt = s => T(WHY[s.stopReason === 'passed' && s.want > 1 ? 'found' : s.stopReason] || s.stopReason || '');
const STATE = { starting: 'запускается', running: 'идёт', stopping: 'останавливается', paused: 'на паузе (приложение перезапускалось)', limit: 'пауза: лимит подписки', stopped: 'остановлен', done: 'закончен', error: 'ошибка' };
const WHY = { passed: 'найдена стратегия, прошедшая всё', found: 'найдено столько, сколько просили', attempts: 'исчерпан лимит попыток', time: 'исчерпано время', user: 'остановлен вами', idle: 'Panda перестала присылать попытки', error: 'ошибка', limit: 'лимит подписки Claude' };
function eqSvg(a) {
  const dev = a.eqDev || [], hold = a.eqHold || []; if (dev.length + hold.length < 2) return '';
  const off = dev.length ? dev[dev.length - 1][1] : 0, pts = [...dev.map(p => [p[0], p[1], 0]), ...hold.map(p => [p[0], p[1] + off, 1])];
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1, lo = Math.min(0, ...pts.map(p => p[1])), hi = Math.max(0, ...pts.map(p => p[1])), W = 300, H = 70;
  const X = t => ((t - t0) / Math.max(1, t1 - t0)) * W, Y = v => H - 4 - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - 8);
  const line = arr => arr.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const bx = hold.length ? X(hold[0][0]) : W;
  return `<svg class="sr-eq" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect x="${bx}" y="0" width="${W - bx}" height="${H}" fill="rgba(41,98,255,.08)"/><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="#3a3d44" stroke-dasharray="3 3"/>
    <path d="${line(pts.filter(p => !p[2]))}" stroke="#8b8e96" fill="none" stroke-width="1.4"/><path d="${line(pts.filter((p, i) => p[2] || (i === dev.length - 1)))}" stroke="#2962ff" fill="none" stroke-width="1.6"/>
    <line x1="${bx}" x2="${bx}" y1="0" y2="${H}" stroke="#2962ff" stroke-dasharray="2 2"/></svg>`;
}
// results by market regime (bar before entry): development, and the held-out part once it was opened
const REG_DIMS = [['trend', 'Тренд / флэт'], ['vol', 'Волатильность'], ['sess', 'Сессия (UTC)']];
function regTable(a) {
  const D = a.regDev, H = a.regHold; if (!D) return '';
  const cell = c => (c && c.n ? `<td>${c.n}</td><td>${c.win == null ? '—' : n2(c.win, 0) + '%'}</td><td>${c.pf === 'inf' ? '∞' : c.pf == null ? '—' : n2(c.pf)}</td><td class="${c.net > 0 ? 'pos' : c.net < 0 ? 'neg' : ''}">${n2(c.net)}</td>` : '<td>0</td><td></td><td></td><td></td>');
  const rows = REG_DIMS.map(([dim, title]) => `<tr><td colspan="${H ? 9 : 5}" class="muted">${esc(T(title))}</td></tr>` + Object.keys(D[dim] || {}).map(k => `<tr><td>${esc(T(k))}</td>${cell(D[dim][k])}${H ? cell(H[dim] && H[dim][k]) : ''}</tr>`).join('')).join('');
  return `<details class="sr-reg"><summary>${esc(T('По режимам рынка'))}</summary><table class="vd-tbl sr-mt"><tr><th></th><th colspan="4">${esc(T('Разработка'))}</th>${H ? `<th colspan="4">${esc(T('Отложенные'))}</th>` : ''}</tr>
    <tr><th></th>${`<th>${esc(T('Сделок'))}</th><th>${esc(T('Винрейт'))}</th><th>PF</th><th>Net</th>`.repeat(H ? 2 : 1)}</tr>${rows}</table>
    <div class="muted sr-hint">${esc(T('Режим — по бару перед входом: тренд/флэт — эффективность цены за 20 баров выше/ниже своей медианы за 500 баров; волатильность — место ATR среди 500 прошлых баров (треть).'))}</div></details>`;
}
// every criterion of the plan with its value on both parts
function critTable(a) {
  const D = a.gates || [], H = a.holdGates || []; if (!D.length || !D.some(g => g.got)) return '';
  const cell = g => (!g ? '<td class="muted">—</td>' : `<td class="${g.na ? 'muted' : g.ok ? 'pos' : 'neg'}">${g.na ? esc(T('мало истории')) : `${g.ok ? '✓' : '✗'} ${esc(g.got ?? g.text)}${g.lim ? ` <span class="muted">${esc(g.lim)}</span>` : ''}`}</td>`);
  const keys = [...new Set([...D, ...H].map(g => g.k))];
  return `<details class="sr-reg sr-ct"><summary>${esc(T('Все критерии плана'))}: ${keys.length}</summary><table class="vd-tbl sr-mt"><tr><th></th><th>${esc(T('Разработка'))}</th><th>${esc(T('Отложенные'))}</th></tr>
    ${keys.map(k => `<tr><td>${esc(critName(k))}</td>${cell(D.find(g => g.k === k))}${cell(H.find(g => g.k === k))}</tr>`).join('')}</table></details>`;
}
function card(v, a) {
  // a.final = the gates of «proven»; searches made before them keep the verdict of the full validation
  const val = a.validation, verdict = a.final ? (a.passed ? 'Доказана' : 'Кандидат, не доказано') : val ? val.verdict.title : (a.stage === 'hold-pass' ? 'полная проверка идёт…' : '');
  const cls = a.passed ? 'pos' : a.final ? '' : val ? 'neg' : '';
  return `<div class="sr-card"><div class="sr-card-h"><b data-noi18n>#${a.n} ${esc(a.title)}</b><span class="sr-badge ${cls}">${esc(T(verdict))}</span></div>
    <div class="muted" data-noi18n>${esc(a.logic || '')}</div>${eqSvg(a)}
    <div class="sr-eq-l"><span>${esc(T('Разработка'))}</span><span>${esc(T('Отложенные'))} ${Math.round((1 - v.devShare) * 100)}%</span></div>
    ${a.inputs && Object.keys(a.inputs).length ? `<div class="muted sr-hint" data-noi18n>${esc(Object.entries(a.inputs).map(([k, x]) => `${k} = ${x}`).join(', '))}</div>` : ''}
    <table class="vd-tbl sr-mt"><tr><th></th><th>${esc(T('Сделок'))}</th><th>${esc(T('Винрейт'))}</th><th>PF</th><th>${esc(T('Ср. выигрыш'))}</th><th>${esc(T('Ср. убыток'))}</th><th>${esc(T('На сделку'))}</th><th>${esc(T('Худшая'))}</th><th>DD</th></tr>
      ${[['Разработка', a.dev], ['Отложенные', a.hold]].filter(x => x[1]).map(([l, m]) => `<tr><td>${esc(T(l))}</td><td>${m.n}</td><td>${n2(m.win, 1)}%</td><td>${n2(m.pf)}</td><td>${n2(m.avgWin)}</td><td>${n2(m.avgLoss)}</td><td title="${esc(T('в R = в средних убытках'))}">${n2(m.expectancy)} (${n2(m.expR)}R)</td><td>${n2(m.worst)}</td><td>${n2(m.ddPct, 1)}%</td></tr>`).join('')}</table>
    ${a.similar ? `<div class="muted sr-hint">${esc(T('Входы почти те же, что у'))} <span data-noi18n>#${a.similar}</span>: ${esc(T('отдельной стратегией не считается.'))}</div>` : ''}
    ${a.final ? `<ul class="sr-gates" data-noi18n>${a.final.map(g => `<li class="${g.ok ? 'pos' : 'neg'}">${g.ok ? '✓' : '✗'} <span>${esc(g.text)}</span></li>`).join('')}</ul>` : val && a.passed ? `<div class="muted sr-hint">${esc(T('Проверена по прежним правилам: PBO и Deflated Sharpe тогда не были обязательны.'))}</div>` : ''}
    ${a.cross && a.cross.length ? `<div class="muted sr-hint" data-noi18n>${esc(T('Другие рынки'))}: ${a.cross.map(r => `${esc(r.symbol)} ${r.ok ? '✓' : '✗'} PF ${n2(r.pf)}, ${r.n} ${esc(T('сделок'))}`).join(' · ')}</div>` : ''}
    ${critTable(a)}${regTable(a)}
    ${val && !a.final ? `<div class="muted sr-hint" data-noi18n>${esc(T('Регион'))} Sharpe ${n2(val.regionMean)} ± ${n2(val.regionSE)} · ${esc(T('с поправкой на'))} ${val.trials} ${esc(T('испытаний'))}: ${n2(val.dsr)}${val.cpcv ? ` · CPCV ${n2(val.cpcv.median)}, PBO ${n2(val.cpcv.pbo * 100, 0)}%` : ''}</div>` : ''}
    <div class="sr-card-b">${val ? `<button class="ind-btn sr-rep" data-n="${a.n}">${esc(T('Открыть отчёт'))}</button>` : ''}<button class="ind-btn sr-add" data-n="${a.n}">${esc(T('На график'))}</button></div></div>`;
}
// profit factor of every attempt: hollow = development part, filled = held-out part (only where it was opened), the line between = what was lost
const PF_CAP = 3, pfNum = m => (!m ? null : m.pf === 'inf' ? PF_CAP : m.pf);
function pfChart(v) {
  const A = v.attempts.filter(a => pfNum(a.dev) !== null && a.stage !== 'dup'); if (A.length < 2) return '';
  const W = 700, H = 190, L = 34, B = 22, top = 10, last = Math.max(...A.map(a => a.n)), hi = Math.min(PF_CAP, Math.max(1.6, ...A.flatMap(a => [pfNum(a.dev), pfNum(a.hold) || 0])) * 1.05);
  const X = n => L + 12 + (last > 1 ? (n - 1) / (last - 1) : 0.5) * (W - L - 24), Y = p => H - B - Math.min(p, hi) / hi * (H - B - top), step = hi > 2 ? 1 : 0.5, r = last > 80 ? 3 : 4;
  let g = ''; for (let p = 0; p <= hi + 1e-9; p += step) g += `<line x1="${L}" x2="${W}" y1="${Y(p)}" y2="${Y(p)}" class="${p === 1 ? 'one' : 'gr'}"/><text x="${L - 6}" y="${Y(p) + 4}" text-anchor="end">${p === PF_CAP ? "≥" : ""}${p}</text>`;
  const every = Math.max(1, Math.ceil(last / 8)); for (let n = 1; n <= last; n += every) g += `<text x="${X(n)}" y="${H - 5}" text-anchor="middle">${n}</text>`;
  const w = Math.max(6, (W - L - 24) / Math.max(1, last - 1)), info = a => `#${a.n} ${a.title}: ${T('Разработка')} ${n2(a.dev.pf)}${a.hold ? ` → ${T('Отложенные')} ${n2(a.hold.pf)}` : `, ${T('отложенные не открывались')}`}`;
  const pts = A.map(a => { const x = X(a.n), d = Y(pfNum(a.dev)), h = pfNum(a.hold); return `<g data-i="${esc(info(a))}"><rect x="${x - w / 2}" y="0" width="${w}" height="${H - B}" fill="transparent"/>${h !== null ? `<line x1="${x}" x2="${x}" y1="${d}" y2="${Y(h)}" class="ln"/>` : ''}<circle cx="${x}" cy="${d}" r="${r}" class="dv"/>${h !== null ? `<circle cx="${x}" cy="${Y(h)}" r="${r + 0.5}" class="hd"/>` : ''}</g>`; }).join('');
  return `<div class="ind-grp">${esc(T('Профит-фактор попыток: разработка и отложенные'))}</div><div class="sr-pf"><div class="sr-pf-l"><span><i class="dv"></i>${esc(T('Разработка'))}</span><span><i class="hd"></i>${esc(T('Отложенные (где открывались)'))}</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T('Профит-фактор попыток: разработка и отложенные'))}">${g}${pts}</svg><div class="muted sr-hint" id="srPfInfo" data-noi18n>${esc(T('Наведите или нажмите на точку. Чем ниже закрашенная точка под пустой, тем больше результат держался на подгонке.'))}</div></div>`;
}
const STEP = { 'dev-fail': 'Критерии на разработке', dup: 'Копия прошлой попытки', repaint: 'Перерисовка', 'cross-fail': 'Другие рынки', 'hold-fail': 'Отложенные данные', 'hold-spent': 'Отложенные данные уже открыты 5 раз', final: 'Финал: не доказано', error: 'Ошибка скрипта' };
const FINAL = { report: 'полная проверка', dsr: 'Deflated Sharpe', pbo: 'PBO поиска', cpcv: 'CPCV' };
function whyTable(v) {
  if (!v.why || !v.why.length) return '';
  const order = Object.keys(STEP), key = (st, k) => (!k ? '' : st === 'final' ? T(FINAL[k] || k) : critName(k));
  const by = {}; for (const [st, k, n] of v.why) (by[st] ||= []).push([key(st, k), n]);
  return `<div class="ind-grp">${esc(T('Почему отклонены'))}</div><table class="vd-tbl sr-why">${order.filter(st => by[st]).map(st => `<tr><td>${esc(T(STEP[st]))}</td><td data-noi18n>${by[st].map(([l, n]) => (l ? `${esc(l)}: ${n}` : n)).join(' · ')}</td></tr>`).join('')}</table>`;
}
function render(v) {
  $('srTitle').innerHTML = `${esc(T('Автопоиск'))} <span class="muted" data-noi18n>${esc(v.symbol)} ${esc(v.interval)} · ${esc(v.broker || '')}</span>`;
  const run = ['running', 'starting', 'stopping'].includes(v.state);
  $('srBtns').innerHTML = (run ? `<button class="ind-btn" id="srStopB">${esc(T('Остановить'))}</button>` : '')
    + (['paused', 'limit', 'stopped', 'error'].includes(v.state) ? `<button class="ind-btn" id="srResB">${esc(T('Продолжить'))}</button>` : '')
    + (!run ? `<button class="ind-btn" id="srDelB">${esc(T('Удалить'))}</button>` : '') + `<button class="ind-btn" id="srAllB">${esc(T('Все автопоиски'))}</button>`;
  const f = v.funnel, pct = Math.min(100, v.elapsedMs / (v.limits.minutes * 60000) * 100);
  const fails = v.why ? '' : Object.entries(v.failBy).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${esc(critName(k))}: ${c}`).join(' · ');
  const best = v.attempts.filter(a => a.holdPass).sort((a, b) => (b.passed - a.passed) || (b.score - a.score));
  const crit = Object.entries(v.criteria).map(([k, x]) => { const d = critOf(k); return `${critName(k)}${d && d.zero ? '' : ` ${d && d.dir === 'max' ? '≤' : '≥'} ${x}`}`; }).join(', ');
  $('srBody').innerHTML = `<div class="sr-task" data-noi18n>${esc(v.task)}</div>
    ${v.base || v.preset === 'winrate' ? `<div class="muted sr-hint">${v.base ? `${esc(T('Основа'))}: <b data-noi18n>${esc(v.base.name)}</b> · ` : ''}${v.preset === 'winrate' ? esc(T('цель: высокий винрейт, с проверкой стопа и ожидания')) : ''} · ${esc(T('испытаний'))}: <span data-noi18n>${v.trials}</span></div>` : ''}
    <div class="muted sr-hint">${esc(T('Состояние'))}: <b>${esc(T(STATE[v.state] || v.state))}</b>${v.stopReason ? ` — ${esc(whyTxt(v))}` : ''}${v.note ? `<br><span class="neg" data-noi18n>${esc(v.note)}</span>` : ''}</div>
    <div class="sr-stats"><div><span>${esc(T('Попытки'))}</span><b>${f.attempts} / ${v.limits.attempts}</b></div><div><span>${esc(T('Время'))}</span><b>${fmtDur(v.elapsedMs)} / ${fmtDur(v.limits.minutes * 60000)}</b><i style="width:${pct.toFixed(1)}%"></i></div>
      <div><span>${esc(T('Провалы'))}</span><b class="neg">${f.devFail + (f.dup || 0) + f.repaint + (f.crossFail || 0) + f.holdFail + f.errors}</b></div><div><span>${esc(T('Доказаны'))}</span><b class="pos">${f.passed}${v.want > 1 ? ` / ${v.want}` : ''}</b></div></div>
    <div class="sr-funnel">${[['Попытки', f.attempts], ['Критерии на разработке', f.devPass], ['Без перерисовки', f.devPass - f.repaint], ...(v.cross && v.cross.length ? [['Другие рынки', f.devPass - f.repaint - f.crossFail, ` (${v.cross.map(c => c.symbol || c.ask).join(', ')})`]] : []), ['Отложенные данные', f.holdPass, ` (${v.holdLooks}/${v.holdMax})`], ['Доказаны', f.passed + (f.similar || 0)]].map(([l, c, x], i, arr) => `<div class="sr-st"><div class="sr-bar" style="width:${arr[0][1] ? Math.max(2, c / arr[0][1] * 100) : 0}%"></div><span>${esc(T(l))}<span data-noi18n>${esc(x || '')}</span></span><b>${c}</b></div>`).join('')}</div>
    ${fails ? `<div class="muted sr-hint">${esc(T('Где отсеивались на разработке'))}: <span data-noi18n>${fails}</span></div>` : ''}
    ${pfChart(v)}${whyTable(v)}
    <div class="muted sr-hint">${esc(T('Критерии'))}: <span data-noi18n>${esc(crit)}</span>. ${esc(T('Данные'))}: <span data-noi18n>${v.bars ? `${v.bars.total} ${T('баров')}, ${T('издержки')}: ${esc(v.costsNote || '')}` : '…'}</span></div>
    ${best.length ? `<div class="ind-grp">${esc(T('Выдержали отложенные данные'))}</div><div class="sr-cards">${best.map(a => card(v, a)).join('')}</div>` : ''}
    ${(v.known || []).length ? `<div class="ind-grp">${esc(T('Похожее уже проверяли'))}</div><div class="sr-known">${v.known.map(k => `<button class="st-chatbtn" data-idea="${esc(k.id)}"><span data-noi18n>${esc(k.name)} · #${k.ns.slice(0, 6).join(', #')}${k.ns.length > 6 ? '…' : ''}</span> ${window.QLIdeas ? window.QLIdeas.badge(k.status) : ''}</button>`).join('')}</div>` : ''}
    <div class="ind-grp">${esc(T('Попытки'))}</div>
    <table class="vd-tbl sr-att"><tr><th>#</th><th>${esc(T('Стратегия'))}</th><th title="${esc(T('Разработка → отложенные'))}">PF</th><th>${esc(T('Результат'))}</th><th>${esc(T('Близость'))}</th></tr>
      ${v.attempts.slice().reverse().slice(0, 60).map(a => `<tr title="${esc(a.logic || '')}"><td>${a.n}</td><td data-noi18n>${esc(a.title)}${a.cellsN > 1 ? ` <span class="muted">×${a.cellsN}</span>` : ''}</td><td data-noi18n>${a.dev ? n2(a.dev.pf) : ''}${a.hold ? ` → ${n2(a.hold.pf)}` : ''}</td><td class="${a.passed ? 'pos' : a.holdPass || a.stage === 'dev-pass' ? '' : 'neg'}" data-noi18n>${esc(a.error ? T('ошибка') + ': ' + a.error : a.fail ? (a.final ? T('кандидат, не доказано') + ': ' : '') + a.fail : a.passed ? T('доказана') : T({ 'dev-pass': 'на проверке', 'hold-pass': 'отложенные ✓, полная проверка…', validated: 'полная проверка: перевес не подтвердился', running: 'считается…' }[a.stage] || a.stage))}</td><td>${a.score || ''}</td></tr>`).join('')}</table>
    <div class="ind-grp">Panda</div><div class="sr-feed" data-noi18n>${v.feed.slice().reverse().map(x => `<div><span class="muted">${new Date(x.t).toLocaleTimeString().slice(0, 5)}</span> ${esc(x.text)}</div>`).join('')}</div>`;
  const id = v.id;
  if ($('srStopB')) $('srStopB').onclick = async () => { await post(`/api/search/${id}/stop`, {}); refresh(); };
  if ($('srResB')) $('srResB').onclick = async () => { const r = await post(`/api/search/${id}/resume`, {}); if (!r.ok) log(r.error, 'error'); refresh(); };
  if ($('srDelB')) $('srDelB').onclick = async e => { if (!arm(e.currentTarget)) return; await post(`/api/search/${id}/delete`, {}); list(); };
  $('srAllB').onclick = () => list();
  $('srBody').querySelectorAll('.sr-pf g').forEach(g => { g.onpointerenter = g.onclick = () => { $('srPfInfo').textContent = g.dataset.i; }; });
  $('srBody').querySelectorAll('[data-idea]').forEach(b => b.onclick = () => window.QLIdeas && window.QLIdeas.open(b.dataset.idea));
  $('srBody').querySelectorAll('.sr-rep').forEach(b => b.onclick = async () => { const r = await fetch(`/api/search/${id}/report/${b.dataset.n}`).then(x => x.json()); if (r.ok && window.QLValidate) window.QLValidate.showReport(r.report, null); });
  $('srBody').querySelectorAll('.sr-add').forEach(b => b.onclick = async () => {
    const r = await fetch(`/api/search/${id}/code/${b.dataset.n}`).then(x => x.json()); if (!r.ok) return;
    if (S.symbol !== v.symbol || S.interval !== v.interval) await A.setChart(v.symbol, v.interval);
    const name = (r.code.match(/strategy\(\s*"([^"]+)"/) || [])[1] || `A${b.dataset.n}`;
    if (A.addStrategy) { $('srClose').click(); return A.addStrategy(name, r.code); } // the phone: the chart is another screen
    await window.QLCell.applyScript({ id: null }, name, r.code, null);
    log(`Автопоиск: #${b.dataset.n} на графике`); b.textContent = T('На графике ✓');
  });
}
async function refresh() {
  if (!cur) return;
  const r = await fetch(`/api/search/${cur}`).then(x => x.json()).catch(() => null);
  if (r && r.ok) { await catalog(); render(r.search); }
}
async function list() {
  cur = null; const c = await fetch('/api/search').then(x => x.json()).catch(() => null); if (!c || !c.ok) return; CAT = c;
  $('srTitle').textContent = T('Автопоиски');
  $('srBtns').innerHTML = `<button class="ind-btn" id="srNew">${esc(T('Новый автопоиск'))}</button>`;
  $('srNew').onclick = () => { $('srClose').click(); plan('', { symbol: S.symbol, interval: S.interval }, { chart: S.scripts || [] }); };
  $('srBody').innerHTML = c.searches.length ? `<table class="vd-tbl sr-att"><tr><th>${esc(T('Когда'))}</th><th>${esc(T('Задача'))}</th><th>${esc(T('Рынок'))}</th><th>${esc(T('Попытки'))}</th><th>${esc(T('Доказаны'))}</th><th>${esc(T('Состояние'))}</th></tr>
    ${c.searches.map(s => `<tr class="sr-open" data-id="${s.id}"><td>${new Date(s.created).toLocaleString().slice(0, 17)}</td><td data-noi18n>${esc(s.task.slice(0, 80))}</td><td data-noi18n>${esc(s.symbol)} ${esc(s.interval)}</td><td>${s.funnel.attempts}/${s.limits.attempts}</td><td>${s.funnel.passed}</td><td>${esc(T(STATE[s.state] || s.state))}</td></tr>`).join('')}</table>`
    : `<div class="ind-empty">${esc(T('Автопоисков пока нет. Выберите у Panda режим «Автопоиск» и опишите, что искать.'))}</div>`;
  $('srBody').querySelectorAll('.sr-open').forEach(r => r.onclick = () => open(r.dataset.id));
}
function open(id) {
  panel().classList.remove('hidden');
  if (!id) return list();
  cur = id; refresh();
}

// topbar chip while a search runs + a toast when one ends (checked every 5 s; every 2 s while the screen is open)
function chip() {
  let c = $('srChip'); if (c) return c;
  const anchor = $('dataStatus'); if (!anchor) return null;
  c = document.createElement('button'); c.id = 'srChip'; c.className = 'tb-btn sr-chip-top hidden'; c.onclick = () => open(c.dataset.id || null);
  anchor.before(c); return c;
}
async function tick() {
  if (document.hidden && !document.getElementById('dataStatus')) return; // the phone in the pocket
  let c; try { c = await fetch('/api/search').then(x => x.json()); } catch { return; }
  if (!c.ok) return; // not signed in yet
  CAT = c; const runs = c.searches.filter(s => ['running', 'starting', 'stopping'].includes(s.state)), ch = chip();
  if (ch) { ch.classList.toggle('hidden', !runs.length); if (runs.length) { ch.dataset.id = runs[0].id; ch.innerHTML = `🔎 <span data-noi18n>${runs[0].funnel.attempts}/${runs[0].limits.attempts}${runs[0].funnel.passed ? ' · ✓' + runs[0].funnel.passed : ''}</span>`; ch.title = T('Автопоиск идёт — открыть'); } }
  for (const s of c.searches) {
    const was = lastStates.get(s.id); lastStates.set(s.id, s.state);
    if (was && ['running', 'stopping'].includes(was) && !['running', 'stopping'].includes(s.state)) toastEnd(s);
  }
  if (cur && $('srPanel') && !$('srPanel').classList.contains('hidden')) refresh();
}
function toastEnd(s) {
  if (cur === s.id && !$('dataStatus')) return; // on the phone the open screen already says it
  let host = document.querySelector('.wt-toasts'); if (!host) { host = document.createElement('div'); host.className = 'wt-toasts'; document.body.appendChild(host); }
  const d = document.createElement('div'); d.className = 'wt-toast';
  d.innerHTML = `<div class="wt-row"><b>${esc(T('Автопоиск закончен'))}</b><div class="spacer"></div><button>✕</button></div><div class="wt-meta" data-noi18n>${esc(s.symbol)} ${esc(s.interval)} · ${esc(whyTxt(s))}</div><div class="wt-hit">${esc(T('Попыток'))} ${s.funnel.attempts}, ${esc(T('доказаны'))}: ${s.funnel.passed}</div>`;
  d.querySelector('button').onclick = e => { e.stopPropagation(); d.remove(); };
  d.onclick = () => { open(s.id); d.remove(); };
  host.prepend(d);
}
tick(); setInterval(() => tick(), 5000);
window.QLSearch = { plan, open, list };
})();
