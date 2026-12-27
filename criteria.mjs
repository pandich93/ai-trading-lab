// Pandich Lab — the criteria of the automatic search: the catalog, the calculations, and the plan's sanity check.
// Pure functions, unit-tested against hand-made trades in tests/search/criteria.mjs. Everything is after costs.
// Values that need an open position's course (worst point of a day or a trade, drawdown with open positions, …) are an estimate by
// bars: inside a bar the order of high and low is unknown, so an open position is marked at the bar's worst (best) price; on the bar
// of the exit only prices that were surely seen count — the bar's open and the exit itself.
// A value of 'na' means the history is too short to measure it: the criterion is skipped and says so.

const f0 = v => String(Math.round(v)), f1 = v => v.toFixed(1), f2 = v => v.toFixed(2), p1 = v => v.toFixed(1) + '%', p2 = v => v.toFixed(2) + '%';
const HOURS = v => (v >= 48 ? (v / 24).toFixed(1) + ' дн.' : v.toFixed(1) + ' ч');
export const GROUPS = { profit: 'Прибыль', risk: 'Риск', trades: 'Сделки', steady: 'Стабильность', time: 'Длительность', bench: 'Против «купить и держать»' };

// what the user can require. dir = how the value must compare with the threshold; alt = the opposite direction makes sense too
// (its key is `key~`); rec = the value the plan suggests; zero = a yes/no criterion (> 0); sum = grows with the length of history
export const CRITERIA = {
  pf: { group: 'profit', en: 'PF', label: 'Профит-фактор', dir: 'min', def: 1.3, step: 0.05, hint: 'прибыль сделок / убыток сделок, после издержек', fmt: f2, short: 'PF' },
  ddPct: { group: 'risk', en: 'DD %', label: 'Макс. просадка, % капитала', dir: 'max', def: 25, step: 1, hint: 'худшее падение equity от пика', fmt: v => v.toFixed(1) + '%', short: 'DD' },
  trades: { group: 'trades', en: 'trades', sum: true, label: 'Сделок (минимум)', dir: 'min', def: 100, step: 10, hint: 'меньше — результат не отличить от случайности', fmt: v => String(Math.round(v)), short: 'сделок' },
  sharpe: { group: 'risk', en: 'Sharpe', label: 'Sharpe (годовой)', dir: 'min', def: 0.8, step: 0.1, hint: 'доходность на единицу риска, по дням', fmt: f2, short: 'Sharpe' },
  win: { group: 'trades', en: 'win rate %', label: 'Доля прибыльных, %', dir: 'min', def: null, rec: 45, step: 1, hint: 'не цель сама по себе: при большом RR может быть низкой', fmt: v => v.toFixed(0) + '%', short: 'win' },
  net: { group: 'profit', en: 'net profit', label: 'Чистая прибыль > 0', dir: 'min', def: 0, step: 1, hint: 'после спреда, комиссии и проскальзывания', fmt: f2, short: 'net', zero: true },
  payoff: { group: 'trades', en: 'avg loss / avg win', label: 'Средний убыток / средний выигрыш', dir: 'max', def: null, rec: 6, step: 0.5, hint: 'при винрейте 90% безубыток — 9: больше — убыток съедает девять выигрышей', fmt: f2, short: 'убыток/выигрыш' },
  // robustness: does the profit survive without its luckiest part? (rec = the value the plan suggests; off unless asked for)
  no5: { group: 'steady', en: 'net without the 5 best trades', label: 'Прибыль без 5 лучших сделок > 0', dir: 'min', def: null, rec: 0, step: 1, hint: 'если без пяти удач остаётся минус, это не система, а везение', fmt: f2, short: 'без 5 лучших', zero: true },
  top1: { group: 'steady', en: 'best trade share of net %', label: 'Доля лучшей сделки в прибыли, %', dir: 'max', def: null, rec: 20, step: 5, hint: 'сколько чистой прибыли принесла одна сделка', fmt: v => v.toFixed(0) + '%', short: 'лучшая сделка' },
  months: { group: 'steady', en: 'profitable months %', label: 'Прибыльных месяцев, %', dir: 'min', def: null, rec: 50, step: 5, hint: 'месяц без сделок прибыльным не считается; нужно хотя бы 3 месяца истории', fmt: v => v.toFixed(0) + '%', short: 'месяцы в плюсе' },
  last90: { group: 'steady', en: 'net of the last 90 days', label: 'Прибыль за последние 90 дней > 0', dir: 'min', def: null, rec: 0, step: 1, hint: 'жив ли перевес в конце проверяемой части; нужно хотя бы 120 дней истории', fmt: f2, short: 'последние 90 дней', zero: true },
  cost15: { group: 'profit', en: 'net at 1.5× costs', label: 'Прибыль при издержках ×1,5 > 0', dir: 'min', def: null, rec: 0, step: 1, hint: 'спред, комиссия и проскальзывание в полтора раза больше обычных', fmt: f2, short: 'издержки ×1,5', zero: true },
  // ── profit ──
  netPct: { group: 'profit', label: 'Чистая прибыль, % капитала', dir: 'min', def: null, rec: 10, step: 1, sum: true, hint: 'за всю проверяемую часть, от начального капитала стратегии', fmt: p1, short: 'прибыль', en: 'net profit % of capital' },
  cagr: { group: 'profit', label: 'Годовой прирост, %', dir: 'min', def: null, rec: 10, step: 1, hint: 'сложный процент в год; нужно хотя бы 90 дней истории', fmt: p1, short: 'в год', en: 'CAGR %' },
  grossWin: { group: 'profit', label: 'Сумма прибыльных сделок', dir: 'min', def: null, rec: 1000, step: 100, sum: true, hint: 'в валюте стратегии', fmt: f2, short: 'сумма прибылей', en: 'gross profit' },
  grossLoss: { group: 'profit', label: 'Сумма убыточных сделок', dir: 'max', def: null, rec: 1000, step: 100, sum: true, hint: 'в валюте стратегии, без знака минус', fmt: f2, short: 'сумма убытков', en: 'gross loss' },
  openPnl: { group: 'profit', label: 'Результат незакрытых сделок', dir: 'min', def: null, rec: 0, step: 10, hint: 'не прячет ли стратегия убыток в позициях, открытых до конца истории', fmt: f2, short: 'незакрытые', en: 'open profit at the end' },
  longPct: { group: 'profit', label: 'Прибыль лонгов, % капитала', dir: 'min', def: null, rec: 0, step: 1, sum: true, hint: 'только сделки на покупку', fmt: p1, short: 'лонги', en: 'net of long trades % of capital' },
  shortPct: { group: 'profit', label: 'Прибыль шортов, % капитала', dir: 'min', def: null, rec: 0, step: 1, sum: true, hint: 'только сделки на продажу', fmt: p1, short: 'шорты', en: 'net of short trades % of capital' },
  avgDay: { group: 'profit', label: 'Средний день, % капитала', dir: 'min', def: null, rec: 0.05, step: 0.01, hint: 'среднее по дням, в которые закрывались сделки', fmt: p2, short: 'средний день', en: 'average trading day % of capital' },
  bestDay: { group: 'profit', label: 'Лучший день, % капитала', dir: 'max', def: null, rec: 5, step: 0.5, hint: 'ограничение сверху: огромный день обычно говорит о слишком большом риске', fmt: p2, short: 'лучший день', en: 'best day % of capital' },
  // ── risk ──
  ddAbs: { group: 'risk', label: 'Просадка с открытыми позициями, деньги', dir: 'max', def: null, rec: 2500, step: 100, hint: 'в валюте стратегии; оценка по барам', fmt: f2, short: 'DD с открытыми', en: 'max drawdown incl. open positions' },
  runup: { group: 'risk', label: 'Наибольший подъём от дна, деньги', dir: 'min', def: null, rec: 1000, step: 100, sum: true, hint: 'в валюте стратегии; оценка по барам', fmt: f2, short: 'подъём', en: 'max run-up' },
  runupPct: { group: 'risk', label: 'Наибольший подъём от дна, % капитала', dir: 'min', def: null, rec: 10, step: 1, sum: true, hint: 'рост счёта от самой низкой точки; оценка по барам', fmt: p1, short: 'подъём', en: 'max run-up % of capital' },
  sortino: { group: 'risk', label: 'Sortino (годовой)', dir: 'min', def: null, rec: 1.2, step: 0.1, hint: 'как Sharpe, но риском считаются только убыточные дни', fmt: f2, short: 'Sortino', en: 'Sortino' },
  recovery: { group: 'risk', label: 'Прибыль / просадка', dir: 'min', def: null, rec: 2, step: 0.5, sum: true, hint: 'сколько раз прибыль покрывает худшую просадку вместе с открытыми позициями; оценка по барам', fmt: f2, short: 'прибыль/DD', en: 'net / max drawdown' },
  calmar: { group: 'risk', label: 'Годовой прирост / просадка', dir: 'min', def: null, rec: 1, step: 0.1, hint: 'коэффициент Calmar; оценка по барам, нужно хотя бы 90 дней истории', fmt: f2, short: 'Calmar', en: 'Calmar' },
  ulcer: { group: 'risk', label: 'Индекс язвы (Ulcer)', dir: 'max', def: null, rec: 10, step: 1, hint: 'насколько глубоки и долги просадки по закрытиям дней; нужно хотя бы 20 дней', fmt: f2, short: 'Ulcer', en: 'Ulcer index' },
  mcDd: { group: 'risk', label: 'Просадка Монте-Карло, % капитала', dir: 'max', def: null, rec: 30, step: 1, hint: 'сделки перемешаны блоками 1000 раз: в 95% случаев просадка не хуже этой', fmt: p1, short: 'DD Монте-Карло', en: 'Monte Carlo drawdown (95th percentile) % of capital' },
  dayLoss: { group: 'risk', label: 'Худший момент дня, % капитала', dir: 'max', def: null, rec: 5, step: 0.5, hint: 'самое глубокое падение от начала дня вместе с открытыми позициями; оценка по барам', fmt: p2, short: 'падение за день', en: 'max daily loss incl. open positions % of capital' },
  dayLossClose: { group: 'risk', label: 'Худший день по закрытию, % капитала', dir: 'max', def: null, rec: 4, step: 0.5, hint: 'день заканчивается в 17:00 по Нью-Йорку', fmt: p2, short: 'худший день', en: 'worst day at its close % of capital' },
  eodTrail: { group: 'risk', label: 'Падение от лучшего закрытия дня, %', dir: 'max', def: null, rec: 8, step: 0.5, hint: 'как скользящий лимит у проп-фирм, в % начального капитала; оценка по барам', fmt: p2, short: 'от лучшего закрытия', en: 'drawdown below the best day close % of capital' },
  tradeWorst: { group: 'risk', label: 'Худший момент одной сделки, % капитала', dir: 'max', def: null, rec: 2, step: 0.5, hint: 'самый большой минус внутри сделки, даже если она закрылась в плюс; оценка по барам', fmt: p2, short: 'минус в сделке', en: 'worst open loss of one trade % of capital' },
  maxSize: { group: 'risk', label: 'Наибольший открытый объём', dir: 'max', def: null, rec: 1, step: 0.1, hint: 'сумма всех позиций, открытых одновременно, в единицах стратегии', fmt: v => String(+v.toPrecision(6)), short: 'объём', en: 'max size held' },
  // ── trades ──
  openN: { group: 'trades', label: 'Незакрытых сделок в конце', dir: 'max', def: null, rec: 1, step: 1, hint: 'сколько позиций осталось открыто на последнем баре', fmt: f0, short: 'незакрытых', en: 'open trades at the end' },
  winsN: { group: 'trades', label: 'Прибыльных сделок', dir: 'min', def: null, rec: 40, step: 5, sum: true, hint: 'число сделок с прибылью после издержек', fmt: f0, short: 'прибыльных', en: 'winning trades' },
  lossesN: { group: 'trades', label: 'Убыточных сделок', dir: 'max', def: null, rec: 100, step: 5, sum: true, hint: 'число сделок с убытком после издержек', fmt: f0, short: 'убыточных', en: 'losing trades' },
  flatN: { group: 'trades', label: 'Сделок в безубыток', dir: 'max', def: null, rec: 20, step: 5, sum: true, hint: 'закрыты по цене входа: минус в них только на издержки', fmt: f0, short: 'в безубыток', en: 'trades closed at the entry price' },
  avgTrade: { group: 'trades', label: 'Средняя сделка', dir: 'min', def: null, rec: 5, step: 1, hint: 'в валюте стратегии, после издержек', fmt: f2, short: 'средняя сделка', en: 'average trade' },
  avgTradePct: { group: 'trades', label: 'Средняя сделка, % капитала', dir: 'min', def: null, rec: 0.05, step: 0.01, hint: 'после издержек, от начального капитала', fmt: v => v.toFixed(3) + '%', short: 'средняя сделка', en: 'average trade % of capital' },
  avgWin: { group: 'trades', label: 'Средняя прибыльная сделка', dir: 'min', def: null, rec: 10, step: 1, hint: 'в валюте стратегии', fmt: f2, short: 'средняя прибыль', en: 'average winning trade' },
  avgLoss: { group: 'trades', label: 'Средняя убыточная сделка', dir: 'max', def: null, rec: 100, step: 5, hint: 'в валюте стратегии, без знака минус', fmt: f2, short: 'средний убыток', en: 'average losing trade' },
  bestTrade: { group: 'trades', label: 'Самая прибыльная сделка', dir: 'max', alt: true, def: null, rec: 500, step: 10, hint: 'в валюте стратегии; ограничьте сверху, чтобы результат не держался на одной удаче', fmt: f2, short: 'лучшая сделка', en: 'largest winning trade' },
  worstTrade: { group: 'trades', label: 'Самая убыточная сделка', dir: 'max', def: null, rec: 200, step: 10, hint: 'в валюте стратегии, без знака минус', fmt: f2, short: 'худшая сделка', en: 'largest losing trade' },
  tradeDays: { group: 'trades', label: 'Дней со сделками', dir: 'min', def: null, rec: 30, step: 5, sum: true, hint: 'дни, в которые закрылась хотя бы одна сделка', fmt: f0, short: 'дней со сделками', en: 'trading days' },
  winDays: { group: 'trades', label: 'Прибыльных дней', dir: 'min', def: null, rec: 20, step: 5, sum: true, hint: 'по сделкам, закрытым за день', fmt: f0, short: 'дней в плюсе', en: 'winning days' },
  loseDays: { group: 'trades', label: 'Убыточных дней', dir: 'max', def: null, rec: 60, step: 5, sum: true, hint: 'по сделкам, закрытым за день', fmt: f0, short: 'дней в минусе', en: 'losing days' },
  goodDays: { group: 'trades', label: 'Дней с прибылью от 0,5% капитала', dir: 'min', def: null, rec: 5, step: 1, sum: true, hint: 'проп-фирмы часто требуют несколько таких дней', fmt: f0, short: 'дней от 0,5%', en: 'days up by at least 0.5%' },
  maxPerDay: { group: 'trades', label: 'Сделок за один день, максимум', dir: 'max', def: null, rec: 10, step: 1, hint: 'сколько сделок открыто в самый активный день', fmt: f0, short: 'сделок в день', en: 'most trades in a day' },
  sizeRatio: { group: 'trades', label: 'Наибольший объём / средний', dir: 'max', def: null, rec: 2, step: 0.5, hint: 'ловит удвоение после убытка: при постоянном объёме равно 1', fmt: f2, short: 'объём к среднему', en: 'largest size / average size' },
  sqn: { group: 'trades', label: 'Качество системы (SQN)', dir: 'min', def: null, rec: 2, step: 0.1, hint: 'средняя сделка к разбросу сделок × √числа сделок (не больше 100)', fmt: f2, short: 'SQN', en: 'SQN' },
  overCost: { group: 'trades', label: 'Средняя сделка / издержки', dir: 'min', def: null, rec: 1, step: 0.5, hint: 'во сколько раз чистая средняя сделка больше спреда, комиссии и проскальзывания', fmt: f2, short: 'сделка/издержки', en: 'average net trade / average cost' },
  // ── steadiness ──
  topDay: { group: 'steady', label: 'Доля лучшего дня в прибыли, %', dir: 'max', def: null, rec: 30, step: 5, hint: 'сколько чистой прибыли принёс один день', fmt: p1, short: 'лучший день', en: 'best day share of net %' },
  worstMonth: { group: 'steady', label: 'Худший месяц, убыток в % капитала', dir: 'max', def: null, rec: 5, step: 1, hint: 'по закрытым сделкам; 0, если убыточных месяцев нет', fmt: p1, short: 'худший месяц', en: 'worst month loss % of capital' },
  r2: { group: 'steady', label: 'Ровность кривой капитала (R²)', dir: 'min', def: null, rec: 0.8, step: 0.05, hint: '1 — прямая вверх, 0 — роста нет; нужно хотя бы 20 дней', fmt: f2, short: 'R²', en: 'equity curve R²' },
  flat: { group: 'steady', label: 'Дней без нового максимума', dir: 'max', def: null, rec: 120, step: 10, hint: 'самый долгий застой капитала, в календарных днях', fmt: f0, short: 'дней застоя', en: 'longest days without a new high' },
  // ── duration ──
  avgLen: { group: 'time', label: 'Средняя длительность сделки, часов', dir: 'max', alt: true, def: null, rec: 24, step: 1, hint: 'по закрытым сделкам', fmt: HOURS, short: 'средняя длительность', en: 'average trade length, hours' },
  maxLen: { group: 'time', label: 'Самая долгая сделка, часов', dir: 'max', def: null, rec: 120, step: 12, hint: 'вместе с позициями, открытыми до конца истории', fmt: HOURS, short: 'самая долгая', en: 'longest trade, hours' },
  minLen: { group: 'time', label: 'Самая короткая сделка, минут', dir: 'min', def: null, rec: 5, step: 1, hint: 'с точностью до бара: сделка внутри одного бара считается за 0', fmt: v => f0(v) + ' мин', short: 'самая короткая', en: 'shortest trade, minutes' },
  perWeek: { group: 'time', label: 'Сделок в неделю', dir: 'min', alt: true, def: null, rec: 2, step: 1, hint: 'в среднем за проверяемую часть', fmt: f1, short: 'в неделю', en: 'trades per week' },
  winRun: { group: 'time', label: 'Самая длинная серия прибыльных', dir: 'min', def: null, rec: 4, step: 1, hint: 'прибыльных сделок подряд', fmt: f0, short: 'серия прибылей', en: 'longest winning streak' },
  loseRun: { group: 'time', label: 'Самая длинная серия убыточных', dir: 'max', def: null, rec: 20, step: 1, hint: 'убыточных сделок подряд; чем ниже винрейт, тем длиннее обычные серии', fmt: f0, short: 'серия убытков', en: 'longest losing streak' },
  inMarket: { group: 'time', label: 'Время в рынке, %', dir: 'max', alt: true, def: null, rec: 50, step: 5, hint: 'доля баров с открытой позицией', fmt: p1, short: 'в рынке', en: 'time in market %' },
  overnight: { group: 'time', label: 'Сделок через ночь', dir: 'max', def: null, rec: 0, step: 1, sum: true, hint: 'открыты до 17:00 по Нью-Йорку, закрыты после: по ним бывает своп', fmt: f0, short: 'через ночь', en: 'trades held overnight' },
  weekend: { group: 'time', label: 'Сделок через выходные', dir: 'max', def: null, rec: 0, step: 1, sum: true, hint: 'риск разрыва цены на открытии недели', fmt: f0, short: 'через выходные', en: 'trades held over a weekend' },
  // ── against holding the market ──
  bhNet: { group: 'bench', label: 'Результат «купить и держать», деньги', dir: 'min', alt: true, def: null, rec: 0, step: 100, hint: 'если бы весь капитал купил рынок на первом баре; это свойство рынка, а не стратегии', fmt: f2, short: 'держать', en: 'buy & hold profit' },
  bhPct: { group: 'bench', label: 'Результат «купить и держать», %', dir: 'min', alt: true, def: null, rec: 0, step: 5, hint: 'изменение цены от первого бара до последнего', fmt: p1, short: 'держать', en: 'buy & hold return %' },
  overBh: { group: 'bench', label: 'Лучше, чем «купить и держать», на %', dir: 'min', def: null, rec: 0, step: 5, hint: 'прибыль стратегии минус результат удержания, в % капитала', fmt: p1, short: 'лучше удержания', en: 'outperformance vs buy & hold %' },
};

