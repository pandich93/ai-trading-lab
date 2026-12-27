#!/usr/bin/env python3
"""Internet for Panda in the browser (MOCK data): python3 tests/agent/web_ui.py [--shots DIR]
The «Из интернета» task, the sources card (live, after a reload, on the phone page), page text shown as text, the switch in Settings."""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else ''
PORT = 39850 + int(time.time()) % 9; U = f'http://127.0.0.1:{PORT}'; ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print('✓' if cond else '✗', name, '—', msg)
home = tempfile.mkdtemp()
srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(PORT + 40), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': os.path.join(HERE, 'fake-claude-web.sh')}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        await pg.click('[data-task="web"]'); await pg.wait_for_timeout(300)
        check('task «Из интернета» with examples', 'золота на M5–M15' in await pg.inner_text('#chatPanel'))
        if SHOTS: await pg.screenshot(path=f'{SHOTS}/task.png')
        await pg.fill('#prompt', 'найди стратегии'); await pg.click('#sendBtn'); await pg.wait_for_timeout(700)
        st = await pg.evaluate("document.querySelector('.msg.status')?.textContent || ''"); check('the status names the page being read', 'Читаю страницу' in st, st)
        await pg.wait_for_selector('.web-card'); await pg.click('.web-card summary')
        async def card(page):
            return await page.evaluate("(() => { const c = document.querySelector('.web-card'); return { t: c.textContent.replace(/\\s+/g, ' '), a: [...c.querySelectorAll('a')].map(a => a.href), b: c.querySelectorAll('.vd-cl b').length }; })()")
        c = await card(pg); check('card: one page read, one not opened, links, no markup from the query', len(c['a']) == 2 and 'Не открылись' in c['t'] and '<b>strategy</b>' in c['t'] and c['b'] == 0, json.dumps(c, ensure_ascii=False))
        if SHOTS: await pg.screenshot(path=f'{SHOTS}/card.png')
        await pg.wait_for_timeout(2000); sid = await pg.evaluate("QLApp.S.sessionId")
        ev = json.load(urllib.request.urlopen(f'{U}/api/journal/{sid}')); check('the journal keeps the sources', '"k": "web"' in json.dumps(ev))
        await pg.reload(); await pg.wait_for_timeout(2500); check('the card is there after a reload', await pg.evaluate("document.querySelectorAll('.web-card').length") == 1)
        await pg.click('#settingsBtn'); await pg.wait_for_selector('#stWeb')
        check('switch on by default', await pg.is_checked('#stWeb')); await pg.click('#stWeb'); await pg.wait_for_timeout(500)
        s = json.load(open(os.path.join(home, 'data', 'settings.json'))); check('switch off is saved', s.get('pandaWeb') is False and not await pg.is_checked('#stWeb'))
        if SHOTS: await pg.locator('#stWeb').scroll_into_view_if_needed(); await pg.screenshot(path=f'{SHOTS}/settings.png')
        js = "!!QLJournal.webCard({ pages: [{ url: 'https://a.b/c', ok: true }] }).querySelector('a') && !QLJournal.webCard({ pages: [{ url: 'javascript:alert(1)', ok: true }] }).querySelector('a')"
        check('only http links become links', await pg.evaluate(js))
        await pg.click('[data-mob="enable"]'); await pg.click('[data-mob="code"]'); code = (await pg.inner_text('.st-code')).replace(' ', '')
        m = await (await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, locale='ru-RU', service_workers='block')).new_page(); m.on('pageerror', lambda e: errs.append('phone: ' + str(e)))
        await m.goto(f'http://127.0.0.1:{PORT + 40}/'); await m.fill('#code', code); await m.click('#loginForm button'); await m.wait_for_selector('#app:not(.hidden)'); await m.wait_for_timeout(1500)
        await m.click('[data-tab="panda"]'); await m.fill('#prompt', 'найди стратегии'); await m.click('#sendBtn'); await m.wait_for_selector('.web-card'); await m.click('.web-card summary')
        c = await card(m); check('phone: the same card', len(c['a']) == 2 and 'Не открылись' in c['t'], c['t'])
        if SHOTS: await m.screenshot(path=f'{SHOTS}/phone.png')
        check('no page errors', not errs, str(errs[:3]))
        await b.close()
try: asyncio.run(main())
except Exception as e: check('test ran', False, repr(e)[:600])
finally: srv.kill()
print(f'\n{sum(ok)}/{len(ok)} passed'); sys.exit(0 if all(ok) else 1)
