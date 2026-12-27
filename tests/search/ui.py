#!/usr/bin/env python3
"""Auto-search in the browser: python3 tests/search/ui.py
The «Автопоиск» mode opens the plan (questions as choices, budget, criteria); «Запустить» starts a search driven by the
stand-in Claude Code; the progress screen shows the counters, the funnel, the result cards and the attempts; a card can be
put on the chart and its full report opened; the topbar chip and the end toast appear."""
import asyncio, os, subprocess, sys, tempfile, time, urllib.request, random
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
rows = []
OLD = '''{"id":"sold1","created":1,"task":"old search","preset":"normal","symbol":"BTCUSDT","interval":"15m","direction":"both","style":"","model":"sonnet","limits":{"minutes":30,"attempts":3},"criteria":{"pf":1.3,"trades":30},"holdCriteria":{"pf":1.3,"trades":13},"devShare":0.7,"stopOnPass":true,"state":"done","stopReason":"passed","holdLooks":1,"turns":1,"elapsedMs":60000,"trials":2,"feed":[],"bars":{"total":5000,"devBars":3500,"holdBars":1500,"devFrom":1700000000,"devTo":1703000000,"holdFrom":1703000000,"holdTo":1704000000},"attempts":[{"n":1,"title":"Old A","logic":"x","stage":"dev-fail","failKey":"pf","fail":"PF 0.90","score":50,"dev":{"n":40,"pf":0.9},"gates":[]},{"n":2,"title":"Old B","logic":"y","stage":"validated","score":100,"devPass":true,"holdPass":true,"passed":true,"dev":{"n":40,"pf":1.6},"hold":{"n":15,"pf":1.4},"eqDev":[[1700000000,0],[1701000000,5]],"eqHold":[[1703100000,1],[1703200000,3]],"gates":[],"holdGates":[],"validation":{"verdict":{"code":"check","title":"НУЖНА ПРОВЕРКА"},"regionMean":1.2,"regionSE":0.5,"dsr":0.1,"trials":11,"cpcv":{"median":0.5,"pbo":0.6}}}]}'''
def check(name, ok, msg=''):
    rows.append(bool(ok)); print(('✓' if ok else '✗'), name, '—', msg, flush=True)

