// Pandich Lab — tested ideas: what was already checked, on which market and period, and how it ended. The status comes from the app, not from Panda.
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { esc } = A, T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const ST = { held: ['прошла закрытую часть', 'ok'], cand: ['кандидат', 'warn'], none: ['нет перевеса', 'bad'], few: ['мало данных', 'na'] };
  const get = p => fetch(p).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
  const post = (p, b) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
  const n = (v, d = 3) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${+v.toFixed(d)}` : '—');
  const badge = s => `<span class="vl-badge ${ST[s][1]}">${esc(T(ST[s][0]))}</span>`;
  const low = s => String(s || '').toLowerCase().replace(/ё/g, 'е');

  async function open(openId) {
    if (document.querySelector('.ti-dlg')) return;
    const ov = document.createElement('div'); ov.className = 'ind-ov';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg jr-dlg ti-dlg'; ov.appendChild(dlg); document.body.appendChild(ov);
    const close = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    dlg.innerHTML = `<div class="ind-h"><b>Проверенные идеи</b><input class="jr-q" id="tiQ" placeholder="Название, рынок, правило" spellcheck="false"><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
      <div class="ti-f" id="tiF"></div>
      <div class="jr-main"><div class="jr-list" id="tiList"><div class="ind-empty">Загрузка…</div></div><div class="jr-view" id="tiView"></div></div>
      <div class="ind-f"><span class="muted jr-note">Panda видит этот список до новой проверки. Автопоиск его не получает, чтобы не подсмотреть закрытую часть истории. Записи хранятся только на вашем компьютере.</span></div>`;
    dlg.querySelector('.ind-x').onclick = close;
    const listEl = dlg.querySelector('#tiList'), viewEl = dlg.querySelector('#tiView'), qEl = dlg.querySelector('#tiQ'), fEl = dlg.querySelector('#tiF');
    let items = [], sel = openId || null, st = '';
    const shown = () => { const q = low(qEl.value).split(/\s+/).filter(Boolean); return items.filter(x => (!st || x.status === st) && q.every(w => low([x.name, x.rule, x.reason, x.source, ...x.words, ...x.tests.map(t => `${t.symbol} ${t.tf}`)].join(' ')).includes(w))); };
    function render() {
      const cnt = s => items.filter(x => !s || x.status === s).length, L = shown();
      fEl.innerHTML = [['', 'Все'], ...Object.entries(ST).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button class="ti-chip${st === k ? ' on' : ''}" data-s="${k}"><span>${esc(T(l))}</span> <b data-noi18n>${cnt(k)}</b></button>`).join('');
      fEl.querySelectorAll('button').forEach(b => { b.onclick = () => { st = b.dataset.s; render(); }; });
      listEl.innerHTML = L.length ? L.map(x => `<div class="jr-it${x.id === sel ? ' on' : ''}" data-id="${esc(x.id)}"><div class="jr-t" data-noi18n>${esc(x.name)}</div>
        <div class="jr-m" data-noi18n>${esc([...new Set(x.tests.map(t => `${t.symbol} ${t.tf}`))].slice(0, 3).join(', '))}${new Set(x.tests.map(t => `${t.symbol} ${t.tf}`)).size > 3 ? '…' : ''}</div><div class="ti-s">${badge(x.status)}</div></div>`).join('')
        : `<div class="ind-empty">${esc(T(items.length ? 'Ничего не найдено.' : 'Записей пока нет. Они появятся после первой полной проверки стратегии.'))}</div>`;
      listEl.querySelectorAll('.jr-it').forEach(d => { d.onclick = () => { sel = d.dataset.id; render(); }; });
      const x = L.find(i => i.id === sel) || L[0]; if (x) { sel = x.id; listEl.querySelector(`[data-id="${CSS.escape(x.id)}"]`).classList.add('on'); show(x); } else viewEl.innerHTML = '';
    }
    function show(x) {
      const ta = (k, l, v, rows) => `<label class="ti-l"><span>${esc(T(l))}</span><textarea data-k="${k}" rows="${rows}" spellcheck="false">${esc(v)}</textarea></label>`;
      viewEl.innerHTML = `<div class="jr-vh"><input class="ti-n" data-k="name" value="${esc(x.name)}" spellcheck="false" aria-label="${esc(T('Название'))}"><span class="sp"></span><button class="ind-btn pri hidden" id="tiSave">Сохранить</button><button class="ind-btn" id="tiDel">Удалить</button></div>
        <div class="ti-body"><div class="ti-tw"><table class="vd-tbl ti-t"><tr><th>${esc(T('Рынок'))}</th><th>${esc(T('Период'))}</th><th>${esc(T('Сделок'))}</th><th>${esc(T('После издержек'))}</th><th>${esc(T('Статус'))}</th></tr>
        ${x.tests.map(t => `<tr><td data-noi18n>${esc(t.symbol)} ${esc(t.tf)}</td><td data-noi18n>${esc(t.from)}<br>${esc(t.to)}</td><td data-noi18n>${t.n ?? '—'}${t.nMax ? `–${t.nMax}` : ''}</td>
          <td><span data-noi18n>${n(t.v)} ${esc(t.unit === 'п' ? T('п') : t.unit)}${Number.isFinite(t.lo) ? `<br><span class="muted">[${n(t.lo)}, ${n(t.hi)}] ${t.ci || 95}%</span>` : ''}${Number.isFinite(t.pf) ? `<br><span class="muted">PF ${t.pf}</span>` : ''}</span>${Number.isFinite(t.rand) ? `<br><span class="muted"><span>случайные входы не хуже</span>: <span data-noi18n>${t.rand}%</span></span>` : ''}${t.held ? `<br><span class="muted"><span>закрытая часть</span>: <span data-noi18n>${t.held.n} · ${esc(t.held.unit)} ${t.held.v}</span></span>` : ''}</td>
          <td>${badge(t.status)}</td></tr>${t.note ? `<tr class="ti-note"><td colspan="5" class="muted" data-noi18n>${esc(t.note.split('; ').map(T).join('; '))}</td></tr>` : ''}`).join('')}</table></div>
        ${ta('rule', 'Правило', x.rule, 3)}${ta('reason', 'Почему такой итог', x.reason, 3)}${ta('words', 'Слова для поиска, через запятую', x.words.join(', '), 2)}
        <div class="muted jr-note"><span>Источник</span>: <span data-noi18n>${esc(x.source || '—')}${x.at ? ` · ${esc(x.at)}` : ''}</span></div>
        <div class="muted jr-note">Статус и числа ставит программа. Он не запрещает новую проверку на другом рынке, периоде или с другим правилом.</div></div>`;
      const save = viewEl.querySelector('#tiSave');
      viewEl.querySelectorAll('[data-k]').forEach(e => { e.oninput = () => save.classList.remove('hidden'); });
      save.onclick = async () => {
        const b = { id: x.id }; viewEl.querySelectorAll('[data-k]').forEach(e => { b[e.dataset.k] = e.value; });
        const r = await post('/api/ideas-save', b); if (!r.ok) { alert(T(r.error)); return; }
        items = items.map(i => (i.id === x.id ? r.idea : i)); render();
      };
      const del = viewEl.querySelector('#tiDel');
      del.onclick = async () => { if (!window.QLArm(del)) return; const r = await post('/api/ideas-delete', { id: x.id }); if (!r.ok) { alert(T(r.error)); return; } items = items.filter(i => i.id !== x.id); sel = null; render(); };
    }
    qEl.oninput = render;
    const r = await get('/api/ideas'); items = r.ok ? r.list : []; render();
    if (!r.ok) listEl.innerHTML = `<div class="ind-empty">${esc(r.error)}</div>`;
    setTimeout(() => qEl.focus(), 30);
  }
  window.QLIdeas = { open, badge };
  if (location.hash === '#ideas') window.addEventListener('load', () => open()); // http://localhost:3777/#ideas opens the list at once
})();
