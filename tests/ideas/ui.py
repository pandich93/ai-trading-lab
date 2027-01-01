#!/usr/bin/env python3
"""«Проверенные идеи» in the browser (MOCK data): python3 tests/ideas/ui.py [--chrome PATH] [--shots DIR]
The rail button and #ideas, search, status filter, numbers and status per test, edit, delete, EN and UZ, the narrow window."""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
CHROME, SHOTS = arg('--chrome', '/usr/bin/google-chrome'), arg('--shots')
PORT = 39800 + int(time.time()) % 60
ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print(('✓' if cond else '✗'), name, '—', msg)
T = lambda s, tf, **k: {'symbol': s, 'tf': tf, 'from': '2020', 'to': '2026-12', 'n': 500, 'v': 0.01, 'lo': -0.1, 'hi': 0.12, 'unit': 'R', **k}
SEED = [{'id': 'lon', 'name': 'Пробой Лондона', 'rule': 'закрытие за диапазоном', 'words': ['london breakout'], 'at': '2026-12-22', 'source': 'отчёт', 'tests': [T('XAUUSDm', '15m', nMax=900, note='заметка'), T('GBPUSDm', '15m', note='Сделок у центра региона ≥ 30 (для решения ≥ 100); своя заметка'), T('EURUSDm', '15m')]},
        {'id': 'sq', 'name': '<b>Squeeze</b>', 'rule': 'r', 'words': [], 'at': '2026-12-25', 'tests': [T('XAUUSDm', '1h', n=196, v=0.41, pf=1.68, held={'n': 98, 'v': 2.12, 'unit': 'PF', 'ok': True})]},
        {'id': 'few', 'name': 'Silver Bullet', 'rule': 'r', 'words': [], 'at': '2026-12-20', 'tests': [T('XAUUSDm', '5m', n=81, rand=12)]}]
