// Pandich Lab — «Дейтрейдеры»: the day-trading office. Eleven agents run the pipeline of day-trader-skill
// (rules in daytrade.mjs) on the Lab's own markets and a paper account. This file: data, the loop, the journal, the event stream
// for the pixel office and the HTTP routes. It never sends an order to a broker: every fill is a paper fill.
//
//   before the open     Сканер: setups on daily closes of every market
//   9:30–9:45 New York  the opening range forms; Алерты: the opening bell
//   after 9:45          Сканер + Вход: the first closed 5-minute bar above the range high
//   on a trigger        Новости → Вход → Выход → Машина времени → Бюджет → Риск → Брокер → Алерты (stop, target, flat by 15:55)
//   on a schedule       Новости (15 min), Аналитик (COT on Wednesday and Friday, SEC daily for stocks), Трекер Пелоси (30 min, House Clerk)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as DT from './daytrade.mjs';
import * as COT from './cot.mjs';
import { parseRss, NEWS_FEEDS, barExit } from './desk.mjs';

export const AGENTS = ['scanner', 'news', 'entry', 'exit', 'timemachine', 'budget', 'risk', 'broker', 'alerts', 'analyst', 'pelosi'];
export const AGENT_NAMES = { scanner: 'Сканер графиков', news: 'Новости', entry: 'Тайминг входа', exit: 'Планировщик выхода', timemachine: 'Машина времени', budget: 'Бюджет',
  risk: 'Риск-менеджер', broker: 'Исполнитель', alerts: 'Алерты', analyst: 'Аналитик отчётов', pelosi: 'Трекер Пелоси' };