async def main():
    home = tempfile.mkdtemp(); port = 39400 + random.randint(0, 90)
    # a search saved by an earlier version: no other markets, no final gates
    os.makedirs(home + '/data/search/sold1'); open(home + '/data/search/sold1/search.json', 'w').write(OLD)
    env = {**os.environ, 'PORT': str(port), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': os.path.join(HERE, 'fake-claude-search.sh')}
    srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    U = f'http://127.0.0.1:{port}'
    for _ in range(60):
        try: urllib.request.urlopen(U + '/api/config', timeout=1); break
        except Exception: time.sleep(0.4)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 1400, 'height': 900}, locale='ru-RU')
            await ctx.add_init_script("localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.lang', '\"ru\"')")
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(U + '/'); await pg.wait_for_timeout(3500)
            # a user's script on the chart, not selected
            await pg.evaluate("QLCell.applyScript({}, 'My EMA', '//@version=6\\nindicator(\"My EMA\", overlay=true)\\nplot(ta.ema(close, 20))\\n', null)"); await pg.wait_for_timeout(800)
            await pg.evaluate("QLCell.select && QLCell.select(null)")
            await pg.click('button.task[data-task="search"]')
            await pg.fill('#prompt', 'Найди трендовую стратегию на этом графике')
            await pg.press('#prompt', 'Enter'); await pg.wait_for_timeout(800)
            plan = await pg.evaluate("(() => { const b = document.getElementById('modalBox'); return b && !document.getElementById('modal').classList.contains('hidden') ? [b.querySelectorAll('.sr-chips').length, b.querySelectorAll('.sr-crits .sr-crit').length, document.getElementById('srTask').value] : null; })()")
            check('plan: base, goal, direction, style, number of finds, held-out share as choices; criteria catalog; task text', plan and plan[0] == 6 and plan[1] == 68 and 'трендовую' in plan[2], str(plan))
            base = await pg.evaluate("(() => { const bs = [...document.querySelectorAll('.sr-chips[data-name=\"base\"] .sr-chip')]; return [bs.filter(b => b.dataset.v.startsWith('script:')).map(b => b.innerText), (bs.find(b => b.classList.contains('on')) || {}).dataset?.v]; })()")
            check('a script on the chart is offered as the base without selecting it; default stays «new ideas»', base and any('My EMA' in x for x in base[0]) and base[1] == '', str(base))
            h1 = await pg.evaluate("[document.getElementById('srBars').value, document.getElementById('srSpan').innerText, document.getElementById('srHoldHint').innerText]")
            await pg.wait_for_timeout(500); need1 = await pg.inner_text('#srNeed'); cross = await pg.input_value('#srCross')
            await pg.fill('#srBars', '50000'); await pg.fill('input[data-v="trades"]', '200'); await pg.click('.sr-chips[data-name="dev"] [data-v="0.6"]'); await pg.wait_for_timeout(600)
            h2 = await pg.evaluate("[document.getElementById('srSpan').innerText, document.getElementById('srHoldHint').innerText]")
            need2 = await pg.inner_text('#srNeed')
            check('the Sharpe needed for a proof is said before the start and falls with more history; other markets offered', 'Sharpe' in need1 and need1 != need2 and len(cross) > 5, f'{need1} → {need2} | {cross}')
            check('history length with its span; expected held-out trades follow the minimum and the share', h1[0] == '20000' and '≥ 30' in h1[2] and '43' in h1[2] and h2[0] != h1[1] and '133' in h2[1], f'{h1[1]} | {h1[2][:40]} → {h2[0]} | {h2[1][:30]}')
            # the catalog: what is on stands first, the rest in closed groups; search; the opposite direction; impossible pairs
            ON = "[...document.querySelectorAll('#srOn .sr-crit')].map(r => r.dataset.c)"
            on0 = await pg.evaluate(ON); grp = await pg.evaluate("[document.querySelectorAll('.sr-grp').length, document.querySelectorAll('.sr-grp[open]').length, document.getElementById('srOnN').innerText]")
            check('the 13 criteria that are on stand first, six closed groups below', len(on0) == 13 and {'mcDd', 'r2', 'recovery', 'loseRun'} <= set(on0) and grp[0] == 6 and grp[1] == 0 and '13' in grp[2], f'{on0} {grp}')
            await pg.fill('#srFind', 'длительность'); found = await pg.evaluate("[...document.querySelectorAll('.sr-grp[open] .sr-crit:not(.hidden)')].map(r => r.dataset.c)")
            await pg.check('.sr-crit input[data-k="avgLen"]'); await pg.click('.sr-crit[data-c="avgLen"] button.sr-op'); await pg.fill('input[data-v="avgLen"]', '48')
            await pg.fill('#srFind', 'самая долгая'); await pg.check('.sr-crit input[data-k="maxLen"]'); await pg.fill('input[data-v="maxLen"]', '24'); await pg.fill('#srFind', 'qqq'); none = await pg.is_visible('#srNone')
            await pg.wait_for_timeout(700); iss = await pg.inner_text('#srIssues'); await pg.locator('#srIssues').scroll_into_view_if_needed(); await pg.screenshot(path='/tmp/search_crit.png'); on1 = await pg.evaluate(ON)
            await pg.click('#srGo'); await pg.wait_for_timeout(600); err = await pg.inner_text('.sr-err')
            check('search finds a criterion; switched on, it joins the list; the direction flips', 'avgLen' in found and on1[-2:] == ['avgLen', 'maxLen'] and none, f'{found} {on1[-2:]}')
            check('an impossible pair is named in the form and refused at the start', 'вместе невыполнимы' in iss and '≥ 48' in iss and 'противоречат' in err, f'{iss} | {err}')
            await pg.fill('#srFind', '')
            await pg.fill('#srBars', '20000'); await pg.fill('input[data-v="trades"]', '100'); await pg.click('.sr-chips[data-name="dev"] [data-v="0.7"]')
            await pg.click('.sr-chips[data-name="preset"] .sr-chip[data-v="winrate"]'); await pg.wait_for_timeout(200)
            wr = await pg.evaluate("(() => { const q = k => document.querySelector(`.sr-crit input[data-k=\"${k}\"]`); return [q('win').checked, document.querySelector('input[data-v=\"win\"]').value, q('payoff').checked, q('payoff').disabled, !document.querySelector('.sr-wr').classList.contains('hidden'), q('sharpe').checked]; })()")
            check('high win rate preset: win ≥ 90, loss/win limit on and locked, warning shown', wr == [True, '90', True, True, True, False], str(wr))
            await pg.click('.sr-chips[data-name="preset"] .sr-chip[data-v="normal"]'); await pg.wait_for_timeout(200)
            msgs = await pg.evaluate("document.querySelectorAll('#msgs .msg.user').length")
            check('nothing sent to the chat', msgs == 0, f'{msgs} user messages')
            await pg.screenshot(path='/tmp/search_plan.png')
            # a small, loose search so that the stand-in passes and the held-out cap shows
            await pg.fill('#srAtt', '6')
            for k, v in [('pf', '0.01'), ('ddPct', '100000'), ('trades', '5'), ('sharpe', '-100'), ('mcDd', '100000')]: await pg.fill(f'input[data-v="{k}"]', v)
            for k in ('no5', 'top1', 'months', 'cost15', 'net', 'r2', 'recovery', 'loseRun'): await pg.uncheck(f'.sr-crit input[data-k="{k}"]')
            for k, v in [('pf', '0.01'), ('ddPct', '100000'), ('trades', '10'), ('sharpe', '-100'), ('mcDd', '100000')]: await pg.fill(f'input[data-h="{k}"]', v)
            await pg.click('.sr-chips[data-name="want"] [data-v="0"]'); await pg.click('#srTg'); await pg.fill('#srCrossPf', '1')
            await pg.click('#srGo'); await pg.wait_for_timeout(1500)
            opened = await pg.evaluate("!document.getElementById('srPanel').classList.contains('hidden')")
            check('progress screen opens', opened, '')
            chip = None
            for _ in range(10):
                chip = await pg.evaluate("(() => { const c = document.getElementById('srChip'); return c && !c.classList.contains('hidden') ? c.innerText : null; })()")
                if chip: break
                await pg.wait_for_timeout(1000)
            check('topbar chip while running', chip and '/6' in chip, str(chip))
            done = None
            for _ in range(240):
                done = await pg.evaluate("(() => { const t = document.querySelector('#srBody .sr-hint b'); return t ? t.innerText : null; })()")
                if done and ('закончен' in done or 'ошибка' in done): break
                await pg.wait_for_timeout(1000)
            check('search finished', done and 'закончен' in done, str(done))
            await pg.wait_for_timeout(2500)
            st = await pg.evaluate("[...document.querySelectorAll('.sr-stats b')].map(x => x.innerText)")
            check('counters: attempts, time, failed, passed', len(st) == 4 and st[0].startswith('6 / 6'), str(st))
            fun = await pg.evaluate("[...document.querySelectorAll('.sr-st')].map(x => x.innerText.replace(/\\n/g, ' '))")
            check('funnel with the other markets and held-out openings', len(fun) == 6 and 'ETHUSDT' in fun[3] and '/5)' in fun[4], ' | '.join(fun))
            pf = await pg.evaluate("[document.querySelectorAll('.sr-pf circle.dv').length, document.querySelectorAll('.sr-pf circle.hd').length, document.querySelectorAll('.sr-why tr').length]")
            await pg.locator('.sr-pf').scroll_into_view_if_needed(); await pg.locator('.sr-pf g[data-i]').first.hover(); info = await pg.inner_text('#srPfInfo'); await pg.screenshot(path='/tmp/search_pf.png')
            check('chart: development and held-out PF of the attempts, a dot tells its numbers; reasons table', pf[0] == 6 and pf[1] >= 1 and '#1' in info and pf[2] >= 1, f'{pf} {info}')
            g = await pg.evaluate("[...document.querySelectorAll('.sr-card')].map(c => c.querySelector('.sr-badge').innerText + ' ' + c.querySelectorAll('.sr-gates li').length)")
            check('cards say candidate or proven, with every final gate', g and all(x[-1] in '34' and ('не доказано' in x or 'Доказана' in x) for x in g), str(g))
            cards = await pg.evaluate("document.querySelectorAll('.sr-card').length")
            eqs = await pg.evaluate("document.querySelectorAll('.sr-card svg.sr-eq').length")
            check('result cards with equity split 70/30', cards >= 1 and eqs == cards, f'{cards} cards, {eqs} curves')
            reg = await pg.evaluate("(() => { const d = document.querySelector('.sr-card .sr-reg:not(.sr-ct)'); if (!d) return null; d.open = true; return [document.querySelectorAll('.sr-card .sr-reg:not(.sr-ct)').length, d.querySelectorAll('tr').length, d.querySelector('tr').innerText]; })()")
            check('cards: results by market regime, development and held-out side by side', reg and reg[0] == cards and reg[1] >= 12 and 'Отложенные' in reg[2], str(reg))
            await pg.screenshot(path='/tmp/search_reg.png')
            ct = await pg.evaluate("(() => { const d = document.querySelector('.sr-card .sr-ct'); if (!d) return null; d.open = true; return [d.querySelectorAll('tr').length - 1, d.innerText]; })()")
            check('cards: every criterion of the plan with its value on both parts', ct and ct[0] == 5 and 'Монте-Карло' in ct[1], str(ct)[:200])
            rows_ = await pg.evaluate("document.querySelectorAll('.sr-att tr').length - 1")
            check('attempts table', rows_ == 6, f'{rows_} rows')
            await pg.screenshot(path='/tmp/search_panel.png', full_page=False)
            await pg.click('.sr-add'); await pg.wait_for_timeout(2500)
            sc = await pg.evaluate("QLApp.S.scripts.map(s => s.name)")
            check('«На график» puts the strategy on the chart', any('EMA cross' in s for s in sc), str(sc))
            await pg.click('.sr-rep'); await pg.wait_for_timeout(1200)
            rep = await pg.evaluate("(() => { const d = document.querySelector('.vd-dlg.vd-rep'); return d ? d.innerText.slice(0, 60) : null; })()")
            await pg.screenshot(path='/tmp/search_report.png')
            check('«Открыть отчёт» shows the full validation report', rep is not None, (rep or '').replace('\n', ' '))
            toast = await pg.evaluate("[...document.querySelectorAll('.wt-toast')].map(x => x.innerText).join(' || ')")
            check('end toast', 'Автопоиск закончен' in toast, toast.replace('\n', ' | ')[:120])
            await pg.evaluate("document.querySelectorAll('.vd-dlg').forEach(d => d.closest('.ind-ov')?.remove()); QLSearch.open('sold1')"); await pg.wait_for_timeout(1200); old = await pg.inner_text('#srBody')
            check('a search saved by an earlier version opens and keeps its result', 'Old B' in old and 'НУЖНА ПРОВЕРКА' in old and 'прежним правилам' in old and 'Другие рынки' not in old, old[:160].replace('\n', ' '))
            check('no page errors', not errs, '; '.join(errs)[:300])
            await b.close()
    finally:
        srv.kill()
    print(f"\n{sum(rows)}/{len(rows)} passed"); sys.exit(0 if all(rows) else 1)
asyncio.run(main())