const FLIP = '~';
export const baseKey = k => (k.endsWith(FLIP) ? k.slice(0, -1) : k);
// the definition behind a key; `key~` = the same measure with the opposite direction (only where that makes sense)
export function critDef(k) {
  const b = baseKey(k), d = Object.hasOwn(CRITERIA, b) ? CRITERIA[b] : null;
  return !d || k === b ? d : d.alt ? { ...d, dir: d.dir === 'min' ? 'max' : 'min' } : null;
}
export const CRIT_KEYS = Object.entries(CRITERIA).flatMap(([k, d]) => (d.alt ? [k, k + FLIP] : [k]));

// ───────── calculations ─────────
const DAY = 86400, sum = a => a.reduce((x, y) => x + y, 0);
// the trading day a moment belongs to: it ends at 17:00 New York (US daylight saving time: second Sunday of March … first Sunday of November)
const DST = new Map();
function dstOf(y) {
  if (!DST.has(y)) { const sun = (m, n) => { const w = new Date(Date.UTC(y, m, 1)).getUTCDay(); return Date.UTC(y, m, 1 + (7 - w) % 7 + 7 * (n - 1)) / 1000; }; DST.set(y, [sun(2, 2) + 7 * 3600, sun(10, 1) + 6 * 3600]); }
  return DST.get(y);
}
export function nyDay(t) { const [a, b] = dstOf(new Date(t * 1000).getUTCFullYear()); return Math.floor((t + (t >= a && t < b ? 3 : 2) * 3600) / DAY); }