const NEWS_MS = 15 * 60e3, PTR_MS = 30 * 60e3, FACTS_MS = 24 * 3600e3, BAR_MS = 5 * 60e3, AWAY_MS = 120e3; // AWAY: this long without a quote = nobody was watching
const usd = x => `$${(+x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = x => `${x >= 0 ? '+' : '−'}$${Math.abs(x).toFixed(2)}`;
const pc = x => (100 * x).toFixed(1);
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// the yearly index of the House Clerk is a zip with one XML inside: read it through the central directory
export function unzipFirst(buf, re) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('не zip-файл');
  let o = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n && buf.readUInt32LE(o) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(o + 10), size = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), el = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32), lo = buf.readUInt32LE(o + 42), name = buf.slice(o + 46, o + 46 + nl).toString();
    if (re.test(name)) { const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), data = buf.slice(ds, ds + size); return (method === 8 ? zlib.inflateRawSync(data) : data).toString(); }
    o += 46 + nl + el + cl;
  }
  throw new Error('в архиве нет нужного файла');
}

export function createDayOffice(D) {
  fs.mkdirSync(D.dir, { recursive: true });
  const file = path.join(D.dir, 'office.json'), logFile = path.join(D.dir, 'office.log.jsonl');
  const fresh = cfg => ({ v: 1, cfg, state: 'paused', created: D.now(), account: { start: cfg.budget, balance: cfg.budget }, positions: [], closed: [], day: { date: '', entries: [], orders: 0, pnl: 0 }, mk: {}, agents: {}, log: [],
    setups: [], tickets: [], alerts: { rang: {} }, news: { at: 0, items: [], seen: {}, err: {} }, pelosi: { at: 0, list: [], seen: {}, err: null }, analyst: { at: 0, rows: {}, note: '' }, equity: [], lastError: null });
  let O; try { O = JSON.parse(fs.readFileSync(file, 'utf8')); O.cfg = DT.normConfig(O.cfg); if (!O.cfg.stocks.length) O.analyst = { at: 0, rows: {}, note: '' }; } catch { O = fresh(DT.normConfig({})); }
  const sinks = new Set(), push = (kind, obj) => { for (const s of sinks) { try { s(kind, obj); } catch { /* closed */ } } };
  const save = () => { O.updated = D.now(); try { fs.writeFileSync(file, JSON.stringify(O)); } catch (e) { console.log(`dayoffice: cannot save: ${e.message}`); } };
  // COT reports: their own file, so the history survives a reset of the account
  const cotFile = path.join(D.dir, 'cot.json'); let C = { v: 1, at: 0, err: null, rows: {}, full: {} }, cotBusy = false;
  try { const x = JSON.parse(fs.readFileSync(cotFile, 'utf8')); if (x && x.rows && typeof x.rows === 'object') C = { v: 1, at: +x.at || 0, err: x.err || null, rows: x.rows, full: x.full || {} }; } catch { /* the first run */ }
  let busy = false, quotes = {}, quotesAt = 0, tickers = null;

  function emit(agent, state, text, extra = {}) {
    const ev = { t: D.now(), agent, state, text: String(text).slice(0, 500), ...extra };
    O.agents[agent] = { state, text: ev.text, t: ev.t };
    if (extra.sid) { const su = O.setups.find(x => x.id === extra.sid); if (su) su.steps.push({ agent, state, text: ev.text }); }
    if (!extra.quiet) { O.log.push(ev); if (O.log.length > 400) O.log.splice(0, O.log.length - 400); try { fs.appendFileSync(logFile, JSON.stringify(ev) + '\n'); } catch { /* disk */ } }
    push('step', ev);
    return ev;
  }
  const tg = text => { if (O.cfg.telegram && D.telegram) D.telegram(`🏙 <b>Дейтрейдеры</b>\n${text}`).catch(() => {}); };
  const mkOf = sym => (O.mk[sym] = O.mk[sym] || { symbol: sym });
  const tickOf = m => m.tick || 0.01, f = (m, x) => DT.fmt(x, tickOf(m));
  async function specOf(sym, price) {
    const m = mkOf(sym), s = await D.spec(sym, price), digits = Number.isFinite(s.digits) ? s.digits : D.digits(sym, price);
    m.tick = +(10 ** -digits).toFixed(digits); m.spec = { valuePerUnit: s.valuePerUnit, step: s.step || 1, min: s.min || s.step || 1, max: s.max || 0 };
    return m;
  }
  const priceOf = sym => { const q = quotes[sym]; return q && !q.error ? { bid: q.bid ?? q.price, ask: q.ask ?? q.price, prev: q.prevClose, chg: q.chgPct } : null; };
  async function loadQuotes(now, force) {
    const syms = [...new Set([...O.cfg.markets, ...O.positions.map(p => p.symbol)])];
    if (!syms.length || (!force && now - quotesAt < 4000)) return;
    try { for (const q of await D.quotes(syms)) if (q && q.symbol) quotes[q.symbol] = q; quotesAt = now; } catch { /* keep the old ones */ }
  }
  const openValue = () => O.positions.reduce((a, p) => a + p.qty * p.entry * p.valuePerUnit, 0);
  function acct() {
    const held = {}; for (const p of O.positions) held[p.symbol] = (held[p.symbol] || 0) + p.qty * p.entry * p.valuePerUnit;
    const value = openValue(); return { cash: O.cfg.allow_margin ? O.account.balance : O.account.balance - value, value, held };
  }
  const equity = () => O.account.balance + O.positions.reduce((a, p) => a + (Number.isFinite(p.last) ? (p.last - p.entry) * p.qty * p.valuePerUnit : 0), 0);

  // ───── a new New York day: yesterday's statuses, tickets and plan alerts are gone
  function rollDay(date) {
    if (O.day.date === date) return;
    O.day = { date, entries: [], orders: 0, pnl: 0, scanned: false, start: O.account.balance };
    for (const s of Object.keys(O.mk)) { const m = O.mk[s]; O.mk[s] = { symbol: s, tick: m.tick, spec: m.spec, daily: m.daily }; }
    O.tickets = []; O.alerts.rang = Object.fromEntries(Object.entries(O.alerts.rang).filter(([, d]) => d === date));
    const td = DT.tradingDay(date);
    emit('alerts', 'idle', td.ok ? `Новый день в Нью-Йорке: ${date}. Сессия 9:30–${DT.hhmm(DT.closeMin(date))}${DT.NYSE_EARLY_CLOSE[date] ? ' (короткий день)' : ''}` : `${date}: NYSE закрыта (${td.why}). Следующая сессия ${DT.nextOpen(date)}`);
  }

  // ───── Исполнитель: paper fills
  function closePos(p, price, why, now) {
    const m = mkOf(p.symbol); price = DT.roundTick(price, tickOf(m));
    const pnl = +((price - p.entry) * p.qty * p.valuePerUnit).toFixed(2), r = p.max_loss > 0 ? +(pnl / p.max_loss).toFixed(2) : null;
    O.positions = O.positions.filter(x => x !== p); O.account.balance = +(O.account.balance + pnl).toFixed(2);
    if (DT.nyClock(now).date === O.day.date) O.day.pnl = +((O.day.pnl || 0) + pnl).toFixed(2); // a trade settled from candles of an earlier day does not spend today's limit
    const c = { id: p.id, symbol: p.symbol, qty: p.qty, entry: p.entry, exit: price, sl: p.sl, tp: p.tp, et: p.et, xt: Math.floor(now / 1000), why, net: pnl, r, max_loss: p.max_loss, date: p.date };
    O.closed.unshift(c); if (O.closed.length > 500) O.closed.length = 500;
    const su = O.setups.find(x => x.id === p.sid); if (su) Object.assign(su, { result: { why, net: pnl, r } });
    const WHY = { stop: 'по стопу', target: 'по цели', flat: `по времени (${p.flat_by})`, manual: 'вручную' };
    emit('broker', pnl >= 0 ? 'ok' : 'bad', `Бумага: ${p.symbol} закрыта ${WHY[why] || why} по ${f(m, price)}: ${money(pnl)}${r === null ? '' : ` (${r >= 0 ? '+' : ''}${r}R)`}`, { symbol: p.symbol, kind: 'exit', sid: p.sid });
    push('trade', { kind: 'exit', trade: c });
    tg(`${pnl >= 0 ? '✅' : '🔻'} <b>${esc(p.symbol)}</b> закрыта ${WHY[why] || why} по ${f(m, price)}: <b>${money(pnl)}</b>${r === null ? '' : ` (${r}R)`}\nСчёт: ${usd(O.account.balance)}`);
  }
  // what happened while nobody watched (Lab closed, office paused, PC asleep) is settled on the 5m candles first, only then on the quote
  async function catchUp(now) {
    const behind = new Set(); // their candles could not be read: a quote alone must not book them
    for (const p of [...O.positions]) {
      const seen = p.seen || p.et * 1000; if (now - seen < AWAY_MS) continue;
      try {
        const bars = await D.bars(p.symbol, '5m', Math.min(20000, Math.max(220, Math.ceil((now - seen) / BAR_MS) + 5)));
        if (!bars.length) throw new Error('нет баров');
        const flatAt = DT.nyToUtc(p.date, DT.minOf(p.flat_by));
        for (const b of bars) {
          if (b.openTime < p.et * 1000 || b.openTime + BAR_MS <= seen || b.openTime > now) continue;
          if (b.openTime >= flatAt) { closePos(p, b.open, 'flat', b.openTime); break; }
          const x = barExit(p, b); if (x) { closePos(p, x.price, x.why === 'sl' ? 'stop' : 'target', Math.min(b.openTime + BAR_MS, now)); break; }
        }
        delete p.catchError;
      } catch (e) {
        behind.add(p.id); const msg = String(e.message || e).slice(0, 200);
        if (p.catchError !== msg) { p.catchError = msg; emit('broker', 'warn', `${p.symbol}: не смог прочитать пропущенные свечи (${msg}). Сделку пока не закрываю, попробую ещё раз.`, { symbol: p.symbol }); }
      }
    }
    return behind;
  }
  async function positionsTick(now, c) {
    const behind = await catchUp(now);
    for (const p of [...O.positions]) {
      if (behind.has(p.id)) continue;
      const q = priceOf(p.symbol); if (q && Number.isFinite(q.bid)) { p.last = q.bid; p.seen = now; }
      const late = p.date !== c.date || c.min >= DT.minOf(p.flat_by);
      if (Number.isFinite(p.last) && p.last <= p.sl) closePos(p, p.last, 'stop', now);
      else if (Number.isFinite(p.last) && p.last >= p.tp) closePos(p, p.last, 'target', now);
      else if (late && Number.isFinite(p.last)) closePos(p, p.last, 'flat', now);
    }
  }
  function place(tk, now) {
    const m = mkOf(tk.symbol), q = priceOf(tk.symbol), fill = DT.roundTick(q && q.ask > 0 ? q.ask : tk.plan.entry, tickOf(m)), qty = Number(tk.order.qty);
    const maxLoss = +(qty * (fill - tk.plan.stop) * m.spec.valuePerUnit).toFixed(2);
    const p = { id: tk.id, sid: tk.sid, symbol: tk.symbol, side: 'long', qty, entry: fill, sl: tk.plan.stop, tp: tk.plan.target, et: Math.floor(now / 1000), seen: now, valuePerUnit: m.spec.valuePerUnit, max_loss: maxLoss, flat_by: tk.plan.flat_by, date: O.day.date, last: q ? q.bid : fill };
    O.positions.push(p); O.day.entries.push({ symbol: tk.symbol, side: 'buy', max_loss: maxLoss, t: now }); O.day.orders++;
    tk.status = 'placed'; m.done = true; m.note = 'сделка открыта';
    const su = O.setups.find(x => x.id === tk.sid); if (su) su.decision = 'go';
    emit('broker', 'ok', `Бумага: куплено ${tk.symbol} ${qty} по ${f(m, fill)}, стоп ${f(m, p.sl)}, цель ${f(m, p.tp)}. Убыток на стопе ${usd(maxLoss)}`, { symbol: tk.symbol, kind: 'entry', sid: tk.sid });
    emit('alerts', 'ok', `${tk.symbol}: слежу за стопом ${f(m, p.sl)}, целью ${f(m, p.tp)} и временем ${p.flat_by} Нью-Йорка (закрыть позицию до конца сессии)`, { symbol: tk.symbol, sid: tk.sid });
    push('trade', { kind: 'entry', trade: p });
    tg(`🟢 <b>${esc(tk.symbol)}</b>: куплено ${qty} по ${f(m, fill)} (бумага)\nСтоп ${f(m, p.sl)} · цель ${f(m, p.tp)} · закрыть до ${p.flat_by} NY\nУбыток на стопе ${usd(maxLoss)}`);
  }
  // a ticket the user has to answer (confirm = manual): the order goes through the risk check again at the moment of the yes
  async function answer(id, yes) {
    const tk = O.tickets.find(x => x.id === id && x.status === 'ready'); if (!tk) throw new Error('нет такого тикета или он уже закрыт');
    const now = D.now(), m = mkOf(tk.symbol), su = O.setups.find(x => x.id === tk.sid);
    if (!yes) { tk.status = 'declined'; m.done = true; m.note = 'вы отказались'; if (su) su.decision = 'skip'; emit('broker', 'idle', `${tk.symbol}: вы сказали «нет». Ордер не отправлен`, { symbol: tk.symbol, kind: 'skip', sid: tk.sid }); save(); return view(); }
    await loadQuotes(now, true); const q = priceOf(tk.symbol);
    const rk = DT.riskCheck(tk.order, O.cfg, { acct: acct(), day: O.day, nowMs: now, price: q ? q.ask : null, spec: m.spec, tick: tickOf(m), markets: O.cfg.markets });
    if (rk.verdict !== 'PASS') { tk.status = 'blocked'; m.done = true; m.note = rk.reasons[0]; if (su) su.decision = 'skip'; emit('risk', 'bad', `${tk.symbol}: БЛОК при повторной проверке. ${rk.reasons.join('; ')}`, { symbol: tk.symbol, kind: 'skip', sid: tk.sid }); save(); return view(); }
    place(tk, now); save(); return view();
  }

  // ───── Сканер: the pre-market scan on daily closes
  async function scanDaily(now) {
    const hits = [];
    for (const sym of O.cfg.markets) {
      try {
        const all = await D.bars(sym, '1d', 80), closes = all.filter(b => b.openTime + 86400e3 <= now).map(b => b.close), s = DT.findSetups(closes), m = mkOf(sym);
        m.daily = s ? { tags: s.tags.map(t => DT.SETUPS[t] || t), rsi: s.rsi === null ? null : +s.rsi.toFixed(1), prev: closes[closes.length - 1] } : null;
        if (s && s.tags.length) hits.push(`${sym}: ${s.tags.map(t => DT.SETUPS[t]).join(', ')}`);
      } catch (e) { mkOf(sym).error = String(e.message || e).slice(0, 160); }
    }
    O.day.scanned = true;
    emit('scanner', hits.length ? 'ok' : 'idle', hits.length ? `Дневной скан (${O.cfg.markets.length} рынков): ${hits.join('; ')}` : `Дневной скан (${O.cfg.markets.length} рынков): сетапов на дневных закрытиях нет`);
  }

  // ───── Новости: the feeds every 15 minutes, only what is new and touches a market of the office
  async function newsTick(now) {
    const N = O.news; N.at = now; if (D.mock) return;
    const got = [];
    await Promise.all(NEWS_FEEDS.map(async u => { try { got.push(...parseRss(await D.fetchText(u), new URL(u).hostname)); delete N.err[u]; } catch (e) { N.err[u] = String(e.message || e).slice(0, 80); } }));
    const fresh = [];
    for (const h of got) {
      const key = h.title.toLowerCase(); if (N.seen[key] || (h.t && h.t * 1000 < now - 36 * 3600e3)) continue; N.seen[key] = now;
      const syms = O.cfg.markets.filter(s => DT.touches(h.title, s)); if (!syms.length) continue;
      fresh.push({ t: h.t || Math.floor(now / 1000), title: h.title, source: h.source, symbols: syms, tags: DT.newsTags(h.title) });
    }
    for (const k of Object.keys(N.seen)) if (N.seen[k] < now - 30 * 86400e3) delete N.seen[k];
    fresh.sort((a, b) => b.t - a.t); N.items = [...fresh, ...N.items].slice(0, 120);
    const moving = O.cfg.markets.map(s => [s, priceOf(s)]).filter(([, q]) => q && Math.abs(q.chg) >= O.cfg.move_pct).map(([s, q]) => `${s} ${q.chg >= 0 ? '+' : ''}${q.chg.toFixed(2)}%`);
    const bad = Object.keys(N.err).length;
    if (fresh.length || moving.length) emit('news', fresh.some(h => h.tags.length) || moving.length ? 'warn' : 'ok', `Новых заголовков по рынкам офиса: ${fresh.length}${fresh.length ? `. Свежий: «${fresh[0].title.slice(0, 110)}» (${fresh[0].symbols.join(', ')}${fresh[0].tags.length ? `; ${fresh[0].tags.join(', ')}` : ''})` : ''}${moving.length ? `. ДВИЖЕНИЕ от вчерашнего закрытия: ${moving.join(', ')}` : ''}`);
    else emit('news', bad === NEWS_FEEDS.length ? 'warn' : 'idle', bad === NEWS_FEEDS.length ? 'Ленты новостей недоступны' : 'Нового по рынкам офиса нет', { quiet: true });
  }
  const newsFor = (sym, now, hours = 12) => O.news.items.filter(h => h.symbols.includes(sym) && h.t * 1000 > now - hours * 3600e3);

  // ───── Трекер Пелоси: the House Clerk's index of the year, every 30 minutes
  async function pelosiTick(now) {
    const P = O.pelosi; P.at = now; if (D.mock) return;
    const year = DT.nyClock(now).year;
    try {
      const list = DT.parsePtrIndex(unzipFirst(await D.fetchBuf(`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}FD.zip`), /FD\.xml$/i), O.cfg.member, year);
      const first = !Object.keys(P.seen).length && !P.list.length, news = list.filter(x => !P.seen[x.doc]);
      for (const x of list) P.seen[x.doc] = P.seen[x.doc] || now;
      P.list = list.slice(0, 30); P.err = null;
      if (first) emit('pelosi', 'idle', list.length ? `Индекс Палаты за ${year}: ${list.length} отчётов о сделках (${list[0].name}), последний подан ${list[0].filed}. Отчёт приходит через дни или недели после сделки: это публичные данные, не инсайд` : `Индекс Палаты за ${year}: отчётов о сделках по запросу «${O.cfg.member}» нет`);
      else for (const x of news.slice(0, 5)) { emit('pelosi', 'warn', `Новый отчёт о сделках: ${x.name}, подан ${x.filed}, документ ${x.doc}. Сделке уже дни или недели, это не инсайд`); tg(`🏛 Новый отчёт о сделках: <b>${esc(x.name)}</b>, подан ${x.filed}\n${x.url}`); }
    } catch (e) { const msg = String(e.message || e).slice(0, 120); if (P.err !== msg) emit('pelosi', 'warn', `Индекс Палаты недоступен: ${msg}`, { quiet: !!P.err }); P.err = msg; }
  }

  // ───── Аналитик: COT. Runs beside the loop: a slow site never holds up a stop or an entry, and no trading rule reads the result
  async function cotTick(now) {
    if (cotBusy || (D.mock && !D.cot) || !COT.due(C, O.cfg.markets, now)) return;
    cotBusy = true; C.at = now; const errs = [], fresh = new Set();
    try {
      for (const q of COT.requests(C, O.cfg.markets, now)) {
        try { for (const c of COT.merge(C, COT.parseApi(q.set, await D.fetchText(q.url, {}, 60000)), now, true)) fresh.add(c); }
        catch (e) {
          console.log(`dayoffice: cot: ${e.message}; trying the text file`);
          try { for (const c of COT.merge(C, COT.parseText(q.set, await D.fetchText(COT.textUrl(q.set), {}, 60000), q.codes), now)) fresh.add(c); }
          catch { errs.push(String(e.message || e).slice(0, 120)); }
        }
      }
      const was = C.err; C.err = errs[0] || null;
      try { fs.writeFileSync(`${cotFile}.tmp`, JSON.stringify(C)); fs.renameSync(`${cotFile}.tmp`, cotFile); } catch (e) { console.log(`dayoffice: cannot save cot: ${e.message}`); }
      const text = fresh.size ? COT.line(COT.table(C, O.cfg.markets).filter(r => COT.legsOf(r.symbol).some(l => fresh.has(l.code)))) : '';
      if (text) emit('analyst', 'ok', text); else if (C.err && C.err !== was) emit('analyst', 'warn', `CFTC недоступна: ${C.err}`, { quiet: true });
      push('state', view());
    } finally { cotBusy = false; }
  }
  // ───── Аналитик: quarters from SEC companyfacts, once a day (the SEC asks every client to name itself)
  async function analystTick(now) {
    const A = O.analyst; A.at = now;
    const list = O.cfg.stocks;
    if (!list.length) { A.note = ''; A.rows = {}; return; } // no stocks: COT only
    if (!O.cfg.sec_user_agent) { A.note = 'SEC отвечает только клиентам, которые назвали себя: укажите «Имя и почту для SEC» в настройках офиса'; return emit('analyst', 'warn', A.note, { quiet: true }); }
    if (D.mock) return;
    const h = { 'user-agent': O.cfg.sec_user_agent, accept: 'application/json' };
    try {
      if (!tickers) { tickers = new Map(); for (const r of Object.values(JSON.parse(await D.fetchText('https://www.sec.gov/files/company_tickers.json', h)))) tickers.set(String(r.ticker).toUpperCase(), { cik: r.cik_str, name: r.title }); }
      const lines = [];
      for (const s of list) {
        const t = tickers.get(s); if (!t) { A.rows[s] = { error: 'нет в списке компаний SEC' }; continue; }
        const facts = JSON.parse(await D.fetchText(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(t.cik).padStart(10, '0')}.json`, h)), qs = DT.quarters(facts, 5), last = qs[qs.length - 1];
        A.rows[s] = { name: t.name, quarters: qs, at: now };
        if (last) lines.push(`${s}: квартал до ${last.end}, выручка ${(last.revenue / 1e9).toFixed(2)} млрд${last.revenue_yoy === null ? '' : ` (${last.revenue_yoy >= 0 ? '+' : ''}${last.revenue_yoy}% г/г)`}${last.eps === null ? '' : `, EPS ${last.eps}`}`);
        await new Promise(r => setTimeout(r, 300));
      }
      A.note = ''; emit('analyst', 'ok', lines.length ? `Отчёты SEC: ${lines.join('; ')}` : 'В отчётах SEC нет квартальных данных по вашим тикерам');
    } catch (e) { A.note = `SEC недоступна: ${String(e.message || e).slice(0, 120)}`; emit('analyst', 'warn', A.note, { quiet: true }); }
  }

  // ───── one market: the status of the setup at this moment; on a trigger the whole pipeline, once a day
  async function marketTick(sym, now, c, td) {
    const m = mkOf(sym); if (m.done) return false;
    const slot = Math.floor(now / BAR_MS);
    if (!td.ok) { if (m.phase !== 'closed') Object.assign(m, { status: 'no-data', phase: 'closed', reason: `NYSE сегодня закрыта (${td.why})` }); return false; }
    if (c.min < DT.OPEN_MIN) { if (m.phase !== 'pre-open') Object.assign(m, { status: 'waiting', phase: 'pre-open', reason: `сессия Нью-Йорка открывается в 9:30, диапазон будет готов в ${DT.hhmm(DT.OPEN_MIN + O.cfg.or_minutes)}` }); return false; }
    if (m.evalSlot === slot && now - (m.evalAt || 0) < 60e3) return false;
    const bars = await D.bars(sym, '5m', 220);
    if (!m.spec || !m.tick) await specOf(sym, bars.length ? bars[bars.length - 1].close : 0);
    // the forming bar is not complete even when the clock has passed its end: wait until the next bar exists or a minute has passed (entry.py SETTLE)
    const lastBar = bars[bars.length - 1], settled = !lastBar || lastBar.openTime + BAR_MS > now || now - (lastBar.openTime + BAR_MS) >= 60e3 ? bars : bars.slice(0, -1);
    const e = DT.evaluateEntry(settled, now, { cfg: O.cfg, tick: tickOf(m) }), was = `${m.status}|${m.phase}`;
    m.evalSlot = slot; m.evalAt = now; m.error = null;
    Object.assign(m, { status: e.status, phase: e.phase, reason: e.reason, or: e.opening_range, level: e.level, last: e.last, trigger: e.trigger, cutoff: e.no_entries_after });
    const key = `${e.status}|${e.phase}`;
    if (e.opening_range && e.opening_range.complete && !m.orSaid) { m.orSaid = true; emit('scanner', 'ok', `${sym}: диапазон открытия 9:30–${DT.hhmm(DT.OPEN_MIN + O.cfg.or_minutes)} готов: ${f(m, e.opening_range.low)}–${f(m, e.opening_range.high)}. Жду первого закрытия 5-минутного бара выше ${f(m, e.opening_range.high)}`, { symbol: sym }); }
    if (e.status === 'triggered') { await pipeline(sym, m, e, now, c); return true; }
    if (e.status === 'expired') { m.done = true; m.note = 'сетап истёк'; emit('entry', 'idle', `${sym}: ИСТЁК. ${e.reason}`, { symbol: sym }); return true; }
    if (key !== was && e.phase === 'open') emit('entry', 'work', `${sym}: ЖДУ. ${e.reason}`, { symbol: sym, quiet: true });
    return key !== was;
  }
  async function pipeline(sym, m, e, now, c) {
    const sid = `s${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, tick = tickOf(m), su = { id: sid, t: Math.floor(now / 1000), symbol: sym, steps: [], decision: 'skip', result: null };
    O.setups.unshift(su); if (O.setups.length > 120) O.setups.length = 120;
    m.done = true; // the pipeline runs once a market a day, whatever its outcome
    const X = { symbol: sym, sid }, stop = (agent, text, note) => { m.done = true; m.note = note || text; emit(agent, 'bad', `${sym}: ${text}`, { ...X, kind: 'skip' }); };
    emit('scanner', 'ok', `${sym}: пробой диапазона открытия. Бар ${e.trigger.bar_start} закрылся на ${f(m, e.trigger.price)}, выше максимума ${f(m, e.level)} на ${e.trigger.pct_over}%`, { ...X, kind: 'setup' });
    // Новости: what is new on this market, and how far it is from yesterday's close
    const heads = newsFor(sym, now), q0 = priceOf(sym), mv = q0 && Number.isFinite(q0.chg) ? q0.chg : null, hot = heads.filter(h => h.tags.length);
    emit('news', hot.length || (mv !== null && Math.abs(mv) >= O.cfg.move_pct) ? 'warn' : 'ok', `${sym}: заголовков за 12 часов ${heads.length}${heads.length ? `, свежий «${heads[0].title.slice(0, 90)}»${heads[0].tags.length ? ` (${heads[0].tags.join(', ')})` : ''}` : ''}${mv === null ? '' : `; от вчерашнего закрытия ${mv >= 0 ? '+' : ''}${mv.toFixed(2)}%${Math.abs(mv) >= O.cfg.move_pct ? ' — ДВИЖЕНИЕ' : ''}`}. Заголовок — повод проверить, а не факт`, X);
    // Вход
    const lateMin = e.minutes_since || 0;
    emit('entry', lateMin > 5 ? 'warn' : 'ok', `${sym}: СРАБОТАЛ в ${e.trigger.time} Нью-Йорка по ${f(m, e.trigger.price)}${e.trigger.volume_x === null ? '' : `, объём бара ${e.trigger.volume_x}x от баров диапазона`}${lateMin > 5 ? `. Сигналу уже ${lateMin} мин: поздний вход это другая сделка` : ''}. Ордер пока не отправлен`, X);
    // Выход: the stop and the target are set before the entry
    let plan;
    try { plan = DT.exitPlan({ entry: e.trigger.price, orHigh: e.opening_range.high, orLow: e.opening_range.low, cfg: O.cfg, tick, date: e.date, entryMin: DT.minOf(e.trigger.time) }); }
    catch (x) { return stop('exit', `плана нет. ${x.message}`, x.message); }
    Object.assign(plan, { symbol: sym, side: 'buy', date: e.date, setup: 'orb', entry_time: e.trigger.time, entry_bar: e.trigger.bar_index });
    m.plan = plan;
    emit('exit', 'ok', `${sym}: вход ${f(m, plan.entry)}, стоп ${f(m, plan.stop)} (${plan.stop_label}), цель ${f(m, plan.target)} (${plan.target_label}), риск ${f(m, plan.risk_per_share)} на единицу (${(100 * plan.risk_per_share / plan.entry).toFixed(2)}% цены), закрыть до ${plan.flat_by}. Стоп это план, а не гарантия`, X);
    // Машина времени: never blocks, it only says the odds
    try {
      const tm = DT.timeMachine(await D.bars(sym, '5m', 60 * 288 + 600), plan, { cfg: O.cfg, nowMs: now, tick, until: DT.minOf(plan.flat_by) });
      m.tm = { ...tm.mc, verdict: tm.verdict, notes: tm.notes, history: { ...tm.history, trades: tm.history.trades.slice(-12) } }; O.tm = { symbol: sym, t: now, plan, ...m.tm };
      const h = tm.history, lv = tm.mc.p_target + tm.mc.p_stop > 0 ? tm.mc.p_target / (tm.mc.p_target + tm.mc.p_stop) - 1 / (1 + tm.mc.r_at_target) : 0;
      emit('timemachine', Math.abs(lv) < 0.05 ? 'warn' : lv > 0 ? 'ok' : 'bad', `${sym}: ${tm.mc.replays.toLocaleString('ru-RU')} повторов остатка сессии по ${tm.mc.pool_sessions} прошлым дням (зерно ${tm.mc.seed}): цель первой ${pc(tm.mc.p_target)}%, стоп первым ${pc(tm.mc.p_stop)}%, ни то ни другое ${pc(tm.mc.p_neither)}%, средний R ${tm.mc.avg_R >= 0 ? '+' : ''}${tm.mc.avg_R}. История: правило сработало ${h.triggered} раз (${h.target} цель, ${h.stop} стоп, ${h.close} без развязки), средний R ${h.avg_R === null ? '—' : (h.avg_R >= 0 ? '+' : '') + h.avg_R}. ${tm.verdict} Это симуляция, а не прогноз`, { ...X, kind: 'tm', odds: [tm.mc.p_target, tm.mc.p_stop, tm.mc.p_neither] });
    } catch (x) { m.tm = null; emit('timemachine', 'warn', `${sym}: без машины времени. ${x.message}`, X); }
    // Бюджет
    await loadQuotes(now, true); const q = priceOf(sym), price = q && q.ask > 0 ? q.ask : null;
    let s; try { s = DT.sizeTrade(plan, O.cfg, { price, cash: acct().cash, spec: m.spec, tick, today: c.date }); } catch (x) { return stop('budget', x.message); }
    m.sizing = { qty: s.qty, bound: s.bound_ru, cost: s.cost, max_loss: s.max_loss, entry: s.entry, reward_risk: s.reward_risk, limits: s.limits.map(l => ({ name: l.ru, units: l.units, binds: l.binds, how: l.how })) };
    if (s.refusal) return stop('budget', s.refusal);
    const order = DT.bracketOrder(s, tick);
    emit('budget', 'ok', `${sym}: объём ${s.qty} (шагов объёма ${s.units}), решил лимит «${s.bound_ru}». Позиция ${usd(s.cost)}, убыток на стопе ${usd(s.max_loss)}${s.entry_from === 'price' ? `. Цена ушла выше входа по плану: считаю от ${f(m, s.entry)}` : ''}`, X);
    // Риск
    const rk = DT.riskCheck(order, O.cfg, { acct: acct(), day: O.day, nowMs: now, price, spec: m.spec, tick, markets: O.cfg.markets });
    m.risk = { verdict: rk.verdict, reasons: rk.reasons, info: rk.info };
    if (rk.verdict !== 'PASS') return stop('risk', `БЛОК. ${rk.reasons.join('; ')}`, rk.reasons[0]);
    emit('risk', 'ok', `${sym}: ПРОПУСК. ${rk.info.join('. ')}`, { ...X, kind: 'go' });
    // Брокер
    const tk = { id: `t${now.toString(36)}`, sid, symbol: sym, order, plan, fingerprint: rk.fingerprint, status: 'ready', created: now, expires: DT.nyToUtc(c.date, DT.minOf(m.cutoff) ?? 930) };
    O.tickets.unshift(tk); if (O.tickets.length > 40) O.tickets.length = 40;
    if (O.cfg.confirm === 'manual') {
      su.decision = 'wait'; m.note = 'жду вашего «да»';
      emit('broker', 'warn', `${sym}: тикет готов, жду вашего «да». Купить ${order.qty} по рынку, стоп ${order.stop_loss_stop_price}, цель ${order.take_profit_limit_price} (бумага)`, { ...X, kind: 'ticket' });
      tg(`🎫 <b>${esc(sym)}</b>: тикет ждёт вашего «да» в Pandich Lab\nКупить ${order.qty}, стоп ${order.stop_loss_stop_price}, цель ${order.take_profit_limit_price}`);
    } else place(tk, now);
  }
  function ticketsTick(now) {
    for (const tk of O.tickets) if (tk.status === 'ready' && now > tk.expires) { tk.status = 'expired'; const m = mkOf(tk.symbol); m.done = true; m.note = 'тикет истёк без ответа'; emit('broker', 'idle', `${tk.symbol}: тикет истёк без вашего ответа. Ордер не отправлен`, { symbol: tk.symbol, sid: tk.sid, kind: 'skip' }); }
  }
  function alertsTick(now) {
    const rules = [{ id: 'opening-bell', type: 'opening_bell' }, ...O.cfg.markets.map(s => ({ id: `${s.toLowerCase()}-move`, symbol: s, type: 'pct_move', pct: O.cfg.move_pct }))], prices = {}, prev = {}, tick = {};
    for (const s of O.cfg.markets) { const q = priceOf(s); if (q) { prices[s] = q.bid; prev[s] = q.prev; } tick[s] = tickOf(mkOf(s)); }
    for (const a of DT.checkAlerts(rules, O.alerts.rang, { nowMs: now, prices, prev, tick })) { emit('alerts', a.type === 'opening_bell' ? 'ok' : 'warn', `🔔 ${a.text}`, { symbol: a.symbol || undefined }); if (a.type !== 'opening_bell') tg(`🔔 ${esc(a.text)}`); }
  }

  async function tick() {
    if (busy || O.state !== 'running') return; busy = true;
    try {
      const now = D.now(), c = DT.nyClock(now), td = DT.tradingDay(c.date), live = td.ok && c.min >= DT.OPEN_MIN - 5 && c.min < DT.closeMin(c.date) + 5;
      rollDay(c.date);
      if (live || O.positions.length || now - quotesAt > 60e3) await loadQuotes(now);
      await positionsTick(now, c);
      alertsTick(now); ticketsTick(now);
      if (!O.day.scanned) await scanDaily(now);
      if (now - O.news.at > NEWS_MS) await newsTick(now).catch(e => emit('news', 'warn', `Новости: ${e.message}`, { quiet: true }));
      if (now - O.pelosi.at > PTR_MS) await pelosiTick(now);
      if (now - O.analyst.at > FACTS_MS) await analystTick(now);
      cotTick(now).catch(e => console.log(`dayoffice: cot: ${e.message}`));
      let changed = false;
      for (const sym of O.cfg.markets) {
        try { if (await marketTick(sym, now, c, td)) changed = true; }
        catch (e) { const msg = String(e.message || e).slice(0, 200), m = mkOf(sym); if (m.error !== msg) emit('scanner', 'bad', `${sym}: ${msg}`, { symbol: sym }); m.error = msg; m.evalAt = now; m.evalSlot = Math.floor(now / BAR_MS); }
      }
      const eq = +equity().toFixed(2), last = O.equity[O.equity.length - 1];
      if (!last || now / 1000 - last[0] >= 300 || changed || Math.abs(eq - last[1]) > Math.max(1, Math.abs(last[1]) * 0.002)) { O.equity.push([Math.floor(now / 1000), eq]); if (O.equity.length > 5000) O.equity.splice(0, O.equity.length - 5000); }
      O.lastError = null; save(); push('state', view());
    } catch (e) { O.lastError = String(e.message || e).slice(0, 200); save(); }
    finally { busy = false; }
  }

  function stats() {
    const c = O.closed, n = c.length, wins = c.filter(x => x.net > 0), gp = wins.reduce((a, x) => a + x.net, 0), gl = c.filter(x => x.net < 0).reduce((a, x) => a - x.net, 0), rs = c.filter(x => x.r !== null);
    return { n, win: n ? +(100 * wins.length / n).toFixed(0) : null, pf: gl > 0 ? +(gp / gl).toFixed(2) : null, net: +c.reduce((a, x) => a + x.net, 0).toFixed(2), avgR: rs.length ? +(rs.reduce((a, x) => a + x.r, 0) / rs.length).toFixed(2) : null };
  }
  function view() {
    const now = D.now(), c = DT.nyClock(now), td = DT.tradingDay(c.date), used = (O.day.entries || []).reduce((a, r) => a + (r.max_loss || 0), 0), close = DT.closeMin(c.date);
    return { state: O.state, cfg: O.cfg, agentsList: AGENTS, names: AGENT_NAMES,
      clock: { date: c.date, time: DT.hhmm(c.min), trading: td.ok, why: td.why, open: td.ok && c.min >= DT.OPEN_MIN && c.min < close, closes: DT.hhmm(close), next: td.ok && c.min < close ? null : DT.nextOpen(c.date) },
      account: { start: O.account.start, balance: O.account.balance, equity: +equity().toFixed(2), cash: +acct().cash.toFixed(2) },
      day: { date: O.day.date, entries: (O.day.entries || []).length, maxEntries: O.cfg.max_trades_per_day, atRisk: +used.toFixed(2), maxDaily: O.cfg.max_daily_loss_usd, pnl: O.day.pnl || 0 },
      markets: O.cfg.markets.map(s => { const m = mkOf(s); return { symbol: s, status: m.status || null, phase: m.phase || '', reason: m.reason || '', note: m.note || '', done: !!m.done, or: m.or || null, level: m.level ?? null, last: m.last || null, trigger: m.trigger || null, daily: m.daily || null, plan: m.plan || null, sizing: m.sizing || null, risk: m.risk || null, error: m.error || null, digits: m.tick ? Math.round(-Math.log10(m.tick)) : null, price: priceOf(s)?.bid ?? null, chg: priceOf(s)?.chg ?? null }; }),
      positions: O.positions, closed: O.closed.slice(0, 60), stats: stats(), agents: O.agents, log: O.log.slice(-200), setups: O.setups.slice(0, 40), tickets: O.tickets.filter(t => t.status === 'ready'),
      tm: O.tm || null, news: { at: O.news.at, items: O.news.items.slice(0, 25), err: Object.keys(O.news.err).length }, pelosi: { at: O.pelosi.at, list: O.pelosi.list.slice(0, 8), err: O.pelosi.err, member: O.cfg.member },
      analyst: { note: O.analyst.note, rows: O.analyst.rows, cot: { rows: COT.table(C, O.cfg.markets).map(r => ({ ...r, stale: COT.stale(r.date, now) })), err: C.err, at: C.at } }, equity: O.equity.slice(-600), lastError: O.lastError, mock: !!D.mock };
  }
  // the office's wall screen: today's 5-minute bars of one market with the opening range, the position and today's trades
  async function chart(sym) {
    if (!O.cfg.markets.includes(sym)) throw new Error('нет такого рынка в офисе');
    const m = mkOf(sym), bars = (await D.bars(sym, '5m', 120)).slice(-60);
    return { symbol: sym, interval: '5m', digits: m.tick ? Math.round(-Math.log10(m.tick)) : D.digits(sym, bars.length ? bars[bars.length - 1].close : 0), or: m.or && m.or.complete ? { hi: m.or.high, lo: m.or.low } : null,
      bars: bars.map(b => ({ t: Math.floor(b.openTime / 1000), o: b.open, h: b.high, l: b.low, c: b.close })),
      positions: O.positions.filter(p => p.symbol === sym).map(p => ({ side: 'long', et: p.et, entry: p.entry, sl: p.sl, tp: p.tp })),
      closed: O.closed.filter(x => x.symbol === sym && x.date === O.day.date).map(x => ({ side: 'long', et: x.et, xt: x.xt, entry: x.entry, exit: x.exit, net: x.net })) };
  }

  async function handle(req, res, url, H) {
    const p = url.pathname; if (!p.startsWith('/api/dayoffice')) return false;
    const post = req.method === 'POST', sub = p.slice('/api/dayoffice'.length).replace(/^\//, '');
    try {
      if (!sub && req.method === 'GET') return H.sendJSON(res, 200, { ok: true, office: view() }), true;
      if (sub === 'chart' && req.method === 'GET') return H.sendJSON(res, 200, { ok: true, ...(await chart(String(url.searchParams.get('symbol') || '').toUpperCase())) }), true;
      if (sub === 'stream' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' }); res.write(': connected\n\n');
        const sink = H.sseSink(res); sinks.add(sink); sink('state', view());
        const ping = setInterval(() => res.write(': ping\n\n'), 15000); res.on('close', () => { clearInterval(ping); sinks.delete(sink); });
        return true;
      }
      if (!post) return false;
      if (!H.localOrigin(req)) return H.sendJSON(res, 403, { error: 'forbidden origin' }), true;
      const b = await H.readBody(req).catch(() => ({})) || {};
      if (sub === 'start') { O.state = 'running'; emit('scanner', 'ok', `Офис работает: ${O.cfg.markets.join(', ')}. Бумажный счёт ${usd(O.account.balance)}, реальных ордеров нет`); save(); tick().catch(() => {}); }
      else if (sub === 'pause') { O.state = 'paused'; emit('broker', 'idle', 'Офис на паузе: новых входов нет, открытые позиции не сопровождаются'); save(); }
      else if (sub === 'settings') {
        const cfg = DT.normConfig({ ...O.cfg, ...(b.cfg || {}) }), mkChanged = cfg.markets.join() !== O.cfg.markets.join();
        const held = O.positions.find(x => !cfg.markets.includes(x.symbol)); if (held) throw new Error(`Сначала закройте позицию по ${held.symbol}: рынок с открытой позицией убрать нельзя`);
        O.cfg = cfg; if (mkChanged) { for (const s of Object.keys(O.mk)) if (!cfg.markets.includes(s)) delete O.mk[s]; O.day.scanned = false; }
        if (!O.closed.length && !O.positions.length) O.account = { start: cfg.budget, balance: cfg.budget };
        O.analyst.at = 0; O.pelosi.at = 0; if (mkChanged) C.at = 0;
        emit('budget', 'ok', `Правила обновлены: бюджет ${usd(cfg.budget)}, убыток на сделку ${usd(cfg.max_loss_per_trade_usd)}, в день ${usd(cfg.max_daily_loss_usd)}, входов в день ${cfg.max_trades_per_day}, цель ${cfg.target}, ${cfg.allow_margin ? 'плечо разрешено' : 'без плеча'}, подтверждение ${cfg.confirm === 'manual' ? 'вручную' : 'авто (бумага)'}`); save();
      }
      else if (sub === 'reset') { const cfg = O.cfg, st = O.state; O = fresh(cfg); O.state = st; quotes = {}; emit('budget', 'ok', `Счёт начат заново: ${usd(cfg.budget)}`); save(); }
      else if (sub === 'approve' || sub === 'decline') await answer(String(b.id || ''), sub === 'approve');
      else if (sub === 'close') { const pos = O.positions.find(x => x.id === b.id); if (!pos) throw new Error('нет такой позиции'); await loadQuotes(D.now(), true); const q = priceOf(pos.symbol); if (!q) throw new Error('нет цены'); closePos(pos, q.bid, 'manual', D.now()); save(); }
      else return false;
      push('state', view());
      return H.sendJSON(res, 200, { ok: true, office: view() }), true;
    } catch (e) { return H.sendJSON(res, 200, { ok: false, error: String(e.message || e) }), true; }
  }
  return { tick, view, handle, chart, answer, get state() { return O; }, start(ms = 5000) { return setInterval(() => tick().catch(e => console.log(`dayoffice: ${e.message}`)), ms); } };
}