home = tempfile.mkdtemp(); os.makedirs(home + '/data'); json.dump({'v': 1, 'ideas': SEED}, open(home + '/data/ideas.json', 'w'))
srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': '/bin/false', 'CLAUDE_BIN': '/bin/false'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
U = f'http://127.0.0.1:{PORT}'
async def main():
    for _ in range(60):
        try: urllib.request.urlopen(U + '/api/config'); break
        except Exception: time.sleep(0.3)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        async def page(lang='ru', w=1440, h=900, hash=''):
            c = await b.new_context(viewport={'width': w, 'height': h}, locale='ru-RU')
            await c.add_init_script(f"localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.onboard', 'done'); localStorage.setItem('ql.lang', '{lang}')")
            g = await c.new_page(); g.errs = []; g.on('pageerror', lambda e: g.errs.append(str(e))); await g.goto(U + '/' + hash); await g.wait_for_timeout(2200); return g
        g, en, uz, nar = await asyncio.gather(page(), page('en', hash='#ideas'), page('uz', hash='#ideas'), page('ru', 700, 720, '#ideas'))
        fits = await g.evaluate("(() => { const n = document.getElementById('navRail'); return n.scrollHeight <= n.clientHeight + 1; })()"); check('the rail with the new button fits 900 px', fits)
        await g.click('[data-nav="ideas"]'); await g.wait_for_selector('.ti-dlg .jr-it')
        txt = lambda pg, s: pg.evaluate("s => (document.querySelector(s) || {}).innerText || ''", s)
        names = await g.evaluate("[...document.querySelectorAll('.ti-dlg .jr-t')].map(e => e.textContent)")
        check('all records, newest first, markup in a name is plain text', names == ['<b>Squeeze</b>', 'Пробой Лондона', 'Silver Bullet'], str(names))
        v = await txt(g, '#tiView'); check('held-out numbers and status', 'прошла закрытую часть' in v and '98 · PF 2.12' in v and 'PF 1.68' in v and '196' in v)
        await g.fill('#tiQ', 'eurusd'); names = await g.evaluate("[...document.querySelectorAll('.ti-dlg .jr-t')].map(e => e.textContent)"); v = await txt(g, '#tiView')
        check('search by market', names == ['Пробой Лондона'] and '500–900' in v and '[-0.1, +0.12] 95%' in v and 'нет перевеса' in v and 'заметка' in v, str(names))
        if SHOTS: await g.screenshot(path=f'{SHOTS}/ideas_ru.png')
        await g.fill('#tiQ', ''); await g.click('.ti-chip[data-s="few"]'); names = await g.evaluate("[...document.querySelectorAll('.ti-dlg .jr-t')].map(e => e.textContent)")
        check('filter by status', names == ['Silver Bullet'] and 'случайные входы не хуже' in await txt(g, '#tiView'), str(names))
        await g.click('.ti-chip[data-s=""]'); await g.click('.ti-dlg .jr-it[data-id="lon"]')
        check('Save appears only after an edit', await g.evaluate("document.getElementById('tiSave').classList.contains('hidden')"))
        await g.fill('[data-k="reason"]', 'новая причина'); await g.click('#tiSave'); await g.wait_for_timeout(300)
        d = json.load(open(home + '/data/ideas.json'))['ideas']; check('edit is saved, numbers untouched', next(x for x in d if x['id'] == 'lon')['reason'] == 'новая причина' and len(next(x for x in d if x['id'] == 'lon')['tests']) == 3)
        await g.click('.ti-dlg .jr-it[data-id="few"]'); await g.click('#tiDel'); one = len(json.load(open(home + '/data/ideas.json'))['ideas']); await g.click('#tiDel'); await g.wait_for_timeout(300)
        check('delete asks once more, then removes', one == 3 and len(json.load(open(home + '/data/ideas.json'))['ideas']) == 2)
        await g.keyboard.press('Escape'); check('Esc closes', not await g.query_selector('.ti-dlg'))
        import re
        for lang, pg, want in (('EN', en, 'no edge'), ('UZ', uz, "ustunlik yo'q")):
            t = await pg.evaluate("(() => { const d = document.querySelector('.ti-dlg').cloneNode(true); d.querySelectorAll('[data-noi18n],textarea,input').forEach(e => e.remove()); return d.textContent; })()")
            left = re.findall('[А-Яа-яё]+', t); check(f'{lang}: nothing left in Russian', want in t and not left, ' '.join(left[:8]))
        if SHOTS: await en.screenshot(path=f'{SHOTS}/ideas_en.png'); await nar.screenshot(path=f'{SHOTS}/ideas_700.png')
        over = await nar.evaluate("(() => { const d = document.querySelector('.ti-dlg').getBoundingClientRect(); return d.right <= innerWidth + 1 && d.left >= 0 && document.getElementById('tiView').getBoundingClientRect().width > 300; })()"); check('700 px window: inside the screen, readable', over)
        for lang, pg, want in (('EN', en, 'Trades at region centre'), ('UZ', uz, 'Hudud markazida')):
            await pg.click('.ti-dlg .jr-it[data-id="lon"]'); await pg.wait_for_timeout(300)
            t = await pg.evaluate("[...document.querySelectorAll('.ti-dlg .ti-note')].map(e => e.textContent).join('|')")
            check(f'{lang}: the reason line the validator wrote is translated, own words stay', want in t and 'Сделок' not in t and 'своя заметка' in t, t[:90])
        await nar.click('.ti-dlg .jr-it[data-id="lon"]'); await nar.wait_for_timeout(300)
        gap = await nar.evaluate("(() => { const f = document.querySelector('.ti-dlg .ind-f').getBoundingClientRect(), v = document.querySelector('.ti-dlg .jr-view').getBoundingClientRect(); return [Math.round(v.bottom), Math.round(f.top)]; })()")
        check('700 px window: the record ends above the footer, no text on text', gap[0] <= gap[1] + 1, str(gap))
        errs = g.errs + en.errs + uz.errs + nar.errs; check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
try: asyncio.run(main())
except Exception as e: check('test ran', False, repr(e)[:300])
finally: srv.kill()
print(f'\n{sum(ok)}/{len(ok)} passed'); sys.exit(0 if all(ok) else 1)
