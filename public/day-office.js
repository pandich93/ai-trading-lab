// Pandich Lab — «Дейтрейдеры»: the pixel office of the day-trading team. Eleven panda agents, one per skill of the pipeline:
// Сканер → Новости → Вход → Выход → Машина времени (stands at its machine by the wall screen) → Бюджет → Риск → Брокер, and on a
// schedule Алерты, Аналитик, Пелоси. A step of the pipeline makes the previous agent carry the paper to the next one; the risk manager
// stamps PASS / BLOCK; the wall screen shows today's 5-minute bars with the opening range, the entry, the stop and the target.
// The scene is drawn in code on a 480×270 canvas (the panda and the furniture come from the Desk's office, desk-office.js).
(() => {
  const W = 480, H = 270, AISLE = 200;
  const AGENTS = ['scanner', 'news', 'entry', 'exit', 'timemachine', 'budget', 'risk', 'broker', 'alerts', 'analyst', 'pelosi'];
  const NAMES = { scanner: 'Сканер', news: 'Новости', entry: 'Вход', exit: 'Выход', timemachine: 'Машина времени', budget: 'Бюджет', risk: 'Риск', broker: 'Брокер', alerts: 'Алерты', analyst: 'Аналитик', pelosi: 'Пелоси' };
  // which outfit and desk of the Desk's office an agent wears
  const LOOK = { scanner: 'scanner', news: 'news', entry: 'entry', exit: 'exit', timemachine: 'strategist', budget: 'treasurer', risk: 'chief', broker: 'executor', alerts: 'risk', analyst: 'analyst', pelosi: 'calendar' };
  const DX = [8, 102, 196, 290, 384], ROWY = [148, 232], DW = 84;
  const POS = {};
  ['scanner', 'news', 'entry', 'exit', 'budget'].forEach((a, i) => { POS[a] = { x: DX[i], y: ROWY[0], row: 0 }; });
  ['risk', 'broker', 'alerts', 'analyst', 'pelosi'].forEach((a, i) => { POS[a] = { x: DX[i], y: ROWY[1], row: 1 }; });
  POS.timemachine = { x: 364, y: 96, row: -1, stand: true }; // stands at the time machine by the wall screen
  const ACC = { scanner: '#26a69a', news: '#ff7043', entry: '#3ddc84', exit: '#ec407a', timemachine: '#4dd0e1', budget: '#66bb6a', risk: '#ffd54f', broker: '#ef5350', alerts: '#fbc02d', analyst: '#9575cd', pelosi: '#64b5f6' };
  const SHIRT = { scanner: '#1d8c81', news: '#d9633a', entry: '#1f7a4d', exit: '#ad2f5c', timemachine: '#00838f', budget: '#2f8a3a', risk: '#39464f', broker: '#c24040', alerts: '#c4941b', analyst: '#6a4bb5', pelosi: '#4a86cf' };
  const K = '#1b1b21', WH = '#f3f2ec', SH = '#d5d3cb', NO = '#2c2c33', PK = '#f2a7b5';
  const mkRnd = seed => { let s = seed; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); };
  let rnd = mkRnd(7);

  // ───────── static scene
  function skyColors() {
    const h = new Date().getHours();
    if (h >= 7 && h < 17) return ['#7fb8f0', '#cfe6ff', false];
    if (h >= 17 && h < 20) return ['#e8875a', '#f7c98b', false];
    if (h >= 5 && h < 7) return ['#8f9fd6', '#f5c6a5', false];
    return ['#0c1a33', '#1f3359', true];
  }
  function drawScene(g) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w | 0, h | 0); };
    rnd = mkRnd(7);
    // wall: dark panels, a ceiling light strip, a neon line at the floor
    px(0, 0, W, 100, '#13212b');
    for (let x = 0; x < W; x += 40) { px(x, 6, 1, 86, '#1a2e3a'); px(x + 1, 6, 1, 86, '#0f1a22'); }
    px(0, 0, W, 6, '#10111b'); for (let x = 20; x < W; x += 60) { px(x, 4, 28, 2, '#f4e6c0'); px(x - 4, 6, 36, 1, 'rgba(244,230,192,.12)'); }
    px(0, 84, W, 10, '#141623');
    px(0, 94, W, 1, '#3ddc84'); px(0, 93, W, 1, 'rgba(61,220,132,.35)'); px(0, 95, W, 2, 'rgba(61,220,132,.18)'); px(0, 97, W, 3, '#0f1019');
    // window: the city outside
    const [top, bot, night] = skyColors();
    px(12, 10, 88, 72, '#0d0e16'); px(14, 12, 84, 68, top);
    for (let j = 0; j < 34; j++) px(14, 46 + j, 84, 1, j % 2 ? bot : top);
    if (night) { for (let i = 0; i < 22; i++) px(15 + rnd() * 82, 13 + rnd() * 26, 1, 1, '#e8f0ff'); px(80, 18, 6, 6, '#f4f1de'); px(82, 18, 4, 2, '#0c1a33'); }
    for (const [x, y, w] of [[14, 50, 8], [22, 38, 9], [31, 56, 7], [38, 30, 10], [48, 46, 8], [56, 40, 9], [65, 54, 7], [72, 34, 9], [81, 48, 8], [89, 42, 9]]) {
      px(x, y, w, 80 - y, night ? '#10203a' : '#56677e');
      for (let k = y + 3; k < 78; k += 4) for (let q = x + 1; q < x + w - 1; q += 3) if (rnd() < (night ? 0.45 : 0.15)) px(q, k, 1, 2, night ? (rnd() < 0.7 ? '#ffd36b' : '#7fd8ff') : '#9fb3c8');
    }
    px(55, 12, 2, 68, '#0d0e16'); px(14, 45, 84, 2, '#0d0e16'); px(10, 82, 92, 3, '#262a40');
    px(14, 12, 84, 1, 'rgba(255,255,255,.08)');
    // the wall screen (market chart drawn live), with a soft glow
    px(118, 2, 260, 96, 'rgba(77,208,225,.05)'); px(121, 4, 254, 92, 'rgba(77,208,225,.06)');
    px(124, 6, 248, 86, '#2a2e44'); px(126, 8, 244, 82, '#0b1014'); px(244, 92, 8, 4, '#1a2e3a');
    // clock
    px(384, 16, 22, 22, '#3a3f58'); px(386, 18, 18, 18, '#e9e6dc');
    // water cooler
    px(104, 60, 12, 14, '#6fc3e8'); px(105, 61, 10, 12, '#9ad8f3'); px(102, 74, 16, 22, '#c9ced8'); px(102, 74, 16, 1, '#e3e7ee'); px(108, 80, 3, 2, '#4a5160');
    // floor: dark carpet tiles, pools of light from the ceiling
    px(0, 100, W, H - 100, '#18222b');
    for (let y = 100; y < H; y += 12) px(0, y, W, 1, '#1d2a35');
    for (let x = 0; x < W; x += 24) px(x, 100, 1, H - 100, '#1c2832');
    for (let i = 0; i < 160; i++) px(rnd() * W, 102 + rnd() * (H - 104), 1, 1, '#22303c');
    for (const lx of [80, 240, 400]) for (let r = 0; r < 4; r++) px(lx - 50 + r * 10, 104 + r * 2, 100 - r * 20, 30 - r * 4, 'rgba(244,230,192,.018)');
    // the aisle rug between the rows: this is where the pandas walk
    px(0, 178, W, 26, '#16303a'); px(0, 180, W, 22, '#1b3b47');
    for (let x = 2; x < W; x += 10) { px(x, 181, 5, 1, '#3ddc84'); px(x + 5, 200, 5, 1, '#3ddc84'); }
    for (let x = 0; x < W; x += 20) { px(x + 8, 188, 4, 4, '#24505f'); px(x + 9, 189, 2, 2, '#4dd0e1'); }
  }
  // what moves on the background: server lights, the neon breathing
  function liveScene(px, t) {
    // the ticker tape under the ceiling lights: green and red marks run to the left
    for (let i = 0; i < 40; i++) { const x = ((i * 31 - Math.floor(t / 60)) % (W + 20) + W + 20) % (W + 20) - 10, up = (i * 7) % 5 > 1; px(x, 87, 5 + (i % 3) * 2, 2, up ? '#1f7a4d' : '#8e2424'); px(x, 90, 3 + (i % 4), 1, '#2a3342'); }
    const a = 0.10 + 0.06 * Math.sin(t / 1400); px(0, 95, W, 2, `rgba(61,220,132,${a.toFixed(3)})`);
  }
  function plant(px, x, y) {
    px(x, y + 16, 14, 12, '#3a3f58'); px(x - 1, y + 15, 16, 3, '#4a5070'); px(x, y + 27, 14, 1, '#262a40');
    for (const [dx, h] of [[3, 22], [6, 28], [9, 18], [11, 24]]) { px(x + dx, y + 16 - h, 2, h, '#3f8f3a'); for (let k = 4; k < h; k += 6) px(x + dx, y + 16 - h + k, 2, 1, '#2f6f2b'); px(x + dx + 2, y + 18 - h, 4, 2, '#5fb64f'); px(x + dx - 3, y + 24 - h, 3, 2, '#4ea443'); }
  }

  function mount(host) {
    host.classList.add('dk-office'); host.innerHTML = '';
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.className = 'dk-cv'; host.appendChild(cv);
    const ov = document.createElement('div'); ov.className = 'dk-ov'; host.appendChild(ov);
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w | 0, h | 0); };
    const bgc = document.createElement('canvas'); bgc.width = W; bgc.height = H; const bg = bgc.getContext('2d');
    let bgAt = 0;
    const seatX = a => POS[a].x + 24, aisleX = a => POS[a].x + 24;
    const st = {}; for (const a of AGENTS) st[a] = { state: 'idle', icon: null, iconUntil: 0, mood: null, moodAt: 0, moodUntil: 0, workUntil: 0, phase: Math.random() * 4000, walk: null, paper: 0, sipAt: 0 };
    const notes = [], coins = []; let lastStep = null, chart = null, stamp = null, lastActivity = 0;
    const pct = (x, y) => `left:${(x / W * 100).toFixed(3)}%;top:${(y / H * 100).toFixed(3)}%`;
    const tags = {}, bubbles = {};
    for (const a of AGENTS) {
      const p = POS[a];
      const tag = document.createElement('div'); tag.className = 'dk-tag'; tag.dataset.a = a; tag.style.cssText = p.stand ? pct(p.x + 24, p.y + 12) : pct(p.x + DW / 2, p.y + 22);
      tag.innerHTML = `<i style="background:${ACC[a]}"></i>${NAMES[a]}`; ov.appendChild(tag); tags[a] = tag;
      tag.onclick = () => host.dispatchEvent(new CustomEvent('dk-agent', { detail: a }));
      const b = document.createElement('div'); b.className = 'dk-bubble hidden' + (p.stand ? ' dk-bubble-l' : ''); b.dataset.noi18n = ''; b.style.cssText = pct(seatX(a) - (p.stand ? 14 : 0), p.y - 30); ov.appendChild(b); bubbles[a] = b;
    }
    const scrL = document.createElement('div'); scrL.className = 'dk-scr-l'; scrL.style.cssText = pct(129, 9); scrL.dataset.noi18n = ''; ov.appendChild(scrL);
    const scrR = document.createElement('div'); scrR.className = 'dk-scr-r'; scrR.style.cssText = `right:${((W - 367) / W * 100).toFixed(3)}%;top:${(9 / H * 100).toFixed(3)}%`; ov.appendChild(scrR);
    const lvl = {}; for (const k of ['sl', 'tp', 'en']) { const e = document.createElement('div'); e.className = `dk-lvl dk-lvl-${k} hidden`; e.dataset.noi18n = ''; ov.appendChild(e); lvl[k] = e; }
    const hit = document.createElement('div'); hit.className = 'dk-hits'; ov.appendChild(hit);
    for (const a of AGENTS) { const p = POS[a]; const d = document.createElement('button'); d.className = 'dk-hit'; d.title = NAMES[a]; d.style.cssText = `${pct(p.x, p.y - (p.stand ? 40 : 30))};width:${(DW / W * 100).toFixed(2)}%;height:${(52 / H * 100).toFixed(2)}%`; d.onclick = () => host.dispatchEvent(new CustomEvent('dk-agent', { detail: a })); hit.appendChild(d); }

    // ───────── a panda: head 16×14, body 12×9, legs 4; footY = the pixel row under the feet
    function panda(a, cx, footY, o = {}) {
      const top = footY - 27, c = SHIRT[a], by = top + 14, f = o.face || 1;
      px(cx - 8, top, 5, 5, K); px(cx + 3, top, 5, 5, K);
      px(cx - 7, top + 2, 14, 12, WH); px(cx - 8, top + 4, 16, 8, WH); px(cx - 6, top + 13, 12, 1, SH);
      px(cx - 6, top + 6, 4, 4, K); px(cx + 2, top + 6, 4, 4, K);
      if (o.mood === 'happy') { px(cx - 5, top + 8, 2, 1, '#fff'); px(cx + 3, top + 8, 2, 1, '#fff'); px(cx - 2, top + 12, 4, 1, NO); px(cx - 3, top + 11, 1, 1, NO); px(cx + 2, top + 11, 1, 1, NO); }
      else if (o.mood === 'sad') { px(cx - 5, top + 8, 2, 1, '#fff'); px(cx + 3, top + 8, 2, 1, '#fff'); px(cx - 2, top + 12, 4, 1, NO); px(cx - 3, top + 13, 1, 1, NO); px(cx + 2, top + 13, 1, 1, NO); px(cx + 6, top + 9 + (o.tear || 0), 1, 2, '#81d4fa'); }
      else { if (!o.blink) { px(cx - 5, top + 7, 2, 2, '#fff'); px(cx + 3, top + 7, 2, 2, '#fff'); px(cx - 5 + (f > 0 ? 1 : 0), top + 8, 1, 1, K); px(cx + 3 + (f > 0 ? 1 : 0), top + 8, 1, 1, K); } px(cx - 1, top + 12, 2, 1, SH); }
      px(cx - 1, top + 10, 2, 1, NO); px(cx - 7, top + 10, 1, 1, PK); px(cx + 6, top + 10, 1, 1, PK);
      // body
      px(cx - 6, by, 12, 9, c);
      if (LOOK[a] === 'chief') { px(cx - 2, by, 4, 2, '#eceff1'); px(cx - 1, by + 1, 2, 6, '#e53935'); }
      if (LOOK[a] === 'analyst') px(cx - 1, by, 2, 5, '#311b92');
      if (LOOK[a] === 'treasurer') px(cx - 1, by + 3, 3, 3, '#ffd54f');
      if (LOOK[a] === 'risk') { px(cx - 6, by + 3, 12, 1, '#fff59d'); px(cx - 6, by + 6, 12, 1, '#fff59d'); }
      if (o.carry) { px(cx - 8, by + 2, 3, 4, K); px(cx + 5, by + 2, 3, 4, K); px(cx + f * 6 - 3, by + 1, 7, 6, '#f5f5f0'); px(cx + f * 6 - 2, by + 2, 5, 1, o.carry); px(cx + f * 6 - 2, by + 4, 4, 1, '#b0bec5'); }
      else if (o.seated) { const k = o.type ? Math.floor(o.t / 130) % 2 : -1; px(cx - 8, by + 5 - (k === 0 ? 1 : 0), 3, 4, K); px(cx + 5, by + 5 - (k === 1 ? 1 : 0), 3, 4, K); }
      else if (o.cheer) { px(cx - 9, by - 3, 3, 6, K); px(cx + 6, by - 3, 3, 6, K); }
      else { px(cx - 8, by + 1, 3, 6, K); px(cx + 5, by + 1, 3, 6, K); }
      if (!o.seated) { const fr = o.frame || 0; px(cx - 5, by + 9, 4, fr === 1 ? 3 : 4, K); px(cx + 1, by + 9, 4, fr === 2 ? 3 : 4, K); }
      // role
      const ac = ACC[a];
      if (LOOK[a] === 'news') { px(cx - 8, top - 1, 16, 2, ac); px(cx - 10, top + 4, 3, 7, ac); px(cx + 7, top + 4, 3, 7, ac); }
      else if (LOOK[a] === 'calendar') { px(cx - 6, top - 1, 12, 3, ac); px(cx - 8, top + 1, 16, 2, ac); px(cx - 1, top - 2, 2, 1, '#bbdefb'); }
      else if (LOOK[a] === 'scanner') { px(cx - 7, top, 14, 3, ac); px(f > 0 ? cx + 5 : cx - 11, top + 3, 6, 1, '#127a70'); px(cx, top - 4, 1, 4, '#cfd8dc'); px(cx - 1, top - 5, 3, 2, '#ff5252'); }
      else if (LOOK[a] === 'analyst') { for (const ex of [cx - 7, cx + 1]) { px(ex, top + 5, 6, 1, ac); px(ex, top + 10, 6, 1, ac); px(ex, top + 5, 1, 6, ac); px(ex + 5, top + 5, 1, 6, ac); } px(cx - 1, top + 7, 2, 1, ac); }
      else if (LOOK[a] === 'risk') { px(cx - 8, top - 2, 16, 5, ac); px(cx - 9, top + 3, 18, 1, '#f9a825'); px(cx - 1, top - 3, 2, 1, '#fff59d'); }
      else if (LOOK[a] === 'treasurer') { px(cx - 8, top + 3, 16, 1, '#1b5e20'); px(cx - 7, top + 4, 14, 1, 'rgba(102,187,106,.6)'); }
      else if (LOOK[a] === 'executor') { px(cx - 8, top - 1, 16, 1, '#90a4ae'); px(cx - 10, top + 4, 3, 6, '#90a4ae'); px(cx - 10, top + 10, 5, 1, '#90a4ae'); px(cx - 6, top + 11, 2, 1, ac); }
      else if (LOOK[a] === 'chief') { px(cx - 5, top - 2, 10, 3, ac); px(cx - 5, top - 4, 2, 2, ac); px(cx - 1, top - 4, 2, 2, ac); px(cx + 3, top - 4, 2, 2, ac); px(cx - 1, top - 1, 2, 1, '#e53935'); }
      else if (LOOK[a] === 'entry') { px(cx - 8, top, 16, 2, ac); px(f > 0 ? cx + 4 : cx - 10, top + 2, 6, 1, '#b9f6ca'); }
      else if (LOOK[a] === 'exit') { px(cx - 6, top + 13, 12, 2, ac); px(cx + 2, top + 15, 3, 4, ac); }
      else if (LOOK[a] === 'strategist') { px(cx - 7, top - 1, 14, 3, ac); px(cx - 4, top - 3, 9, 2, ac); px(cx + 4, top - 4, 2, 2, '#006064'); if (!o.carry && !o.seated) { px(cx + 8, by - 6, 1, 12, '#8d6e63'); px(cx + 8, by - 7, 1, 1, '#ffd54f'); } }
    }
    // the time machine: a cabinet with a dial; after a run its three bars are the odds (green target first, red stop first, grey neither)
    function flipchart(t) {
      const x = 404, y = 42, s = st.timemachine, o = s.odds, busy = t < s.workUntil, k = Math.floor(t / (busy ? 90 : 700)) % 8;
      px(x - 2, y + 54, 46, 2, 'rgba(0,0,0,.3)'); px(x, y, 42, 54, '#14151f'); px(x + 1, y + 1, 40, 52, '#262a3c'); px(x + 1, y + 1, 40, 2, ACC.timemachine + '88');
      px(x + 4, y + 5, 16, 16, '#0c1219'); px(x + 6, y + 7, 12, 12, '#12424a'); px(x + 8, y + 9, 8, 8, '#4dd0e1');
      px(x + 11 + [0, 2, 3, 2, 0, -2, -3, -2][k], y + 12 + [-3, -2, 0, 2, 3, 2, 0, -2][k], 2, 2, '#0c1219'); px(x + 11, y + 12, 2, 2, '#e0f7fa');
      for (let i = 0; i < 3; i++) px(x + 24, y + 6 + i * 5, 13, 2, busy && (k + i) % 3 === 0 ? '#4dd0e1' : '#3a4058');
      px(x + 4, y + 24, 34, 24, '#0c1219');
      [['#3ddc84', 0], ['#ef5350', 1], ['#90a4ae', 2]].forEach(([c, i]) => { const h = o && !busy ? Math.max(1, Math.round(o[i] * 22)) : busy ? 3 + ((k * 3 + i * 5) % 14) : 1; px(x + 7 + i * 10, y + 47 - h, 7, h, c); });
      if (busy) px(x + 2, y + 22, 38, 1, '#4dd0e1');
    }
    function standing(a, t) {
      const p = POS[a], s = st[a], working = t < s.workUntil, cx = seatX(a);
      const mood = t < s.moodUntil ? s.mood : null;
      let dy = 0; if (mood === 'happy') dy = -Math.abs(Math.round(Math.sin((t - s.moodAt) / 110) * 4)); else if (!working && ((t + s.phase) % 3200) < 300) dy = 1;
      const blink = !mood && ((t + s.phase * 3) % 4200) < 140;
      px(cx - 7, p.y + 3, 14, 2, 'rgba(0,0,0,.25)');
      panda(a, cx, p.y + 3 + dy, { face: working ? 1 : -1, frame: 0, mood, blink, tear: Math.floor((t - s.moodAt) / 160) % 5, cheer: mood === 'happy' });
      const ic = t < s.iconUntil ? s.icon : working ? 'work' : null;
      if (ic) icon(ic, cx - 2, p.y - 32 + dy, t);
    }
    function desk(a, t) {
      const p = POS[a], x = p.x, y = p.y, s = st[a], working = t < s.workUntil;
      // the glow of the screens on the floor
      px(x + 4, y + 20, DW - 8, 3, 'rgba(77,208,225,.05)');
      px(x, y, DW, 2, '#4a4f6a'); px(x, y + 2, DW, 3, '#383c53'); px(x, y + 5, DW, 13, '#272a3c'); px(x, y + 18, DW, 2, '#181a27');
      px(x + 3, y + 8, DW - 6, 1, '#2f3349'); px(x + 3, y + 5, 2, 13, '#202233'); px(x + DW - 5, y + 5, 2, 13, '#202233');
      px(x + 2, y + 5, DW - 4, 1, ACC[a] + '55');
      if (LOOK[a] === 'chief') { px(x + 6, y + 10, 20, 5, '#d4af37'); px(x + 7, y + 11, 18, 3, '#f1d36b'); }
      // the second screen: the agent's own colour
      if (LOOK[a] !== 'chief') { const mx2 = x + 33, my2 = y - 14; px(mx2, my2, 16, 12, '#1a1d29'); px(mx2 + 1, my2 + 1, 14, 10, '#0c1219'); px(mx2 + 7, y - 2, 2, 2, '#1a1d29');
        for (let i = 0; i < 4; i++) px(mx2 + 2 + i * 3, my2 + 9 - ((i * 3 + 2) % 6), 2, 1 + ((i * 3 + 2) % 6), ACC[a]); px(mx2 + 1, my2 + 1, 14, 1, ACC[a] + '66'); }
      else { // a desk lamp
        px(x + 3, y - 3, 9, 3, '#2b2f45'); px(x + 6, y - 14, 2, 11, '#3b405c'); px(x + 2, y - 17, 11, 4, '#3ddc84'); px(x + 1, y - 13, 13, 2, 'rgba(255,222,140,.3)'); px(x, y - 11, 15, 9, 'rgba(255,222,140,.08)'); }
      // monitor 28×20
      const mx = x + 50, my = y - 21; px(mx, my, 28, 20, '#1a1d29'); px(mx + 12, y - 1, 4, 2, '#1a1d29'); px(mx + 8, y, 12, 1, '#12141e');
      const state = working ? 'work' : s.state, sx = mx + 2, sy = my + 2, sw = 24, sh = 16, k = Math.floor(t / 180), busy = state === 'work';
      px(sx, sy, sw, sh, state === 'bad' ? '#3a1416' : state === 'warn' ? '#3a3110' : '#0c1219');
      if (busy) px(mx - 2, my - 2, 32, 1, ACC[a] + '88');
      if (LOOK[a] === 'scanner') { for (let i = 0; i < 8; i++) { const h = 3 + ((i * 5 + (busy ? k : 0)) % 9), up = (i + (busy ? k : 0)) % 3; px(sx + 1 + i * 3, sy + sh - 1 - h, 2, h, up ? '#26a69a' : '#ef5350'); } if (busy) px(sx + (k * 3) % sw, sy, 1, sh, 'rgba(255,255,255,.35)'); }
      else if (LOOK[a] === 'analyst') { for (let i = 0; i < 6; i++) { const h = 3 + ((i * 3 + (busy ? k : 1)) % 10); px(sx + 2 + i * 4, sy + sh - 1 - h, 3, h, i % 2 ? '#b39ddb' : '#7e57c2'); } }
      else if (LOOK[a] === 'news') { for (let i = 0; i < 5; i++) px(sx + 2, sy + 2 + i * 3, 6 + ((i * 5 + (busy ? k : 0)) % 14), 1, i === 0 ? '#ff7043' : '#ffccbc'); }
      else if (LOOK[a] === 'calendar') { px(sx + 2, sy + 1, 20, 3, '#e53935'); for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) px(sx + 2 + i * 4, sy + 5 + j * 4, 3, 3, state === 'bad' && i === 2 && j === 1 && k % 2 ? '#ef5350' : '#90caf9'); }
      else if (LOOK[a] === 'risk') { const c = state === 'bad' ? '#ef5350' : '#fbc02d'; px(sx + 8, sy + 2, 8, 9, c); px(sx + 9, sy + 11, 6, 2, c); px(sx + 11, sy + 13, 2, 1, c); px(sx + 11, sy + 4, 2, 5, '#0f1c18'); px(sx + 11, sy + 10, 2, 1, '#0f1c18'); }
      else if (LOOK[a] === 'treasurer') { for (let i = 0; i < 4; i++) px(sx + 3 + i * 5, sy + 4 + ((i + (busy ? k : 0)) % 4), 4, 9, '#ffd54f'); px(sx + 1, sy + 14, 22, 1, '#8d6e63'); }
      else if (LOOK[a] === 'executor') { px(sx + 2, sy + 4, 9, 8, busy && k % 2 ? '#66bb6a' : '#2e7d32'); px(sx + 13, sy + 4, 9, 8, busy && !(k % 2) ? '#ef5350' : '#8e2424'); }
      else if (LOOK[a] === 'entry') { px(sx + 1, sy + 6, sw - 2, 1, '#ffca28'); for (let i = 0; i < 7; i++) { const h = 2 + ((i * 2 + (busy ? k : 0)) % 11); px(sx + 2 + i * 3, sy + sh - 1 - h, 2, h, h > 9 ? '#3ddc84' : '#4dd0e1'); } }
      else if (LOOK[a] === 'exit') { px(sx + 1, sy + 3, sw - 2, 1, '#3ddc84'); px(sx + 1, sy + 12, sw - 2, 1, '#ef5350'); px(sx + 3 + ((busy ? k : 3) % 16), sy + 7, 3, 2, '#eceff1'); }
      else if (LOOK[a] === 'chief') { px(sx + 3, sy + 2, 18, 12, '#eceff1'); for (let i = 0; i < 4; i++) px(sx + 5, sy + 4 + i * 2, 12 - i * 2, 1, '#90a4ae'); }
      // things on the desk
      if (LOOK[a] === 'treasurer') { px(x + 4, y - 3, 6, 3, '#ffd54f'); px(x + 5, y - 5, 6, 2, '#ffca28'); px(x + 6, y - 7, 5, 2, '#ffd54f'); }
      if (LOOK[a] === 'executor') { px(x + 4, y - 3, 7, 3, '#b71c1c'); px(x + 5, y - 5, 5, 2, '#ff5252'); }
      if (LOOK[a] === 'calendar') { px(x + 4, y - 9, 8, 9, '#eceff1'); px(x + 4, y - 9, 8, 3, '#e53935'); px(x + 6, y - 4, 4, 2, '#455a64'); }
      if (LOOK[a] === 'news') { px(x + 3, y - 2, 9, 2, '#eceff1'); px(x + 4, y - 4, 9, 2, '#cfd8dc'); }
      if (LOOK[a] === 'risk') { px(x + 4, y - 6, 6, 6, '#ff7043'); px(x + 5, y - 7, 4, 1, '#eceff1'); }
      if (LOOK[a] === 'analyst' || LOOK[a] === 'scanner') { px(x + 5, y - 5, 5, 5, '#eceff1'); px(x + 10, y - 4, 2, 3, '#eceff1'); px(x + 6, y - 4, 3, 1, '#6d4c41'); }
      // the paper that was just handed over
      if (t < s.paper) { px(x + 36, y - 2, 9, 2, '#f5f5f0'); px(x + 37, y - 4, 9, 2, '#fffde7'); }
      // the chief's stamp on a decision
      if (LOOK[a] === 'chief' && stamp && t - stamp.t0 < 5000) {
        const q = (t - stamp.t0) / 260, c = stamp.ok ? '#2e7d32' : '#c62828';
        px(x + 30, y - 5, 14, 5, '#fffde7');
        if (q < 1) { const dy = Math.round((1 - q) * 9); px(x + 34, y - 15 - dy, 6, 6, '#6d4c41'); px(x + 33, y - 9 - dy, 8, 3, c); }
        else { px(x + 32, y - 4, 10, 3, c); if (stamp.ok) { px(x + 35, y - 3, 1, 1, '#fff'); px(x + 36, y - 2, 1, 1, '#fff'); px(x + 37, y - 3, 1, 1, '#fff'); px(x + 38, y - 4, 1, 1, '#fff'); } else { px(x + 35, y - 4, 1, 1, '#fff'); px(x + 37, y - 4, 1, 1, '#fff'); px(x + 36, y - 3, 1, 1, '#fff'); px(x + 35, y - 2, 1, 1, '#fff'); px(x + 37, y - 2, 1, 1, '#fff'); } }
      }
    }
    function chair(a) { const p = POS[a], cx = seatX(a), c = ACC[a];
      px(cx - 10, p.y - 30, 20, 6, '#14151f'); px(cx - 9, p.y - 29, 18, 4, '#262838'); px(cx - 3, p.y - 29, 6, 4, c);
      px(cx - 11, p.y - 24, 22, 24, '#14151f'); px(cx - 10, p.y - 23, 20, 22, LOOK[a] === 'chief' ? '#4a2a22' : '#262838'); px(cx - 2, p.y - 23, 4, 22, LOOK[a] === 'chief' ? '#3ddc84' : c); px(cx - 13, p.y - 12, 3, 10, '#14151f'); px(cx + 10, p.y - 12, 3, 10, '#14151f'); }
    function icon(state, x, y, t) {
      if (state === 'ok') { for (const [i, j] of [[0, 2], [1, 3], [2, 2], [3, 1], [4, 0]]) px(x + i, y + j, 1, 2, '#66bb6a'); }
      else if (state === 'warn') { px(x + 2, y - 1, 2, 4, '#ffca28'); px(x + 2, y + 4, 2, 2, '#ffca28'); }
      else if (state === 'bad') { for (let i = 0; i < 5; i++) { px(x + i, y + i, 2, 1, '#ef5350'); px(x + 4 - i, y + i, 2, 1, '#ef5350'); } }
      else if (state === 'work') { const k = Math.floor(t / 250) % 4; for (let i = 0; i < 3; i++) px(x + i * 3, y + 2, 2, 2, i < k ? '#eceff1' : '#546e7a'); }
    }
    function seated(a, t) {
      const p = POS[a], s = st[a], working = t < s.workUntil, cx = seatX(a);
      const mood = t < s.moodUntil ? s.mood : null;
      let dy = 0; if (mood === 'happy') dy = -Math.abs(Math.round(Math.sin((t - s.moodAt) / 110) * 4)); else if (!working && ((t + s.phase) % 2600) < 300) dy = 1;
      const blink = !mood && ((t + s.phase * 3) % 4200) < 140;
      panda(a, cx, p.y + 3 + dy, { seated: true, type: working, t, mood, blink, tear: Math.floor((t - s.moodAt) / 160) % 5, cheer: mood === 'happy' });
      const ic = t < s.iconUntil ? s.icon : working ? 'work' : null;
      if (ic) icon(ic, cx - 2, p.y - 36 + dy, t);
    }
    // ───────── walking: seat → aisle → the other agent's place in the aisle → hand over → back
    function startWalk(a, b, t, color) {
      const from = aisleX(a), to = aisleX(b) + (POS[b].row === POS[a].row && a !== b ? 0 : 0), dist = Math.abs(to - from);
      const go = Math.max(260, Math.min(1300, dist / 0.2)), out = 170;
      st[a].walk = { b, t0: t, from, to, out, go, color, drop: t + out + go, end: t + out + go + 240 + go + out };
      return out + go;
    }
    function walker(a, t) {
      const w = st[a].walk; if (!w) return;
      const e = t - w.t0, home = POS[a].y + 3;
      let x = w.from, y = AISLE, face = w.to >= w.from ? 1 : -1, carry = w.color, frame = Math.floor(t / 110) % 3;
      const ease = q => (q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2);
      if (e < w.out) { y = home + (AISLE - home) * (e / w.out); }
      else if (e < w.out + w.go) { x = w.from + (w.to - w.from) * ease((e - w.out) / w.go); }
      else if (e < w.out + w.go + 240) { x = w.to; frame = 0; carry = null; }
      else if (e < w.out + w.go + 240 + w.go) { x = w.to + (w.from - w.to) * ease((e - w.out - w.go - 240) / w.go); face = -face; carry = null; }
      else { carry = null; frame = 0; y = AISLE + (home - AISLE) * Math.min(1, (e - w.out - 2 * w.go - 240) / w.out); face = 1; }
      px(x - 7, y, 14, 2, 'rgba(0,0,0,.25)');
      panda(a, x, y, { face, frame, carry });
      if (t >= w.end) st[a].walk = null;
    }
    // ───────── the wall screen: candles of one market + this desk's levels and trades
    function drawChart(t) {
      const x0 = 128, y0 = 20, w = 210, h = 66;
      for (let y = y0 + 6; y < y0 + h; y += 12) px(x0, y, w + 28, 1, '#12191f');
      if (!chart || !chart.bars || chart.bars.length < 5) { const k = Math.floor(t / 400) % 3; for (let i = 0; i < 3; i++) px(244 + i * 6, 48, 3, 3, i === k ? '#3ddc84' : '#1b4d33'); for (const e of Object.values(lvl)) e.classList.add('hidden'); return; }
      const n = Math.min(chart.bars.length, 52), bars = chart.bars.slice(-n), pos = chart.positions || [];
      let lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h));
      for (const p of pos) for (const v of [p.sl, p.tp, p.entry]) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (chart.or) { lo = Math.min(lo, chart.or.lo); hi = Math.max(hi, chart.or.hi); }
      const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
      const Y = v => y0 + h - 1 - Math.round((v - lo) / (hi - lo) * (h - 2)), X = i => x0 + 2 + i * 4, iOf = ts => { let k = -1; for (let i = 0; i < n; i++) if (bars[i].t <= ts) k = i; return k; };
      const line = (v, c, dash) => { const y = Y(v); for (let x = x0; x < x0 + w + 4; x += dash ? 4 : 1) px(x, y, dash ? 2 : 1, 1, c); return y; };
      const show = (k, v, y) => { const e = lvl[k]; if (!Number.isFinite(v)) return e.classList.add('hidden'); e.classList.remove('hidden'); e.textContent = v.toFixed(chart.digits ?? 2); e.style.cssText = pct(342, y - 3); };
      if (chart.or) { line(chart.or.hi, '#ffca28', true); line(chart.or.lo, '#5c6bc0', true); }
      const p0 = pos[0];
      if (p0) { show('sl', p0.sl, p0.sl !== null ? line(p0.sl, '#ef5350', true) : 0); show('tp', p0.tp, p0.tp !== null ? line(p0.tp, '#3ddc84', true) : 0); show('en', p0.entry, line(p0.entry, '#90a4ae', true)); }
      else { show('sl'); show('tp'); show('en', bars[n - 1].c, Y(bars[n - 1].c)); }
      for (let i = 0; i < n; i++) { const b = bars[i], up = b.c >= b.o, c = up ? '#26a69a' : '#ef5350', yo = Y(b.o), yc = Y(b.c), yh = Y(b.h), yl = Y(b.l); px(X(i) + 1, yh, 1, yl - yh + 1, c); px(X(i), Math.min(yo, yc), 3, Math.max(1, Math.abs(yc - yo)), c); }
      const mark = (ts, price, side, c) => { const i = iOf(ts); if (i < 0) return; const x = X(i) + 1, y = Y(price), d = side === 'long' ? 1 : -1; for (let r = 0; r < 3; r++) px(x - r, y + d * (3 + r), 1 + 2 * r, 1, c); };
      for (const c of chart.closed || []) { mark(c.et, c.entry, c.side, '#b0bec5'); const i = iOf(c.xt); if (i >= 0) { const x = X(i) + 1, y = Y(c.exit), col = c.net >= 0 ? '#3ddc84' : '#ef5350'; px(x - 2, y - 2, 5, 5, col); px(x - 1, y - 1, 3, 3, '#0b1014'); } }
      for (const p of pos) mark(p.et, p.entry, p.side, p.side === 'long' ? '#3ddc84' : '#ef5350');
      if (chart.setup && Math.floor(t / 300) % 2 && Date.now() / 1000 - chart.setup.t < 600) { const i = iOf(chart.setup.t); if (i >= 0) px(X(i) - 1, y0, 5, 2, chart.setup.decision === 'go' ? '#3ddc84' : chart.setup.decision === 'skip' ? '#ffca28' : '#90a4ae'); }
    }
    function frame(t) {
      if (t - bgAt > 60000 || !bgAt) { drawScene(bg); bgAt = t; }
      g.drawImage(bgc, 0, 0);
      drawChart(t);
      const d = new Date(), cx = 395, cy = 27, mi = d.getMinutes() / 60 * Math.PI * 2, ho = (d.getHours() % 12 + d.getMinutes() / 60) / 12 * Math.PI * 2;
      for (let r = 0; r < 7; r++) px(cx + Math.round(Math.sin(mi) * r), cy - Math.round(Math.cos(mi) * r), 1, 1, '#37474f');
      for (let r = 0; r < 4; r++) px(cx + Math.round(Math.sin(ho) * r), cy - Math.round(Math.cos(ho) * r), 1, 1, '#c62828');
      const row = r => AGENTS.filter(a => POS[a].row === r);
      liveScene(px, t);
      flipchart(t); if (!st.timemachine.walk) standing('timemachine', t);
      for (const a of row(0)) { chair(a); if (!st[a].walk) seated(a, t); } for (const a of row(0)) desk(a, t);
      for (const a of AGENTS.filter(x => st[x].walk).sort((p, q) => POS[p].row - POS[q].row)) walker(a, t);
      for (const a of row(1)) { chair(a); if (!st[a].walk) seated(a, t); } for (const a of row(1)) desk(a, t);
      for (let i = notes.length - 1; i >= 0; i--) {
        const n = notes[i], q = (t - n.t0) / n.ms; if (q >= 1) { notes.splice(i, 1); continue; }
        const e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2, x = n.a.x + (n.b.x - n.a.x) * e, y = n.a.y + (n.b.y - n.a.y) * e - Math.sin(q * Math.PI) * n.arc;
        px(x, y, 7, 6, '#f5f5f0'); px(x + 1, y + 1, 5, 1, n.c); px(x + 1, y + 3, 4, 1, '#b0bec5');
      }
      for (let i = coins.length - 1; i >= 0; i--) { const c = coins[i], e = (t - c.t0) / 1000; if (e > 2.2) { coins.splice(i, 1); continue; } if (e < 0) continue; const y = c.y + c.vy * e + 160 * e * e; if (y > H) continue; px(c.x + c.vx * e, y, 3, 3, c.c); px(c.x + c.vx * e + 1, y + 1, 1, 1, '#fff8e1'); }
      // a quiet office still lives: now and then somebody takes a sip
      if (t - lastActivity > 9000 && Math.floor(t / 5000) !== frame._sip) { frame._sip = Math.floor(t / 5000); const a = AGENTS[Math.floor(Math.random() * AGENTS.length)]; if (!st[a].walk) { st[a].workUntil = t + 900; } }
    }
    let raf = 0, alive = true, lastDraw = 0;
    const loop = t => { if (!alive) return; if (t - lastDraw > 66) { frame(t); lastDraw = t; } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);

    function bubble(a, text) {
      const b = bubbles[a]; if (!b) return;
      if (window.QLI18n) text = window.QLI18n.t(text); // the desk speaks Russian; show the bubble in the interface language
      b.textContent = text.length > 120 ? text.slice(0, 118) + '…' : text;
      b.classList.remove('hidden'); b.classList.remove('dk-fade'); void b.offsetWidth; b.classList.add('dk-pop');
      clearTimeout(b._t); b._t = setTimeout(() => { b.classList.add('dk-fade'); setTimeout(() => b.classList.add('hidden'), 400); }, 7000);
    }
    const queue = []; let qT = null;
    const pump = () => { qT = null; const ev = queue.shift(); if (!ev) return; const fast = queue.length > 18, wait = play(ev, fast); if (queue.length) qT = setTimeout(pump, wait + (fast ? 120 : 500)); };
    function land(ev, t) {
      const a = ev.agent, s = st[a];
      s.state = ev.state; s.workUntil = t + (ev.state === 'work' ? 2200 : 1400);
      if (ev.state !== 'idle' && ev.state !== 'work') { s.icon = ev.state; s.iconUntil = t + 6000; }
      if (LOOK[a] === 'chief' && (ev.kind === 'go' || ev.kind === 'skip')) stamp = { t0: t, ok: ev.kind === 'go' };
      if (a === 'timemachine' && Array.isArray(ev.odds)) s.odds = ev.odds;
      if (!ev.quiet || ev.state === 'work') bubble(a, ev.text);
    }
    // returns how long until the step "lands" on its agent (the paper has to be carried there first)
    function play(ev, fast) {
      const a = ev.agent; if (!st[a]) return 0;
      const t = performance.now(); lastActivity = t;
      let delay = 0; const prev = lastStep && lastStep.a !== a && t - lastStep.t < 15000 ? lastStep.a : null;
      if (prev) {
        if (!fast && !st[prev].walk && !st[a].walk) delay = startWalk(prev, a, t, ACC[a]);
        else { delay = 420; notes.push({ a: { x: seatX(prev), y: POS[prev].y - 14 }, b: { x: seatX(a) + 14, y: POS[a].y - 6 }, t0: t, ms: 420, arc: 22, c: ACC[a] }); }
        setTimeout(() => { if (!alive) return; const tt = performance.now(); st[a].paper = tt + 6000; land(ev, tt); }, delay);
      } else land(ev, t);
      lastStep = { a, t: t + delay };
      return delay;
    }
    return {
      step(ev) { queue.push(ev); if (queue.length > 40) queue.splice(0, queue.length - 40); if (!qT) qT = setTimeout(pump, 0); },
      trade(kind, tr) {
        const t = performance.now(); lastActivity = t;
        if (kind === 'exit') {
          const win = tr.net >= 0;
          AGENTS.forEach((a, i) => Object.assign(st[a], { mood: win ? 'happy' : ['broker', 'risk', 'budget', 'exit'].includes(a) ? 'sad' : null, moodAt: t + i * 90, moodUntil: t + (win ? 2600 : 3400) + i * 90 }));
          if (win) for (let i = 0; i < 46; i++) coins.push({ x: 20 + Math.random() * (W - 40), y: 96 + Math.random() * 20, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, t0: t + Math.random() * 500, c: Math.random() < 0.7 ? '#ffd54f' : '#ffca28' });
        }
        if (kind === 'entry') Object.assign(st.broker, { mood: 'happy', moodAt: t, moodUntil: t + 1500 });
      },
      setAgents(agents) { for (const [a, v] of Object.entries(agents || {})) if (st[a]) st[a].state = v.state; },
      setBoard(v) {
        const f = x => (Number.isFinite(x) ? x.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'), day = v.day && Number.isFinite(v.day.pnl) ? v.day.pnl : null;
        scrR.innerHTML = `<span data-noi18n>${f(v.equity)} USD</span>${day === null ? '' : `<b class="${day > 0 ? 'pos' : day < 0 ? 'neg' : ''}" data-noi18n>${day >= 0 ? '+' : ''}${f(day)}</b>`}`;
      },
      setChart(c) { chart = c; scrL.textContent = c && c.symbol ? `${c.symbol} · ${c.interval}${c.bars && c.bars.length ? ' · ' + c.bars[c.bars.length - 1].c.toFixed(c.digits ?? 2) : ''}` : ''; },
      destroy() { alive = false; cancelAnimationFrame(raf); clearTimeout(qT); queue.length = 0; host.innerHTML = ''; },
    };
  }
  window.QLDayOffice = { mount, AGENTS, NAMES, ACC };
})();
