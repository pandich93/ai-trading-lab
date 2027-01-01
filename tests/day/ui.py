#!/usr/bin/env python3
"""«Дейтрейдеры» in the browser (MOCK data): python3 tests/day/ui.py [--chrome PATH] [--shots DIR]
The office state is seeded from the author's example day (tests/day/office.mjs --seed): a paper position, the Time Machine, a setup;
then a second run with a ticket that waits for «да». Checks the rail section, the pixel office, the tables and the rules dialog."""
import asyncio, datetime, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
if not os.path.exists(os.path.join(ROOT, 'tests/day/fixtures/TSLA-60d5m.json.gz')): print('skipped: no tests/day/fixtures'); sys.exit(0)
CHROME, SHOTS = arg('--chrome', '/usr/bin/google-chrome'), arg('--shots')
ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print(('✓' if cond else '✗'), name, '—', msg)
def serve(mode, port):
    home = tempfile.mkdtemp()
    subprocess.run(['node', os.path.join(ROOT, 'tests/day/office.mjs'), '--seed', os.path.join(home, 'data', 'dayoffice')] + ([mode] if mode else []), check=True)
    d0 = datetime.date(2026, 12, 21); row = lambda i: [str(d0 - datetime.timedelta(days=7 * (119 - i))), 1000, 400 + i, 500, 300, 100]
    json.dump({'v': 1, 'at': 0, 'err': None, 'full': {'088691': 1, '099741': 1, '133741': 1}, 'rows': {'088691': [['2026-12-14', 364820, 132002, 24373], ['2026-12-21', 370718, 129294, 23643]], '099741': [row(i) for i in range(120)], '133741': [row(i) for i in range(60, 120)]}}, open(os.path.join(home, 'data', 'dayoffice', 'cot.json'), 'w'))
    srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': '/bin/false'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try: urllib.request.urlopen(f'http://127.0.0.1:{port}/api/config'); break
        except Exception: time.sleep(0.3)
    return srv, f'http://127.0.0.1:{port}'
async def page(p, U):
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='ru-RU')
    await ctx.add_init_script("localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.onboard', 'done'); localStorage.setItem('ql.lang', 'ru')")
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(U + '/'); await pg.wait_for_timeout(2500)
    return b, pg, errs