// the account bar by bar, from 0: what is realised plus the open positions at the bar's worst, best and closing price.
// c = the whole cost of a trade, charged from its first bar
export function accountPath(closed, open, bars, k = 1) {
  const all = [...closed, ...open.map(t => ({ ...t, xt: Infinity }))].map(t => {
    const raw = Number.isFinite(t.xt) ? (t.xp - t.ep) * t.size * k : 0; return { t, et: t.et, xt: t.xt, c: Number.isFinite(t.xt) ? raw - t.net : t.cost || 0, mae: Number.isFinite(t.xt) ? t.net : 0 };
  }).sort((a, b) => a.et - b.et);
  const n = bars.length, worst = new Array(n), best = new Array(n), close = new Array(n); let done = 0, i = 0, act = [], held = 0;
  for (let b = 0; b < n; b++) {
    const B = bars[b], t0 = B.openTime / 1000, t1 = b + 1 < n ? bars[b + 1].openTime / 1000 : Infinity;
    while (i < all.length && all[i].et < t1) act.push(all[i++]);
    let lo = done, hi = done, cl = done, inside = false; const keep = [];
    for (const x of act) {
      const { ep, xp, size } = x.t, long = size > 0, at = p => (p - ep) * size * k - x.c;
      if (x.xt < t1) {
        const from = x.et < t0 ? B.open : ep, a = at(from), z = x.t.net;
        lo += Math.min(a, z); hi += Math.max(a, z); cl += z; done += z; x.mae = Math.min(x.mae, a, z);
        if (x.xt > t0 || xp !== B.open || x.et >= t0) inside = true;
      } else {
        const a = at(long ? B.low : B.high); lo += a; hi += at(long ? B.high : B.low); cl += at(B.close); x.mae = Math.min(x.mae, a); inside = true; keep.push(x);
      }
    }
    act = keep; worst[b] = lo; best[b] = hi; close[b] = cl; if (inside) held++;
  }
  return { worst, best, close, held, mae: all.map(x => x.mae), openPnl: sum(act.map(x => (bars[n - 1].close - x.t.ep) * x.t.size * k - x.c)) };
}
// drawdown that 95% of the re-orderings stay within. Whole blocks of neighbouring trades are moved, so that losing streaks survive:
// shuffling single trades breaks them up and makes the risk look smaller
export function blockMcDrawdown(nets, runs = 1000, q = 0.95, seed = 7) {
  const n = nets.length; if (n < 10) return 'na';
  let s = seed; const R = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const L = Math.max(2, Math.round(Math.sqrt(n))), m = Math.ceil(n / L), dds = [];
  for (let r = 0; r < runs; r++) {
    const off = Math.floor(R() * n), ord = Array.from({ length: m }, (_, i) => i);
    for (let i = m - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
    let eq = 0, pk = 0, dd = 0;
    for (const b of ord) for (let i = b * L, e = Math.min(n, i + L); i < e; i++) { eq += nets[(i + off) % n]; if (eq > pk) pk = eq; else if (pk - eq > dd) dd = pk - eq; }
    dds.push(dd);
  }
  return dds.sort((a, b) => a - b)[Math.min(runs - 1, Math.ceil(q * runs) - 1)];
}

// the values of the criteria in `need` (keys of CRITERIA) that evaluate() does not measure itself.
// ts = closed trades of the window with net and cost; open = positions left at its end; bars = the bars of the window (or none: 'na');
// series = the daily results behind the Sharpe ratio
export function extraValues(need, { ts, open = [], bars = null, from, to, cap, k = 1, ann = 252, days = [] }) {
  const want = new Set([...need].map(baseKey)), out = {}, on = (...ks) => ks.some(x => want.has(x)), n = ts.length;
  const B = bars && bars.filter(b => b.openTime / 1000 >= from && b.openTime / 1000 < to), hasBars = !!(B && B.length);
  ts = [...ts].sort((a, b) => a.xt - b.xt);
  const nets = ts.map(t => t.net), net = sum(nets), wins = nets.filter(x => x > 0), losses = nets.filter(x => x < 0), pc = x => x / cap * 100, some = x => (n ? x : NaN);
  const put = (key, f) => { if (want.has(key)) out[key] = f(); };
  const years = (to - from) / (365.25 * DAY), cagr = () => (years < 90 / 365.25 ? 'na' : cap + net <= 0 ? -100 : ((1 + net / cap) ** (1 / years) - 1) * 100);
  put('netPct', () => some(pc(net))); put('cagr', cagr);
  put('grossWin', () => sum(wins)); put('grossLoss', () => -sum(losses));
  put('longPct', () => pc(sum(ts.filter(t => t.size > 0).map(t => t.net)))); put('shortPct', () => pc(sum(ts.filter(t => t.size < 0).map(t => t.net))));
  put('winsN', () => wins.length); put('lossesN', () => losses.length); put('openN', () => open.length);
  put('flatN', () => ts.filter(t => Math.abs(t.xp - t.ep) <= Math.abs(t.ep) * 1e-9).length);
  put('avgTrade', () => some(net / n)); put('avgTradePct', () => some(pc(net / n)));
  put('avgWin', () => (wins.length ? sum(wins) / wins.length : NaN)); put('avgLoss', () => (losses.length ? -sum(losses) / losses.length : some(0)));
  put('bestTrade', () => some(Math.max(0, ...nets))); put('worstTrade', () => some(Math.max(0, -Math.min(...nets))));
  put('sizeRatio', () => some(Math.max(...ts.map(t => Math.abs(t.size))) / (sum(ts.map(t => Math.abs(t.size))) / n)));
  put('sqn', () => { if (n < 2) return NaN; const m = net / n, sd = Math.sqrt(sum(nets.map(x => (x - m) ** 2)) / (n - 1)); return sd > 0 ? m / sd * Math.sqrt(Math.min(n, 100)) : m > 0 ? Infinity : 0; });
  put('overCost', () => { const c = sum(ts.map(t => t.cost || 0)); return some(c > 0 ? net / c : net > 0 ? Infinity : 0); });
  put('mcDd', () => { const v = blockMcDrawdown(nets); return v === 'na' ? v : pc(v); });
  if (on('winRun', 'loseRun')) { let w = 0, l = 0, W = 0, X = 0; for (const x of nets) { w = x > 0 ? w + 1 : 0; l = x < 0 ? l + 1 : 0; W = Math.max(W, w); X = Math.max(X, l); } put('winRun', () => W); put('loseRun', () => X); }
  if (on('avgDay', 'bestDay', 'tradeDays', 'winDays', 'loseDays', 'goodDays', 'topDay')) {
    const by = new Map(); for (const t of ts) { const d = nyDay(t.xt); by.set(d, (by.get(d) || 0) + t.net); }
    const v = [...by.values()], top = Math.max(0, ...v);
    put('tradeDays', () => v.length); put('winDays', () => v.filter(x => x > 0).length); put('loseDays', () => v.filter(x => x < 0).length); put('goodDays', () => v.filter(x => pc(x) >= 0.5 - 1e-9).length);
    put('avgDay', () => some(pc(net / v.length))); put('bestDay', () => some(pc(top))); put('topDay', () => (net > 0 ? top / net * 100 : some(Infinity)));
  }
  put('worstMonth', () => { const by = new Map(); for (const t of ts) { const x = new Date(t.xt * 1000), m = x.getUTCFullYear() * 12 + x.getUTCMonth(); by.set(m, (by.get(m) || 0) + t.net); } return some(pc(Math.max(0, -Math.min(...by.values())))); });
  put('sortino', () => {
    const d0 = Math.floor(from / DAY), d1 = Math.floor((to - 1) / DAY), by = new Map(); for (const t of ts) { const d = Math.floor(t.xt / DAY); by.set(d, (by.get(d) || 0) + t.net); }
    const x = days.filter(d => d >= d0 && d <= d1).map(d => by.get(d) || 0), m = sum(x) / x.length, dn = Math.sqrt(sum(x.map(v => Math.min(v, 0) ** 2)) / x.length);
    return n < 2 ? NaN : dn > 0 ? m / dn * Math.sqrt(ann) : m > 0 ? Infinity : 0;
  });
  // duration
  const len = ts.map(t => t.xt - t.et), all = [...ts, ...open.map(t => ({ ...t, xt: to }))];
  put('avgLen', () => some(sum(len) / n / 3600)); put('minLen', () => some(Math.min(...len) / 60)); put('maxLen', () => (all.length ? Math.max(...all.map(t => t.xt - t.et)) / 3600 : NaN));
  put('perWeek', () => n / ((to - from) / (7 * DAY)));
  put('overnight', () => all.filter(t => nyDay(t.et) !== nyDay(t.xt)).length);
  put('weekend', () => all.filter(t => { const sat = 2.5 * DAY; return sat + Math.ceil((t.et - sat) / (7 * DAY)) * 7 * DAY < t.xt; }).length); // Saturday 12:00 UTC lies inside
  put('maxPerDay', () => { const by = new Map(); for (const t of all) { const d = nyDay(t.et); by.set(d, (by.get(d) || 0) + 1); } return Math.max(0, ...by.values()); });
  put('maxSize', () => { let s = 0, m = 0; const ev = all.flatMap(t => [[t.et, 1, Math.abs(t.size)], [t.xt, t.xt > t.et ? 0 : 2, -Math.abs(t.size)]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (const e of ev) { s += e[2]; m = Math.max(m, s); } return m; });
  // the market itself
  if (on('bhNet', 'bhPct', 'overBh')) { const h = hasBars ? (B.at(-1).close / B[0].open - 1) * 100 : 'na'; put('bhPct', () => h); put('bhNet', () => (h === 'na' ? h : h / 100 * cap)); put('overBh', () => (h === 'na' ? h : pc(net) - h)); }
  // the account's course
  const PATH = ['openPnl', 'ddAbs', 'runup', 'runupPct', 'recovery', 'calmar', 'ulcer', 'dayLoss', 'dayLossClose', 'eodTrail', 'tradeWorst', 'r2', 'flat', 'inMarket'];
  if (!on(...PATH)) return out;
  if (!hasBars) { for (const p of PATH) put(p, () => 'na'); return out; }
  const P = accountPath(ts, open, B, k); let pk = 0, tr = 0, dd = 0, up = 0;
  B.forEach((_, i) => { dd = Math.max(dd, pk - P.worst[i]); up = Math.max(up, P.best[i] - tr); pk = Math.max(pk, P.close[i]); tr = Math.min(tr, P.close[i]); });
  const D = []; let prev = 0, hwm = 0, trail = 0; // [day, close, worst inside]
  B.forEach((b, i) => { const d = nyDay(b.openTime / 1000); if (!D.length || D.at(-1)[0] !== d) D.push([d, 0, Infinity]); const x = D.at(-1); x[1] = P.close[i]; x[2] = Math.min(x[2], P.worst[i]); });
  let dl = 0, dc = 0; for (const [, c, w] of D) { dl = Math.max(dl, prev - w); dc = Math.max(dc, prev - c); trail = Math.max(trail, hwm - w); prev = c; hwm = Math.max(hwm, c); }
  put('openPnl', () => P.openPnl); put('ddAbs', () => dd); put('runup', () => up); put('runupPct', () => pc(up)); put('recovery', () => some(dd > 0 ? net / dd : net > 0 ? Infinity : 0));
  put('calmar', () => { const g = cagr(); return g === 'na' ? g : some(dd > 0 ? g / pc(dd) : g > 0 ? Infinity : 0); });
  put('dayLoss', () => pc(dl)); put('dayLossClose', () => pc(dc)); put('eodTrail', () => pc(trail)); put('tradeWorst', () => pc(Math.max(0, -Math.min(0, ...P.mae)))); put('inMarket', () => P.held / B.length * 100);
  put('ulcer', () => { if (D.length < 20) return 'na'; let p = cap, q = 0; for (const [, c] of D) { p = Math.max(p, cap + c); q += ((p - cap - c) / p * 100) ** 2; } return Math.sqrt(q / D.length); });
  put('flat', () => { let hi = 0, at = D[0][0], m = 0; for (const [d, c] of D) { if (c > hi) { hi = c; at = d; } m = Math.max(m, d - at); } return m; });
  put('r2', () => {
    const N = D.length; if (N < 20) return 'na';
    const mx = (N - 1) / 2, my = sum(D.map(x => x[1])) / N; let xy = 0, xx = 0, yy = 0; D.forEach(([, c], i) => { xy += (i - mx) * (c - my); xx += (i - mx) ** 2; yy += (c - my) ** 2; });
    return xy > 0 && yy > 0 ? xy * xy / (xx * yy) : 0; // a straight line down is not steadiness
  });
  return out;
}

// ───────── the plan's sanity check ─────────
export const MANY = 15;
const SAME = [['netPct', 'cagr'], ['ddPct', 'ddAbs'], ['avgTrade', 'avgTradePct'], ['runup', 'runupPct'], ['bhNet', 'bhPct'], ['sharpe', 'sortino'], ['recovery', 'calmar']];
// → [{ hard, text }]: hard = no strategy can meet the list; the rest are remarks. years = length of the development part
export function planIssues(crit, { direction = 'both', years = null, allWeek = false } = {}) {
  const out = [], has = k => k in crit, L = k => `«${critDef(k).label}»`, bad = (text) => out.push({ hard: true, text }), say = text => out.push({ hard: false, text });
  // a minimum that cannot fit under a maximum (f turns the first unit into the second)
  const under = (lo, hi, f = x => x) => { if (has(lo) && has(hi) && f(crit[lo]) > crit[hi]) bad(`${L(lo)} ≥ ${crit[lo]} и ${L(hi)} ≤ ${crit[hi]} вместе невыполнимы`); };
  for (const k of CRIT_KEYS) if (k.endsWith(FLIP)) { const b = baseKey(k); critDef(b).dir === 'min' ? under(b, k) : under(k, b); }
  under('avgLen~', 'maxLen'); under('minLen', 'avgLen', x => x / 60); under('minLen', 'maxLen', x => x / 60);
  under('avgWin', 'bestTrade'); under('avgTrade', 'bestTrade'); under('avgDay', 'bestDay');
  if (has('goodDays') && crit.goodDays > 0 && has('bestDay') && crit.bestDay < 0.5) bad(`${L('goodDays')} ≥ ${crit.goodDays} и ${L('bestDay')} ≤ ${crit.bestDay} вместе невыполнимы`);
  if (has('perWeek') && has('maxPerDay') && crit.perWeek > crit.maxPerDay * 7) bad(`${L('perWeek')} ≥ ${crit.perWeek} и ${L('maxPerDay')} ≤ ${crit.maxPerDay} вместе невыполнимы`);
  if (direction === 'long' && has('shortPct') && crit.shortPct > 0) bad(`${L('shortPct')} ≥ ${crit.shortPct}, а искать решено только лонги`);
  if (direction === 'short' && has('longPct') && crit.longPct > 0) bad(`${L('longPct')} ≥ ${crit.longPct}, а искать решено только шорты`);
  for (const [k, top] of [['win', 100], ['months', 100], ['inMarket~', 100], ['r2', 1]]) if (has(k) && crit[k] > top) bad(`${L(k)}: больше ${top} не бывает`);
  if (years > 0) {
    const d = Math.floor(years * (allWeek ? 365 : 260)); for (const k of ['tradeDays', 'winDays', 'goodDays']) if (has(k) && crit[k] > d) bad(`${L(k)} ≥ ${crit[k]}, а торговых дней в этой истории около ${d}`);
    if (has('perWeek~') && has('trades') && crit['perWeek~'] * years * 52.18 < crit.trades) bad(`${L('trades')} ≥ ${crit.trades} и ${L('perWeek')} ≤ ${crit['perWeek~']} вместе невыполнимы на этой истории`);
  }
  if (has('loseRun')) { // the usual longest losing streak in n independent trades
    const w = Math.min(0.99, (has('win') ? crit.win : 45) / 100), n = Math.max(2, crit.trades || 30), usual = Math.log(Math.max(1.01, n * w)) / -Math.log(1 - w);
    if (crit.loseRun < usual) say(`${L('loseRun')} ≤ ${crit.loseRun}: при ${n} сделках и винрейте ${Math.round(w * 100)}% обычная серия около ${Math.round(usual)}, порог отсеет и рабочие стратегии`);
  }
  for (const [a, b] of SAME) if (CRIT_KEYS.some(k => baseKey(k) === a && has(k)) && CRIT_KEYS.some(k => baseKey(k) === b && has(k))) say(`${L(a)} и ${L(b)} меряют почти одно и то же: хватит одного`);
  const n = Object.keys(crit).length; if (n > MANY) say(`Включено ${n} критериев. Чем их больше, тем чаще отсеиваются и рабочие стратегии`);
  return out;
}
