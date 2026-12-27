// Pandich Lab — «Деск»: rule builder without code. Conditions like «EMA 9 пересекает вверх EMA 21» and «RSI 14 > 50» become a Pine v6 strategy
// with strategy.entry + strategy.exit(stop, limit): the desk takes the stop and target from it.
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { esc, S } = A;
  const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const api = (p, b) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));

  // operand kinds: what the user picks on each side of a condition
  const OPS = {
    close: { t: 'Цена закрытия', p: 0 }, open: { t: 'Цена открытия', p: 0 }, high: { t: 'Максимум бара', p: 0 }, low: { t: 'Минимум бара', p: 0 },
    ema: { t: 'EMA', p: 1, d: 20 }, sma: { t: 'SMA', p: 1, d: 50 }, rsi: { t: 'RSI', p: 1, d: 14, osc: true }, atr: { t: 'ATR', p: 1, d: 14, neutral: true },
    macd: { t: 'MACD линия', p: 0, zero: true }, macds: { t: 'MACD сигнальная', p: 0, zero: true }, macdh: { t: 'MACD гистограмма', p: 0, zero: true },
    bbu: { t: 'Боллинджер верх', p: 1, d: 20 }, bbm: { t: 'Боллинджер середина', p: 1, d: 20 }, bbl: { t: 'Боллинджер низ', p: 1, d: 20 },
    stoch: { t: 'Стохастик %K', p: 1, d: 14, osc: true }, adx: { t: 'ADX', p: 1, d: 14, neutral: true }, vwap: { t: 'VWAP', p: 0 },
    hh: { t: 'Максимум за N баров (до текущего)', p: 1, d: 20 }, ll: { t: 'Минимум за N баров (до текущего)', p: 1, d: 20 },
    volume: { t: 'Объём', p: 0, neutral: true }, volsma: { t: 'Средний объём', p: 1, d: 20, neutral: true },
    st: { t: 'Supertrend (×3)', p: 1, d: 10 }, psar: { t: 'Parabolic SAR', p: 0 }, kcu: { t: 'Кельтнер верх', p: 1, d: 20 }, kcm: { t: 'Кельтнер середина', p: 1, d: 20 }, kcl: { t: 'Кельтнер низ', p: 1, d: 20 },
    dip: { t: 'DI+', p: 1, d: 14 }, dim: { t: 'DI−', p: 1, d: 14 }, cci: { t: 'CCI', p: 1, d: 20, zero: true }, wpr: { t: 'Williams %R', p: 1, d: 14, wpr: true }, mfi: { t: 'MFI', p: 1, d: 14, osc: true }, roc: { t: 'ROC, %', p: 1, d: 12, zero: true },
    tenkan: { t: 'Ишимоку Тенкан', p: 1, d: 9 }, kijun: { t: 'Ишимоку Киджун', p: 1, d: 26 }, cloudt: { t: 'Облако Ишимоку верх', p: 0 }, cloudb: { t: 'Облако Ишимоку низ', p: 0 },
    hac: { t: 'Хейкен-Аши закрытие', p: 0 }, hao: { t: 'Хейкен-Аши открытие', p: 0 }, body: { t: 'Тело бара (закрытие − открытие)', p: 0, zero: true }, atrx: { t: 'ATR 14 × k', p: 1, d: 1.5, mult: true, neutral: true }, natrx: { t: '−ATR 14 × k', p: 1, d: 1.5, mult: true },
    num: { t: 'Число', p: 1, d: 50, num: true },
  };
  const OPERATORS = { gt: '>', lt: '<', xa: 'пересекает вверх', xb: 'пересекает вниз', rise: 'растёт N баров', fall: 'падает N баров' };
  const MIRROR_OP = { gt: 'lt', lt: 'gt', xa: 'xb', xb: 'xa', rise: 'fall', fall: 'rise' };
  const MIRROR_KIND = { bbu: 'bbl', bbl: 'bbu', hh: 'll', ll: 'hh', high: 'low', low: 'high', kcu: 'kcl', kcl: 'kcu', dip: 'dim', dim: 'dip', cloudt: 'cloudb', cloudb: 'cloudt', hac: 'hao', hao: 'hac', atrx: 'natrx', natrx: 'atrx' };

  const ident = o => (o.k === 'num' || OPS[o.k].mult ? null : `${o.k}${OPS[o.k].p ? '_' + o.n : ''}`);
  function expr(o, decl) {
    const n = Math.max(1, Math.round(Number(o.n) || OPS[o.k].d || 14));
    const id = ident({ ...o, n });
    const add = (name, code) => { if (!decl.has(name)) decl.set(name, code); return name; };
    switch (o.k) {
      case 'close': case 'open': case 'high': case 'low': case 'volume': return o.k;
      case 'num': return String(Number(o.n) || 0);
      case 'ema': return add(id, `ta.ema(close, ${n})`);
      case 'sma': return add(id, `ta.sma(close, ${n})`);
      case 'rsi': return add(id, `ta.rsi(close, ${n})`);
      case 'atr': return add(id, `ta.atr(${n})`);
      case 'macd': case 'macds': case 'macdh': add('[macd_l, macd_s, macd_h]', 'ta.macd(close, 12, 26, 9)'); return { macd: 'macd_l', macds: 'macd_s', macdh: 'macd_h' }[o.k];
      case 'bbu': case 'bbm': case 'bbl': add(`[bbm_${n}, bbu_${n}, bbl_${n}]`, `ta.bb(close, ${n}, 2)`); return `${o.k}_${n}`;
      case 'stoch': return add(id, `ta.sma(ta.stoch(close, high, low, ${n}), 3)`);
      case 'adx': add(`[dip_${n}, dim_${n}, adx_${n}]`, `ta.dmi(${n}, ${n})`); return `adx_${n}`;
      case 'vwap': return add('vwap_', 'ta.vwap(hlc3)');
      case 'hh': return add(id, `ta.highest(high, ${n})[1]`);
      case 'll': return add(id, `ta.lowest(low, ${n})[1]`);
      case 'volsma': return add(id, `ta.sma(volume, ${n})`);
      case 'st': add(`[st_${n}, std_${n}]`, `ta.supertrend(3, ${n})`); return `st_${n}`;
      case 'psar': return add('psar_', 'ta.sar(0.02, 0.02, 0.2)');
      case 'kcu': case 'kcm': case 'kcl': add(`[kcm_${n}, kcu_${n}, kcl_${n}]`, `ta.kc(close, ${n}, 1.5)`); return `${o.k}_${n}`;
      case 'dip': case 'dim': add(`[dip_${n}, dim_${n}, adx_${n}]`, `ta.dmi(${n}, ${n})`); return `${o.k}_${n}`;
      case 'cci': return add(id, `ta.cci(close, ${n})`);
      case 'wpr': return add(id, `ta.wpr(${n})`);
      case 'mfi': return add(id, `ta.mfi(hlc3, ${n})`);
      case 'roc': return add(id, `ta.roc(close, ${n})`);
      case 'tenkan': case 'kijun': return add(id, `(ta.highest(high, ${n}) + ta.lowest(low, ${n})) / 2`);
      case 'cloudt': case 'cloudb':
        add('ich_a', '((ta.highest(high, 9) + ta.lowest(low, 9)) / 2 + (ta.highest(high, 26) + ta.lowest(low, 26)) / 2) / 2');
        add('ich_b', '(ta.highest(high, 52) + ta.lowest(low, 52)) / 2');
        return add(o.k + '_', `math.${o.k === 'cloudt' ? 'max' : 'min'}(ich_a[25], ich_b[25])`);
      case 'hac': case 'hao':
        add('ha_c', '(open + high + low + close) / 4');
        add('ha_o', 'RAW:var float ha_o = na\nha_o := na(ha_o[1]) ? (open + close) / 2 : (ha_o[1] + ha_c[1]) / 2');
        return o.k === 'hac' ? 'ha_c' : 'ha_o';
      case 'body': return '(close - open)';
      case 'atrx': case 'natrx': { const k = Math.max(0.1, Number(o.n) || 1.5); return `(${o.k === 'natrx' ? '-' : ''}atr_ * ${k})`; }
    }
    return 'close';
  }
  function cond(c, decl) {
    const a = expr(c.a, decl);
    if (c.op === 'rise' || c.op === 'fall') return `ta.${c.op === 'rise' ? 'rising' : 'falling'}(${a}, ${Math.max(1, Math.round(Number(c.b.n) || 2))})`;
    const b = expr(c.b, decl);
    return c.op === 'gt' ? `${a} > ${b}` : c.op === 'lt' ? `${a} < ${b}` : c.op === 'xa' ? `ta.crossover(${a}, ${b})` : `ta.crossunder(${a}, ${b})`;
  }
  // the short side as a mirror image of the long rules
  function mirror(c) {
    // trend strength, volatility and volume have no direction: «ADX > 20» or «объём > среднего» stays the same for shorts
    if (OPS[c.a.k].neutral && (c.b.k === 'num' || OPS[c.b.k].neutral)) return { ...c, a: { ...c.a }, b: { ...c.b } };
    const m = o => ({ ...o, k: MIRROR_KIND[o.k] || o.k });
    let b = m(c.b);
    if (c.b.k === 'num' && !['rise', 'fall'].includes(c.op)) {
      if (OPS[c.a.k] && OPS[c.a.k].wpr) b = { ...b, n: -100 - Number(c.b.n) };
      else if (OPS[c.a.k] && OPS[c.a.k].osc) b = { ...b, n: 100 - Number(c.b.n) };
      else if (OPS[c.a.k] && OPS[c.a.k].zero) b = { ...b, n: -Number(c.b.n) };
    }
    return { a: m(c.a), op: MIRROR_OP[c.op], b };
  }
  const label = o => (o.k === 'num' ? String(o.n) : `${OPS[o.k].t}${OPS[o.k].p ? ' ' + o.n : ''}`);
  const human = c => `${label(c.a)} ${OPERATORS[c.op]}${['rise', 'fall'].includes(c.op) ? ` (${c.b.n})` : ' ' + label(c.b)}`;

  function generate(st) {
    const decl = new Map(), lines = [];
    const group = (rules, name) => {
      if (!rules.length) return 'false';
      const ids = rules.map((c, i) => { const id = `${name}${i + 1}`; lines.push(`${id} = ${cond(c, decl)} // ${human(c)}`); return id; });
      return ids.join(' and ');
    };
    const L = st.long, Sh = st.mirror ? st.long.map(mirror) : st.short;
    const lc = st.dir === 'short' ? 'false' : group(L, 'l');
    const sc = st.dir === 'long' ? 'false' : group(Sh, 's');
    const lx = st.dir === 'short' ? 'false' : group(st.exitLong || [], 'lx');
    const sx = st.dir === 'long' ? 'false' : group(st.mirror ? (st.exitLong || []).map(mirror) : (st.exitShort || []), 'sx');
    const atrN = 14, x = st.exit;
    const stopL = x.sl === 'pct' ? `close * (1 - ${x.slPct} / 100)` : x.sl === 'swing' ? `ta.lowest(low, ${x.swing})` : `close - ${x.slAtr} * atr_`;
    const stopS = x.sl === 'pct' ? `close * (1 + ${x.slPct} / 100)` : x.sl === 'swing' ? `ta.highest(high, ${x.swing})` : `close + ${x.slAtr} * atr_`;
    const tgt = (side, stop) => x.tp === 'none' ? null : x.tp === 'r' ? `close ${side > 0 ? '+' : '-'} ${x.tpR} * math.abs(close - ${stop})` : x.tp === 'pct' ? `close * (1 ${side > 0 ? '+' : '-'} ${x.tpPct} / 100)` : `close ${side > 0 ? '+' : '-'} ${x.tpAtr} * atr_`;
    const name = String(st.name || 'Правила деска').replace(/"/g, "'").slice(0, 60);
    const out = [
      '//@version=6',
      `// Собрано в конструкторе правил деска Pandich Lab. Вход — по закрытию бара, исполнение — на открытии следующего; стоп и тейк задаются в момент сигнала.`,
      `strategy("${name}", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 10, process_orders_on_close = false)`,
      `atr_ = ta.atr(${atrN})`,
      ...[...decl.entries()].map(([k, v]) => (v.startsWith('RAW:') ? v.slice(4) : `${k} = ${v}`)),
      ...lines,
      `longSig = ${lc}`,
      `shortSig = ${sc}`,
      `longExit = ${lx}`,
      `shortExit = ${sx}`,
      `stopL = ${stopL}`,
      `stopS = ${stopS}`,
      `if longSig and strategy.position_size <= 0 and barstate.isconfirmed`,
      `    strategy.entry("Long", strategy.long)`,
      `    strategy.exit("Long X", "Long", stop = stopL${tgt(1, 'stopL') ? `, limit = ${tgt(1, 'stopL')}` : ''})`,
      `if shortSig and strategy.position_size >= 0 and barstate.isconfirmed`,
      `    strategy.entry("Short", strategy.short)`,
      `    strategy.exit("Short X", "Short", stop = stopS${tgt(-1, 'stopS') ? `, limit = ${tgt(-1, 'stopS')}` : ''})`,
      `if longExit and strategy.position_size > 0`,
      `    strategy.close("Long", comment = "rule exit")`,
      `if shortExit and strategy.position_size < 0`,
      `    strategy.close("Short", comment = "rule exit")`,
      `plotshape(longSig and strategy.position_size <= 0, "Long", shape.triangleup, location.belowbar, color.new(#26a69a, 0), size = size.tiny)`,
      `plotshape(shortSig and strategy.position_size >= 0, "Short", shape.triangledown, location.abovebar, color.new(#ef5350, 0), size = size.tiny)`,
    ];
    return out.join('\n') + '\n';
  }

  // ready strategies: classic, published rule sets expressed in the builder's terms — open one and adjust it
  const C = (a, an, op, b, bn) => ({ a: { k: a, n: an }, op, b: { k: b, n: bn } });
  const X = (sl, a, tp, b) => ({ sl, slAtr: sl === 'atr' ? a : 1.5, slPct: 0.5, swing: sl === 'swing' ? a : 10, tp, tpR: tp === 'r' ? b : 2, tpAtr: 3, tpPct: 1 });
  const PRESETS = [
    { g: 'Тренд', id: 'ema_cross', name: 'Пересечение EMA', d: 'Быстрая EMA пересекает медленную — входим по тренду', long: [C('ema', 9, 'xa', 'ema', 21)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Тренд', id: 'golden', name: 'Золотой крест', d: 'Классика: SMA 50 пересекает SMA 200, лонг и шорт', long: [C('sma', 50, 'xa', 'sma', 200)], exit: X('atr', 2, 'r', 3) },
    { g: 'Тренд', id: 'triple_ema', name: 'Три EMA в ряд', d: 'Вход, только когда EMA 9, 21 и 50 выстроены в одну сторону', long: [C('ema', 9, 'xa', 'ema', 21), C('ema', 21, 'gt', 'ema', 50)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Тренд', id: 'supertrend', name: 'Разворот Supertrend', d: 'Цена переходит через линию Supertrend (ATR 10 × 3)', long: [C('close', 0, 'xa', 'st', 10)], exit: X('atr', 2, 'r', 2) },
    { g: 'Тренд', id: 'adx_ema', name: 'EMA + фильтр ADX', d: 'Пересечение EMA 20/50, только пока ADX говорит о сильном тренде', long: [C('ema', 20, 'xa', 'ema', 50), C('adx', 14, 'gt', 'num', 25)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Тренд', id: 'psar', name: 'Parabolic SAR', d: 'Цена пересекает точки SAR — разворот позиции', long: [C('close', 0, 'xa', 'psar', 0)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Тренд', id: 'ichimoku', name: 'Пробой облака Ишимоку', d: 'Закрытие над облаком, Тенкан выше Киджуна', long: [C('close', 0, 'xa', 'cloudt', 0), C('tenkan', 9, 'gt', 'kijun', 26)], exit: X('atr', 2, 'r', 2) },
    { g: 'Тренд', id: 'heikin', name: 'Тренд Хейкен-Аши', d: 'Свеча Хейкен-Аши сменила цвет по направлению EMA 50', long: [C('hac', 0, 'xa', 'hao', 0), C('close', 0, 'gt', 'ema', 50)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Тренд', id: 'dmi', name: 'Пересечение DI', d: 'DI+ пересекает DI−, ADX выше 20', long: [C('dip', 14, 'xa', 'dim', 14), C('adx', 14, 'gt', 'num', 20)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Пробой', id: 'donchian', name: 'Пробой канала', d: 'Покупает новый максимум 20 баров, продаёт новый минимум', long: [C('close', 0, 'xa', 'hh', 20)], exit: X('swing', 10, 'r', 2) },
    { g: 'Пробой', id: 'bb_break', name: 'Пробой Боллинджера', d: 'Закрытие за верхней полосой при ADX выше 20', long: [C('close', 0, 'xa', 'bbu', 20), C('adx', 14, 'gt', 'num', 20)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Пробой', id: 'keltner', name: 'Пробой Кельтнера', d: 'Закрытие за ATR-каналом вокруг EMA 20', long: [C('close', 0, 'xa', 'kcu', 20)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Пробой', id: 'atr_break', name: 'Импульсный бар', d: 'Бар, тело которого больше ATR, по направлению EMA 50', long: [C('body', 0, 'gt', 'atrx', 1), C('close', 0, 'gt', 'ema', 50)], exit: X('swing', 5, 'r', 2) },
    { g: 'Пробой', id: 'vol_break', name: 'Пробой на объёме', d: 'Новый максимум 20 баров при объёме выше среднего', long: [C('close', 0, 'xa', 'hh', 20), C('volume', 0, 'gt', 'volsma', 20)], exit: X('swing', 10, 'r', 2) },
    { g: 'Импульс', id: 'macd_cross', name: 'Пересечение MACD', d: 'Линия MACD пересекает сигнальную', long: [C('macd', 0, 'xa', 'macds', 0)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Импульс', id: 'macd_zero', name: 'MACD через ноль', d: 'Линия MACD уходит выше нуля', long: [C('macd', 0, 'xa', 'num', 0)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Импульс', id: 'rsi50', name: 'RSI через 50 по тренду', d: 'RSI пересекает 50, цена выше EMA 200', long: [C('rsi', 14, 'xa', 'num', 50), C('close', 0, 'gt', 'ema', 200)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Импульс', id: 'cci100', name: 'CCI выше 100', d: 'CCI 20 уходит выше +100 — начало импульса', long: [C('cci', 20, 'xa', 'num', 100)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Импульс', id: 'roc', name: 'Импульс ROC', d: 'Скорость изменения цены выше нуля, цена над EMA 50', long: [C('roc', 12, 'xa', 'num', 0), C('close', 0, 'gt', 'ema', 50)], exit: X('atr', 1.5, 'r', 2) },
    { g: 'Возврат к среднему', id: 'rsi_os', name: 'RSI из перепроданности', d: 'RSI выходит из зоны 30 (шорт — из 70)', long: [C('rsi', 14, 'xa', 'num', 30)], exit: X('atr', 1.5, 'r', 1.5) },
    { g: 'Возврат к среднему', id: 'bb_bounce', name: 'Отбой от Боллинджера', d: 'Цена возвращается внутрь полос снизу', long: [C('close', 0, 'xa', 'bbl', 20)], exit: X('atr', 1.5, 'r', 1.5) },
    { g: 'Возврат к среднему', id: 'stoch_os', name: 'Стохастик из перепроданности', d: '%K выходит из зоны 20 по тренду EMA 200', long: [C('stoch', 14, 'xa', 'num', 20), C('close', 0, 'gt', 'ema', 200)], exit: X('atr', 1.5, 'r', 1.5) },
    { g: 'Возврат к среднему', id: 'wpr', name: 'Williams %R', d: '%R выходит из зоны −80', long: [C('wpr', 14, 'xa', 'num', -80)], exit: X('atr', 1.5, 'r', 1.5) },
    { g: 'Возврат к среднему', id: 'mfi', name: 'MFI из перепроданности', d: 'Денежный поток выходит из зоны 20', long: [C('mfi', 14, 'xa', 'num', 20)], exit: X('atr', 1.5, 'r', 1.5) },
    { g: 'Объём', id: 'vwap', name: 'Возврат над VWAP', d: 'Цена закрывается над VWAP на объёме выше среднего', long: [C('close', 0, 'xa', 'vwap', 0), C('volume', 0, 'gt', 'volsma', 20)], exit: X('atr', 1.5, 'r', 2) },
  ];
  const presetState = p => ({ name: T(p.name), dir: 'both', mirror: true, long: JSON.parse(JSON.stringify(p.long)), short: [], exitLong: [], exitShort: [], exit: { ...p.exit } });

  const blank = () => ({ a: { k: 'ema', n: 9 }, op: 'xa', b: { k: 'ema', n: 21 } });
  function open(onDone, init) {
    const st = init ? JSON.parse(JSON.stringify(init)) : { name: 'EMA 9/21 + RSI', dir: 'both', mirror: true,
      long: [blank(), { a: { k: 'rsi', n: 14 }, op: 'gt', b: { k: 'num', n: 50 } }], short: [], exitLong: [], exitShort: [],
      exit: { sl: 'atr', slAtr: 1.5, slPct: 0.5, swing: 10, tp: 'r', tpR: 2, tpAtr: 3, tpPct: 1 } };
    const ov = document.createElement('div'); ov.className = 'ind-ov vd-ov dk-ov2';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg vd-dlg dk-builder'; ov.appendChild(dlg); document.body.appendChild(ov);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
    const done = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    document.addEventListener('keydown', onKey, true);
    const opSel = (o, path) => `<select data-p="${path}.k">${Object.entries(OPS).map(([k, v]) => `<option value="${k}" ${k === o.k ? 'selected' : ''}>${esc(T(v.t))}</option>`).join('')}</select>${OPS[o.k].p ? `<input type="number" data-p="${path}.n" value="${o.n}" step="${o.k === 'num' || OPS[o.k].mult ? 'any' : 1}" data-noi18n>` : ''}`;
    const row = (c, g, i) => `<div class="db-row">${opSel(c.a, `${g}.${i}.a`)}<select data-p="${g}.${i}.op">${Object.entries(OPERATORS).map(([k, v]) => `<option value="${k}" ${k === c.op ? 'selected' : ''}>${esc(T(v))}</option>`).join('')}</select>
      ${['rise', 'fall'].includes(c.op) ? `<input type="number" data-p="${g}.${i}.b.n" value="${c.b.n}" step="1" min="1" data-noi18n><span class="muted">${T('баров')}</span>` : opSel(c.b, `${g}.${i}.b`)}<button class="dk-mini" data-rm="${g}.${i}" type="button">✕</button></div>`;
    const groupHtml = (g, title, hint) => `<div class="ind-grp">${title}</div>${hint ? `<p class="vd-hint">${hint}</p>` : ''}<div>${st[g].map((c, i) => row(c, g, i)).join('')}</div><button class="st-btn" data-add="${g}" type="button">＋ Условие</button>`;
    function draw() {
      dlg.innerHTML = `<div class="ind-h"><b>Конструктор правил</b><span class="sp"></span><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
        <div class="ind-b vd-b dk-form">
          <div class="ind-row"><span class="ind-lbl">Название</span><span class="sp"></span><input type="text" data-p="name" value="${esc(st.name)}" data-noi18n></div>
          <div class="dk-grid"><label>Направление</label><select data-p="dir"><option value="both" ${st.dir === 'both' ? 'selected' : ''}>LONG и SHORT</option><option value="long" ${st.dir === 'long' ? 'selected' : ''}>только LONG</option><option value="short" ${st.dir === 'short' ? 'selected' : ''}>только SHORT</option></select></div>
          ${groupHtml('long', 'Вход в LONG, когда выполнены все условия', '')}
          ${st.dir !== 'long' ? `<label class="ind-bool"><input type="checkbox" data-p="mirror" ${st.mirror ? 'checked' : ''}> <span>SHORT — зеркально (> ↔ <, вверх ↔ вниз, RSI 60 ↔ 40)</span></label>${st.mirror ? '' : groupHtml('short', 'Вход в SHORT, когда выполнены все условия', '')}` : ''}
          <details class="dk-cl" ${st.exitLong.length || st.exitShort.length ? 'open' : ''}><summary>Выход по условию (кроме стопа и тейка)</summary>${groupHtml('exitLong', 'Закрыть LONG, когда', '')}${st.mirror ? '' : groupHtml('exitShort', 'Закрыть SHORT, когда', '')}</details>
          <div class="ind-grp">Стоп и тейк (задаются в момент сигнала)</div>
          <div class="dk-grid">
            <label>Стоп</label><select data-p="exit.sl"><option value="atr" ${st.exit.sl === 'atr' ? 'selected' : ''}>ATR × k от цены</option><option value="pct" ${st.exit.sl === 'pct' ? 'selected' : ''}>% от цены</option><option value="swing" ${st.exit.sl === 'swing' ? 'selected' : ''}>за минимум/максимум N баров</option></select>
            <label>${st.exit.sl === 'atr' ? 'ATR × k' : st.exit.sl === 'pct' ? '%' : 'N баров'}</label><input type="number" data-p="exit.${st.exit.sl === 'atr' ? 'slAtr' : st.exit.sl === 'pct' ? 'slPct' : 'swing'}" value="${st.exit.sl === 'atr' ? st.exit.slAtr : st.exit.sl === 'pct' ? st.exit.slPct : st.exit.swing}" step="any" data-noi18n>
            <label>Тейк</label><select data-p="exit.tp"><option value="r" ${st.exit.tp === 'r' ? 'selected' : ''}>в R (кратно стопу)</option><option value="atr" ${st.exit.tp === 'atr' ? 'selected' : ''}>ATR × k</option><option value="pct" ${st.exit.tp === 'pct' ? 'selected' : ''}>% от цены</option><option value="none" ${st.exit.tp === 'none' ? 'selected' : ''}>без тейка</option></select>
            ${st.exit.tp !== 'none' ? `<label>${st.exit.tp === 'r' ? 'R' : st.exit.tp === 'atr' ? 'ATR × k' : '%'}</label><input type="number" data-p="exit.${st.exit.tp === 'r' ? 'tpR' : st.exit.tp === 'atr' ? 'tpAtr' : 'tpPct'}" value="${st.exit.tp === 'r' ? st.exit.tpR : st.exit.tp === 'atr' ? st.exit.tpAtr : st.exit.tpPct}" step="any" data-noi18n>` : ''}
          </div>
          <details class="dk-cl"><summary>Pine-код</summary><pre class="db-code" data-noi18n>${esc(generate(st))}</pre></details>
          <div class="db-check" id="dbCheck" data-noi18n></div>
        </div>
        <div class="ind-f"><button class="ind-btn" data-a="check" type="button">Проверить на графике ${esc(S.symbol)} ${esc(S.interval)}</button><button class="ind-btn" data-a="chart" type="button">На график</button><span class="sp"></span><button class="ind-btn" data-a="close" type="button">Отмена</button><button class="ind-btn pri" data-a="use" type="button">Взять в деск</button></div>`;
      wire();
    }
    const setPath = (p, v) => { const ks = p.split('.'); let o = st; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; const last = ks[ks.length - 1]; o[last] = v; };
    function wire() {
      dlg.querySelector('.ind-x').onclick = done; dlg.querySelector('[data-a="close"]').onclick = done;
      dlg.querySelectorAll('[data-p]').forEach(el => {
        el.onchange = () => {
          const p = el.dataset.p; let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
          setPath(p, v);
          if (/\.k$/.test(p)) { const ks = p.split('.'); let o = st; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; if (OPS[v].p && !(o.n > 0 || v === 'num')) o.n = OPS[v].d; if (v === 'num' && !Number.isFinite(Number(o.n))) o.n = 50; }
          draw();
        };
      });
      dlg.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { st[b.dataset.add].push(b.dataset.add.startsWith('exit') ? { a: { k: 'rsi', n: 14 }, op: 'gt', b: { k: 'num', n: 70 } } : blank()); draw(); });
      dlg.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const [g, i] = b.dataset.rm.split('.'); st[g].splice(+i, 1); draw(); });
      dlg.querySelector('[data-a="check"]').onclick = async e => {
        e.target.disabled = true; const box = dlg.querySelector('#dbCheck'); box.textContent = T('Считаю…');
        const r = await api('/api/run', { code: generate(st), symbol: S.symbol, interval: S.interval, limit: 1500 });
        e.target.disabled = false;
        if (!r.ok) { box.className = 'db-check bad'; box.textContent = r.error; return; }
        const s = r.result.strategy;
        box.className = 'db-check ' + (s && s.total ? 'ok' : 'warn');
        box.textContent = s ? `${S.symbol} ${S.interval}, ${r.result.bars} ${T('баров')}: ${s.total} ${T('сделок')}, PF ${s.profit_factor ? s.profit_factor.toFixed(2) : '—'}, ${T('прибыльных')} ${s.total ? Math.round(100 * s.wintrades / s.total) : 0}%. ${T('Это один прогон без издержек — честная проверка: «✓ Проверить честно» на графике.')}` : T('Скрипт не вернул сделок');
      };
      dlg.querySelector('[data-a="chart"]').onclick = async () => {
        const s = { id: A.newId(), name: st.name, code: generate(st), inputs: {}, visible: true };
        S.scripts.push(s); A.saveScripts(); await A.runScript(s); A.renderAll();
      };
      dlg.querySelector('[data-a="use"]').onclick = () => {
        if (st.dir !== 'short' && !st.long.length) return alert(T('Добавьте хотя бы одно условие входа'));
        done(); onDone && onDone({ name: st.name, code: generate(st), state: JSON.parse(JSON.stringify(st)) });
      };
    }
    draw();
  }
  window.QLDeskBuilder = { open, generate, PRESETS, presetState };
})();
