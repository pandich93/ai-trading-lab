#!/usr/bin/env python3
"""Auto-search on the phone page at 390 px (MOCK data): python3 tests/search/phone.py [--shots DIR]
Sign-in by code → Panda → the magnifier → new search → the plan fits the screen → a search runs on the PC → the result opens on the chart."""
import asyncio, os, subprocess, sys, tempfile, time, urllib.request, json
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else ''
PORT = 38200 + int(time.time()) % 90; MP = PORT + 100; rows = []
def check(name, ok, msg=''):
    rows.append(bool(ok)); print(('✓' if ok else '✗'), name, '—', str(msg)[:300], flush=True)
WIDE = "(() => { const w = innerWidth; return [...document.querySelectorAll('%s *')].filter(e => e.offsetParent && !e.closest('table,svg') && e.getBoundingClientRect().right > w + 1).slice(0, 3).map(e => e.outerHTML.slice(0, 90)).join(' || '); })()"
SMALL = "[...document.querySelectorAll('%s button')].filter(b => b.offsetParent).filter(b => { const r = b.getBoundingClientRect(); return r.height < 40 || r.width < 40; }).map(b => b.outerHTML.slice(0, 80)).join(' || ')"
def call(p, b=None):
    r = urllib.request.Request(f'http://127.0.0.1:{PORT}{p}', data=None if b is None else json.dumps(b).encode(), headers={'content-type': 'application/json'}); return json.load(urllib.request.urlopen(r))
async def main():
    env = {**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(MP), 'QL_HOME': tempfile.mkdtemp(), 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': os.path.join(HERE, 'fake-claude-search.sh')}
    srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try: call('/api/config'); break
            except Exception: time.sleep(0.3)
        call('/api/mobile/enable', {}); code = call('/api/mobile/code', {})['code']['value']
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ru-RU', service_workers='block'); ctx.set_default_timeout(12000)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            shot = lambda n: pg.screenshot(path=os.path.join(SHOTS, n + '.png')) if SHOTS else asyncio.sleep(0)
            await pg.goto(f'http://127.0.0.1:{MP}/'); await pg.wait_for_selector('#login:not(.hidden)'); await pg.wait_for_timeout(5500)
            check('before the sign-in the search page asks for nothing it cannot have', not errs, errs)
            await pg.fill('#code', code); await pg.click('#loginForm button'); await pg.wait_for_selector('#app:not(.hidden)')
            await pg.click('[data-tab="panda"]'); await pg.click('#srBtn'); await pg.wait_for_selector('#srNew'); await shot('list')
            await pg.click('#srNew'); await pg.wait_for_selector('#srGo'); await pg.wait_for_timeout(700); await shot('plan1')
            check('the plan fits 390 px', await pg.evaluate(WIDE % '#modal') == '', await pg.evaluate(WIDE % '#modal'))
            check('every button is big enough for a finger', await pg.evaluate(SMALL % '#modal') == '', await pg.evaluate(SMALL % '#modal'))
            await pg.locator('.sr-crit-h').scroll_into_view_if_needed(); await pg.evaluate("document.getElementById('modalBox').scrollBy(0, 500)"); await shot('plan2')
            await pg.fill('#srFind', 'недел'); await pg.check('.sr-crit input[data-k="perWeek"]'); await pg.locator('#srFind').scroll_into_view_if_needed(); await shot('find')
            check('criteria groups and the search fit 390 px, buttons fit a finger', await pg.evaluate(WIDE % '#modal') == '' and await pg.evaluate(SMALL % '#modal') == '' and await pg.evaluate("document.querySelector('#srOn .sr-crit:last-child').dataset.c") == 'perWeek', await pg.evaluate(WIDE % '#modal') + await pg.evaluate(SMALL % '#modal'))
            await pg.uncheck('.sr-crit input[data-k="perWeek"]'); await pg.fill('#srFind', '')
            await pg.fill('#srTask', 'planted edge'); await pg.fill('#srCross', 'ETHUSDT')
            for k in ('trades', 'top1'): await pg.fill(f'input[data-v="{k}"]', {'trades': '15', 'top1': '50'}[k])
            await pg.fill('input[data-h="trades"]', '10'); await pg.uncheck('.sr-crit input[data-k="ddPct"]')
            await pg.evaluate("document.getElementById('srBars').value = 5000"); await pg.click('#srGo'); await pg.wait_for_selector('#srPanel:not(.hidden) .sr-stats'); await shot('run')
            for _ in range(120):
                t = await pg.inner_text('#srBody .sr-hint b')
                if 'закончен' in t or 'ошибка' in t: break
                await pg.wait_for_timeout(1000)
            await pg.wait_for_timeout(5500); body = await pg.inner_text('#srBody')
            check('a search started from the phone finds the planted edge', 'закончен' in t and 'Доказана' in body, body[:200].replace('\n', ' '))
            check('the result fits 390 px', await pg.evaluate(WIDE % '#srPanel') == '', await pg.evaluate(WIDE % '#srPanel')); await shot('done')
            await pg.locator('.sr-pf').scroll_into_view_if_needed(); await pg.locator('.sr-pf g[data-i]').last.click(); check('a tap on the chart tells the numbers', '→' in await pg.inner_text('#srPfInfo'), await pg.inner_text('#srPfInfo')); await shot('chart')
            await pg.locator('.sr-card').scroll_into_view_if_needed(); await shot('card')
            await pg.click('.sr-rep'); await pg.wait_for_selector('.vd-dlg'); await pg.wait_for_timeout(500); check('the full report opens above it', await pg.evaluate("(() => { const r = document.querySelector('.vd-dlg').getBoundingClientRect(), e = document.elementFromPoint(195, 400); return !!(e && e.closest('.vd-dlg')) && r.width >= 380; })()")); await shot('report')
            await pg.locator('.vd-dlg .ind-x').first.click(); await pg.click('.sr-add'); await pg.wait_for_timeout(2500)
            check('«На график» shows it on the chart screen', not await pg.evaluate("document.getElementById('scChart').classList.contains('hidden')") and 'Edge' in await pg.inner_text('#legend'), await pg.inner_text('#legend')); await shot('onchart')
            check('no page errors', not errs, errs); await b.close()
    finally: srv.kill()
    print(f'\n{sum(rows)}/{len(rows)} passed'); sys.exit(0 if all(rows) else 1)
asyncio.run(main())