async def main():
    port = 39880 + int(time.time()) % 9
    async with async_playwright() as p:
        srv, U = serve(None, port)
        try:
            b, pg, errs = await page(p, U)
            names = await pg.evaluate("[...document.querySelectorAll('#navRail [data-nav]')].map(b => b.dataset.nav)")
            check('rail has the section after the Desk', names[:3] == ['chart', 'desk', 'day'], str(names))
            await pg.click('[data-nav="day"]'); await pg.wait_for_timeout(2500)
            box = await pg.evaluate("(() => { const r = document.getElementById('dtPanel').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.bottom)]; })()")
            check('the office opens beside the rail', box == [76, 0, 874] and await pg.evaluate("document.querySelector('[data-nav=day]').classList.contains('on') && !document.querySelector('[data-nav=chart]').classList.contains('on')"), str(box))
            cv = await pg.evaluate("(() => { const c = document.querySelector('#dtOffice canvas'); return c ? [c.width, c.height, document.querySelectorAll('#dtTeam .dk-tile').length] : null; })()")
            check('pixel office 480x270 and 11 agents', cv == [480, 270, 11], str(cv))
            lit = await pg.evaluate("(() => { const c = document.querySelector('#dtOffice canvas'), d = c.getContext('2d').getImageData(0, 0, 480, 270).data; const s = new Set(); for (let i = 0; i < d.length; i += 16) s.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); return s.size; })()")
            check('the scene is drawn', lit > 40, f'{lit} colours')
            st = await pg.evaluate("[...document.querySelectorAll('#dtStats .dk-stat b')].map(x => x.textContent.trim())")
            check('account, today, risk of the day, trades', len(st) == 4 and st[0].startswith('50') and '46.88' in st[2], str(st))
            row = await pg.evaluate("[...document.querySelectorAll('#dtMk tbody tr td')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())")
            check('market row: status, opening range, plan, size, PASS', len(row) == 8 and row[0] == 'TSLA' and 'сработал' in row[2] and '354.47–362.18' in row[3] and '364.18 → 370.04' in row[4] and row[5].startswith('8') and 'PASS' in row[6], str(row))
            pos = await pg.evaluate("document.getElementById('dtPos').textContent.replace(/\\s+/g, ' ')")
            check('position card with the stop, the target and the flat-by time', 'TSLA' in pos and 'LONG 8' in pos and '358.32' in pos and '370.04' in pos and '15:55' in pos, pos[:160])
            tm = await pg.evaluate("[document.querySelectorAll('#dtTm .dt-bar').length, document.getElementById('dtTm').textContent.replace(/\\s+/g, ' ')]")
            check('Time Machine: three odds, the history, the verdict', tm[0] == 3 and '33 / 59' in tm[1] and '13 / 15 / 5' in tm[1] and 'монетк' in tm[1], tm[1][:200])
            await pg.click('#dtSu .dt-su-h'); await pg.wait_for_timeout(200)
            steps = await pg.evaluate("[...document.querySelectorAll('#dtSu .dk-su-steps .dk-ag')].map(x => x.textContent)")
            check('a setup opens into the steps of the pipeline', steps[:3] == ['Сканер', 'Новости', 'Вход'] and 'Риск' in steps and steps[-2:] == ['Брокер', 'Алерты'], str(steps))
            await pg.select_option('#dtFilt', 'risk'); await pg.wait_for_timeout(150)
            lg = await pg.evaluate("[...document.querySelectorAll('#dtLog .dk-row')].map(x => x.textContent)")
            check('journal filter by agent', len(lg) >= 1 and all('Риск' in x for x in lg) and any('ПРОПУСК' in x for x in lg), str(lg[:2])[:200])
            if SHOTS: os.makedirs(SHOTS, exist_ok=True); await pg.screenshot(path=os.path.join(SHOTS, 'day-1.png'))
            # the rules dialog
            await pg.click('#dtSet'); await pg.wait_for_timeout(300)
            check('rules dialog shows the author\'s config', await pg.input_value('#dtBudget') == '5000' and await pg.input_value('#dtLoss') == '50' and await pg.input_value('#dtFlat') == '15:55' and await pg.input_value('#dtTarget') == '1')
            if SHOTS: await pg.screenshot(path=os.path.join(SHOTS, 'day-2.png'))
            await pg.fill('#dtMarkets', 'XAUUSD'); await pg.click('.dt-setup [data-a="save"]'); await pg.wait_for_timeout(400)
            check('a market with an open position cannot be removed', 'Сначала закройте позицию по TSLA' in await pg.evaluate("document.getElementById('dtSetErr').textContent"))
            await pg.click('.dt-setup [data-a="close"]'); pg.once('dialog', lambda d: asyncio.ensure_future(d.accept())); await pg.click('#dtPos [data-close]'); await pg.wait_for_timeout(700)
            check('manual close of the paper position', await pg.evaluate("fetch('/api/dayoffice').then(r => r.json()).then(r => r.office.positions.length === 0 && r.office.closed.length === 1 && r.office.closed[0].why === 'manual')"))
            await pg.click('#dtSet'); await pg.wait_for_timeout(300)
            await pg.click('[data-pre="margin"]'); await pg.fill('#dtMarkets', 'XAUUSD, EURUSD, BTCUSD'); await pg.fill('#dtFlat', '25:99x'); await pg.click('.dt-setup [data-a="save"]'); await pg.wait_for_timeout(200)
            check('a wrong time is refused', 'ЧЧ:ММ' in await pg.evaluate("document.getElementById('dtSetErr').textContent"))
            await pg.fill('#dtFlat', '15:50'); await pg.click('.dt-setup [data-a="save"]'); await pg.wait_for_timeout(700)
            cfg = await pg.evaluate("fetch('/api/dayoffice').then(r => r.json()).then(r => [r.office.cfg.markets, r.office.cfg.allow_margin, r.office.cfg.flat_by, r.office.cfg.paper, r.office.cfg.allow_short])")
            check('rules saved; paper only, long only', cfg == [['XAUUSD', 'EURUSD', 'BTCUSD'], True, '15:50', True, False], str(cfg))
            rows = await pg.evaluate("[...document.querySelectorAll('#dtMk tbody tr td:first-child')].map(x => x.textContent)")
            check('the table follows the markets', rows == ['XAUUSD', 'EURUSD', 'BTCUSD'], str(rows))
            await pg.click('#dtRun'); await pg.wait_for_timeout(1500)
            chip = await pg.evaluate("[document.getElementById('dtState').textContent, document.getElementById('dtClock').textContent, document.getElementById('dtRun').textContent]")
            check('start: state chip and the New York clock', chip[0] == 'работает' and 'Нью-Йорк' in chip[1] and 'Пауза' in chip[2], str(chip))
            await pg.wait_for_timeout(6500)
            lbl = await pg.evaluate("document.querySelector('#dtOffice .dk-scr-l')?.textContent || ''")
            check('the wall screen shows a market of the office', any(s in lbl for s in ['XAUUSD', 'EURUSD', 'BTCUSD']) and '5m' in lbl, lbl)
            if SHOTS: await pg.screenshot(path=os.path.join(SHOTS, 'day-3.png'))
            await pg.click('[data-nav="desk"]'); await pg.wait_for_timeout(900)
            check('Деск closes the office', await pg.evaluate("document.getElementById('dtPanel').classList.contains('hidden') && !document.getElementById('dkPanel').classList.contains('hidden')"))
            await pg.click('[data-nav="day"]'); await pg.wait_for_timeout(900)
            check('and back', await pg.evaluate("!document.getElementById('dtPanel').classList.contains('hidden') && document.getElementById('dkPanel').classList.contains('hidden')"))
            await pg.click('[data-nav="chart"]'); await pg.wait_for_timeout(400)
            check('График closes the office', await pg.evaluate("document.getElementById('dtPanel').classList.contains('hidden') && document.querySelector('[data-nav=chart]').classList.contains('on')"))
            # COT in the Analyst's card (a stored history: no network in this test)
            await pg.evaluate("document.querySelector('[data-nav=day]').click()"); await pg.wait_for_timeout(900)
            ct = await pg.evaluate("[...document.querySelectorAll('#dtCot tbody tr')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())")
            check('COT table: gold, euro and bitcoin with the place and the dates', len(ct) == 3 and 'XAUUSD' in ct[0] and '+28.5%' in ct[0] and 'мало данных' in ct[0] and '21.12.26' in ct[0] and 'выход 23.12.26' in ct[0] and '-1.0за неделю -1.0' in ct[0] and '100крайность' in ct[1] and 'управляющие' in ct[1], str(ct))
            an = await pg.evaluate("document.getElementById('dtAn').textContent")
            check('COT is marked as background; no request for tickers', 'Справка, не сигнал' in an and 'Добавьте тикеры' not in an, an[-160:])
            wd = await pg.evaluate("(() => { const t = document.getElementById('dtCot'), c = t.closest('.dk-card'); const s = getComputedStyle(c); return [t.scrollWidth, c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)]; })()")
            check('the table fits its card', wd[0] <= wd[1], str(wd))
            if SHOTS: await pg.evaluate("document.getElementById('dtCot').closest('.dk-card').scrollIntoView()"); await pg.screenshot(path=os.path.join(SHOTS, 'day-cot.png'))
            check('no page errors', not errs, str(errs[:3]))
            await b.close()
        finally: srv.terminate()
        # a ticket that waits for «да»
        srv, U = serve('manual', port + 10)
        try:
            b, pg, errs = await page(p, U)
            await pg.click('[data-nav="day"]'); await pg.wait_for_timeout(2000)
            tk = await pg.evaluate("document.getElementById('dtTickets').classList.contains('hidden') ? '' : document.getElementById('dtTickets').textContent.replace(/\\s+/g, ' ')")
            check('ticket card: buy 8, stop, target, loss at the stop', 'TSLA' in tk and 'BUY 8' in tk and '358.32' in tk and '370.04' in tk and '46.88' in tk, tk[:200])
            if SHOTS: await pg.screenshot(path=os.path.join(SHOTS, 'day-4.png'))
            await pg.click('#dtTickets [data-y]'); await pg.wait_for_timeout(900)
            st = await pg.evaluate("fetch('/api/dayoffice').then(r => r.json()).then(r => [r.office.tickets.length, r.office.positions.length, r.office.log.slice(-1)[0].text])")
            check('a late «да» is checked again by the risk manager and blocked', st[0] == 0 and st[1] == 0 and 'БЛОК при повторной проверке' in st[2], str(st)[:260])
            check('the card is gone', await pg.evaluate("document.getElementById('dtTickets').classList.contains('hidden')"))
            check('no page errors (ticket)', not errs, str(errs[:3]))
            await b.close()
        finally: srv.terminate()
asyncio.run(main())
print(f'{sum(ok)}/{len(ok)} passed'); sys.exit(0 if all(ok) else 1)
