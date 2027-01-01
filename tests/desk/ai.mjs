#!/usr/bin/env node
// Desk test, part 3: node tests/desk/ai.mjs
// Stand-in Claude (tests/desk/fake-claude-ai.sh): the Strategist trades by itself, rejects bad answers, keeps its call budget, the
// council and Risk's veto, filter mode, settings, the blind backtest (no symbol, dates or real prices in the prompt).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { check, wait, start, desk, ROOT, HERE, finish } from './common.mjs';

// ───────── part 3: the Strategist (Claude) through a stand-in Claude Code (tests/desk/fake-claude-ai.sh)
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-deskai-')), port = 39700 + Math.floor(Math.random() * 90), plog = path.join(home, 'prompts'), ctl = path.join(home, 'fake_mode');
  const S = start({ QL_HOME: home, MOCK: '1', QL_DESK_MS: '600000', CLAUDE_BIN: path.join(HERE, 'fake-claude-ai.sh'), FAKE_AI_LOG: plog, FAKE_AI_CTL: ctl }, port);
  const mode = m => fs.writeFileSync(ctl, m);
  const prompts = () => (fs.existsSync(plog) ? fs.readdirSync(plog).sort() : []);
  const aiDesk = (ai, over = {}) => ({ name: 'AI', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '15m' }], account: { start: 10000 }, risk: { riskPct: 1, maxOpen: 3, maxTradesDay: 50 }, news: { calendar: false, headlines: false }, analyst: { minPf: 0 }, telegram: false, ai: { mode: 'trader', model: 'opus', perHour: 60, perDay: 500, cooldownBars: 1, ...ai }, ...over });
  try {
    check('server up (stand-in Claude)', await S.ready());
    mode('');
    const c = await S.post('/api/desk/create', aiDesk({}));
    const d0 = c.desk || {};
    check('trader desk needs no strategy: built with the Strategist, no strategy baseline', c.ok && d0.strategy && d0.strategy.source === 'ai' && /Claude Opus/.test(d0.strategy.title) && Object.values(d0.mk || {}).every(m => m.base === null) && d0.log.some(e => e.agent === 'strategist'), c.error || JSON.stringify(d0.strategy || {}));
    const p0 = prompts().length;
    const r = (await S.post('/api/debug/desk-replay', { id: d0.id, bars: 400 })).desk;
    const ai = r.ai, su = r.setups || [], np = prompts().length - p0;
    check('trader: Claude is called only when the market moved, and it trades', np > 0 && np < 400 && r.closed.length >= 3 && ai.today > 0 && ai.today <= np && r.log.some(e => e.agent === 'scanner' && /рынок двинулся/.test(e.text)), `${np} calls on 400 bars, ${r.closed.length} closed, today ${ai.today}`);
    check('trader: every setup is by Claude, with its for/against/evidence and the strategist step first', su.length > 0 && su.every(x => x.by === 'ai' && x.ai && x.ai.for && x.ai.against && x.ai.evidence.length && x.steps[0].agent === 'strategist'), `${su.length} setups; first steps ${su.slice(0, 3).map(x => x.steps.map(s => s.agent).join('>')).join(' | ')}`);
    check('trader: stop and target are the offered levels (S2 = 1.5 ATR, T2 = 2R), sized by the treasurer', r.log.some(e => e.agent === 'treasurer' && /S2 · 1\.5 ATR/.test(e.text) && /T2 · 2R/.test(e.text)) && r.closed.map(x => x.r).filter(x => x !== null).every(x => Math.abs(x + 1) < 0.2 || Math.abs(x - 2) < 0.25), r.closed.map(x => x.r).join(', '));
    check('trader: score vs the mirror trade (same distances, other side) with a CI and an honest verdict', ai.score && ai.score.vs === 'mirror' && ai.score.n >= 3 && 'lo' in ai.score && 'hi' in ai.score && typeof ai.score.edge === 'number' && /мало данных|рано судить|предварительно|пока не отличается/.test(ai.score.verdict), JSON.stringify(ai.score || {}).slice(0, 200));
    const last = await S.get(`/api/desk/${d0.id}/ai-last`);
    check('"what it saw": the last prompt cites evidence ids and offers only S/T level ids', last.ok && /E1/.test(last.last.prompt) && /S2/.test(last.last.prompt) && /T2/.test(last.last.prompt) && /XAUUSD/.test(last.last.prompt), (last.last && last.last.prompt || '').slice(0, 120));

    // a broken answer (a stop that was not offered) → no trade, counted as an error
    mode('bad');
    const b = (await S.post('/api/desk/create', aiDesk({}, { name: 'bad' }))).desk;
    const br = (await S.post('/api/debug/desk-replay', { id: b.id, bars: 300 })).desk;
    check('a level that was not offered → the answer is rejected, no trade (fail-safe)', br.closed.length + br.positions.length === 0 && br.ai.errors > 0 && br.log.some(e => e.agent === 'strategist' && /ответ не принят — стоп «S9» не из предложенных/.test(e.text)), `${br.ai.errors} errors, ${br.closed.length} trades`);
    // budget
    mode('');
    const bu = (await S.post('/api/desk/create', aiDesk({ perHour: 60, perDay: 3 }, { name: 'budget' }))).desk;
    const p1 = prompts().length, bur = (await S.post('/api/debug/desk-replay', { id: bu.id, bars: 400 })).desk;
    check('call budget: never more than the daily limit', prompts().length - p1 <= 3 * 5 && bur.log.some(e => e.agent === 'strategist' && /Лимит вызовов Claude/.test(e.text)) && bur.ai.today <= 3, `${prompts().length - p1} calls over the replay, today ${bur.ai.today}`);
    // council: 4 calls a decision; Risk's veto → no trade
    const co = (await S.post('/api/desk/create', aiDesk({ council: true, perHour: 60 }, { name: 'council' }))).desk;
    const p2 = prompts().length, cor = (await S.post('/api/debug/desk-replay', { id: co.id, bars: 300 })).desk, n2 = prompts().length - p2;
    check('council: Bull, Bear, Risk and the judge = 4 calls a decision, trades accepted', n2 > 0 && n2 % 4 === 0 && cor.closed.length + cor.positions.length > 0 && cor.log.some(e => e.agent === 'strategist' && /: Бык: за \(S2, T2\)/.test(e.text)) && cor.log.some(e => /: Риск: не против/.test(e.text)), `${n2} calls, ${cor.closed.length + cor.positions.length} trades`);
    mode('veto');
    const cv = (await S.post('/api/desk/create', aiDesk({ council: true, perHour: 60 }, { name: 'veto' }))).desk;
    const cvr = (await S.post('/api/debug/desk-replay', { id: cv.id, bars: 300 })).desk;
    check("council: Risk's veto → wait, no trade", cvr.closed.length + cvr.positions.length === 0 && cvr.log.some(e => /: Риск: вето/.test(e.text)) && cvr.ai.last && cvr.ai.last.dec.action === 'wait', `${cvr.closed.length} trades, last ${JSON.stringify(cvr.ai.last && cvr.ai.last.dec.action)}`);
    mode('');
    // filter mode: the strategy signals, Claude takes LONGs and skips SHORTs (stand-in rule)
    const f = await S.post('/api/desk/create', desk({ name: 'filter', markets: [{ symbol: 'XAUUSD', interval: '5m' }], news: { calendar: false, headlines: false }, ai: { mode: 'filter', model: 'opus', perHour: 60, perDay: 500 } }));
    const fr = (await S.post('/api/debug/desk-replay', { id: f.desk.id, bars: 300 })).desk;
    const fsides = [...fr.closed, ...fr.positions].map(x => x.side), fsu = fr.setups || [];
    check('filter: strategy levels kept, Claude takes LONG and skips SHORT, skipped signals are scored', f.ok && fsides.length > 0 && fsides.every(x => x === 'long') && fsu.some(x => x.decision === 'skip' && x.by === 'rules' && x.ai && x.ai.verdict === 'skip') && fr.log.some(e => e.agent === 'treasurer' && /\(стратегия\)/.test(e.text)) && fr.ai.score && fr.ai.score.vs === 'skipped', `${fsides.join(',')} | ${fsu.length} setups | ${JSON.stringify(fr.ai.score || {}).slice(0, 120)}`);
    // settings: model / limits change, trader ↔ strategy desk does not
    const s1 = await S.post(`/api/desk/${d0.id}/settings`, { ai: { model: 'sonnet', perDay: 100 } }), s2 = await S.post(`/api/desk/${d0.id}/settings`, { ai: { mode: 'filter' } });
    check('settings: model and limits change; a trader desk cannot become a strategy desk', s1.ok && s1.desk.cfg.ai.model === 'sonnet' && s1.desk.cfg.ai.perDay === 100 && s2.ok && s2.desk.cfg.ai.mode === 'trader', s2.desk ? s2.desk.cfg.ai.mode : s2.error);
    // blind backtest: no symbol, no dates, another price scale
    const pb = new Set(prompts());
    const bt = await S.post(`/api/desk/${d0.id}/ai-test`, { k: 'XAUUSD|15m', bars: 600, maxCalls: 12 });
    let job = bt.job; for (let i = 0; i < 120 && job && job.state === 'running'; i++) { await wait(500); job = (await S.get(`/api/desk/${d0.id}/ai-test`)).job; }
    const bp = prompts().filter(x => !pb.has(x)).map(x => fs.readFileSync(path.join(plog, x), 'utf8'));
    const real = (await S.get(`/api/desk/${d0.id}/chart?k=${encodeURIComponent('XAUUSD|15m')}`)).bars.slice(-1)[0].c;
    const leak = bp.filter(t => /XAUUSD|GOLD|20\d\d-\d\d|\b\d{4}\.\d+/.test(t) || t.includes(String(Math.floor(real))));
    check('blind backtest runs within its call cap and is scored', bt.ok && job && job.state === 'done' && job.calls <= 12 && job.calls > 0 && job.score, bt.error || JSON.stringify(job || {}).slice(0, 160));
    check('blind prompts: no symbol, no dates, no real price scale', bp.length > 0 && !leak.length, `${bp.length} prompts, ${leak.length} leak; real close ${real}${leak[0] ? ' | ' + leak[0].slice(0, 200) : ''}`);
    // scouts: rule-based setups (ICT, levels, liquidity) instead of a Pine strategy
    const ALL = ['sweep', 'asia', 'fvg', 'ob', 'snr', 'retest', 'silver', 'turtle', 'lbo', 'orb', 'nr7', 'squeeze', 'grail', 'rsi2'];
    const scDesk = (over = {}) => ({ name: 'scouts', source: 'scouts', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '5m' }], account: { start: 10000 }, risk: { riskPct: 1, maxOpen: 3, maxTradesDay: 50 }, news: { calendar: false, headlines: false }, telegram: false, scouts: { on: ALL, rr: 2 }, ...over });
    const s0 = await S.post('/api/desk/create', scDesk({ scouts: { on: [] } })), sc = await S.post('/api/desk/create', scDesk());
    const scm = sc.ok ? Object.values(sc.desk.mk)[0] : {};
    check('scouts desk: no strategy code, every scout checked on history; refused without scouts', !s0.ok && sc.ok && sc.desk.strategy.source === 'scouts' && scm.scouts && ALL.every(i => typeof scm.scouts[i].n === 'number') && Object.values(scm.scouts).some(x => x.n > 0), s0.error + ' | ' + JSON.stringify(scm.scouts || sc.error).slice(0, 150));
    const scr = (await S.post('/api/debug/desk-replay', { id: sc.desk.id, bars: 600 })).desk, scs = scr.setups || [];
    const scR = scr.closed.map(x => x.r).filter(x => x !== null);
    check('scouts: setups carry the scout and its reason; stop from the structure, target 2R', scs.length > 0 && scs.every(x => x.by === 'scout' && x.scout.ids.length && x.scout.why) && scr.log.some(e => e.agent === 'treasurer' && /\(2R\)/.test(e.text)) && scR.length > 0 && scR.every(x => Math.abs(x + 1) < 0.25 || Math.abs(x - 2) < 0.3), `${scs.length} setups, R: ${scR.join(', ')}`);
    const tms = scs.filter(x => x.tm);
    check('time machine: scout setups carry replay odds (target/stop/open add up to 100%) and the analyst reports them', tms.length > 0 && tms.every(x => Math.abs(x.tm.pT + x.tm.pS + x.tm.pN - 100) < 0.5 && x.tm.be > 0 && x.tm.poolDays >= 5) && scr.log.some(e => e.agent === 'analyst' && /Машина времени/.test(e.text)), `${tms.length}/${scs.length} with tm; ${JSON.stringify(tms[0] && tms[0].tm || null).slice(0, 160)}`);
    const pf0 = prompts().length;
    const sf = await S.post('/api/desk/create', scDesk({ name: 'scouts+claude', ai: { mode: 'filter', model: 'opus', perHour: 60, perDay: 500 } }));
    const sfr = (await S.post('/api/debug/desk-replay', { id: sf.desk.id, bars: 600 })).desk;
    const sfp = prompts().slice(pf0).map(x => fs.readFileSync(path.join(plog, x), 'utf8')), sfSides = [...sfr.closed, ...sfr.positions].map(x => x.side);
    check('scouts + Strategist: Claude gets the scout\'s reason and takes or skips the setup', sf.ok && sfp.length > 0 && sfp.every(t => /rule-based scouts/.test(t)) && sfp.some(t => /E8: time machine/.test(t)) && sfSides.every(x => x === 'long') && (sfr.setups || []).some(x => x.ai && x.ai.verdict), `${sfp.length} prompts, sides ${sfSides.join(',')}`);
    const pb2 = new Set(prompts());
    const bt2 = await S.post(`/api/desk/${sf.desk.id}/ai-test`, { k: 'XAUUSD|5m', bars: 1500, maxCalls: 10 });
    let job2 = bt2.job; for (let i = 0; i < 120 && job2 && job2.state === 'running'; i++) { await wait(500); job2 = (await S.get(`/api/desk/${sf.desk.id}/ai-test`)).job; }
    const bp2 = prompts().filter(x => !pb2.has(x)).map(x => fs.readFileSync(path.join(plog, x), 'utf8'));
    check('scouts blind backtest: setups found on blind bars, answers and reasons kept, nothing leaks', bt2.ok && job2 && job2.state === 'done' && job2.calls > 0 && job2.calls <= 10 && job2.notes.length > 0 && job2.byScout && bp2.length > 0 && !bp2.some(t => /XAUUSD|GOLD|20\d\d-\d\d|\b\d{4}\.\d+/.test(t)), bt2.error || JSON.stringify({ st: job2 && job2.state, calls: job2 && job2.calls, n: job2 && job2.n, notes: job2 && job2.notes.slice(0, 1), by: job2 && job2.byScout }).slice(0, 300));
    // ready strategies (the rule builder's presets) and «copy one of my desks»
    globalThis.window = { QLApp: { esc: x => x, S: {} } };
    new Function(fs.readFileSync(path.join(ROOT, 'public', 'desk-builder.js'), 'utf8'))();
    const QB = globalThis.window.QLDeskBuilder, bad = [];
    for (const p of QB.PRESETS) { const r = await S.post('/api/run', { code: QB.generate(QB.presetState(p)), symbol: 'XAUUSD', interval: '15m', limit: 3000 }); if (!(r.ok && r.result.strategy && r.result.strategy.total > 0)) bad.push(`${p.id}: ${r.error || 'no trades'}`); }
    check(`ready strategies: all ${QB.PRESETS.length} compile in the Pine engine and trade on history`, QB.PRESETS.length >= 25 && !bad.length, bad.join(' | ') || `${QB.PRESETS.length} ok`);
    const pr = await S.post('/api/desk/create', { name: 'preset', code: QB.generate(QB.presetState(QB.PRESETS.find(x => x.id === 'golden'))), source: 'preset', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '15m' }], news: { calendar: false, headlines: false } });
    const cp = await S.post('/api/desk/create', { name: 'copy', copyFrom: sc.desk.id, source: 'copy', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '5m' }], news: { calendar: false, headlines: false } });
    const cpBad = await S.post('/api/desk/create', { name: 'copy2', copyFrom: 'dnothere', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '5m' }] });
    check('a desk from a ready strategy; a copy of a desk takes its strategy (scouts and their switches); a missing desk is refused', pr.ok && /Золотой крест/.test(pr.desk.strategy.title || pr.desk.title || '') && cp.ok && cp.desk.strategy.source === 'scouts' && cp.desk.cfg.scouts.on.join() === sc.desk.cfg.scouts.on.join() && !cpBad.ok && /не найден/.test(cpBad.error), [pr.error || (pr.desk.strategy.title || pr.desk.title), cp.error || cp.desk.strategy.source, cpBad.error].join(' | '));
    // the scouts' board: higher timeframes (closed bars only), the edge gate, one decision per bar, the guard, baselines
    {
      const SC14 = ['sweep', 'asia', 'fvg', 'ob', 'snr', 'retest', 'silver', 'turtle', 'lbo', 'orb', 'nr7', 'squeeze', 'grail', 'rsi2'];
      const bd = (sc = {}, over = {}) => ({ name: 'board', source: 'scouts', mode: 'paper', markets: [{ symbol: 'XAUUSD', interval: '5m' }], account: { start: 10000 }, risk: { riskPct: 1, maxOpen: 3, maxTradesDay: 50 }, news: { calendar: false, headlines: false }, telegram: false,
        scouts: { on: SC14, board: true, tfs: ['15m', '1h'], gate: { on: true, minPf: 1.0, minN: 20 }, ...sc }, ...over });
      // the stop band: a setup whose stop is outside min–max ATR is skipped, on history and live; old desks keep 0.2–4
      {
        const wide = await S.post('/api/desk/create', bd({ board: false, gate: { on: false } }));
        const band = await S.post('/api/desk/create', bd({ board: false, gate: { on: false }, stopAtr: { min: 1.5, max: 4 } }));
        const nOf = r => r.ok ? Object.values(Object.values(r.desk.mk)[0].scouts || {}).reduce((s, v) => s + (v.n || 0), 0) : -1;
        const chiefTxt = r => r.ok ? r.desk.log.filter(e => e.agent === 'chief').map(e => e.text).join(' ') : '';
        const { scoutLevels: SL, normScouts: NS } = await import('../../desk.mjs');
        const u1 = SL({ side: 'long', sl: 99, ids: ['sweep'] }, 100, 2, 1, { min: 1.5, max: 4 }), u2 = SL({ side: 'short', sl: 102, ids: ['sweep'] }, 100, 2, 1, { min: 1.5, max: 4 }), u3 = SL({ side: 'long', sl: 95, ids: ['sweep'] }, 100, 2, 1, { min: 1.5, max: 4 });
        check('stop band: old desks keep 0.2–4 ATR, a new band is stored and narrows the history, tight and wide stops are skipped', wide.ok && band.ok && wide.desk.cfg.scouts.stopAtr.min === 0.2 && band.desk.cfg.scouts.stopAtr.min === 1.5 && band.desk.cfg.scouts.stopAtr.max === 4
          && nOf(band) >= 0 && nOf(band) <= nOf(wide) && /стоп 1\.5–4 ATR/.test(chiefTxt(band)) && u1.band === 'narrow' && !u2.error && u2.tp === 96 && u3.band === 'wide' && JSON.stringify(NS({ stopAtr: { min: 5, max: 3 } }).stopAtr) === '{"min":0.2,"max":4}',
          `history trades ${nOf(wide)} → ${nOf(band)}; ${JSON.stringify(band.desk && band.desk.cfg.scouts.stopAtr)}; ${u1.error}; ${u3.error}`);
        for (const r of [wide, band]) if (r.ok) await S.post(`/api/desk/${r.desk.id}/delete`);
      }
      mode('');
      const b1 = await S.post('/api/desk/create', bd());
      const g1 = b1.ok ? Object.values(b1.desk.mk)[0].gate : null;
      check('board desk: the gate is computed per timeframe (5m, 15m, 1h) with PF, n and both halves', b1.ok && g1 && ['5m', '15m', '1h'].every(t => g1[t] && Object.values(g1[t]).every(v => 'pf1' in v && 'pf2' in v && typeof v.allowed === 'boolean')), b1.error || Object.keys(g1 || {}).join(','));
      const r1 = (await S.post('/api/debug/desk-replay', { id: b1.desk.id, bars: 400 })).desk, mb = Object.values(r1.mk)[0], bdv = mb.board;
      const noLook = bdv && bdv.ctx.filter(c => c.tf !== '5m' && !c.missing).every(c => c.last + ({ '15m': 900, '1h': 3600 })[c.tf] <= bdv.t + 300);
      check('board: higher-timeframe bars are only closed ones (no lookahead) and all three timeframes are on the board', !!bdv && bdv.ctx.length === 3 && noLook, JSON.stringify(bdv && bdv.ctx.map(c => [c.tf, c.last])) + ` t ${bdv && bdv.t}`);
      const allowedCombos = new Set(Object.entries(mb.gate).flatMap(([tf, g]) => Object.entries(g).filter(([, v]) => v.allowed).map(([id]) => `${id}|${tf}`)));
      const trades1 = [...r1.closed, ...r1.positions];
      check('board without Claude: it trades, and only scout × TF combinations that passed the gate', trades1.length > 0 && trades1.every(x => allowedCombos.has(x.combo)), `${trades1.length} trades; combos ${[...new Set(trades1.map(x => x.combo))].join(', ')}`);
      check('board report: forward result in R with a verdict, plus the desk picks vs all allowed vs 2+ TFs baselines', r1.board && r1.board.forward && typeof r1.board.forward.verdict === 'string' && r1.board.pick.n > 0 && r1.board.all.n >= r1.board.pick.n && 'n' in r1.board.agree, JSON.stringify(r1.board).slice(0, 220));
      const b0 = await S.post('/api/desk/create', bd({ gate: { on: true, minPf: 1.0, minN: 5000 } }, { name: 'board-gate' }));
      const r0 = b0.ok && (await S.post('/api/debug/desk-replay', { id: b0.desk.id, bars: 400 })).desk;
      check('board: when nothing passes the gate, the desk only watches (no trades)', b0.ok && r0.closed.length + r0.positions.length === 0 && r0.log.some(e => /не прошла ворота/.test(e.text)), b0.error || `${r0.closed.length} trades`);
      const pc = prompts().length;
      const bc = await S.post('/api/desk/create', bd({}, { name: 'board-claude', ai: { mode: 'filter', model: 'opus', perHour: 60, perDay: 500 } }));
      const rc = (await S.post('/api/debug/desk-replay', { id: bc.desk.id, bars: 400 })).desk;
      const bp = prompts().slice(pc).map(x => fs.readFileSync(path.join(plog, x), 'utf8')), bpB = bp.filter(t => /SCOUTS BOARD/.test(t));
      const tc = [...rc.closed, ...rc.positions];
      check('board with Claude: one call per board, only boards with an ALLOWED setup, Claude\'s pick is traded (stand-in takes LONGs)', bpB.length > 0 && bpB.length === bp.length && new Set(bpB).size === bpB.length && rc.ai.today > 0 && rc.ai.today <= bpB.length && bpB.every(t => !/ALLOWED: none/.test(t)) && tc.length > 0 && tc.every(x => x.side === 'long' && allowedCombos.has(x.combo)) && (rc.setups || []).some(x => x.ai && x.ai.setup), `${bpB.length} prompts, ${rc.ai.today} calls, ${tc.length} trades (${tc.map(x => x.side).join(',')})`);
      mode('bad');
      const bb = await S.post('/api/desk/create', bd({}, { name: 'board-bad', ai: { mode: 'filter', model: 'opus', perHour: 60, perDay: 500 } }));
      const rb = (await S.post('/api/debug/desk-replay', { id: bb.desk.id, bars: 400 })).desk;
      check('board: an answer with a setup that is not on the board → WAIT, no trade', rb.closed.length + rb.positions.length === 0 && rb.ai.errors > 0 && rb.log.some(e => /ответ не принят — сетапа «B99» нет на доске/.test(e.text)), `${rb.ai.errors} errors, ${rb.closed.length} trades`);
      mode('');
      const bg = await S.post('/api/desk/create', bd({ gate: { on: false }, guard: { on: true, n: 10, minPf: 5, maxDdR: 1 } }, { name: 'board-guard' }));
      const rg = (await S.post('/api/debug/desk-replay', { id: bg.desk.id, bars: 400 })).desk, offs = Object.entries(rg.board.off || {});
      const after = offs.flatMap(([c, v]) => [...rg.closed, ...rg.positions].filter(x => x.combo === c && x.et > v.t));
      check('guard: a combination that keeps losing live is switched to context-only and trades no more', offs.length > 0 && !after.length && rg.log.some(e => /Страж: .+ выключен/.test(e.text)), `${offs.length} off (${offs.map(([c, v]) => `${c}: ${v.why}`).join('; ').slice(0, 160)}), ${after.length} trades after`);
    }
    // never trades a real MT5 account: the AI desk can't be MT5 here (MOCK) either
    const mt = await S.post('/api/desk/create', aiDesk({}, { name: 'mt5', mode: 'mt5demo' }));
    check('an AI desk is refused on MT5 without the demo bridge', !mt.ok, mt.error);
  } catch (e) { check('part 3 crashed', false, e.stack); }
  finally { S.srv.kill(); }
}
finish();
