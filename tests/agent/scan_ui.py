#!/usr/bin/env python3
"""The scanner in the browser (MOCK data): python3 tests/agent/scan_ui.py [--shots DIR]
The «Сканер» task, the signals card (live and after a reload), the drawings on the chart, the same card on the phone page."""
import asyncio, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else ''
PORT = 39760 + int(time.time()) % 9; U = f'http://127.0.0.1:{PORT}'; ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print('✓' if cond else '✗', name, '—', msg)
srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(PORT + 40), 'QL_HOME': tempfile.mkdtemp(), 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': os.path.join(HERE, 'fake-claude-scan.sh')}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
async def main():
    for _ in range(60):
        try: urllib.request.urlopen(U + '/api/config'); break
        except Exception: time.sleep(0.3)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='ru-RU')
        await ctx.add_init_script("localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.onboard', 'done')")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(U + '/'); await pg.wait_for_timeout(2500)
        await pg.click('[data-task="scan"]'); await pg.wait_for_timeout(300)
        check('task «Сканер» with examples', 'Просканируй график' in await pg.inner_text('#chatPanel'))
        await pg.fill('#prompt', 'просканируй'); await pg.click('#sendBtn'); await pg.wait_for_selector('.msg-stats', timeout=60000)
        info = "(() => { const c = [...document.querySelectorAll('.scan-card')]; return { n: c.length, tfs: c[0] ? c[0].querySelectorAll('.sc-tf').length : 0, th: c[0] && c[0].querySelector('.sc-b') ? c[0].querySelector('.sc-b').textContent.replace(/[0-9.]+/g, '').trim().split(/\\s+/) : [], rows: c[0] ? c[0].querySelectorAll('.sc-row').length : 0, note: c[0] ? c[0].querySelector('.sc-note').textContent : '', wide: c.some(x => x.scrollWidth > x.clientWidth + 1) }; })()"
        c = await pg.evaluate(info)
        check('cards: three timeframes, the signals table or «сетапов нет», the warning line', c['n'] == 5 and c['tfs'] == 3 and (c['rows'] < 1 or c['th'] == ['Вход', 'Стоп', 'Цель']) and 'не совет' in c['note'] and not c['wide'], str(c))
        fu = await pg.evaluate("(() => { const el = QLJournal.scanCard({ scan: { symbol: 'XAUUSDm', frames: [{ tf: '15m', trend: 'up', setups: [{ scout: 'hcs', name: 'HCS', family: 'fu', fu: true, side: 'short', entry: 3601.75, sl: 3603, tp: 3599.25, state: 'new' }] }] } }); return el.querySelector('.sc-row').innerText; })()")
        check('an FU-method row: HCS, limit at 50% of the wick, «перевес не доказан»', 'HCS' in fu and 'FU' in fu and '3601.75' in fu and 'Лимит на 50% фитиля' in fu and 'перевес не доказан' in fu and 'История за год' not in fu, fu.replace('\n', ' / ')[:160])
        n = await pg.evaluate("window.QLDraw ? QLDraw.list().filter(d => d.style && d.style.agent).length : -2")
        check('the drawings of Panda are on the chart', n > 0, str(n))
        if SHOTS: await pg.evaluate("document.querySelector('.scan-card').scrollIntoView()"); await pg.screenshot(path=f'{SHOTS}/scan.png')
        await pg.wait_for_timeout(1800); await pg.reload(); await pg.wait_for_timeout(2500)
        check('the cards are there after a reload', await pg.evaluate("document.querySelectorAll('.scan-card').length") == 5)
        await pg.click('#settingsBtn'); await pg.click('[data-mob="enable"]'); await pg.click('[data-mob="code"]'); code = (await pg.inner_text('.st-code')).replace(' ', '')
        m = await (await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, locale='ru-RU', service_workers='block')).new_page(); m.on('pageerror', lambda e: errs.append('phone: ' + str(e)))
        await m.goto(f'http://127.0.0.1:{PORT + 40}/'); await m.fill('#code', code); await m.click('#loginForm button'); await m.wait_for_selector('#app:not(.hidden)'); await m.wait_for_timeout(1500)
        await m.click('[data-tab="panda"]'); await m.fill('#prompt', 'просканируй'); await m.click('#sendBtn'); await m.wait_for_selector('.scan-card', timeout=60000); await m.wait_for_timeout(1500)
        over = await m.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
        check('phone: the card fits 390 px', not over and await m.evaluate("getComputedStyle(document.querySelector('.scan-card .sc-row') || document.querySelector('.scan-card')).fontSize") != '', str(over))
        if SHOTS: await m.screenshot(path=f'{SHOTS}/scan_phone.png')
        check('no page errors', not errs, str(errs[:3]))
        await b.close()
try: asyncio.run(main())
except Exception as e: check('test ran', False, repr(e)[:600])
finally: srv.kill()
print(f'\n{sum(ok)}/{len(ok)} passed'); sys.exit(0 if all(ok) else 1)
