// Pandich Lab — «Дейтрейдеры»: screen of the day-trading office (pixel office + markets + plan, size and risk check of every setup +
// account + journal) and the dialog with its rules. The server runs the office without the browser; this screen shows it and changes
// its settings. The rules are a port of day-trader-skill (MIT, Jake Schincariol): see daytrade.mjs.
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { esc } = A;
  const OF = window.QLDayOffice; if (!OF) return;
  const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const $ = id => document.getElementById(id);
  const api = (p, b) => fetch(p, b === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(e => ({ ok: false, error: String(e.message || e) }));
  const f2 = (x, d = 2) => (Number.isFinite(x) ? (+x).toFixed(d) : '—');
  const money = x => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(2)}` : '—');
  const hms = t => new Date(t).toTimeString().slice(0, 8);
  const utc = t => (t ? new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ') : '—');
  const pct = x => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
  const STATE_TXT = { running: 'работает', paused: 'на паузе' };
  const ST_TXT = { waiting: 'ждёт', triggered: 'сработал', expired: 'истёк', 'no-data': 'нет данных' };
  const WHY = { stop: 'стоп', target: 'цель', flat: 'время', manual: 'вручную', eod: 'конец дня' };
  const PIPE = OF.AGENTS;

  const panel = document.createElement('div');
  panel.id = 'dtPanel'; panel.className = 'dk-panel dt-panel hidden';
  panel.innerHTML = `
    <div class="dk-head">
      <span class="dk-title"><b>Дейтрейдеры</b></span>
      <span id="dtState" class="dk-chip"></span><span class="dk-chip m-paper">Бумажный счёт</span><span id="dtClock" class="dk-chip" data-noi18n></span>
      <span id="dtErr" class="dk-err hidden" data-noi18n></span>
      <div class="spacer"></div>
      <button class="st-btn" id="dtRun"></button>
      <button class="st-btn" id="dtSet">Правила офиса</button>
      <button class="st-btn" id="dtReset" title="Начать бумажный счёт заново">Сбросить счёт</button>
      <button class="lib-x" id="dtX" title="Закрыть (Esc)">✕</button>
    </div>
    <div class="dk-body">
      <div class="dk-main">
        <div class="dk-stats" id="dtStats"></div>
        <div class="dk-card dt-wide hidden" id="dtTickets"></div>
        <div class="dk-team dt-team" id="dtTeam"></div>
        <div id="dtOffice" class="dk-stage"></div>
        <div class="dk-card dt-wide"><div class="dk-ch"><b>Рынки</b><span class="spacer"></span><span class="muted dk-small">Пробой диапазона открытия Нью-Йорка, только покупка, один вход на рынок в день</span></div><div id="dtMk"></div></div>
        <div class="dk-card dt-wide"><div class="dk-ch"><b>Сетапы</b><span class="spacer"></span><span class="muted dk-small" id="dtSuN" data-noi18n></span></div><div id="dtSu"></div></div>
        <div class="dk-card dt-wide"><div class="dk-ch"><b>Журнал офиса</b><span class="spacer"></span><select id="dtFilt" class="dk-filt"></select></div><div id="dtLog" class="dk-log"></div></div>
      </div>
      <aside class="dk-side">
        <div class="dk-card" id="dtAcc"></div>
        <div class="dk-card"><div class="dk-ch"><b>Позиции</b><span class="spacer"></span><span class="muted" id="dtPosN" data-noi18n></span></div><div id="dtPos"></div></div>
        <div class="dk-card" id="dtTm"></div>
        <div class="dk-card"><div class="dk-ch"><b>Закрытые сделки</b></div><div id="dtClosed"></div></div>
        <div class="dk-card"><div class="dk-ch"><b>Новости по рынкам офиса</b></div><div id="dtNews"></div></div>
        <div class="dk-card"><div class="dk-ch"><b>Аналитик отчётов</b></div><div id="dtAn"></div></div>
        <div class="dk-card"><div class="dk-ch"><b>Трекер Пелоси</b></div><div id="dtPel"></div></div>
        <div class="muted dk-small dt-credit">Правила офиса перенесены из открытого проекта day-trader-skill (MIT, Jake Schincariol). Это учебный бумажный счёт, а не совет по инвестициям.</div>
      </aside>
    </div>`;
  document.body.appendChild(panel);
  const filt = $('dtFilt');
  filt.innerHTML = `<option value="all">Все агенты</option><option value="trades">Только решения и сделки</option>${OF.AGENTS.map(a => `<option value="${a}">${OF.NAMES[a]}</option>`).join('')}`;

  let view = null, office = null, es = null, refreshT = null, chartT = null, chartK = null, chartAt = 0, fullT = null, filter = 'all';
  const openSu = new Set();
  const isOpen = () => !panel.classList.contains('hidden');
  const dOf = m => (m && Number.isFinite(m.digits) ? m.digits : 2);
  const px = (m, v) => (Number.isFinite(v) ? v.toFixed(dOf(m)) : '—');
  const mkBy = s => (view && view.markets.find(m => m.symbol === s)) || null;

  async function open() {
    if (window.QLDesk && $('dkPanel') && !$('dkPanel').classList.contains('hidden')) window.QLDesk.close();
    panel.classList.remove('hidden');
    if (!office) office = OF.mount($('dtOffice'));
    await full(); connect();
    clearInterval(refreshT); refreshT = setInterval(() => { if (isOpen()) full(); }, 20000);
    chartK = null; clearInterval(chartT); chartT = setInterval(loadChart, 5000); loadChart();
  }
  function close() {
    panel.classList.add('hidden');
    if (es) { es.close(); es = null; }
    clearInterval(refreshT); refreshT = null; clearInterval(chartT); chartT = null;
    if (office) { office.destroy(); office = null; }
  }
  $('dtX').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !document.querySelector('.ind-ov')) close(); });
  filt.onchange = () => { filter = filt.value; renderLog(); };

  // the wall screen shows the market with an open position, else the one that triggered last, else the markets in turn
  async function loadChart() {
    if (!view || !office || !isOpen()) return;
    const keys = view.cfg.markets; if (!keys.length) return;
    const pos = view.positions[0], su = view.setups[0];
    let k = pos ? pos.symbol : su && Date.now() / 1000 - su.t < 900 ? su.symbol : null;
    if (!k || !keys.includes(k)) { if (!chartK || !keys.includes(chartK) || Date.now() - chartAt > 15000) { chartK = keys[(keys.indexOf(chartK) + 1) % keys.length]; chartAt = Date.now(); } k = chartK; }
    const r = await api(`/api/dayoffice/chart?symbol=${encodeURIComponent(k)}`);
    if (r.ok && office) office.setChart(r);
  }
  const later = () => { clearTimeout(fullT); fullT = setTimeout(() => { full().then(loadChart); }, 700); };
  function apply(v) {
    view = v;
    head(); stats(); team(); acc(); tickets(); markets(); positions(); tmCard(); closed(); news(); analyst(); pelosi(); setups(); renderLog();
    if (office) { office.setAgents(v.agents); office.setBoard({ equity: v.account.equity, day: v.day }); }
  }
  async function full() { const r = await api('/api/dayoffice'); if (r.ok) apply(r.office); }
  function connect() {
    if (es) es.close();
    es = new EventSource('/api/dayoffice/stream');
    es.addEventListener('step', e => {
      const ev = JSON.parse(e.data);
      if (office) office.step(ev);
      if (!view) return;
      if (ev.agent && !ev.quiet) { view.agents[ev.agent] = { state: ev.state, text: ev.text, t: ev.t }; team(); }
      if (!ev.quiet) { view.log.push(ev); if (view.log.length > 400) view.log.shift(); renderLog(); if (ev.sid || ev.kind) later(); }
    });
    es.addEventListener('state', e => { const v = JSON.parse(e.data); if (isOpen()) apply(v); });
    es.addEventListener('trade', e => { const x = JSON.parse(e.data); if (office) office.trade(x.kind, x.trade); later(); });
  }

  function head() {
    const v = view, c = v.clock;
    $('dtState').textContent = T(STATE_TXT[v.state] || v.state); $('dtState').className = `dk-chip ${v.state === 'running' ? 'ok' : 'na'}`;
    $('dtRun').textContent = T(v.state === 'running' ? '⏸ Пауза' : '▶ Запустить офис');
    $('dtClock').textContent = `${T('Нью-Йорк')} ${c.time} · ${c.open ? T('сессия открыта до {0}').replace('{0}', c.closes) : c.trading && !c.next ? T('до открытия в 9:30') : T('NYSE закрыта, следующая сессия {0}').replace('{0}', c.next || c.date)}`;
    $('dtClock').className = `dk-chip ${c.open ? 'ok' : ''}`;
    $('dtErr').classList.toggle('hidden', !v.lastError); $('dtErr').textContent = v.lastError || '';
  }
  $('dtRun').onclick = async () => { if (!view) return; const r = await api(`/api/dayoffice/${view.state === 'running' ? 'pause' : 'start'}`, {}); if (!r.ok) return alert(r.error); apply(r.office); };
  $('dtReset').onclick = async () => {
    if (!view) return;
    if (!confirm(T('Начать бумажный счёт заново? Позиции, сделки и журнал офиса удалятся, правила останутся.'))) return;
    const r = await api('/api/dayoffice/reset', {}); if (!r.ok) return alert(r.error); apply(r.office);
  };
  $('dtSet').onclick = () => { if (view) setup(); };

  function stats() {
    const v = view, a = v.account, d = v.day, st = v.stats || {};
    const cell = (l, val, sub, cls = '') => `<div class="dk-stat"><span class="muted">${l}</span><b class="${cls}" data-noi18n>${val}</b><span class="muted dk-small">${sub}</span></div>`;
    $('dtStats').innerHTML =
      cell(T('Счёт'), `${f2(a.equity)} <small>USD</small>`, `${T('Старт')} <span data-noi18n>${f2(a.start)}</span>`) +
      cell(T('Сегодня'), money(d.pnl), `${T('Входов сегодня')} <span data-noi18n>${d.entries} / ${d.maxEntries}</span>`, d.pnl > 0 ? 'pos' : d.pnl < 0 ? 'neg' : '') +
      cell(T('Риск дня'), `${f2(d.atRisk)} <small>/ ${f2(d.maxDaily, 0)} USD</small>`, T('худший случай: все входы дня закрыты по стопу'), d.maxDaily > 0 && d.atRisk >= d.maxDaily ? 'neg' : '') +
      cell(T('Сделок'), String(st.n ?? 0), `PF <span data-noi18n>${st.pf ?? '—'}</span>${st.win !== null && st.win !== undefined ? ` · ${T('винрейт')} <span data-noi18n>${st.win}%</span>` : ''}${st.avgR !== null && st.avgR !== undefined ? ` · <span data-noi18n>${st.avgR >= 0 ? '+' : ''}${st.avgR}R</span>` : ''}`);
  }
  function team() {
    const ag = (view && view.agents) || {};
    $('dtTeam').innerHTML = PIPE.map(a => { const x = ag[a] || {}; return `<button class="dk-tile s-${x.state || 'none'}" data-a="${a}" style="--c:${OF.ACC[a]}" title="${esc(x.text ? T(x.text) : '')}"><i></i><b>${OF.NAMES[a]}</b><span data-noi18n>${esc(x.text ? T(x.text) : '—')}</span></button>`; }).join('');
    $('dtTeam').querySelectorAll('.dk-tile').forEach(el => el.onclick = () => { filter = el.dataset.a; filt.value = filter; renderLog(); $('dtLog').scrollIntoView({ block: 'nearest' }); });
  }
  function spark(curve, start) {
    if (!curve || curve.length < 2) return '';
    const v = curve.map(c => c[1]), lo = Math.min(...v, start), hi = Math.max(...v, start), sp = hi - lo || 1, Wd = 340, Hd = 54;
    const X = i => (i / (v.length - 1) * Wd).toFixed(1), Y = x => (Hd - 3 - (x - lo) / sp * (Hd - 6)).toFixed(1), col = v[v.length - 1] >= start ? '#3ddc84' : '#ef5350';
    const pts = v.map((x, i) => `${X(i)},${Y(x)}`).join(' ');
    return `<div class="dk-spark"><svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none"><line x1="0" x2="${Wd}" y1="${Y(start)}" y2="${Y(start)}" stroke="#5d606b" stroke-dasharray="3 3" stroke-width="1"/><polygon points="0,${Hd} ${pts} ${Wd},${Hd}" fill="${col}" opacity=".12"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg></div>`;
  }
  function acc() {
    const v = view, a = v.account, c = v.cfg, ret = a.start ? (a.equity / a.start - 1) * 100 : null;
    $('dtAcc').innerHTML = `
      <div class="dk-acc-top"><div><div class="muted">${T('Эквити')}</div><div class="dk-big" data-noi18n>${f2(a.equity)} <small>USD</small></div></div>
        <div class="dk-acc-r"><div class="muted">${T('Сегодня')}</div><div class="dk-mid ${v.day.pnl > 0 ? 'pos' : v.day.pnl < 0 ? 'neg' : ''}" data-noi18n>${money(v.day.pnl)}</div></div></div>
      ${spark(v.equity, a.start)}
      <div class="dk-kv">
        <span>${T('Старт')}</span><b data-noi18n>${f2(a.start)}${ret !== null ? ` <i class="${ret >= 0 ? 'pos' : 'neg'}">${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%</i>` : ''}</b>
        <span>${T('Свободно')}</span><b data-noi18n>${f2(a.cash)}</b>
        <span>${T('Убыток на сделку, не больше')}</span><b data-noi18n>${f2(c.max_loss_per_trade_usd, 0)} USD</b>
        <span>${T('Убыток в день, не больше')}</span><b data-noi18n>${f2(c.max_daily_loss_usd, 0)} USD</b>
        <span>${T('Цель и стоп')}</span><b data-noi18n>${esc(c.target)} · ${esc(c.stop)}</b>
        <span>${T('Окно входов, Нью-Йорк')}</span><b data-noi18n>${esc(c.no_entries_before || '9:30')}–${esc(c.no_entries_after || '16:00')}</b>
        <span>${T('Закрыть всё до')}</span><b data-noi18n>${esc(c.flat_by)}</b>
        <span>${T('Плечо')}</span><b>${T(c.allow_margin ? 'разрешено' : 'нет')}</b>
        <span>${T('Подтверждение ордера')}</span><b>${T(c.confirm === 'manual' ? 'вручную («да»)' : 'авто (бумага)')}</b>
      </div>${v.mock ? `<div class="dk-tag-bad">${T('демо-данные (MOCK)')}</div>` : ''}`;
  }
  // an order ticket that waits for the user's "yes" (the broker skill never sends an order without it; here: only with manual confirmation)
  function tickets() {
    const L = view.tickets || [], el = $('dtTickets');
    el.classList.toggle('hidden', !L.length); if (!L.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="dk-ch"><b>${T('Ордер ждёт вашего «да»')}</b></div>` + L.map(t => { const m = mkBy(t.symbol), o = t.order; return `<div class="dt-ticket"><div><b data-noi18n>${esc(t.symbol)}</b> <span data-noi18n>BUY ${esc(o.qty)}</span> · ${T('стоп')} <span data-noi18n>${esc(o.stop_loss_stop_price)}</span> · ${T('цель')} <span data-noi18n>${esc(o.take_profit_limit_price)}</span> · ${T('убыток на стопе')} <span data-noi18n>${f2(o.plan.max_loss)} USD</span><div class="muted dk-small">${esc(T(o.why))}. ${T('Риск-менеджер проверит ордер ещё раз в момент ответа. Тикет сгорает в {0} Нью-Йорка.').replace('{0}', (m && view.cfg.no_entries_after) || '15:30')}</div></div><div class="dk-row-btns"><button class="ind-btn pri" data-y="${t.id}">${T('Да, отправить')}</button><button class="ind-btn" data-n="${t.id}">${T('Нет')}</button></div></div>`; }).join('');
    el.querySelectorAll('[data-y],[data-n]').forEach(b => b.onclick = async () => { b.disabled = true; const r = await api(`/api/dayoffice/${b.dataset.y ? 'approve' : 'decline'}`, { id: b.dataset.y || b.dataset.n }); if (!r.ok) { b.disabled = false; return alert(r.error); } apply(r.office); });
  }
  function markets() {
    const L = view.markets, tag = { waiting: 'na', triggered: 'ok', expired: '', 'no-data': '' };
    const lim = s => (s && s.limits ? s.limits.map(l => `${T(l.name)}: ${l.units}${l.binds ? ' ◄' : ''}`).join('\n') : '');
    $('dtMk').innerHTML = L.length ? `<table class="dt-tbl"><thead><tr><th>${T('Рынок')}</th><th>${T('Цена')}</th><th>${T('Статус')}</th><th>${T('Диапазон открытия')}</th><th>${T('План')}</th><th>${T('Объём')}</th><th>${T('Риск-проверка')}</th><th>${T('Дневной график')}</th></tr></thead><tbody>${L.map(m => {
      const or = m.or, p = m.plan, s = m.sizing, r = m.risk, d = m.daily;
      return `<tr><td><b data-noi18n>${esc(m.symbol)}</b></td>
        <td data-noi18n>${px(m, m.price)}${Number.isFinite(m.chg) ? ` <i class="${m.chg >= 0 ? 'pos' : 'neg'}">${m.chg >= 0 ? '+' : ''}${m.chg.toFixed(2)}%</i>` : ''}</td>
        <td><span class="dk-chip ${tag[m.status] || ''}">${T(ST_TXT[m.status] || '—')}</span><div class="muted dk-small">${esc(T(m.error || m.note || m.reason || ''))}</div></td>
        <td data-noi18n>${or ? `${px(m, or.low)}–${px(m, or.high)}${or.complete ? '' : ' …'}` : '—'}</td>
        <td data-noi18n>${p ? `${px(m, p.entry)} → ${px(m, p.target)}<div class="muted dk-small">${T('стоп')} ${px(m, p.stop)} · ${esc(p.target_label || "")}</div>` : '—'}</td>
        <td data-noi18n title="${esc(lim(s))}">${s ? `${s.qty}<div class="muted dk-small">${esc(T(s.bound || ''))}${Number.isFinite(s.max_loss) ? ` · −${f2(s.max_loss)} USD` : ''}</div>` : '—'}</td>
        <td>${r ? `<span class="dk-chip ${r.verdict === 'PASS' ? 'ok' : 'bad'}" data-noi18n>${r.verdict === 'PASS' ? 'PASS' : 'BLOCK'}</span><div class="muted dk-small">${esc(T((r.reasons && r.reasons[0]) || ''))}</div>` : '—'}</td>
        <td>${d ? `<span data-noi18n>RSI ${d.rsi ?? '—'}</span><div class="muted dk-small">${(d.tags || []).map(x => esc(T(x))).join(', ') || T('сетапов нет')}</div>` : '—'}</td></tr>`; }).join('')}</tbody></table>` : `<div class="muted dk-small">${T('Рынков нет: добавьте их в правилах офиса.')}</div>`;
  }
  function positions() {
    const L = view.positions; $('dtPosN').textContent = L.length ? String(L.length) : '';
    $('dtPos').innerHTML = L.map(p => { const m = mkBy(p.symbol), pnl = Number.isFinite(p.last) ? (p.last - p.entry) * p.qty * p.valuePerUnit : null; return `<div class="dk-pos"><div class="dk-ch"><b data-noi18n>${esc(p.symbol)}</b><span class="dk-chip ok" data-noi18n>LONG ${p.qty}</span><span class="spacer"></span><b class="${pnl > 0 ? 'pos' : pnl < 0 ? 'neg' : ''}" data-noi18n>${money(pnl)}</b></div>
      <div class="dk-kv"><span>${T('Вход')}</span><b data-noi18n>${px(m, p.entry)} · ${utc(p.et)}</b><span>${T('Стоп')}</span><b data-noi18n>${px(m, p.sl)}</b><span>${T('Цель')}</span><b data-noi18n>${px(m, p.tp)}</b><span>${T('Убыток на стопе')}</span><b data-noi18n>${f2(p.max_loss)} USD</b><span>${T('Закрыть до')}</span><b data-noi18n>${esc(p.flat_by)} NY</b></div>
      <div class="dk-row-btns"><button class="dk-mini" data-close="${p.id}">${T('Закрыть вручную')}</button></div></div>`; }).join('') || `<div class="muted dk-small">${T('Открытых позиций нет.')}</div>`;
    $('dtPos').querySelectorAll('[data-close]').forEach(b => b.onclick = async () => { if (!confirm(T('Закрыть позицию по рынку?'))) return; const r = await api('/api/dayoffice/close', { id: b.dataset.close }); if (!r.ok) return alert(r.error); apply(r.office); });
  }
  // the Time Machine: the odds of the last plan. Three bars (target first / stop first / neither) and the same rule on the past sessions
  function tmCard() {
    const t = view.tm, el = $('dtTm');
    if (!t) { el.innerHTML = `<div class="dk-ch"><b>${T('Машина времени')}</b></div><div class="muted dk-small">${T('Появится после первого сработавшего сетапа: 10 000 повторов остатка сессии по барам прошлых дней и то же правило на истории.')}</div>`; return; }
    const m = mkBy(t.symbol), h = t.history || {}, bar = (l, v, c) => `<div class="dt-bar"><span>${l}</span><i><em style="width:${Math.max(1, Math.round((v || 0) * 100))}%;background:${c}"></em></i><b data-noi18n>${pct(v)}</b></div>`;
    el.innerHTML = `<div class="dk-ch"><b>${T('Машина времени')}</b><span class="spacer"></span><span class="muted dk-small" data-noi18n>${esc(t.symbol)} · ${hms(t.t)}</span></div>
      ${bar(T('цель первой'), t.p_target, '#3ddc84')}${bar(T('стоп первым'), t.p_stop, '#ef5350')}${bar(T('ни то ни другое'), t.p_neither, '#90a4ae')}
      <div class="dk-kv"><span>${T('Повторов')}</span><b data-noi18n>${(t.replays || 0).toLocaleString('ru-RU')} · seed ${t.seed}</b><span>${T('Прошлых сессий в выборке')}</span><b data-noi18n>${t.pool_sessions ?? '—'}</b><span>${T('Средний R в симуляции')}</span><b data-noi18n>${t.avg_R >= 0 ? '+' : ''}${t.avg_R ?? '—'}</b><span>${T('Медиана закрытия')}</span><b data-noi18n>${px(m, t.median_close)}</b>
        <span>${T('История: срабатываний')}</span><b data-noi18n>${h.triggered ?? 0} / ${h.sessions ?? '—'}</b><span>${T('Цель / стоп / без развязки')}</span><b data-noi18n>${h.target ?? 0} / ${h.stop ?? 0} / ${h.close ?? 0}</b><span>${T('Средний R на истории')}</span><b class="${h.avg_R > 0 ? 'pos' : h.avg_R < 0 ? 'neg' : ''}" data-noi18n>${h.avg_R === null || h.avg_R === undefined ? '—' : (h.avg_R >= 0 ? '+' : '') + h.avg_R}</b></div>
      <div class="dt-verdict">${esc(T(t.verdict || ''))}</div>${(t.notes || []).map(n => `<div class="muted dk-small">${esc(T(n))}</div>`).join('')}
      <div class="muted dk-small">${T('Это симуляция по прошлым барам, а не прогноз. На вход она не влияет: решают правила и лимиты.')}</div>`;
  }
  function closed() {
    const L = view.closed.slice(0, 30);
    $('dtClosed').innerHTML = L.length ? `<table class="dk-tbl dt-sm"><tbody>${L.map(c => { const m = mkBy(c.symbol); return `<tr><td data-noi18n>${utc(c.xt)}</td><td data-noi18n><b>${esc(c.symbol)}</b> ${c.qty}</td><td data-noi18n>${px(m, c.entry)} → ${px(m, c.exit)}</td><td>${T(WHY[c.why] || c.why)}</td><td class="${c.net > 0 ? 'pos' : c.net < 0 ? 'neg' : ''}" data-noi18n>${money(c.net)}${c.r === null ? '' : ` · ${c.r >= 0 ? '+' : ''}${c.r}R`}</td></tr>`; }).join('')}</tbody></table>` : `<div class="muted dk-small">${T('Сделок пока нет.')}</div>`;
  }
  function news() {
    const N = view.news, L = N.items.slice(0, 12);
    $('dtNews').innerHTML = (L.map(h => `<div class="dt-news"><span class="muted dk-small" data-noi18n>${utc(h.t)} · ${esc(h.symbols.join(', '))} · ${esc(h.source || '')}</span><div data-noi18n>${esc(h.title)}</div>${h.tags.length ? `<div class="dt-tags">${h.tags.map(t => `<span class="dk-chip na">${esc(T(t))}</span>`).join('')}</div>` : ''}</div>`).join('') || `<div class="muted dk-small">${T(view.mock ? 'В демо-режиме ленты не читаются.' : 'Свежих заголовков по рынкам офиса нет.')}</div>`) + `<div class="muted dk-small">${T('Заголовок это повод проверить, а не факт.')}</div>`;
  }
  function cot(c) {
    if (!c) return '';
    const sg = x => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(1)}`), R = c.rows || [], L = R.filter(r => Number.isFinite(r.net)), none = R.filter(r => r.none).map(r => r.symbol), day = d => String(d).slice(2).split('-').reverse().join('.');
    const row = r => `<tr title="${esc(T(r.group === 'metal' ? 'Фонды: группа Managed Money' : 'Фонды: группа Leveraged Funds'))}"><td data-noi18n><b>${esc(r.symbol)}</b>${r.cur ? ` ${esc(r.cur)}` : ''}</td><td data-noi18n>${sg(r.net)}%${r.managers === null ? '' : `<div class="muted dk-small">${T('управляющие')} ${sg(r.managers)}%</div>`}</td><td data-noi18n>${sg(r.dPrev)}<div class="muted dk-small">${T('за неделю')} ${sg(r.dWeek)}</div></td><td>${r.place === null ? `<span class="muted">${T(r.full ? 'мало данных' : 'история ещё не загружена')}</span>` : `<span data-noi18n>${r.place}</span>${r.extreme ? `<div><span class="dk-chip na">${T('крайность')}</span></div>` : ''}`}</td><td data-noi18n>${day(r.date)}<div class="muted dk-small" title="${esc(T('По расписанию CFTC, в праздники позже'))}">${T('выход')} ${day(r.released)}</div>${r.stale ? `<div class="dk-small dk-tag-bad">${T('устарел')}</div>` : ''}</td></tr>`;
    return (c.err ? `<div class="dk-tag-bad">${T('CFTC недоступна')}: <span data-noi18n>${esc(c.err)}</span></div>` : '')
      + (L.length ? `<table class="dk-tbl dt-sm" id="dtCot"><thead><tr><th>${T('Рынок')}</th><th>${T('Фонды')}</th><th title="${esc(T('К прошлому отчёту и к отчёту неделю назад, в процентных пунктах'))}">${T('Изменение')}</th><th>${T('За 3 года')}</th><th>${T('Позиции на')}</th></tr></thead><tbody>${L.map(row).join('')}</tbody></table>`
        : `<div class="muted dk-small">${T(view.mock ? 'В демо-режиме отчёты COT не читаются.' : view.state === 'running' ? 'Отчёт COT ещё не загружен.' : 'Отчёты COT загрузятся, когда офис работает.')}</div>`)
      + (none.length ? `<div class="muted dk-small">${T('Нет отчёта COT')}: <span data-noi18n>${esc(none.join(', '))}</span></div>` : '')
      + `<div class="muted dk-small">${T('COT, CFTC: чистая позиция фондов во фьючерсах, % открытого интереса. Место: 0 — самая низкая за 3 года, 100 — самая высокая. Выходит в среду и пятницу после 15:30 Нью-Йорка.')} ${L.some(r => r.inv) ? T('Для пар с долларом впереди знак перевёрнут.') : ''} <b>${T('Справка, не сигнал: на входы не влияет.')}</b></div>`;
  }
  function analyst() {
    const a = view.analyst, rows = Object.entries(a.rows || {});
    $('dtAn').innerHTML = cot(a.cot) + (a.note ? `<div class="muted dk-small">${esc(T(a.note))}</div>` : '') + rows.map(([s, r]) => r.error ? `<div class="dk-small" data-noi18n><b>${esc(s)}</b>: ${esc(T(r.error))}</div>` : `<div class="dt-news"><b data-noi18n>${esc(s)} · ${esc(r.name || '')}</b><table class="dk-tbl dt-sm"><thead><tr><th>${T('Квартал до')}</th><th>${T('Выручка, млрд')}</th><th>${T('г/г')}</th><th>EPS</th></tr></thead><tbody>${(r.quarters || []).map(q => `<tr data-noi18n><td>${esc(q.end)}</td><td>${Number.isFinite(q.revenue) ? (q.revenue / 1e9).toFixed(2) : '—'}</td><td class="${q.revenue_yoy > 0 ? 'pos' : q.revenue_yoy < 0 ? 'neg' : ''}">${q.revenue_yoy === null || q.revenue_yoy === undefined ? '—' : (q.revenue_yoy >= 0 ? '+' : '') + q.revenue_yoy + '%'}</td><td>${q.eps ?? '—'}</td></tr>`).join('')}</tbody></table></div>`).join('');
  }
  function pelosi() {
    const p = view.pelosi, L = p.list || [];
    $('dtPel').innerHTML = (p.err ? `<div class="dk-tag-bad" data-noi18n>${esc(p.err)}</div>` : '') + (L.map(x => `<div class="dt-news"><span class="muted dk-small" data-noi18n>${esc(x.filed || '')} · ${esc(x.district || '')}</span><div data-noi18n>${esc(x.name)} · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">PDF ${esc(x.doc)}</a></div></div>`).join('') || `<div class="muted dk-small">${T(view.mock ? 'В демо-режиме индекс Палаты не читается.' : 'Отчётов о сделках в индексе Палаты пока нет.')}</div>`) + `<div class="muted dk-small">${T('Отчёты подают через дни или недели после сделки. Это публичные данные, не инсайд, и к валютам, золоту и биткоину они не относятся.')}</div>`;
  }
  // one row per triggered setup: what each agent of the pipeline said and how the trade ended
  function setups() {
    const L = view.setups || []; $('dtSuN').textContent = L.length ? String(L.length) : '';
    $('dtSu').innerHTML = L.map(su => { const r = su.result, o = openSu.has(su.id);
      return `<div class="dt-su ${o ? 'open' : ''}" data-id="${su.id}"><div class="dt-su-h"><span class="muted" data-noi18n>${utc(su.t)}</span><b data-noi18n>${esc(su.symbol)}</b><span class="dk-chip ${su.decision === 'go' ? 'ok' : 'na'}">${T(su.decision === 'go' ? 'вход' : su.decision === 'wait' ? 'ждёт «да»' : 'пропуск')}</span><span class="muted dk-small dt-su-last">${esc(T((su.steps[su.steps.length - 1] || {}).text || ''))}</span><span class="spacer"></span>${r ? `<b class="${r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : ''}" data-noi18n>${money(r.net)}${r.r === null || r.r === undefined ? '' : ` · ${r.r >= 0 ? '+' : ''}${r.r}R`}</b>` : ''}</div>
        ${o ? `<div class="dk-su-steps">${su.steps.map(s => `<div class="dk-row s-${s.state}"><span class="dk-ag" style="--c:${OF.ACC[s.agent]}">${OF.NAMES[s.agent]}</span><span class="dk-tx">${esc(T(s.text))}</span></div>`).join('')}</div>` : ''}</div>`; }).join('') || `<div class="muted dk-small">${T('Сетапов пока нет. Офис ждёт, когда 5-минутный бар закроется выше максимума диапазона открытия.')}</div>`;
    $('dtSu').querySelectorAll('.dt-su-h').forEach(h => h.onclick = () => { const id = h.parentElement.dataset.id; if (openSu.has(id)) openSu.delete(id); else openSu.add(id); setups(); });
  }
  function renderLog() {
    if (!view) return;
    let L = view.log || [];
    if (filter === 'trades') L = L.filter(e => e.kind);
    else if (filter !== 'all') L = L.filter(e => e.agent === filter);
    $('dtLog').innerHTML = L.slice(-150).reverse().map(e => `<div class="dk-row s-${e.state}"><span class="dk-t" data-noi18n>${hms(e.t)}</span><span class="dk-ag" style="--c:${OF.ACC[e.agent]}">${OF.NAMES[e.agent]}</span><span class="dk-tx">${esc(T(e.text))}</span></div>`).join('') || `<div class="muted dk-small">${T('Пока тихо: офис ждёт сессию Нью-Йорка.')}</div>`;
  }

  // ───────── the rules of the office (the author's config.json + the choices his skills ask on every run)
  function overlay(cls) {
    const ov = document.createElement('div'); ov.className = 'ind-ov vd-ov dk-ov2';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg vd-dlg ' + (cls || ''); ov.appendChild(dlg); document.body.appendChild(ov);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close2(); } };
    const close2 = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    document.addEventListener('keydown', onKey, true);
    return { ov, dlg, close: close2 };
  }
  // "as the author wrote it" and a variant with margin (the size is decided by the loss per trade alone)
  const PRESETS = {
    author: { budget: 5000, cash_buffer_pct: 10, max_position_pct: 75, max_order_usd: 4000, min_order_usd: 5, max_loss_per_trade_usd: 50, max_daily_loss_usd: 150, max_trades_per_day: 3, max_orders_per_day: 10, min_reward_risk: 1, no_entries_before: '09:45', no_entries_after: '15:30', flat_by: '15:55', allow_margin: false, or_minutes: 15, stop: 'or-mid', target: '2R', min_volume_x: 0, replays: 10000, seed: 19, window: 2, move_pct: 3 },
    margin: { allow_margin: true },
  };
  function setup() {
    const c = view.cfg, { dlg, close: close2 } = overlay('dk-setup dt-setup');
    const num = (id, v, step = 1, min = 0) => `<input type="number" id="${id}" value="${v}" step="${step}" min="${min}" data-noi18n>`;
    const txt = (id, v, ph = '') => `<input type="text" id="${id}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" data-noi18n>`;
    const sel = (id, v, opts) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const stopKind = /^pct:/.test(c.stop) ? 'pct' : c.stop, stopPct = /^pct:/.test(c.stop) ? c.stop.slice(4) : '1';
    dlg.innerHTML = `<div class="ind-h"><b>${T('Правила офиса «Дейтрейдеры»')}</b><span class="sp"></span><button class="ind-x">✕</button></div>
      <div class="ind-b vd-b dk-form">
        <p class="vd-hint">${T('Это настройки автора скиллов (его config.json) и выборы, которые его скиллы спрашивают при каждом запуске. Счёт только бумажный: реальный ордер этот офис отправить не может.')}</p>
        <div class="dk-row-btns"><button class="ind-btn" data-pre="author">${T('Как у автора')}</button><button class="ind-btn" data-pre="margin">${T('Разрешить плечо (для золота, валют и биткоина)')}</button></div>
        <div class="dk-sub">${T('Рынки')}</div>
        <div class="dk-grid">
          <label>${T('Рынки офиса (через запятую)')}</label>${txt('dtMarkets', c.markets.join(', '), 'XAUUSD, EURUSD, BTCUSD')}
          <label>${T('Запрещённые рынки')}</label>${txt('dtBlocked', c.blocked.join(', '))}
        </div>
        <div class="dk-sub">${T('Бюджет (скилл Бюджет)')}</div>
        <div class="dk-grid">
          <label>${T('Бюджет счёта, USD')}</label>${num('dtBudget', c.budget, 100, 10)}
          <label>${T('Запас наличных, %')}</label>${num('dtBuf', c.cash_buffer_pct, 1)}
          <label>${T('Позиция не больше, % бюджета')}</label>${num('dtPosPct', c.max_position_pct, 5)}
          <label>${T('Ордер не больше, USD')}</label>${num('dtMaxOrd', c.max_order_usd, 100)}
          <label>${T('Ордер не меньше, USD')}</label>${num('dtMinOrd', c.min_order_usd, 1)}
          <label>${T('Убыток на сделку, не больше, USD')}</label>${num('dtLoss', c.max_loss_per_trade_usd, 5)}
          <label>${T('Плечо')}</label>${sel('dtMargin', c.allow_margin ? '1' : '0', [['0', T('нет: позиция оплачивается целиком (как у автора)')], ['1', T('разрешено: объём ограничен только убытком на сделку')]])}
        </div>
        <p class="vd-hint" id="dtMarginHint"></p>
        <div class="dk-sub">${T('Риск (скилл Риск-менеджер)')}</div>
        <div class="dk-grid">
          <label>${T('Убыток в день, не больше, USD')}</label>${num('dtDay', c.max_daily_loss_usd, 10)}
          <label>${T('Входов в день')}</label>${num('dtTrades', c.max_trades_per_day, 1)}
          <label>${T('Ордеров в день')}</label>${num('dtOrders', c.max_orders_per_day, 1)}
          <label>${T('Прибыль к риску, не меньше')}</label>${num('dtRR', c.min_reward_risk, 0.1)}
          <label>${T('Без входов до (Нью-Йорк)')}</label>${txt('dtBefore', c.no_entries_before, '09:45')}
          <label>${T('Без входов после (Нью-Йорк)')}</label>${txt('dtAfter', c.no_entries_after, '15:30')}
          <label>${T('Закрыть всё до (Нью-Йорк)')}</label>${txt('dtFlat', c.flat_by, '15:55')}
        </div>
        <div class="dk-sub">${T('Вход и выход (скиллы Тайминг входа и Планировщик выхода)')}</div>
        <div class="dk-grid">
          <label>${T('Диапазон открытия, минут')}</label>${sel('dtOr', c.or_minutes, [5, 10, 15, 30, 60].map(x => [x, x]))}
          <label>${T('Объём бара пробоя, не меньше (x от баров диапазона, 0 — без проверки)')}</label>${num('dtVol', c.min_volume_x, 0.1)}
          <label>${T('Стоп')}</label>${sel('dtStop', stopKind, [['or-mid', T('середина диапазона открытия (как у автора)')], ['or-low', T('минимум диапазона открытия')], ['pct', T('процент от входа')]])}
          <label>${T('Стоп, % от входа')}</label>${num('dtStopPct', stopPct, 0.1, 0.05)}
          <label>${T('Цель, R')}</label>${num('dtTarget', parseFloat(c.target), 0.5, 0.5)}
        </div>
        <div class="dk-sub">${T('Машина времени')}</div>
        <div class="dk-grid">
          <label>${T('Повторов')}</label>${num('dtReplays', c.replays, 1000, 100)}
          <label>${T('Зерно')}</label>${num('dtSeed', c.seed, 1)}
          <label>${T('Окно, баров в обе стороны')}</label>${num('dtWin', c.window, 1)}
        </div>
        <div class="dk-sub">${T('Ордер, алерты, новости')}</div>
        <div class="dk-grid">
          <label>${T('Подтверждение ордера')}</label>${sel('dtConfirm', c.confirm, [['auto', T('авто: бумажный ордер уходит сам')], ['manual', T('вручную: ждать моего «да» (как у автора)')]])}
          <label>${T('Алерт: движение от вчерашнего закрытия, %')}</label>${num('dtMove', c.move_pct, 0.5, 0.1)}
          <label>${T('Сообщения в Telegram')}</label>${sel('dtTg', c.telegram ? '1' : '0', [['1', T('да')], ['0', T('нет')]])}
        </div>
        <div class="dk-sub">${T('Аналитик отчётов и Трекер Пелоси')}</div>
        <div class="dk-grid">
          <label>${T('Акции США для Аналитика (тикеры)')}</label>${txt('dtStocks', c.stocks.join(', '), 'TSLA, NVDA')}
          <label>${T('Имя и почта для SEC (уходит в SEC как User-Agent)')}</label>${txt('dtSec', c.sec_user_agent, 'Name name@example.com')}
          <label>${T('Фамилия члена Палаты')}</label>${txt('dtMember', c.member, 'pelosi')}
        </div>
        <p class="vd-hint">${T('По золоту, биткоину и валютам Аналитик сам читает отчёты COT. Тикеры и почта нужны только для квартальных отчётов компаний США. На входы оба агента не влияют.')}</p>
      </div>
      <div class="ind-f"><span class="dk-ferr" id="dtSetErr" data-noi18n></span><span class="sp"></span><button class="ind-btn" data-a="close">${T('Отмена')}</button><button class="ind-btn pri" data-a="save">${T('Сохранить')}</button></div>`;
    const q = id => dlg.querySelector('#' + id), n = id => Number(q(id).value);
    const IDS = { budget: 'dtBudget', cash_buffer_pct: 'dtBuf', max_position_pct: 'dtPosPct', max_order_usd: 'dtMaxOrd', min_order_usd: 'dtMinOrd', max_loss_per_trade_usd: 'dtLoss', max_daily_loss_usd: 'dtDay', max_trades_per_day: 'dtTrades', max_orders_per_day: 'dtOrders', min_reward_risk: 'dtRR', no_entries_before: 'dtBefore', no_entries_after: 'dtAfter', flat_by: 'dtFlat', or_minutes: 'dtOr', min_volume_x: 'dtVol', replays: 'dtReplays', seed: 'dtSeed', window: 'dtWin', move_pct: 'dtMove' };
    const hint = () => { q('dtMarginHint').textContent = T(q('dtMargin').value === '1' ? 'С плечом лимиты «позиция не больше», «ордер не больше» и «наличные» не ограничивают объём: его решает только убыток на сделку. Объёмы вырастают в разы, риск на сделку остаётся в пределах лимита.' : 'Без плеча позиция оплачивается целиком, поэтому объёмы маленькие: при бюджете $5,000 это 0.01 лота золота (пока унция дешевле $3,750), 0.02–0.03 лота по валютам и около 0.07 лота биткоина. Одна позиция по золоту занимает почти весь бюджет.'); q('dtStopPct').disabled = q('dtStop').value !== 'pct'; };
    q('dtMargin').onchange = hint; q('dtStop').onchange = hint; hint();
    dlg.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const p = PRESETS[b.dataset.pre]; for (const [k, v] of Object.entries(p)) { if (IDS[k]) q(IDS[k]).value = v; } if ('allow_margin' in p) q('dtMargin').value = p.allow_margin ? '1' : '0'; if (p.stop) q('dtStop').value = p.stop; if (p.target) q('dtTarget').value = parseFloat(p.target); hint(); });
    dlg.querySelector('.ind-x').onclick = close2; dlg.querySelector('[data-a="close"]').onclick = close2;
    dlg.querySelector('[data-a="save"]').onclick = async e => {
      const err = m => { q('dtSetErr').textContent = m; };
      const hm = id => { const v = q(id).value.trim(); return v === '' ? '' : /^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, '0') : null; };
      const before = hm('dtBefore'), after = hm('dtAfter'), flat = hm('dtFlat');
      if (before === null || after === null || !flat) return err(T('Время пишется как ЧЧ:ММ по Нью-Йорку, например 09:45'));
      const mk = q('dtMarkets').value.split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
      if (!mk.length) return err(T('Нужен хотя бы один рынок'));
      const cfg = { markets: mk, blocked: q('dtBlocked').value, budget: n('dtBudget'), cash_buffer_pct: n('dtBuf'), max_position_pct: n('dtPosPct'), max_order_usd: n('dtMaxOrd'), min_order_usd: n('dtMinOrd'), max_loss_per_trade_usd: n('dtLoss'), allow_margin: q('dtMargin').value === '1',
        max_daily_loss_usd: n('dtDay'), max_trades_per_day: n('dtTrades'), max_orders_per_day: n('dtOrders'), min_reward_risk: n('dtRR'), no_entries_before: before, no_entries_after: after, flat_by: flat,
        or_minutes: n('dtOr'), min_volume_x: n('dtVol'), stop: q('dtStop').value === 'pct' ? `pct:${n('dtStopPct')}` : q('dtStop').value, target: `${n('dtTarget')}R`, replays: n('dtReplays'), seed: n('dtSeed'), window: n('dtWin'),
        confirm: q('dtConfirm').value, move_pct: n('dtMove'), telegram: q('dtTg').value === '1', stocks: q('dtStocks').value, sec_user_agent: q('dtSec').value, member: q('dtMember').value };
      e.target.disabled = true; const r = await api('/api/dayoffice/settings', { cfg }); e.target.disabled = false;
      if (!r.ok) return err(r.error);
      close2(); apply(r.office); chartK = null; loadChart();
    };
  }
  window.QLDay = { open, close };
  if (location.hash === '#day') window.addEventListener('load', () => open()); // http://localhost:3777/#day opens the office at once
})();
