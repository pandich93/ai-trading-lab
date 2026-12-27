// Pandich Lab — «Деск»: screen of the desk (pixel office + account + positions + news + journal) and the dialog that builds a desk.
// The server runs the desk without the browser; this screen only shows it and changes its settings.
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { esc, S } = A;
  const OF = window.QLDeskOffice; if (!OF) return;
  const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const $ = id => document.getElementById(id);
  const api = (p, b) => fetch(p, b === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
  const f2 = (x, d = 2) => (Number.isFinite(x) ? (+x).toFixed(d) : '—');
  const money = x => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(2)}` : '—');
  const hms = t => new Date(t).toTimeString().slice(0, 8);
  const utc = t => (t ? new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ') : '—');
  const dig = (sym, v) => (Number.isFinite(v) ? (Math.abs(v) >= 1000 ? 2 : Math.abs(v) >= 10 ? 3 : 5) : 2);
  const pxs = (sym, v) => (Number.isFinite(v) ? v.toFixed(dig(sym, v)) : '—');
  const isStrategy = s => !!(s && s.result && (s.result.declaration === 'strategy' || s.result.strategy)) || /^\s*strategy\s*\(/m.test(s && s.code || '');
  const MODE_TXT = { signals: 'Сигналы', paper: 'Бумажный счёт', mt5demo: 'MT5 демо' };
  const STATE_TXT = { running: 'работает', paused: 'на паузе' };
  const PANDA = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="5.6" cy="6" r="3" fill="currentColor"/><circle cx="18.4" cy="6" r="3" fill="currentColor"/><circle cx="12" cy="13" r="8.4" fill="var(--panel)" stroke="currentColor" stroke-width="1.6"/><ellipse cx="8.7" cy="12.3" rx="1.9" ry="2.6" transform="rotate(-28 8.7 12.3)" fill="currentColor"/><ellipse cx="15.3" cy="12.3" rx="1.9" ry="2.6" transform="rotate(28 15.3 12.3)" fill="currentColor"/><ellipse cx="12" cy="16.4" rx="1.4" ry="1" fill="currentColor"/></svg>';

  // ───────── topbar button
  const btn = document.createElement('button');
  btn.id = 'dkBtn'; btn.className = 'tb-btn dk-top'; btn.title = 'Деск: команда агентов-панд торгует вашей стратегией';
  btn.innerHTML = `${PANDA}<span>Деск</span><i class="dk-dot hidden"></i>`;
  const anchor = $('settingsBtn') || $('clock');
  if (anchor) anchor.before(btn); else document.querySelector('.topbar')?.appendChild(btn);
  btn.onclick = () => open();

  // ───────── panel
  const panel = document.createElement('div');
  panel.id = 'dkPanel'; panel.className = 'dk-panel hidden';
  panel.innerHTML = `
    <div class="dk-head">
      <span class="dk-title">${PANDA}<b>Деск</b></span>
      <select id="dkSel" class="dk-sel" data-noi18n></select>
      <span id="dkState" class="dk-chip"></span><span id="dkMode" class="dk-chip"></span>
      <span id="dkErr" class="dk-err hidden" data-noi18n></span>
      <div class="spacer"></div>
      <button class="st-btn" id="dkPause"></button>
      <button class="st-btn" id="dkSet">Настройки деска</button>
      <button class="st-btn" id="dkNew">＋ Новый деск</button>
      <button class="st-btn" id="dkDel" title="Удалить деск">Удалить</button>
      <button class="lib-x" id="dkX" title="Закрыть (Esc)">✕</button>
    </div>
    <div class="dk-empty hidden" id="dkEmpty">
      <div class="dk-empty-in">
        <div id="dkEmptyOffice" class="dk-stage dk-stage-sm"></div>
        <h2>Деск — команда из восьми панд</h2>
        <p>Вы даёте стратегию и рынки — панды торгуют по её правилам: Сканер ищет сигналы на каждом закрытом баре, Аналитик сравнивает режим рынка с бэктестом, Календарь и Новостник следят за новостями, Риск-менеджер держит лимиты, Казначей считает объём от процента риска, Шеф решает, Исполнитель отправляет сигнал, сделку на бумаге или ордер на демо-счёт MT5.</p>
        <p class="muted">Решения принимает только стратегия и лимиты. Claude помогает написать стратегию и читает заголовки новостей — сделки он не выбирает. Реальный счёт MT5 деск не трогает.</p>
        <button class="ind-btn pri" id="dkEmptyNew">Собрать деск</button>
      </div>
    </div>
    <div class="dk-body" id="dkBody">
      <div class="dk-main">
        <div class="dk-stats" id="dkStats"></div>
        <div class="dk-team" id="dkTeam"></div>
        <div id="dkOffice" class="dk-stage"></div>
        <div class="dk-mk" id="dkMk"></div>
        <div class="dk-card dk-jcard dk-jmain"><div class="dk-ch"><b>Сетапы</b><span class="spacer"></span><span class="muted dk-small" id="dkSuN" data-noi18n></span><span class="dk-seg" id="dkSuView"><button type="button" data-v="list">Список</button><button type="button" data-v="cards">Блоки</button></span></div><div class="dk-subar" id="dkSuBar"></div><div id="dkSetups" class="dk-setups"></div>
          <details class="dk-cl" id="dkRaw"><summary>Каждый шаг деска</summary><div class="dk-ch"><span class="spacer"></span><select id="dkFilt" class="dk-filt"></select></div><div id="dkLog" class="dk-log"></div></details></div>
      </div>
      <aside class="dk-side">
        <div class="dk-card dk-aicard hidden" id="dkAi"></div>
        <div class="dk-card dk-bdcard hidden" id="dkBoard"></div>
        <div class="dk-card" id="dkAcc"></div>
        <div class="dk-card"><div class="dk-ch"><b>Позиции</b><span class="spacer"></span><span class="muted" id="dkPosN" data-noi18n></span></div><div id="dkPos"></div></div>
        <div class="dk-card"><div class="dk-ch"><b>Новости</b><span class="spacer"></span><button class="dk-mini" id="dkNewsRef" title="Обновить календарь, ленты и оценку настроения">↻</button></div><div id="dkNews"></div></div>
      </aside>
    </div>`;
  document.body.appendChild(panel);
  const filt = $('dkFilt');
  filt.innerHTML = `<option value="all">Все агенты</option><option value="trades">Только решения и сделки</option>${OF.AGENTS.map(a => `<option value="${a}">${OF.NAMES[a]}</option>`).join('')}`;

  let list = [], cur = null, view = null, office = null, es = null, emptyOffice = null, refreshT = null, demoT = null, chartT = null, chartK = null, chartAt = 0, fullT = null, filter = 'all', mt5 = { ready: false, server: '' };
  const openSu = new Set();
  // the setups feed: list or blocks, a filter, remembered per browser
  const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  let suView = lsGet('ql.dk.suView', 'list'), suFilt = lsGet('ql.dk.suFilt', 'all'), suWired = false;
  const isOpen = () => !panel.classList.contains('hidden');

  async function loadList() {
    const r = await api('/api/desk'); list = r.desks || []; mt5 = r.mt5 || mt5;
    btn.querySelector('.dk-dot').classList.toggle('hidden', !list.some(d => d.state === 'running'));
    return list;
  }
  async function open(id) {
    panel.classList.remove('hidden');
    await loadList();
    if (id) cur = id;
    if (!cur || !list.some(d => d.id === cur)) cur = list[0] ? list[0].id : null;
    render();
  }
  function close() {
    panel.classList.add('hidden');
    if (es) { es.close(); es = null; }
    clearInterval(refreshT); refreshT = null; clearInterval(demoT); demoT = null; clearInterval(chartT); chartT = null;
    if (office) { office.destroy(); office = null; }
    if (emptyOffice) { emptyOffice.destroy(); emptyOffice = null; }
  }
  $('dkX').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !document.querySelector('.ind-ov')) close(); });
  $('dkNew').onclick = () => setup();
  $('dkEmptyNew').onclick = () => setup();
  $('dkSel').onchange = e => { cur = e.target.value; render(); };
  filt.onchange = () => { filter = filt.value; renderLog(); };
  $('dkNewsRef').onclick = async e => { e.target.disabled = true; await api('/api/desk/news/refresh', { mood: true }); setTimeout(() => { e.target.disabled = false; full(); }, 4000); };

  async function render() {
    const empty = !list.length;
    $('dkEmpty').classList.toggle('hidden', !empty); $('dkBody').classList.toggle('hidden', empty);
    for (const id of ['dkSel', 'dkState', 'dkMode', 'dkPause', 'dkSet', 'dkDel']) $(id).classList.toggle('hidden', empty);
    if (empty) {
      if (office) { office.destroy(); office = null; }
      if (!emptyOffice) { emptyOffice = OF.mount($('dkEmptyOffice')); demoLoop(); }
      return;
    }
    if (emptyOffice) { emptyOffice.destroy(); emptyOffice = null; clearInterval(demoT); demoT = null; }
    $('dkSel').innerHTML = list.map(d => `<option value="${d.id}" ${d.id === cur ? 'selected' : ''}>${esc(d.name)} · ${esc(T(d.title || ''))}</option>`).join('');
    if (!office) {
      office = OF.mount($('dkOffice'));
      $('dkOffice').addEventListener('dk-agent', e => { filter = e.detail; filt.value = e.detail; $('dkRaw').open = true; renderLog(); });
    }
    await full();
    connect();
    clearInterval(refreshT); refreshT = setInterval(() => { if (isOpen()) full(); }, 20000);
    chartK = null; clearInterval(chartT); chartT = setInterval(loadChart, 5000); loadChart();
  }
  // the wall screen shows the market with an open position, else the one with the freshest setup, else the markets in turn
  async function loadChart() {
    if (!view || !office || !isOpen()) return;
    const keys = Object.keys(view.mk || {}); if (!keys.length) return;
    const pos = (view.positions || [])[0], su = (view.setups || []).slice(-1)[0];
    let k = pos ? `${pos.symbol}|${pos.interval}` : su && Date.now() / 1000 - su.t < 900 ? `${su.symbol}|${su.interval}` : null;
    if (!k || !keys.includes(k)) { if (!chartK || Date.now() - chartAt > 15000) { chartK = keys[(keys.indexOf(chartK) + 1) % keys.length]; chartAt = Date.now(); } k = chartK; }
    const id = view.id, r = await api(`/api/desk/${id}/chart?k=${encodeURIComponent(k)}`);
    if (r.ok && office && view && view.id === id) office.setChart(r);
  }
  const later = () => { clearTimeout(fullT); fullT = setTimeout(() => { full().then(loadChart); }, 700); };
  // a short show on the empty screen: the pipeline passes a note from agent to agent
  function demoLoop() {
    const seq = [['scanner', 'work', 'XAUUSD 5m: бар закрыт — проверяю стратегию'], ['scanner', 'ok', 'Сигнал LONG'], ['analyst', 'ok', 'Тренд · обычно · Европа → сильный режим'], ['calendar', 'ok', 'Важных новостей рядом нет'],
      ['news', 'ok', 'Настроение заголовков: +0.3'], ['risk', 'ok', 'Лимиты в норме'], ['treasurer', 'ok', 'Объём 0.10 лота, риск 1%'], ['chief', 'ok', 'Входим'], ['executor', 'ok', 'Бумага: LONG по 2412.35']];
    { const bars = []; let p = 2400; for (let i = 0; i < 52; i++) { const o = p; p += Math.sin(i / 5) * 2 + (((i * 37) % 11) - 5) * 0.6 + 0.5; bars.push({ t: i, o, c: p, h: Math.max(o, p) + 1.2, l: Math.min(o, p) - 1.2 }); }
      const e = bars[44].c; emptyOffice.setChart({ symbol: 'XAUUSD', interval: '5m', digits: 2, bars, positions: [{ side: 'long', et: 44, entry: e, sl: e - 9, tp: e + 18 }], closed: [] }); emptyOffice.setBoard({ equity: 10000, day: { pnl: 0 } }); }
    let i = 0; clearInterval(demoT);
    demoT = setInterval(() => { if (!emptyOffice) return clearInterval(demoT); const [a, s, t] = seq[i % seq.length]; emptyOffice.step({ agent: a, state: s, text: T(t), kind: a === 'chief' ? 'go' : undefined }); if (i % seq.length === seq.length - 1) emptyOffice.trade('entry', {}); i++; }, 1500);
  }
  async function full() {
    if (!cur) return;
    const r = await api(`/api/desk/${cur}`);
    if (!r.ok) { if (/нет такого/.test(r.error || '')) { cur = null; await loadList(); render(); } return; }
    view = r.desk;
    head(); acc(); stats(); team(); aiCard(); boardCard(); positions(); news(); setups(); renderLog(); markets();
    if (office) { office.setAgents(view.agents); office.setBoard(view); }
  }
  function connect() {
    if (es) es.close();
    es = new EventSource(`/api/desk/stream?id=${encodeURIComponent(cur)}`);
    es.addEventListener('step', e => {
      const ev = JSON.parse(e.data);
      if (office) office.step(ev);
      if (view && ev.agent && !ev.quiet) { view.agents = view.agents || {}; view.agents[ev.agent] = { state: ev.state, text: ev.text, t: ev.t }; team(); }
      if (!ev.quiet && view) { view.log.push(ev); if (view.log.length > 400) view.log.shift(); if ($('dkRaw').open) renderLog(); if (ev.sid) later(); }
    });
    es.addEventListener('state', e => {
      const v = JSON.parse(e.data); if (!view || v.id !== view.id) return;
      Object.assign(view, { state: v.state, equity: v.equity, balance: v.balance, day: v.day, stats: v.stats, open: v.open, lastError: v.lastError });
      if (v.ai) view.ai = v.ai;
      head(); acc(); stats(); aiCard(); boardCard(); if (office) office.setBoard(view);
    });
    es.addEventListener('trade', e => { const x = JSON.parse(e.data); if (office) office.trade(x.kind, x.trade); later(); });
  }
  function head() {
    const v = view;
    $('dkState').textContent = T(STATE_TXT[v.state] || v.state); $('dkState').className = `dk-chip ${v.state === 'running' ? 'ok' : 'na'}`;
    $('dkMode').textContent = T(MODE_TXT[v.mode]) + (v.mode === 'mt5demo' && v.broker ? ` · ${v.broker}` : ''); $('dkMode').className = `dk-chip m-${v.mode}`;
    $('dkPause').textContent = T(v.state === 'running' ? '⏸ Пауза' : '▶ Продолжить');
    $('dkErr').classList.toggle('hidden', !v.lastError); $('dkErr').textContent = v.lastError || '';
  }
  $('dkPause').onclick = async () => {
    if (!view) return;
    const r = await api(`/api/desk/${view.id}/${view.state === 'running' ? 'pause' : 'resume'}`, {});
    if (!r.ok) return alert(r.error);
    view = r.desk; head(); renderLog(); loadList();
  };
  $('dkDel').onclick = async () => {
    if (!view) return;
    if (!confirm(T('Удалить деск «{0}»? Журнал и сделки удалятся вместе с ним.').replace('{0}', view.name))) return;
    let r = await api(`/api/desk/${view.id}/delete`, {});
    if (!r.ok && r.open) { if (!confirm(`${r.error}\n\n${T('Удалить всё равно?')}`)) return; r = await api(`/api/desk/${view.id}/delete`, { force: true }); }
    if (!r.ok) return alert(r.error);
    if (es) { es.close(); es = null; } cur = null; view = null; await loadList(); render();
  };
  $('dkSet').onclick = () => { if (view) setup(view); };

  function acc() {
    const v = view, st = v.stats || {}, d = v.day || {};
    const ret = v.start ? (v.equity / v.start - 1) * 100 : null;
    $('dkAcc').innerHTML = `
      <div class="dk-acc-top"><div><div class="muted">${v.mode === 'mt5demo' ? 'Эквити демо-счёта' : 'Эквити'}</div><div class="dk-big" data-noi18n>${f2(v.equity)} <small>USD</small></div></div>
        <div class="dk-acc-r"><div class="muted">Сегодня</div><div class="dk-mid ${d.pnl > 0 ? 'pos' : d.pnl < 0 ? 'neg' : ''}" data-noi18n>${money(d.pnl)}</div>${d.halted ? '<div class="dk-tag-bad">дневной стоп</div>' : ''}</div></div>
      ${spark(v.equityCurve, v.start)}
      <div class="dk-kv">
        <span>${T('Старт')}</span><b data-noi18n>${f2(v.start)}${ret !== null ? ` <i class="${ret >= 0 ? 'pos' : 'neg'}">${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%</i>` : ''}</b>
        <span>${T('Сделок')}</span><b data-noi18n>${st.n ?? 0}${st.win !== null && st.win !== undefined ? ` · ${st.win}%` : ''}</b>
        <span>PF</span><b data-noi18n>${st.pf ?? '—'}</b>
        <span>${T('Итог сделок')}</span><b class="${st.net >= 0 ? 'pos' : 'neg'}" data-noi18n>${money(st.net)}</b>
        <span>${T('Входов сегодня')}</span><b data-noi18n>${d.trades ?? 0} / ${v.cfg ? v.cfg.risk.maxTradesDay : '—'}</b>
        ${v.worst ? `<span>${T('Худший случай дня')}</span><b class="${v.worst.ok ? '' : 'neg'}" data-noi18n>${v.worst.used === null ? '—' : f2(v.worst.used)} / ${f2(v.worst.limit)}</b>` : ''}
        <span>${T('Риск на сделку')}</span><b data-noi18n>${v.cfg ? v.cfg.risk.riskPct + '%' : '—'}</b>
        ${v.twin ? `<span title="${esc(T('Те же сделки, но с трейлинг-стопом. Двойник на счёт не влияет.'))}">${T('Трейлинг-двойник')} <i data-noi18n>${v.twin.pips} pips</i></span><b data-noi18n>${v.twin.n ? `${v.twin.twin >= 0 ? '+' : ''}${v.twin.twin}R / ${v.twin.real >= 0 ? '+' : ''}${v.twin.real}R · ${v.twin.n}` : '—'}</b>` : ''}
      </div>${v.mode === 'mt5demo' && v.magic ? `<div class="muted dk-small" data-noi18n>magic ${v.magic}</div>` : ''}`;
  }
  // the Strategist (Claude): mode, budget, the score against a coin flip, the blind backtest
  const AI_MODE = { trader: 'торгует сам по графику', filter: 'решает по сигналам стратегии' };
  const VERD = { 'лучше случая': 'ok', 'предварительно лучше случая': 'ok', 'хуже случая': 'bad', 'предварительно хуже случая': 'bad' };
  const rr = v => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`);
  function scoreHtml(sc, vs) {
    if (!sc || !sc.n) return `<div class="muted dk-small">${T('Сделок Стратега пока нет — счёт появится после первых закрытых.')}</div>`;
    const ci = sc.lo !== null ? ` <span class="muted" data-noi18n>[${rr(sc.lo)} … ${rr(sc.hi)}]</span>` : '';
    return `<div class="dk-kv">
      <span>${T(vs === 'skipped' ? 'Взятые сигналы' : 'Сделки Стратега')}</span><b data-noi18n>${sc.n} · ${T('ср.')} ${rr(sc.avgR)} · ${sc.win}%</b>
      <span>${T(vs === 'skipped' ? 'Пропущенные им' : 'Та же сделка наоборот')}</span><b data-noi18n>${sc.nb} · ${T('ср.')} ${rr(sc.avgB)}</b>
      <span>${T(vs === 'skipped' ? 'Разница' : 'Перевес над монеткой')}</span><b class="${sc.edge > 0 ? 'pos' : sc.edge < 0 ? 'neg' : ''}" data-noi18n>${rr(sc.edge)}</b>${ci ? `<span></span><span class="dk-small">${T('95% интервал')}${ci}</span>` : ''}
    </div><div class="dk-verd ${VERD[sc.verdict] || ''}">${esc(T(sc.verdict))}${sc.n < 300 ? ` <span class="muted dk-small">· ${T('для вывода нужно 300 сделок')}</span>` : ''}</div>`;
  }
  // the scouts' board: the forward result in R, the baselines, the gate and the last board of each market
  function boardCard() {
    const el = $('dkBoard'), b = view && view.board;
    if (!b) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const fx = x => (x === null || x === undefined ? '—' : `${x >= 0 ? '+' : ''}${x}`);
    const exp = (x, lbl) => `<div class="dk-bdrow"><span>${T(lbl)}</span><b class="${x.avgR === null ? '' : x.avgR >= 0 ? 'pos' : 'neg'}" data-noi18n>${fx(x.avgR)}R</b><em data-noi18n>n ${x.n}${x.lo !== null ? ` · [${fx(x.lo)}; ${fx(x.hi)}]` : ''}</em></div>`;
    const f = b.forward, cls = f.verdict === 'плюс' ? 'ok' : f.verdict === 'минус' ? 'bad' : '';
    const offs = Object.entries(b.off || {});
    const gates = Object.values(view.mk || {}).filter(m => m.gate).map(m => {
      const rows = []; for (const [tf, g] of Object.entries(m.gate)) for (const [id, v] of Object.entries(g)) if ((view.cfg.scouts.on || []).includes(id)) rows.push({ tf, id, ...v, off: (b.off || {})[`${id}|${tf}`] });
      rows.sort((a, z) => (z.allowed - a.allowed) || ((z.pf || 0) - (a.pf || 0)));
      const span = m.gateSpan ? Object.entries(m.gateSpan).filter(([, v]) => v && v.from).map(([tf, v]) => `${tf}: ${new Date(v.from * 1000).toISOString().slice(0, 10)}…${new Date(v.to * 1000).toISOString().slice(0, 10)}`).join(' · ') : '';
      return `<div class="dk-pg" data-noi18n>${esc(m.symbol)}${span ? ` <span class="muted">${esc(span)}</span>` : ''}</div>${rows.slice(0, 12).map(r => `<div class="dk-gate ${r.allowed && !r.off ? 'on' : ''}" title="${esc(r.off ? T(r.off.why) : r.allowed ? T(r.proven === false ? 'прошёл ворота, но перевес не доказан: 95% интервал включает 0, риск снижен' : 'прошёл ворота') : T(r.why || ''))}"><i>${esc(T(SCN[r.id] || r.id))} <span class="muted" data-noi18n>${esc(r.tf)}</span></i><b data-noi18n>PF ${r.pf ?? '—'}</b><em data-noi18n>${r.n} · ${r.avgR === null || r.avgR === undefined ? '—' : fx(r.avgR) + 'R'}${r.lo !== null && r.lo !== undefined ? ` [${fx(r.lo)}; ${fx(r.hi)}]` : ''}</em><span>${r.off ? '⏸' : r.allowed ? (r.proven === false ? '½' : '✓') : '·'}</span></div>`).join('')}`;
    }).join('');
    const boards = Object.values(view.mk || {}).filter(m => m.board).map(m => `<div class="dk-pg" data-noi18n>${esc(m.symbol)} · ${esc(m.board.ctx.map(c => `${c.tf} ${c.trend === 'up' ? '▲' : c.trend === 'down' ? '▼' : '—'}`).join('  '))}</div>${m.board.items.length ? m.board.items.map(x => `<div class="dk-bditem ${x.allowed ? 'on' : ''}" data-noi18n>${esc(x.id)} ${esc(x.tf)} ${esc(T(SCN[x.scout] || x.scout))} ${x.side === 'long' ? 'LONG' : 'SHORT'}${x.allowed ? '' : ` · ${esc(T('контекст'))}`}</div>`).join('') : `<div class="muted dk-small">${T('сетапов нет')}</div>`}`).join('');
    el.innerHTML = `<div class="dk-ch"><b>${T('Доска разведчиков')}</b><span class="spacer"></span><span class="dk-chip m-sc">${T(view.cfg.ai && view.cfg.ai.mode === 'filter' ? 'решает Claude' : 'решает правило')}</span></div>
      <div class="dk-bdbig ${cls}"><span>${T('Итог деска')}</span><b data-noi18n>${fx(f.avgR)}R</b><em>${T(f.verdict)}</em><small data-noi18n>n ${f.n}${f.lo !== null ? ` · 95%: [${fx(f.lo)}; ${fx(f.hi)}]` : ''} · PF ${f.pf ?? '—'} · Σ ${fx(f.sumR)}R</small></div>
      <div class="dk-small muted">${T('Те же бары, те же издержки: средний R на сделку')}</div>
      ${exp(b.pick, 'Выбор деска')}${exp(b.all, 'Все разрешённые сетапы')}${exp(b.agree, 'Только совпадение 2+ ТФ')}
      ${offs.length ? `<div class="dk-small dk-bdoff">${offs.map(([k, v]) => `⏸ ${esc(T(SCN[k.split('|')[0]] || k))} ${esc(k.split('|')[1])}: ${esc(T(v.why))}`).join('<br>')}</div>` : ''}
      <details class="dk-notes"><summary>${T('Ворота: кто торгует')}</summary>${gates || `<div class="muted dk-small">—</div>`}</details>
      <details class="dk-notes" open><summary>${T('Последняя доска')}</summary>${boards || `<div class="muted dk-small">${T('ждём закрытия бара')}</div>`}</details>`;
  }
  function aiCard() {
    const el = $('dkAi'), ai = view && view.ai, c = ai && ai.cfg;
    if (!c || c.mode === 'off') { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const last = ai.last && ai.last.dec, lastTxt = !last ? '' : last.error ? T(`ответ не принят: ${last.error}`) : `${({ long: 'LONG', short: 'SHORT', wait: T('ждать'), take: T('брать'), skip: T('пропустить') })[last.action] || last.action} — ${last.vetoReason || last.why || ''}`;
    const job = ai.job, run = job && job.state === 'running';
    const notes = (run ? job.notes : ((ai.tests || []).slice(-1)[0] || {}).notes) || [];
    const tests = (ai.tests || []).slice().reverse().slice(0, 3).map(x => `<div class="dk-test" data-noi18n><span>${utc(Math.floor(x.t / 1000)).slice(0, 11)}</span><span>${esc(x.k)}</span><span>${x.n} ${T('сд.')} / ${x.calls} ${T('выз.')}</span><b class="${x.score && x.score.edge > 0 ? 'pos' : x.score && x.score.edge < 0 ? 'neg' : ''}">${x.score ? rr(x.score.edge) : esc(T(x.state))}</b></div>`).join('');
    el.innerHTML = `<div class="dk-ch"><b>${T('Стратег')}</b><span class="dk-chip m-ai" data-noi18n>Claude ${esc(c.model[0].toUpperCase() + c.model.slice(1))}${c.council ? ' · ' + esc(T('совет')) : ''}</span><span class="spacer"></span><button class="dk-mini" id="dkAiSeen" title="${esc(T('Что видел и ответил Стратег в последний раз'))}">?</button></div>
      <div class="muted dk-small">${esc(T(AI_MODE[c.mode]))} · ${T('вызовов')} <span data-noi18n>${ai.today}/${c.perDay}</span> ${T('за день')}, <span data-noi18n>${ai.hour}/${c.perHour}</span> ${T('за час')}${ai.waits ? ` · ${T('ждал')} <span data-noi18n>${ai.waits}</span>` : ''}</div>
      ${lastTxt ? `<div class="dk-ailast" data-noi18n>${esc(lastTxt)}</div>` : ''}
      <div class="dk-sub">${T(c.mode === 'filter' ? 'Взятые сигналы против пропущенных' : 'Против монетки: та же сделка в другую сторону')}</div>
      ${scoreHtml(ai.score, ai.score && ai.score.vs)}
      <div class="dk-sub">${T('Слепой бэктест')}</div>
      ${run ? `<div class="dk-small" data-noi18n>${T('идёт')}: ${job.done}/${job.total} ${T('баров')}, ${job.calls}/${job.maxCalls} ${T('вызовов')}, ${job.n} ${T('сд.')}</div><button class="st-btn" id="dkAiStop">${T('Остановить')}</button>` : `<button class="st-btn" id="dkAiTest">${T('Запустить…')}</button>`}
      ${tests ? `<div class="dk-tests">${tests}</div>` : ''}
      ${notes.length ? `<details class="dk-notes"><summary>${T('Что отвечал Claude в тесте')}</summary>${notes.map(x => `<div data-noi18n>${esc(x)}</div>`).join('')}</details>` : ''}`;
    if ($('dkAiTest')) $('dkAiTest').onclick = () => aiTestDialog();
    if ($('dkAiStop')) $('dkAiStop').onclick = async () => { await api(`/api/desk/${view.id}/ai-test-cancel`, {}); };
    $('dkAiSeen').onclick = () => aiSeen();
    clearTimeout(aiCard._t); if (run) aiCard._t = setTimeout(async () => { const r = await api(`/api/desk/${view.id}/ai-test`); if (r.ok && view && view.ai) { view.ai.job = r.job; view.ai.tests = r.tests; aiCard(); } }, 3000);
  }
  function aiTestDialog() {
    const { dlg, close: close2 } = overlay('dk-aitest');
    const ks = Object.keys(view.mk || {}), c = view.ai.cfg, per = c.council ? 4 : 1;
    dlg.innerHTML = `<div class="ind-h"><b>${T('Слепой бэктест Стратега')}</b><span class="sp"></span><button class="ind-x">✕</button></div>
      <div class="ind-b vd-b dk-form">
        <p class="vd-hint">${T('Claude получает историю без названия рынка и дат, цены пересчитаны в другой масштаб — так он не может вспомнить, куда пошла цена. Решения те же, что вживую; сделки считаются на следующих барах, без ордеров.')}</p>
        <p class="vd-hint">${T(c.mode === 'filter' ? 'Сравнение: сигналы, которые он взял, против тех, что пропустил.' : 'Сравнение: каждая его сделка против той же сделки в другую сторону — так видно, лучше ли он монетки.')}</p>
        <div class="dk-grid"><label>${T('Рынок')}</label><select id="atK" data-noi18n>${ks.map(k => `<option>${esc(k)}</option>`).join('')}</select>
          <label>${T('Баров истории')}</label><input type="number" id="atBars" value="1500" min="300" max="5000" step="100" data-noi18n>
          <label>${T('Вызовов Claude, не больше')}</label><input type="number" id="atCalls" value="${40 * per}" min="${per}" max="400" step="${per}" data-noi18n></div>
        <p class="vd-hint" id="atEst"></p>
      </div>
      <div class="ind-f"><span class="dk-ferr" id="atErr" data-noi18n></span><span class="sp"></span><button class="ind-btn" data-a="close">${T('Отмена')}</button><button class="ind-btn pri" data-a="go">${T('Запустить')}</button></div>`;
    const est = () => { const n = Number(dlg.querySelector('#atCalls').value) || 0; dlg.querySelector('#atEst').textContent = T('Это расходует лимит вашей подписки Claude: {0} вызовов модели {1}, примерно {2}–{3} мин.').replace('{0}', n).replace('{1}', c.model).replace('{2}', Math.max(1, Math.round(n * 0.15))).replace('{3}', Math.max(2, Math.round(n * 0.6))); };
    dlg.querySelector('#atCalls').oninput = est; est();
    dlg.querySelector('.ind-x').onclick = close2; dlg.querySelector('[data-a="close"]').onclick = close2;
    dlg.querySelector('[data-a="go"]').onclick = async e => {
      e.target.disabled = true;
      const r = await api(`/api/desk/${view.id}/ai-test`, { k: dlg.querySelector('#atK').value, bars: Number(dlg.querySelector('#atBars').value), maxCalls: Number(dlg.querySelector('#atCalls').value) });
      e.target.disabled = false;
      if (!r.ok) { dlg.querySelector('#atErr').textContent = r.error; return; }
      close2(); view.ai.job = r.job; aiCard();
    };
  }
  async function aiSeen() {
    const r = await api(`/api/desk/${view.id}/ai-last`), L = r.ok && r.last;
    const { dlg, close: close2 } = overlay('dk-aiseen');
    dlg.innerHTML = `<div class="ind-h"><b>${T('Что видел Стратег')}</b><span class="sp"></span><button class="ind-x">✕</button></div>
      <div class="ind-b vd-b">${L ? `<div class="vd-meta" data-noi18n>${esc(L.symbol || '')} · ${utc(L.t)}</div><div class="dk-sub">${T('Запрос')}</div><pre class="dk-pre" data-noi18n>${esc(L.prompt)}</pre><div class="dk-sub">${T('Ответ')}</div><pre class="dk-pre" data-noi18n>${esc(L.raw || JSON.stringify(L.dec, null, 1))}</pre>` : `<div class="muted">${T('Стратега ещё не звали.')}</div>`}</div>
      <div class="ind-f"><span class="sp"></span><button class="ind-btn" data-a="close">${T('Закрыть')}</button></div>`;
    dlg.querySelector('.ind-x').onclick = close2; dlg.querySelector('[data-a="close"]').onclick = close2;
  }
  // four numbers on top: account, today, open positions, trades
  function stats() {
    const v = view, st = v.stats || {}, d = v.day || {}, r = v.cfg ? v.cfg.risk : null;
    const dayPct = Number.isFinite(d.pnl) && d.startEq > 0 ? d.pnl / d.startEq * 100 : null;
    const cell = (l, val, sub, cls = '') => `<div class="dk-stat"><span class="muted">${l}</span><b class="${cls}" data-noi18n>${val}</b><span class="muted dk-small">${sub}</span></div>`;
    $('dkStats').innerHTML =
      cell(T(v.mode === 'mt5demo' ? 'Эквити демо-счёта' : 'Счёт'), `${f2(v.equity)} <small>USD</small>`, `${T('Старт')} <span data-noi18n>${f2(v.start)}</span>`) +
      cell(T('Сегодня'), dayPct !== null ? `${dayPct >= 0 ? '+' : ''}${dayPct.toFixed(2)}%` : money(d.pnl), d.halted ? T('дневной стоп') : `${T('Входов сегодня')} <span data-noi18n>${d.trades ?? 0}${r ? ' / ' + r.maxTradesDay : ''}</span>`, d.pnl > 0 ? 'pos' : d.pnl < 0 ? 'neg' : '') +
      cell(T('Открыто'), `${(v.positions || []).length}${r ? ' / ' + r.maxOpen : ''}`, r ? `${T('Риск на сделку')} <span data-noi18n>${r.riskPct}%</span>` : '') +
      cell(T('Сделок'), String(st.n ?? 0), `PF <span data-noi18n>${st.pf ?? '—'}</span>${st.win !== null && st.win !== undefined ? ` · ${T('винрейт')} <span data-noi18n>${st.win}%</span>` : ''}`);
  }
  // the pipeline as a row of tiles: what each panda said last
  const PIPE = ['scanner', 'strategist', 'analyst', 'calendar', 'news', 'risk', 'treasurer', 'chief', 'executor'];
  function team() {
    const ag = (view && view.agents) || {};
    $('dkTeam').innerHTML = PIPE.map(a => { const x = ag[a] || {}; return `<button class="dk-tile s-${x.state || 'none'}" data-a="${a}" style="--c:${OF.ACC[a]}" title="${esc(x.text ? T(x.text) : '')}"><i></i><b>${OF.NAMES[a]}</b><span data-noi18n>${esc(x.text ? T(x.text) : '—')}</span></button>`; }).join('');
    $('dkTeam').querySelectorAll('.dk-tile').forEach(el => el.onclick = () => { filter = el.dataset.a; filt.value = filter; $('dkRaw').open = true; renderLog(); $('dkRaw').scrollIntoView({ block: 'nearest' }); });
  }
  function spark(curve, start) {
    if (!curve || curve.length < 2) return '';
    const v = curve.map(c => c[1]), lo = Math.min(...v, start), hi = Math.max(...v, start), sp = hi - lo || 1, Wd = 340, Hd = 54;
    const X = i => (i / (v.length - 1) * Wd).toFixed(1), Y = x => (Hd - 3 - (x - lo) / sp * (Hd - 6)).toFixed(1), up = v[v.length - 1] >= start, col = up ? '#3ddc84' : '#ef5350';
    const pts = v.map((x, i) => `${X(i)},${Y(x)}`).join(' ');
    return `<div class="dk-spark"><svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none"><line x1="0" x2="${Wd}" y1="${Y(start)}" y2="${Y(start)}" stroke="#5d606b" stroke-dasharray="3 3" stroke-width="1"/><polygon points="0,${Hd} ${pts} ${Wd},${Hd}" fill="${col}" opacity=".12"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg><span class="dk-sp-hi" data-noi18n>${f2(hi)}</span><span class="dk-sp-lo" data-noi18n>${f2(lo)}</span></div>`;
  }
  // one card (or one row) per signal: the market, the direction, what each of the eight agents said, the chief's decision, the trade's result
  const SU_F = { all: () => true, go: su => su.decision === 'go', skip: su => su.decision === 'skip', win: su => !!su.result && su.result.net > 0, loss: su => !!su.result && su.result.net < 0 };
  function suWire() {
    if (suWired) return; suWired = true;
    $('dkSuView').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; suView = b.dataset.v; lsSet('ql.dk.suView', suView); setups(); });
    $('dkSuBar').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; suFilt = b.dataset.f; lsSet('ql.dk.suFilt', suFilt); setups(); });
    $('dkSetups').addEventListener('click', e => { const el = e.target.closest('[data-id]'); if (!el) return; const id = el.dataset.id; if (openSu.has(id)) openSu.delete(id); else openSu.add(id); setups(); });
  }
  function suSummary(L) {
    const closed = L.filter(su => su.result), w = closed.filter(su => su.result.net > 0).length, l = closed.filter(su => su.result.net < 0).length;
    const rs = closed.map(su => su.result.r).filter(Number.isFinite), net = closed.reduce((a, su) => a + (Number.isFinite(su.result.net) ? su.result.net : 0), 0);
    let gp = 0, gl = 0; for (const su of closed) { const x = su.result.net; if (x > 0) gp += x; else if (x < 0) gl -= x; }
    const sR = rs.reduce((a, x) => a + x, 0), pf = gl > 0 ? (gp / gl).toFixed(2) : gp > 0 ? '∞' : '—';
    const sg = (x, f) => `<b class="${x > 0 ? 'pos' : x < 0 ? 'neg' : ''}" data-noi18n>${f}</b>`;
    return `<span class="dk-sums"><span>${T('Входов')}</span><b data-noi18n>${L.filter(su => su.decision === 'go').length}</b><span>${T('закрыто')}</span><b data-noi18n>${closed.length}</b><span>${T('плюс / минус')}</span><b data-noi18n><i class="pos">${w}</i> / <i class="neg">${l}</i></b><span>${T('в плюс')}</span><b data-noi18n>${closed.length ? Math.round(100 * w / closed.length) + '%' : '—'}</b><span>ΣR</span>${sg(sR, (sR >= 0 ? '+' : '') + sR.toFixed(2) + 'R')}<span>USD</span>${sg(net, money(net))}<span>PF</span><b data-noi18n>${pf}</b></span>`;
  }
  function suBody(su) {
    const aiw = su.ai && !su.ai.error && (su.ai.for || su.ai.against) ? `<div class="dk-su-ai" data-noi18n><div><b class="pos">${esc(T('За'))}:</b> ${esc(su.ai.for || '—')}</div><div><b class="neg">${esc(T('Против'))}:</b> ${esc(su.ai.against || '—')}</div>${su.ai.evidence && su.ai.evidence.length ? `<div class="muted">${esc(T('Опора'))}: ${esc(su.ai.evidence.join(', '))}</div>` : ''}</div>` : '';
    return `${aiw}<div class="dk-su-steps">${su.steps.map(st => `<div class="dk-row s-${st.state}"><span class="dk-ag" style="--c:${OF.ACC[st.agent]}">${OF.NAMES[st.agent]}</span><span class="dk-tx">${esc(st.text)}</span></div>`).join('')}</div>`;
  }
  function setups() {
    suWire();
    const ALL = (view.setups || []).slice().reverse(), L = ALL.filter(SU_F[suFilt] || SU_F.all);
    $('dkSuN').textContent = ALL.length ? (L.length !== ALL.length ? `${L.length} / ${ALL.length}` : String(ALL.length)) : '';
    $('dkSuView').querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === suView));
    const FN = [['all', 'Все'], ['go', 'Вошли'], ['skip', 'Пропуск'], ['win', 'Плюс'], ['loss', 'Минус']];
    $('dkSuBar').innerHTML = ALL.length ? `<span class="dk-fchips">${FN.map(([k, n]) => `<button type="button" class="dk-fchip ${k === suFilt ? 'on' : ''} f-${k}" data-f="${k}">${T(n)} <i data-noi18n>${ALL.filter(SU_F[k]).length}</i></button>`).join('')}</span>${suSummary(L)}` : '';
    const DEC = { go: ['Вошли', 'ok'], skip: ['Пропуск', 'na'], fail: ['Ордер не прошёл', 'bad'] };
    const box = $('dkSetups'); box.className = 'dk-setups' + (suView === 'list' ? ' list' : '');
    const empty = ALL.length ? `<div class="muted dk-small">${T('Под этот фильтр сетапов нет.')}</div>` : `<div class="muted dk-small">${T('Сетапов пока нет: Сканер ждёт сигнал стратегии на закрытии бара.')}</div>`;
    const scoutTxt = su => su.scout ? su.scout.ids.map(i => T(SCN[i] || i)).join(' + ') : '';
    if (suView === 'list') {
      if (!L.length) { box.innerHTML = empty; return; }
      box.innerHTML = `<table class="dk-sutbl"><thead><tr><th>Время, UTC</th><th>Рынок</th><th>Сторона</th><th>Кто</th><th>Сетап</th><th>Решение</th><th class="num">R</th><th class="num">USD</th><th>Вход · SL · TP / причина</th></tr></thead><tbody>${L.map(su => {
        const dec = DEC[su.decision] || ['Решается…', 'na'], r = su.result, open = su.decision === 'go' && !r, op = openSu.has(su.id);
        const detail = su.decision === 'skip' && su.why ? `<span class="dk-sut-why" title="${esc(su.why.join('; '))}">${esc(su.why.join('; '))}</span>` : su.decision === 'go' ? `<span data-noi18n>${pxs(su.symbol, su.entry ?? su.fill)} · SL ${pxs(su.symbol, su.sl)} · TP ${pxs(su.symbol, su.tp)}</span>` : '';
        const rr = r && Number.isFinite(r.r) ? `<b class="${r.r >= 0 ? 'pos' : 'neg'}">${r.r >= 0 ? '+' : ''}${r.r}R</b>` : open ? '<span class="muted">…</span>' : '';
        const nm = r && Number.isFinite(r.net) ? `<b class="${r.net >= 0 ? 'pos' : 'neg'}">${money(r.net)}</b>` : '';
        return `<tr class="dk-sut ${su.decision || ''} ${r ? (r.net > 0 ? 'win' : r.net < 0 ? 'loss' : '') : ''} ${op ? 'open' : ''}" data-id="${su.id}"><td data-noi18n>${utc(su.t)}</td><td data-noi18n>${esc(su.symbol)} ${esc(su.interval)}</td><td data-noi18n><b class="${su.side === 'long' ? 'pos' : 'neg'}">${su.side === 'long' ? '▲ LONG' : '▼ SHORT'}</b></td><td data-noi18n>${su.by === 'ai' || (su.ai && !su.ai.error) ? 'Claude' : '—'}</td><td data-noi18n>${esc(scoutTxt(su)) || '—'}</td><td><span class="dk-chip ${dec[1]}">${dec[0]}</span>${open ? ' <span class="dk-chip m-mt5demo">в позиции</span>' : ''}</td><td class="num" data-noi18n>${rr}</td><td class="num" data-noi18n>${nm}</td><td class="dk-sut-d">${detail}</td></tr>${op ? `<tr class="dk-sut-x" data-id="${su.id}"><td colspan="9">${su.decision === 'go' ? `<div class="dk-su-why" data-noi18n>${su.qty} · ${T('риск')} ${su.riskMoney} USD</div>` : ''}${suBody(su)}</td></tr>` : ''}`;
      }).join('')}</tbody></table>`;
      return;
    }
    box.innerHTML = L.map(su => {
      const by = {}; for (const st of su.steps) by[st.agent] = st;
      const dots = OF.AGENTS.map(a => { const st = by[a]; return `<i class="dk-dotA ${st ? 's-' + st.state : 's-none'}" style="--c:${OF.ACC[a]}" title="${esc(T(OF.NAMES[a]))}${st ? ': ' + esc(st.text) : ''}" data-noi18n></i>`; }).join('');
      const dec = DEC[su.decision] || ['Решается…', 'na'], r = su.result, open = su.decision === 'go' && !r;
      const res = r ? `<span class="dk-chip ${r.net >= 0 ? 'ok' : 'bad'}" data-noi18n>${money(r.net)}${r.r !== null && r.r !== undefined ? ` · ${r.r >= 0 ? '+' : ''}${r.r}R` : ''}</span>` : open ? '<span class="dk-chip m-mt5demo">в позиции</span>' : '';
      const body = openSu.has(su.id) ? suBody(su) : '';
      return `<div class="dk-su ${su.decision || ''} ${openSu.has(su.id) ? 'open' : ''}" data-id="${su.id}"><div class="dk-su-h"><b class="${su.side === 'long' ? 'pos' : 'neg'}" data-noi18n>${su.side === 'long' ? '▲ LONG' : '▼ SHORT'}</b><span data-noi18n>${esc(su.symbol)} ${esc(su.interval)}</span>${su.by === 'ai' || (su.ai && !su.ai.error) ? '<span class="dk-chip m-ai" data-noi18n>Claude</span>' : ''}${su.scout ? `<span class="dk-chip m-sc" data-noi18n>${esc(scoutTxt(su))}</span>` : ''}<span class="spacer"></span><span class="muted" data-noi18n>${utc(su.t)}</span></div>
        <div class="dk-su-m"><span class="dk-dots">${dots}</span><span class="spacer"></span><span class="dk-chip ${dec[1]}">${dec[0]}</span>${res}</div>
        ${su.decision === 'skip' && su.why ? `<div class="dk-su-why">${esc(su.why.join('; '))}</div>` : su.decision === 'go' ? `<div class="dk-su-why" data-noi18n>${pxs(su.symbol, su.entry ?? su.fill)} · SL ${pxs(su.symbol, su.sl)} · TP ${pxs(su.symbol, su.tp)} · ${su.qty} · ${T('риск')} ${su.riskMoney} USD</div>` : ''}${body}</div>`;
    }).join('') || empty;
  }
  function positions() {
    const ps = view.positions || [], cl = (view.closed || []).slice(-8).reverse();
    $('dkPosN').textContent = `${ps.length} / ${view.cfg.risk.maxOpen}`;
    const pnl = p => { const px = p.last ?? p.entry; return Number.isFinite(p.profit) ? p.profit : (px - p.entry) * (p.side === 'long' ? 1 : -1) * p.qty * p.valuePerUnit; };
    $('dkPos').innerHTML = (ps.length ? `<table class="dk-tbl"><tr><th>Символ</th><th>Объём</th><th>Вход</th><th>SL / TP</th><th>P&L</th><th></th></tr>${ps.map(p => { const v = pnl(p); return `<tr><td data-noi18n><b class="${p.side === 'long' ? 'pos' : 'neg'}">${p.side === 'long' ? '▲' : '▼'}</b> ${esc(p.symbol)}</td><td data-noi18n>${p.qty}</td><td data-noi18n>${pxs(p.symbol, p.entry)}</td><td data-noi18n>${pxs(p.symbol, p.sl)}<br>${pxs(p.symbol, p.tp)}</td><td class="${v >= 0 ? 'pos' : 'neg'}" data-noi18n>${money(v)}</td><td><button class="dk-mini" data-close="${p.id}" title="Закрыть позицию">✕</button></td></tr>`; }).join('')}</table>` : `<div class="muted dk-small">Открытых позиций нет</div>`)
      + (cl.length ? `<details class="dk-cl"><summary>Последние сделки (${cl.length})</summary><table class="dk-tbl">${cl.map(c => `<tr><td data-noi18n>${c.side === 'long' ? '▲' : '▼'} ${esc(c.symbol)}</td><td data-noi18n>${utc(c.xt)}</td><td>${esc(T(EXIT[c.why] || c.why))}</td><td class="${c.net >= 0 ? 'pos' : 'neg'}" data-noi18n>${money(c.net)}${c.r !== null && c.r !== undefined ? ` · ${c.r}R` : ''}</td></tr>`).join('')}</table></details>` : '');
    $('dkPos').querySelectorAll('[data-close]').forEach(b => b.onclick = async () => {
      if (!confirm(T(view.mode === 'mt5demo' ? 'Закрыть позицию на демо-счёте по рынку?' : 'Закрыть позицию по текущей цене?'))) return;
      b.disabled = true; const r = await api(`/api/desk/${view.id}/close`, { pid: b.dataset.close }); if (!r.ok) alert(r.error); full();
    });
  }
  const EXIT = { sl: 'стоп', tp: 'тейк', strategy: 'выход стратегии', manual: 'вручную', broker: 'брокер', reverse: 'разворот', flat: 'по времени' };
  function news() {
    const n = view.news || {}, cfg = view.cfg.news;
    const imp = { High: 'hi', Medium: 'md', Low: 'lo' };
    const ev = (n.next || []).map(e => `<div class="dk-ev"><span class="dk-imp ${imp[e.impact] || ''}"></span><span data-noi18n>${utc(e.t)}</span><b data-noi18n>${esc(e.country)}</b><span data-noi18n>${esc(e.title)}</span></div>`).join('');
    const mood = n.mood && n.mood.assets ? Object.entries(n.mood.assets).map(([k, m]) => `<div class="dk-mood"><b data-noi18n>${esc(k)}</b><span class="dk-mbar"><i style="left:${50 + Math.min(0, m.score) * 50}%;width:${Math.abs(m.score) * 50}%" class="${m.score >= 0 ? 'pos' : 'neg'}"></i></span><span data-noi18n class="${m.score >= 0 ? 'pos' : 'neg'}">${m.score >= 0 ? '+' : ''}${m.score}</span><div class="dk-why" data-noi18n>${esc(m.why || '')}</div></div>`).join('') : '';
    const heads = (n.heads || []).slice(0, 8).map(h => `<div class="dk-hl" data-noi18n>${h.t ? `<span>${utc(h.t).slice(6)}</span>` : ''}${esc(h.title)}</div>`).join('');
    const errs = Object.entries(n.feedsErr || {}).filter(([, v]) => v).map(([u, v]) => `${new URL(u).hostname}: ${v}`);
    $('dkNews').innerHTML = `
      ${cfg.calendar ? `<div class="dk-sub">Календарь · пауза ${cfg.before} мин до и ${cfg.after} мин после</div>${ev || `<div class="muted dk-small">${n.calAt ? 'Важных событий по этим валютам впереди нет' : 'Календарь ещё не загружен'}</div>`}${n.calErr ? `<div class="dk-err-s" data-noi18n>${esc(n.calErr)}</div>` : ''}` : '<div class="muted dk-small">Календарь выключен</div>'}
      ${cfg.headlines ? `<div class="dk-sub">Настроение заголовков${cfg.moodFilter ? ' · фильтр включён' : ' · для информации'}</div>${mood || `<div class="muted dk-small">${n.moodErr ? '' : 'Оценки ещё нет — появится после первых заголовков'}</div>`}${n.mood && n.mood.summary ? `<div class="dk-why" data-noi18n>${esc(n.mood.summary)}</div>` : ''}${n.moodErr ? `<div class="dk-err-s" data-noi18n>${esc(n.moodErr)}</div>` : ''}
        <details class="dk-cl"><summary>Заголовки</summary>${heads || '<div class="muted dk-small">пока пусто</div>'}${errs.length ? `<div class="dk-err-s" data-noi18n>${esc(errs.join('; '))}</div>` : ''}</details>` : ''}`;
  }
  function markets() {
    const mk = view.mk || {};
    $('dkMk').innerHTML = Object.entries(mk).map(([k, m]) => `<div class="dk-mkc ${m.error ? 'bad' : ''}"><b data-noi18n>${esc(m.symbol)} ${esc(m.interval)}</b><span class="muted" data-noi18n>${esc(m.src)}</span>
      ${m.base ? `<span class="dk-small" data-noi18n>${T('бэктест')}: ${m.base.n} ${T('сд.')}, PF ${m.base.pf ?? '—'}, ${m.base.win ?? '—'}%</span>` : m.scouts ? `<span class="dk-sct" data-noi18n>${Object.entries(m.scouts).map(([i, x]) => `<span class="${(view.cfg.scouts.on || []).includes(i) ? '' : 'off'}"><i>${esc(T(SCN[i] || i))}</i><b class="${x.pf === null ? '' : x.pf >= 1 ? 'pos' : 'neg'}">${x.n ? `PF ${x.pf ?? '—'}` : '—'}</b><em>${x.n} ${T('сд.')}</em></span>`).join('')}</span>` : `<span class="dk-small">${T('торгует Стратег')}</span>`}<span class="dk-small muted" data-noi18n>${T('последний бар')} ${utc(m.lastBar)}</span>${m.error ? `<span class="dk-err-s" data-noi18n>${esc(m.error)}</span>` : ''}</div>`).join('')
      + `<div class="dk-mkc dk-strat"><b data-noi18n>${esc(view.title || '')}</b><span class="muted dk-small">${esc(T(SRC[view.strategy?.source] || 'стратегия'))}</span></div>`;
  }
  const SCN = { sweep: 'Ликвидность', asia: 'Азия', fvg: 'FVG', ob: 'Ордер-блок', snr: 'Уровни', retest: 'Пробой-ретест', silver: 'Silver Bullet', turtle: 'Turtle Soup', lbo: 'Пробой Лондона', orb: 'Открытие NY', nr7: 'NR7', squeeze: 'Сжатие', grail: 'Holy Grail', rsi2: 'RSI(2)' };
  const SRC = { chart: 'со графика', library: 'из библиотеки', mine: 'мой скрипт', builder: 'из конструктора', panda: 'от Panda', ai: 'Claude решает сам', scouts: 'сетапы по правилам', preset: 'готовая стратегия' };
  function renderLog() {
    if (!view) return;
    let L = view.log || [];
    if (filter === 'trades') L = L.filter(e => ['chief', 'executor'].includes(e.agent) || e.kind);
    else if (filter !== 'all') L = L.filter(e => e.agent === filter);
    $('dkLog').innerHTML = L.slice(-150).reverse().map(e => `<div class="dk-row s-${e.state}"><span class="dk-t" data-noi18n>${hms(e.t)}</span><span class="dk-ag" style="--c:${OF.ACC[e.agent]}">${OF.NAMES[e.agent]}</span><span class="dk-tx">${esc(e.text)}</span></div>`).join('') || `<div class="muted dk-small">${T('Пока тихо: агенты ждут закрытия бара.')}</div>`;
  }

  // ───────── setup dialog (new desk / settings of an existing one)
  function overlay(cls) {
    const ov = document.createElement('div'); ov.className = 'ind-ov vd-ov dk-ov2';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg vd-dlg ' + (cls || ''); ov.appendChild(dlg); document.body.appendChild(ov);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close2(); } };
    const close2 = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    document.addEventListener('keydown', onKey, true);
    return { ov, dlg, close: close2 };
  }
  const TFS = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d'];
  async function setup(existing) {
    const edit = !!existing, c = existing ? existing.cfg : null;
    const R = c ? c.risk : { riskPct: 1, maxOpen: 3, maxPerSymbol: 1, dailyLossPct: 3, maxTradesDay: 10, maxSpreadX: 3, slMode: 'strategy', slAtr: 1.5, slPct: 0.5, tpMode: 'strategy', tpR: 2, followExits: true, allowMinLot: false, sessionFrom: '', sessionTo: '' };
    const NW = c ? c.news : { calendar: true, impact: ['High'], before: 30, after: 30, headlines: true, moodEvery: 30, moodFilter: false, moodBlock: 0.6, feeds: ['https://feeds.bloomberg.com/markets/news.rss', 'https://feeds.bloomberg.com/economics/news.rss', 'https://www.investing.com/rss/news_1.rss', 'https://www.investing.com/rss/news_95.rss', 'https://investinglive.com/feed', 'https://www.fxstreet.com/rss/news', 'https://www.federalreserve.gov/feeds/press_all.xml', 'https://www.ecb.europa.eu/rss/press.html', 'https://cointelegraph.com/rss'] };
    const AN = c ? c.analyst : { minPf: 0 };
    const AI = (c && c.ai) || { mode: 'off', model: 'opus', council: false, wakeAtr: 1, wakeVolX: 2, wakeBreak: 20, cooldownBars: 3, perHour: 4, perDay: 30, bars: 120 };
    const { dlg, close: close2 } = overlay('dk-setup');
    let lib = [], mine = [], built = null;
    if (!edit) { const [l, m] = await Promise.all([api('/api/library'), api('/api/scripts')]); lib = (Array.isArray(l) ? l : []).filter(x => /страт|strateg/i.test(x.category + ' ' + x.name + ' ' + x.file)); mine = Array.isArray(m) ? m : []; await loadList(); }
    const chart = S.scripts.filter(isStrategy), PRE = (window.QLDeskBuilder && window.QLDeskBuilder.PRESETS) || [], tuned = {};
    const markets = edit ? c.markets.slice() : [{ symbol: S.symbol, interval: TFS.includes(S.interval) ? S.interval : '5m' }];
    const num = (id, v, step = 'any', min = '') => `<input type="number" id="${id}" value="${v}" step="${step}" ${min !== '' ? `min="${min}"` : ''} data-noi18n>`;
    dlg.innerHTML = `<div class="ind-h"><b>${edit ? 'Настройки деска' : 'Новый деск'}</b><span class="sp"></span><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
      <div class="ind-b vd-b dk-form">
        <div class="ind-row"><span class="ind-lbl">Название</span><span class="sp"></span><input type="text" id="dsName" data-noi18n value="${esc(edit ? existing.name : T('Мой деск'))}"></div>
        ${edit ? `<div class="vd-meta" data-noi18n>${esc(existing.title)} · ${esc(c.markets.map(m => m.symbol + ' ' + m.interval).join(', '))} · ${esc(T(MODE_TXT[c.mode]))}</div><p class="vd-hint">Стратегия, рынки и режим задают деск — чтобы их сменить, соберите новый деск.</p>` : `
        <div class="ind-grp dk-strat-only">1. Стратегия — как её собрать?</div>
        <div class="dk-acc dk-strat-only" id="dsSrc">
          <details class="dk-ac" data-k="words"><summary><b>Описать словами</b><span>Расскажите идею обычными словами — Panda напишет правила, вы проверите их на графике.</span></summary>
            <div class="dk-ac-b"><textarea id="dsWords" rows="3" placeholder="${esc(T('Например: покупать, когда цена снимает минимум азиатской сессии и закрывается выше; стоп за минимумом, тейк 2R'))}"></textarea>
            <button class="st-btn" id="dsPanda" type="button">${PANDA}<span>Отправить Panda</span></button><p class="vd-hint">Окно закроется, Panda напишет стратегию и поставит её на график. Потом вернитесь сюда и выберите её в «С графика».</p></div></details>
          <details class="dk-ac" data-k="ready" ${chart.length ? '' : 'open'}><summary><b>Готовая стратегия</b><span>Выберите одну из ${PRE.length + 1 + lib.length} готовых стратегий и подстройте её.</span></summary>
            <div class="dk-ac-b dk-pre-list">
              <div class="dk-pg">ICT и ликвидность</div>
              <label class="dk-pi"><input type="radio" name="dsS" value="scouts"><span><b>Разведчики</b><em>14 сетапов по правилам: ICT и ликвидность, сессии Лондона и Нью-Йорка, классика (Turtle Soup, Holy Grail, NR7, сжатие, RSI(2)); стоп за структурой</em></span></label>
              <div class="dk-scopts hidden" id="dsScOpts">
            ${[['sweep','Ликвидность','снятие минимума/максимума свинга с возвратом'],['asia','Азия','снятие границы азиатской сессии в часы Лондона'],['fvg','FVG','первый возврат в разрыв после импульса'],['ob','Ордер-блок','первый возврат в блок перед сломом структуры'],['silver','Silver Bullet','ICT: снятие ликвидности и FVG в окнах 03–04, 10–11, 14–15 по Нью-Йорку (M1–M5)'],['turtle','Turtle Soup','ложный пробой 20-барного минимума/максимума (Рашке, Коннорс)'],['lbo','Пробой Лондона','первое закрытие за диапазоном Азии после открытия Лондона (M5–M30)'],['orb','Открытие NY','пробой диапазона первых 15 минут Нью-Йорка в сторону его закрытия (M1–M15)'],['snr','Уровни','отбой от уровня из 3+ касаний'],['retest','Пробой-ретест','пробой уровня и первый удержанный ретест'],['nr7','NR7','пробой самого узкого бара из 7 (Крэбел)'],['squeeze','Сжатие','Боллинджер внутри Кельтнера 6+ баров, выход по импульсу (TTM squeeze)'],['grail','Holy Grail','ADX выше 30, первый откат к EMA20 и продолжение (Рашке)'],['rsi2','RSI(2)','RSI(2) ниже 10 над SMA200 — откат в тренде (Коннорс)']].map(x => `<label class="ind-bool" title="${esc(T(x[2]))}"><input type="checkbox" class="dsSc" value="${x[0]}" checked><span><b>${T(x[1])}</b> — ${T(x[2])}</span></label>`).join('')}
            <div class="dk-grid"><label>Тейк, R</label>${num('dsScRr', 2, 0.5, 1)}<label>Сколько разведчиков должны совпасть</label>${num('dsScAgree', 1, 1, 1)}<label>Стоп от входа, ATR: от и до</label><span class="dk-two">${num('dsScSlMin', 0.2, 0.1, 0.1)}${num('dsScSlMax', 4, 0.5, 0.5)}</span></div>
            <p class="vd-hint">${T('Сетап со стопом уже или шире этих границ пропускается: узкий стоп выбивает шум, широкий ломает размер позиции.')} ${T('Полоса 1,5–4 ATR на истории золота, евро и биткоина оставила 20% сделок, PF прошедших связок почти не изменился.')}</p>
            <label class="ind-bool"><input type="checkbox" id="dsScBoard" checked> <span><b>${T('Доска')}</b> — ${T('разведчики смотрят ещё и старшие таймфреймы, решение принимается по всей картине')}</span></label>
            <div class="dk-tfs" id="dsScTfs">${['15m', '30m', '1h', '4h'].map(t => `<label><input type="checkbox" class="dsScTf" value="${t}" ${t === '15m' || t === '1h' ? 'checked' : ''}><span data-noi18n>${t}</span></label>`).join('')}<span class="muted dk-small">${T('старшие ТФ к рынку деска')}</span></div>
            <label class="ind-bool"><input type="checkbox" id="dsScGate" checked> <span><b>${T('Ворота перевеса')}</b> — ${T('торгуют только связки «разведчик × ТФ», которые на истории этого рынка после спреда и комиссий дали')}</span></label>
            <div class="dk-grid"><label>PF не ниже</label>${num('dsScGPf', 1.15, 0.05, 0.5)}<label>Сделок на истории не меньше</label>${num('dsScGN', 80, 10, 10)}<label>Риск, если перевес не доказан, % (0 — обычный)</label>${num('dsScGU', 0.25, 0.05, 0)}</div>
            <label class="ind-bool"><input type="checkbox" id="dsScGH" checked> <span>${T('и плюс в обеих половинах истории (защита от случайного PF)')}</span></label>
            <label class="ind-bool"><input type="checkbox" id="dsScGd" checked> <span><b>${T('Страж')}</b> — ${T('выключать связку, если вживую она теряет')}</span></label>
            <div class="dk-grid"><label>PF за последние N сделок ниже</label><span class="dk-two">${num('dsScGdPf', 0.9, 0.05, 0)}${num('dsScGdN', 30, 5, 10)}</span><label>или просадка связки, R</label>${num('dsScGdDd', 10, 1, 1)}</div>
            <p class="vd-hint">Правила разведчиков фиксированы и под рынок не подгоняются. При сборке деск проверит каждого на истории выбранных рынков и покажет PF. Чтобы Claude отбирал их сетапы, выберите выше «Стратегия + Стратег».</p>
          </div>
              ${[...new Set(PRE.map(x => x.g))].map(g => `<div class="dk-pg">${T(g)}</div>${PRE.filter(x => x.g === g).map(x => `<label class="dk-pi"><input type="radio" name="dsS" value="preset:${x.id}"><span><b>${T(x.name)}</b><em>${T(x.d)}</em></span><button class="dk-mini dk-tune" data-tune="${x.id}" type="button" title="${esc(T('Открыть в конструкторе и подстроить'))}">${T('Настроить')}</button><i class="dk-tuned muted" data-tuned="${x.id}"></i></label>`).join('')}`).join('')}
              ${lib.length ? `<div class="dk-pg">${T('Из библиотеки')}</div>${lib.map(x => `<label class="dk-pi"><input type="radio" name="dsS" value="lib:${esc(x.file)}"><span><b data-noi18n>${esc(x.name)}</b><em>${esc(x.file)}</em></span></label>`).join('')}` : ''}
            </div></details>
          <details class="dk-ac" data-k="rules"><summary><b>Свои правила</b><span>Задайте условия сами, например «EMA 9 пересекает EMA 21 вверх и RSI выше 50».</span></summary>
            <div class="dk-ac-b"><label class="dk-pi"><input type="radio" name="dsS" value="builder"><span><b>Конструктор правил</b><em id="dsBuilt">${T('правила ещё не собраны')}</em></span><button class="st-btn" id="dsBuild" type="button">Собрать правила…</button></label></div></details>
          <details class="dk-ac" data-k="chart" ${chart.length ? 'open' : ''}><summary><b>С графика или мои скрипты</b><span>Стратегия, которая уже стоит на графике или сохранена у вас.</span></summary>
            <div class="dk-ac-b">
              ${chart.map((s, i) => `<label class="dk-pi"><input type="radio" name="dsS" value="chart:${i}" ${i === 0 ? 'checked' : ''}><span><b data-noi18n>${esc(s.result?.title || s.name)}</b><em>${T('на графике')}</em></span></label>`).join('')}
              ${mine.map(x => `<label class="dk-pi"><input type="radio" name="dsS" value="mine:${esc(x.file)}"><span><b data-noi18n>${esc(x.name)}</b><em>${T('мой скрипт')}</em></span></label>`).join('')}
              ${chart.length || mine.length ? '' : `<p class="vd-hint">${T('На графике нет стратегий и сохранённых скриптов нет.')}</p>`}
            </div></details>
          <details class="dk-ac" data-k="copy"><summary><b>Скопировать мой деск</b><span>Начать с настроек одного из ваших десков: стратегия, рынки, риск и Стратег.</span></summary>
            <div class="dk-ac-b">
              ${list.length ? list.map(d => `<label class="dk-pi"><input type="radio" name="dsS" value="copy:${esc(d.id)}"><span><b data-noi18n>${esc(d.name)} · ${esc(T(d.title || ''))}</b><em data-noi18n>${esc((d.markets || []).map(m => m.symbol + ' ' + m.interval).join(', '))}</em></span></label>`).join('') : `<p class="vd-hint">${T('Десков пока нет.')}</p>`}
            </div></details>
        </div>
        <p class="vd-hint dk-strat-only">Деск берёт стоп и тейк из strategy.exit(stop=…, limit=…) стратегии. Если стопа нет — ставит свой по ATR (ниже).</p>
        <div class="ind-grp">2. Рынки <span class="muted">(до 8)</span></div>
        <div id="dsMk"></div>
        <div class="dk-row-btns"><button class="st-btn" id="dsAddCur" type="button">＋ Текущий график</button>${['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD'].map(x => `<button class="dk-mini dsQuick" data-sym="${x}" type="button" data-noi18n>＋ ${x}</button>`).join('')}<button class="st-btn" id="dsAdd" type="button">＋ Рынок</button></div>
        <div class="ind-grp">3. Что делает Исполнитель</div>
        <label class="dk-opt dk-mode"><input type="radio" name="dsMode" value="signals"><span><b>Сигналы</b> — деск сам ничего не открывает: каждый сетап, прошедший всех агентов, приходит в Telegram с входом, стопом, тейком и объёмом. Результаты считаются как на бумаге.</span></label>
        <label class="dk-opt dk-mode"><input type="radio" name="dsMode" value="paper" checked><span><b>Бумажный счёт</b> — сделки на виртуальном счёте с реальными котировками и издержками. Стартовый баланс: ${num('dsStart', 10000, 100, 10)} USD</span></label>
        <label class="dk-opt dk-mode ${mt5.ready ? '' : 'off'}"><input type="radio" name="dsMode" value="mt5demo" ${mt5.ready ? '' : 'disabled'}><span><b>MT5 демо</b> — ордера уходят в MetaTrader 5, только если терминал на демо-счёте; на реальном деск откажется. ${mt5.ready ? `<span class="muted" data-noi18n>${esc(mt5.server)}</span>` : '<span class="muted">MT5 не подключён</span>'}</span></label>`}
        <div class="ind-grp">${T('Кто принимает решения')}</div>
        <label class="dk-opt dk-mode"><input type="radio" name="dsAi" value="off" ${AI.mode === 'off' ? 'checked' : ''} ${edit && AI.mode === 'trader' ? 'disabled' : ''}><span><b>Правила стратегии</b> — сделки открывает только стратегия, Claude не участвует.</span></label>
        <label class="dk-opt dk-mode"><input type="radio" name="dsAi" value="filter" ${AI.mode === 'filter' ? 'checked' : ''} ${edit && AI.mode === 'trader' ? 'disabled' : ''}><span><b>Стратегия + Стратег</b> — стратегия даёт сигнал, Claude решает, брать его или пропустить. Уровни остаются у стратегии.</span></label>
        <label class="dk-opt dk-mode"><input type="radio" name="dsAi" value="trader" ${AI.mode === 'trader' ? 'checked' : ''} ${edit && AI.mode !== 'trader' ? 'disabled' : ''}><span><b>Стратег торгует сам</b> — стратегия не нужна: когда рынок двинулся, Claude смотрит график и решает LONG, SHORT или ждать; стоп и тейк выбирает из предложенных деском.</span></label>
        <div class="dk-aiopts" id="dsAiOpts">
          <div class="dk-grid">
            <label>Модель</label><select id="dsAiModel" data-noi18n><option value="opus">Opus</option><option value="sonnet">Sonnet</option><option value="haiku">Haiku</option></select>
            <label>Вызовов Claude: в час / в день</label><span class="dk-two">${num('dsAiHour', AI.perHour, 1, 1)}${num('dsAiDay', AI.perDay, 1, 1)}</span>
            <label>Баров на графике для Claude</label>${num('dsAiBars', AI.bars, 10, 40)}
          </div>
          <label class="ind-bool"><input type="checkbox" id="dsAiCouncil" ${AI.council ? 'checked' : ''}> <span>Совет: три роли спорят (за, против, Риск с правом вето), судья решает — 4 вызова на одно решение</span></label>
          <div class="dk-trader-only">
            <div class="dk-grid">
              <label>Звать, когда ход за 3 бара ≥ ATR ×</label>${num('dsAiAtr', AI.wakeAtr, 0.1, 0)}
              <label>… или объём ≥ среднего ×</label>${num('dsAiVol', AI.wakeVolX, 0.5, 0)}
              <label>… или пробой максимума/минимума N баров</label>${num('dsAiBrk', AI.wakeBreak, 1, 0)}
              <label>Пауза между вызовами, баров</label>${num('dsAiCool', AI.cooldownBars, 1, 0)}
            </div>
          </div>
          <p class="vd-hint">Каждый вызов расходует лимит вашей подписки Claude (или API-ключа). Ответ без ссылок на данные, с уровнями не из предложенных или ошибка — это «ждать». Лимиты риска, пауза по новостям и запрет реального счёта остаются за правилами. Проверить Стратега до запуска можно слепым бэктестом в карточке деска.</p>
        </div>
        <div class="ind-grp">${edit ? '' : '4. '}Риск-менеджер и Казначей</div>
        <div class="dk-grid">
          <label>Риск на сделку, %</label>${num('dsRisk', R.riskPct, 0.1, 0.01)}
          <label>Позиций одновременно</label>${num('dsMaxOpen', R.maxOpen, 1, 1)}
          <label>Позиций на символ</label>${num('dsPerSym', R.maxPerSymbol, 1, 1)}
          <label>Дневной лимит убытка, %</label>${num('dsDay', R.dailyLossPct, 0.5, 0)}
          <label>Худший случай дня, % (0 — выкл)</label>${num('dsWorst', R.dayWorstPct || 0, 0.5, 0)}
          <label>Входов в день</label>${num('dsTrades', R.maxTradesDay, 1, 1)}
          <label>Спред не шире обычного ×</label>${num('dsSpread', R.maxSpreadX, 0.5, 0)}
          <label>Стоп</label><select id="dsSl"><option value="strategy">из стратегии, иначе ATR</option><option value="atr">ATR</option><option value="pct">процент от цены</option></select>
          <label>Стоп: ATR × / %</label><span class="dk-two">${num('dsSlAtr', R.slAtr, 0.1, 0.1)}${num('dsSlPct', R.slPct, 0.05, 0.01)}</span>
          <label>Тейк</label><select id="dsTp"><option value="strategy">из стратегии</option><option value="r">в R от стопа</option><option value="none">без тейка</option></select>
          <label>Тейк, R</label>${num('dsTpR', R.tpR, 0.1, 0.1)}
          <label>Трейлинг-стоп, пипсов (0 — выкл)</label>${num('dsTrail', c ? (R.trailPips || 0) : 20, 1, 0)}
          <label>Шаг трейлинга, пипсов (0 — тот же)</label>${num('dsTrailStep', R.trailStep || 0, 1, 0)}
          <label>Размер пипса (0 — по символу)</label>${num('dsPip', R.pipSize || 0, 0.0001, 0)}
          <label>Теневой трейлинг для сравнения, пипсов (0 — выкл)</label>${num('dsTrailSh', R.trailShadow || 0, 1, 0)}
          <label>R:R после комиссий не ниже (0 — выкл)</label>${num('dsNetRR', R.minNetRR || 0, 0.1, 0)}
          <label>Окно входов, UTC</label><span class="dk-two"><input type="text" id="dsFrom" placeholder="07:00" value="${esc(R.sessionFrom)}" data-noi18n><input type="text" id="dsTo" placeholder="21:00" value="${esc(R.sessionTo)}" data-noi18n></span>
          <label>Закрыть все позиции в, UTC (пусто — выкл)</label><input type="text" id="dsFlat" placeholder="20:55" value="${esc(R.flatAt || '')}" data-noi18n>
        </div>
        <p class="vd-hint">Худший случай дня — убыток за сегодня плюс то, что потеряют все открытые позиции на своих стопах, плюс новая сделка. Если сумма больше лимита, входа не будет. Чтобы деск не входил заново после закрытия по времени, задайте окно входов.</p>
        <p class="vd-hint" id="dsTrailHint"></p>
        <label class="ind-bool"><input type="checkbox" id="dsFollow" ${R.followExits ? 'checked' : ''}> <span>Закрывать, когда стратегия сама выходит (выходы и развороты)</span></label>
        <label class="ind-bool"><input type="checkbox" id="dsMinLot" ${R.allowMinLot ? 'checked' : ''}> <span>Если минимальный лот рискует больше заданного % — всё равно входить минимальным</span></label>
        <div class="ind-grp">Аналитик</div>
        <div class="dk-grid"><label>Не входить, если PF режима в бэктесте ниже</label>${num('dsMinPf', AN.minPf, 0.1, 0)}</div>
        <p class="vd-hint">0 — Аналитик только пишет оценку. Режим = тренд/флэт, волатильность и сессия бара перед входом; PF — как стратегия торговала в таком режиме на истории.</p>
        <div class="ind-grp">Календарь и Новостник</div>
        <label class="ind-bool"><input type="checkbox" id="dsCal" ${NW.calendar ? 'checked' : ''}> <span>Пауза вокруг важных новостей по валютам символа</span></label>
        <div class="dk-grid"><label>До / после события, мин</label><span class="dk-two">${num('dsBefore', NW.before, 5, 0)}${num('dsAfter', NW.after, 5, 0)}</span>
          <label>Важность</label><select id="dsImp"><option value="High">только высокая</option><option value="High,Medium">высокая и средняя</option></select></div>
        <label class="ind-bool"><input type="checkbox" id="dsHead" ${NW.headlines ? 'checked' : ''}> <span>Читать заголовки (RSS) и оценивать настроение через Claude (Haiku, ваша подписка)</span></label>
        <div class="dk-grid"><label>Оценивать раз в, мин</label>${num('dsEvery', NW.moodEvery, 5, 10)}</div>
        <label class="ind-bool"><input type="checkbox" id="dsMoodF" ${NW.moodFilter ? 'checked' : ''}> <span>Фильтр: не входить против сильного фона новостей (|оценка| ≥ ${num('dsMoodB', NW.moodBlock, 0.1, 0.1)})</span></label>
        <details class="dk-cl"><summary>Ленты новостей</summary><textarea id="dsFeeds" rows="6" data-noi18n>${esc(NW.feeds.join('\n'))}</textarea></details>
        <label class="ind-bool"><input type="checkbox" id="dsTg" ${!c || c.telegram ? 'checked' : ''}> <span>Сообщать о сделках в Telegram (если подключён в «Сигналах»)</span></label>
      </div>
      <div class="ind-f"><span class="dk-ferr" id="dsErr" data-noi18n></span><span class="sp"></span><button class="ind-btn" data-a="close">Отмена</button><button class="ind-btn pri" data-a="go">${edit ? 'Сохранить' : 'Собрать деск'}</button></div>`;
    dlg.querySelector('#dsAiModel').value = AI.model || 'opus';
    const aiMode = () => (dlg.querySelector('input[name="dsAi"]:checked') || {}).value || 'off';
    const syncSc = () => { const el = dlg.querySelector('#dsScOpts'); if (el) el.classList.toggle('hidden', ((dlg.querySelector('input[name="dsS"]:checked') || {}).value) !== 'scouts'); };
    dlg.querySelectorAll('input[name="dsS"]').forEach(r => r.addEventListener('change', syncSc)); syncSc();
    const PIP_CCY = 'EUR|GBP|USD|AUD|NZD|CAD|CHF|JPY|SEK|NOK|DKK|SGD|HKD|MXN|ZAR|TRY|PLN|CNH';
    const pipOf = (sym, ov) => { if (ov > 0) return ov; const x = String(sym || '').toUpperCase().replace(/[^A-Z]/g, ''); if (/^XAU/.test(x)) return 0.1; if (/^XAG/.test(x)) return 0.01; const m = x.match(new RegExp(`^(${PIP_CCY})(${PIP_CCY})`)); return m ? (m[2] === 'JPY' ? 0.01 : 0.0001) : 1; };
    const syncTrail = () => {
      const el = dlg.querySelector('#dsTrailHint'); if (!el) return;
      const tp = +(dlg.querySelector('#dsTrail') || {}).value || 0, stp = +(dlg.querySelector('#dsTrailStep') || {}).value || tp, ov = +(dlg.querySelector('#dsPip') || {}).value || 0;
      const syms = edit ? existing.cfg.markets.map(m => m.symbol) : markets.map(m => m.symbol).filter(Boolean);
      if (!(tp > 0)) { el.textContent = T('Трейлинг выключен: стоп стоит там, где его поставил Казначей.'); return; }
      const f = x => +x.toFixed(6);
      el.textContent = T(`Трейлинг: когда цена пройдёт ${tp} п. в плюс, стоп переносится в безубыток, дальше каждые ${stp} п. — на ${stp} п. ближе. Стоп только подтягивается. ${[...new Set(syms)].map(x => `${x}: ${tp} × ${f(pipOf(x, ov))} = ${f(tp * pipOf(x, ov))}`).join(', ')}`);
    };
    dlg.querySelectorAll('#dsTrail, #dsTrailStep, #dsPip').forEach(x => x.addEventListener('input', syncTrail));
    setTimeout(syncTrail, 0); dlg.addEventListener('click', () => setTimeout(syncTrail, 0));
    const syncAi = () => { const m = aiMode(); dlg.querySelector('#dsAiOpts').classList.toggle('hidden', m === 'off'); dlg.querySelectorAll('.dk-trader-only').forEach(x => x.classList.toggle('hidden', m !== 'trader')); if (!edit) dlg.querySelectorAll('.dk-strat-only').forEach(x => x.classList.toggle('hidden', m === 'trader')); };
    dlg.querySelectorAll('input[name="dsAi"]').forEach(x => x.onchange = syncAi); syncAi();
    dlg.querySelector('#dsSl').value = R.slMode; dlg.querySelector('#dsTp').value = R.tpMode; dlg.querySelector('#dsImp').value = NW.impact.includes('Medium') ? 'High,Medium' : 'High';
    dlg.querySelector('.ind-x').onclick = close2; dlg.querySelector('[data-a="close"]').onclick = close2;
    const err = t => { dlg.querySelector('#dsErr').textContent = t || ''; };
    if (!edit) {
      const mkBox = dlg.querySelector('#dsMk');
      const drawMk = () => {
        mkBox.innerHTML = markets.map((m, i) => `<div class="dk-mrow"><input type="text" value="${esc(m.symbol)}" data-i="${i}" class="dsSym" data-noi18n placeholder="XAUUSD"><select data-i="${i}" class="dsTf" data-noi18n>${TFS.map(t => `<option ${t === m.interval ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="dk-mini" data-rm="${i}" type="button" title="Убрать">✕</button></div>`).join('');
        mkBox.querySelectorAll('.dsSym').forEach(x => x.oninput = () => { markets[+x.dataset.i].symbol = x.value.trim().toUpperCase(); });
        mkBox.querySelectorAll('.dsTf').forEach(x => x.onchange = () => { markets[+x.dataset.i].interval = x.value; });
        mkBox.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { markets.splice(+x.dataset.rm, 1); drawMk(); });
      };
      drawMk();
      dlg.querySelectorAll('.dsQuick').forEach(x => x.onclick = () => { const iv = markets.length ? markets[markets.length - 1].interval : '5m'; if (markets.length < 8 && !markets.some(m => m.symbol === x.dataset.sym && m.interval === iv)) markets.push({ symbol: x.dataset.sym, interval: iv }); drawMk(); });
      dlg.querySelector('#dsAddCur').onclick = () => { if (markets.length < 8 && !markets.some(m => m.symbol === S.symbol && m.interval === S.interval)) markets.push({ symbol: S.symbol, interval: TFS.includes(S.interval) ? S.interval : '5m' }); drawMk(); };
      dlg.querySelector('#dsAdd').onclick = () => { if (markets.length < 8) markets.push({ symbol: '', interval: '5m' }); drawMk(); };
      dlg.querySelector('#dsBuild').onclick = e => {
        e.preventDefault();
        if (!window.QLDeskBuilder) return alert(T('Конструктор не загрузился'));
        window.QLDeskBuilder.open(r => { built = r; dlg.querySelector('input[value="builder"]').checked = true; dlg.querySelector('#dsBuilt').textContent = r.name; syncSc(); }, built && built.state);
      };
      dlg.querySelectorAll('[data-tune]').forEach(b => b.onclick = e => {
        e.preventDefault(); const id = b.dataset.tune, p = PRE.find(x => x.id === id); if (!p || !window.QLDeskBuilder) return;
        window.QLDeskBuilder.open(r => { tuned[id] = r; const rb = dlg.querySelector(`input[value="preset:${id}"]`); rb.checked = true; dlg.querySelector(`[data-tuned="${id}"]`).textContent = T('изменено'); syncSc(); }, (tuned[id] && tuned[id].state) || window.QLDeskBuilder.presetState(p));
      });
      // only one section open at a time
      dlg.querySelectorAll('.dk-ac').forEach(d => d.addEventListener('toggle', () => { if (d.open) dlg.querySelectorAll('.dk-ac').forEach(o => { if (o !== d) o.open = false; }); }));
      // copying a desk: its markets, risk, news, the Strategist — the form shows them and can still be changed
      dlg.querySelectorAll('input[value^="copy:"]').forEach(rb => rb.addEventListener('change', async () => {
        const r = await api(`/api/desk/${rb.value.slice(5)}`); const d = r && r.desk; if (!d || !d.cfg) return;
        const cf = d.cfg, set = (id, v) => { const el = dlg.querySelector('#' + id); if (!el || v === undefined || v === null) return; if (el.type === 'checkbox') el.checked = !!v; else el.value = Array.isArray(v) ? v.join(',') : v; };
        markets.splice(0, markets.length, ...cf.markets.map(m => ({ ...m }))); drawMk();
        const Rk = cf.risk; Object.entries({ dsRisk: Rk.riskPct, dsMaxOpen: Rk.maxOpen, dsPerSym: Rk.maxPerSymbol, dsDay: Rk.dailyLossPct, dsWorst: Rk.dayWorstPct || 0, dsFlat: Rk.flatAt || '', dsTrades: Rk.maxTradesDay, dsSpread: Rk.maxSpreadX, dsSl: Rk.slMode, dsSlAtr: Rk.slAtr, dsSlPct: Rk.slPct, dsTp: Rk.tpMode, dsTpR: Rk.tpR, dsFollow: Rk.followExits, dsMinLot: Rk.allowMinLot, dsFrom: Rk.sessionFrom, dsTo: Rk.sessionTo, dsTrail: Rk.trailPips || 0, dsTrailStep: Rk.trailStep || 0, dsPip: Rk.pipSize || 0, dsTrailSh: Rk.trailShadow || 0, dsNetRR: Rk.minNetRR || 0, dsMinPf: cf.analyst && cf.analyst.minPf,
          dsCal: cf.news.calendar, dsBefore: cf.news.before, dsAfter: cf.news.after, dsHead: cf.news.headlines, dsMoodF: cf.news.moodFilter, dsMoodB: cf.news.moodBlock }).forEach(([k, v]) => set(k, v));
        const ai = cf.ai || { mode: 'off' }, ar = dlg.querySelector(`input[name="dsAi"][value="${ai.mode}"]`); if (ar) { ar.checked = true; }
        Object.entries({ dsAiModel: ai.model, dsAiHour: ai.perHour, dsAiDay: ai.perDay, dsAiBars: ai.bars, dsAiCouncil: ai.council, dsAiAtr: ai.wakeAtr, dsAiVol: ai.wakeVolX, dsAiBrk: ai.wakeBreak, dsAiCool: ai.cooldownBars }).forEach(([k, v]) => set(k, v));
        syncAi(); dlg.querySelector('#dsName').value = `${d.name} — ${T('копия')}`;
      }));
      dlg.querySelector('#dsPanda').onclick = () => {
        close2(); close();
        A.setChatCollapsed && A.setChatCollapsed(false);
        const p = $('prompt');
        const words = (dlg.querySelector('#dsWords') || {}).value || '';
        if (p && words.trim()) { p.value = T('Сделай стратегию для деска: ') + words.trim() + '\n' + T('Требования деска: strategy() со strategy.entry и strategy.exit(stop = …, limit = …) — стоп обязателен; без перерисовки; поставь её на график.'); p.focus(); return; }
        if (p) { p.value = T('Сделай стратегию для деска: ') + '\n' + T('Требования деска: strategy() со strategy.entry и strategy.exit(stop = …, limit = …) — стоп обязателен; без перерисовки; поставь её на график.'); p.focus(); p.setSelectionRange(T('Сделай стратегию для деска: ').length, T('Сделай стратегию для деска: ').length); p.dispatchEvent(new Event('input')); }
      };
    }
    dlg.querySelector('[data-a="go"]').onclick = async e => {
      const v = id => dlg.querySelector('#' + id), n = id => Number(v(id).value), ch = id => v(id).checked;
      const body = {
        name: v('dsName').value.trim() || 'Деск',
        risk: { riskPct: n('dsRisk'), maxOpen: n('dsMaxOpen'), maxPerSymbol: n('dsPerSym'), dailyLossPct: n('dsDay'), dayWorstPct: n('dsWorst'), flatAt: v('dsFlat').value.trim(), maxTradesDay: n('dsTrades'), maxSpreadX: n('dsSpread'), slMode: v('dsSl').value, slAtr: n('dsSlAtr'), slPct: n('dsSlPct'), tpMode: v('dsTp').value, tpR: n('dsTpR'), followExits: ch('dsFollow'), allowMinLot: ch('dsMinLot'), sessionFrom: v('dsFrom').value.trim(), sessionTo: v('dsTo').value.trim(), trailPips: n('dsTrail'), trailStep: n('dsTrailStep'), pipSize: n('dsPip'), trailShadow: n('dsTrailSh'), minNetRR: n('dsNetRR') },
        analyst: { minPf: n('dsMinPf') },
        news: { calendar: ch('dsCal'), before: n('dsBefore'), after: n('dsAfter'), impact: v('dsImp').value.split(','), headlines: ch('dsHead'), moodEvery: n('dsEvery'), moodFilter: ch('dsMoodF'), moodBlock: n('dsMoodB'), feeds: v('dsFeeds').value.split(/\s+/).filter(Boolean) },
        telegram: ch('dsTg'),
        ai: { mode: aiMode(), model: v('dsAiModel').value, council: ch('dsAiCouncil'), perHour: n('dsAiHour'), perDay: n('dsAiDay'), bars: n('dsAiBars'), wakeAtr: n('dsAiAtr'), wakeVolX: n('dsAiVol'), wakeBreak: n('dsAiBrk'), cooldownBars: n('dsAiCool'), lang: (window.QLI18n && window.QLI18n.lang) || 'ru' },
      };
      if (body.ai.council && body.ai.perHour < 4) return err(T('Совет делает 4 вызова на решение: поставьте не меньше 4 вызовов в час'));
      if ((body.risk.sessionFrom || body.risk.sessionTo) && !(/^\d\d:\d\d$/.test(body.risk.sessionFrom) && /^\d\d:\d\d$/.test(body.risk.sessionTo))) return err(T('Окно входов: оба времени в виде ЧЧ:ММ или оба пустые'));
      if (body.risk.flatAt && !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.risk.flatAt)) return err(T('Время закрытия: ЧЧ:ММ или пусто'));
      e.target.disabled = true;
      if (edit) {
        const r = await api(`/api/desk/${existing.id}/settings`, body);
        e.target.disabled = false; if (!r.ok) return err(r.error);
        close2(); view = r.desk; full(); loadList(); return;
      }
      const src = (dlg.querySelector('input[name="dsS"]:checked') || {}).value || '';
      let code = '', inputs = {}, source = 'chart';
      if (body.ai.mode === 'trader') source = 'ai';
      else if (src.startsWith('chart:')) { const s = chart[+src.slice(6)]; code = s.code; inputs = { ...(s.inputs || {}) }; delete inputs.__none; source = 'chart'; }
      else if (src === 'scouts') { const on = [...dlg.querySelectorAll('.dsSc:checked')].map(x => x.value); if (!on.length) { e.target.disabled = false; return err(T('Выберите хотя бы одного разведчика')); } source = 'scouts'; body.scouts = { on, rr: n('dsScRr'), minAgree: n('dsScAgree'), stopAtr: { min: n('dsScSlMin'), max: n('dsScSlMax') }, board: ch('dsScBoard'), tfs: [...dlg.querySelectorAll('.dsScTf:checked')].map(x => x.value),
        gate: { on: ch('dsScGate'), minPf: n('dsScGPf'), minN: n('dsScGN'), halves: ch('dsScGH'), unprovenRisk: n('dsScGU') }, guard: { on: ch('dsScGd'), minPf: n('dsScGdPf'), n: n('dsScGdN'), maxDdR: n('dsScGdDd') } }; }
      else if (src.startsWith('lib:')) { const r = await api(`/api/library/file?f=${encodeURIComponent(src.slice(4))}`); code = r.code || ''; source = 'library'; }
      else if (src.startsWith('mine:')) { const r = await api(`/api/scripts/file?f=${encodeURIComponent(src.slice(5))}`); code = r.code || ''; source = 'mine'; }
      else if (src.startsWith('preset:')) { const id = src.slice(7), p = PRE.find(x => x.id === id); if (!p) { e.target.disabled = false; return err(T('Выберите стратегию')); } code = tuned[id] ? tuned[id].code : window.QLDeskBuilder.generate(window.QLDeskBuilder.presetState(p)); source = 'preset'; }
      else if (src.startsWith('copy:')) { body.copyFrom = src.slice(5); source = 'copy'; }
      else if (!src) { e.target.disabled = false; return err(T('Выберите стратегию')); }
      else if (src === 'builder') { if (!built) { e.target.disabled = false; return err(T('Сначала соберите правила в конструкторе')); } code = built.code; source = 'builder'; }
      const mk = markets.filter(m => m.symbol);
      if (!mk.length) { e.target.disabled = false; return err(T('Добавьте хотя бы один рынок')); }
      body.code = code; body.inputs = inputs; body.source = source; body.markets = mk;
      body.mode = (dlg.querySelector('input[name="dsMode"]:checked') || {}).value || 'paper';
      body.account = { start: n('dsStart') };
      e.target.textContent = T('Считаю бэктест по рынкам…');
      const r = await api('/api/desk/create', body);
      e.target.disabled = false; e.target.textContent = T('Собрать деск');
      if (!r.ok) return err(r.error);
      close2(); cur = r.desk.id; await loadList(); if (!isOpen()) open(cur); else render();
    };
  }

  setInterval(() => { loadList(); }, 30000); loadList();
  window.QLDesk = { open, close, setup };
})();
