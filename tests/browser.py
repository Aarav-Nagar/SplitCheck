"""Browser checks. Run with Playwright installed: python tests/browser.py [screenshot folder]."""
import csv
import io
import os
import pathlib
import subprocess
import sys
import tempfile
import urllib.request
import time

from playwright.sync_api import expect, sync_playwright

root = pathlib.Path(__file__).resolve().parents[1]
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp())
out.mkdir(parents=True, exist_ok=True)
port = os.environ.get('PORT', '4198')
url = f'http://127.0.0.1:{port}/'
server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL)


def launch(p):
    exe = pathlib.Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
    return p.chromium.launch(**({'executable_path': str(exe)} if exe.exists() else {}))


def ready(page):
    expect(page.locator('#busy')).to_be_hidden(timeout=60000)
    page.evaluate('document.fonts.ready')
    expect(page.locator('#winner')).to_contain_text('ahead')


def point(page, start, end):
    """Screen position of the window from day `start` to day `end`."""
    return page.evaluate('''([s, e]) => { const r = document.querySelector('#map').getBoundingClientRect();
        return {x: r.x + X(s), y: r.y + Y(e)}; }''', [start, end])


def window(page):
    page.wait_for_timeout(80)  # one animation frame
    return page.evaluate('[start, end]')


def layout_ok(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
    small = page.evaluate('''() => [...document.querySelectorAll('body *')].filter(e =>
        e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
        && !e.closest('.hidden, .skip') && parseFloat(getComputedStyle(e).fontSize) < 14).map(e => e.tagName + ' ' + e.textContent)''')
    assert not small, small


def watch(page, errors, outside):
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('request', lambda r: None if r.url.startswith((url, 'data:', 'blob:', 'file:')) else outside.append(r.url))


try:
    for _ in range(50):
        try:
            urllib.request.urlopen(url, timeout=1)
            break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as p:
        browser = launch(p)
        errors, outside = [], []
        for width, height in [(1440, 900), (820, 1100), (390, 844)]:
            context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=width < 900,
                                          is_mobile=width < 500, accept_downloads=True)
            page = context.new_page()
            watch(page, errors, outside)
            page.goto(url)
            ready(page)
            page.wait_for_timeout(800)
            page.screenshot(path=out / f'first-{width}x{height}.png')
            layout_ok(page)
            expect(page.locator('#winner')).to_contain_text('Neural network signal ahead by 0.037')
            expect(page.locator('#agree')).to_contain_text('7 of 10')

            # The 2019 mark flips the winner.
            page.get_by_role('button', name='2019', exact=True).click()
            assert window(page) == [0, 251]
            expect(page.locator('#winner')).to_contain_text('MPS signal ahead by 0.0048')
            expect(page.locator('#agree')).to_contain_text('4 of 10')

            # Pointer drag across the map.
            page.evaluate('scrollTo(0, 0)')
            page.locator('#map').scroll_into_view_if_needed()
            a, b = point(page, 100, 700), point(page, 500, 900)
            if width >= 900:
                page.mouse.move(a['x'], a['y'])
                page.mouse.down()
                page.mouse.move(b['x'], b['y'], steps=8)
                page.mouse.up()
            else:
                session = context.new_cdp_session(page)
                scroll = page.evaluate('scrollY')
                session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [a]})
                for i in range(1, 9):
                    spot = {k: a[k] + (b[k] - a[k]) * i / 8 for k in 'xy'}
                    session.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [spot]})
                session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
                assert page.evaluate('scrollY') == scroll, 'dragging the map scrolled the page'
            got = window(page)
            assert abs(got[0] - 500) <= 6 and abs(got[1] - 900) <= 6, got

            # A tap below the diagonal still gives the shortest valid window.
            low = point(page, 700, 640)
            (page.mouse.click if width >= 900 else page.touchscreen.tap)(low['x'] - 4, low['y'] - 4)
            got = window(page)
            assert got[1] - got[0] >= 21, got

            # Arrow keys, with Shift for a month.
            page.get_by_role('button', name='Full period').click()
            page.locator('#hit').focus()
            for key in ['ArrowRight', 'Shift+ArrowRight', 'ArrowDown']:
                page.keyboard.press(key)
            assert window(page) == [22, 1255]
            page.locator('#from').focus()
            page.keyboard.press('ArrowRight')
            assert window(page) == [23, 1255]

            # URL state survives a reload, and nonsense is ignored.
            page.wait_for_timeout(400)
            shared = page.url
            assert '#from=2019-02-' in shared and '&to=2023-12-27' in shared, shared
            page.reload()
            ready(page)
            assert window(page) == [23, 1255]
            page.goto(url + '#from=nope&to=2019-01-03&claim=%3Cimg%3E')
            page.reload()
            ready(page)
            assert window(page) == [0, 1256]

            # In-page links scroll without dropping the shared window.
            page.get_by_role('button', name='2019', exact=True).click()
            page.wait_for_timeout(400)
            page.get_by_role('link', name='How it works').click()
            page.reload()
            ready(page)
            assert window(page) == [0, 251]

            # Export: 30 rows matching what is on screen.
            page.get_by_role('button', name='2019', exact=True).click()
            window(page)
            with page.expect_download() as waiting:
                page.click('#download')
            download = waiting.value
            assert download.suggested_filename == 'splitcheck-2019-01-02-2019-12-31.csv'
            rows = list(csv.DictReader(io.StringIO(pathlib.Path(download.path()).read_text())))
            assert len(rows) == 30
            mean = lambda model: sum(float(r['sharpe']) for r in rows if r['model'] == model) / 10
            assert round(mean('MPS') - mean('ANN'), 4) == 0.0048

            # Make it say what you want.
            page.click('#choose button[data-side=mps]')
            assert window(page) == [300, 1256]
            for text in ['956 trading days', '0.0001', '300 of them (99.7%)', '3 of 10 training runs', 'not probabilities']:
                expect(page.locator('#story')).to_contain_text(text)
            page.wait_for_timeout(400)
            assert 'claim=mps' in page.url
            page.screenshot(path=out / f'cherry-{width}x{height}.png')
            layout_ok(page)
            page.click('#choose button[data-side=ann]')
            assert window(page) == [0, 1256]
            expect(page.locator('#story')).to_contain_text('Only one window is this long')
            page.locator('#to').focus()
            page.keyboard.press('ArrowLeft')
            expect(page.locator('#story')).to_be_hidden()

            if width == 1440:
                # Your own two columns, then bad files.
                body = 'day,alpha,beta\n' + ''.join(
                    f'{i},{100 + i + (i % 7)},{100 + i + (i % 5) * 2}\n' for i in range(120))
                page.set_input_files('#file', {'name': 'a.csv', 'mimeType': 'text/csv', 'buffer': body.encode()})
                expect(page.locator('#fileSays')).to_contain_text('Loaded 120 days')
                window(page)
                assert any(name in page.inner_text('#winner') for name in ('alpha', 'beta'))
                expect(page.locator('#seeds')).to_be_hidden()
                page.screenshot(path=out / 'own-data.png')
                evil = 'x,"<img src=x onerror=alert(1)>"\n' + '1,2\n2,3\n' * 30
                page.set_input_files('#file', {'name': 'e.csv', 'mimeType': 'text/csv', 'buffer': evil.encode()})
                expect(page.locator('#fileSays')).to_contain_text('Loaded 60 days')
                assert page.locator('main img:not(#ghost)').count() == 0
                page.set_input_files('#file', {'name': 'b.csv', 'mimeType': 'text/csv', 'buffer': b'a,b\n1,2\n'})
                expect(page.locator('#fileSays')).to_contain_text('At least 40')
                page.click('#sample')
                expect(page.locator('#fileSays')).to_contain_text('Loaded a sample')
                expect(page.locator('#back')).to_be_visible()
                page.click('#back')
                expect(page.locator('#winner')).to_contain_text('by 0.037')
            context.close()

        # On laptop screens the headline must not cover the map or its labels.
        for width, height in [(1101, 700), (1280, 720), (1366, 768), (1440, 780), (1920, 1080)]:
            page = browser.new_page(viewport={'width': width, 'height': height})
            watch(page, errors, outside)
            page.goto(url)
            ready(page)
            page.wait_for_timeout(200)
            clash = page.evaluate('''() => { const t = document.querySelector('.title').getBoundingClientRect();
                const hits = [...document.querySelectorAll('#overlay text')].filter(e => { const b = e.getBoundingClientRect();
                  return b.right > t.left && b.left < t.right && b.bottom > t.top && b.top < t.bottom; }).map(e => e.textContent);
                const m = document.querySelector('#map').getBoundingClientRect(), r = document.querySelector('#paint').getBoundingClientRect();
                if (t.bottom > r.top && t.top < r.bottom && t.top < r.bottom - r.height * (t.left - r.left) / r.width) hits.push('diagonal');
                return hits; }''')
            assert not clash, (width, height, clash)
            layout_ok(page)
            page.close()

        # No entrance under reduced motion.
        context = browser.new_context(reduced_motion='reduce')
        page = context.new_page()
        watch(page, errors, outside)
        page.goto(url)
        ready(page)
        assert page.evaluate('getComputedStyle(document.querySelector("#paint")).animationName') == 'none'
        context.close()

        # Straight from disk, with the worker still doing the work.
        page = browser.new_page()
        watch(page, errors, outside)
        page.goto((root / 'docs/index.html').as_uri())
        ready(page)
        expect(page.locator('#live')).to_contain_text('764,466 windows')
        assert page.evaluate('[...document.fonts].some(f => f.family === "Archivo" && f.status === "loaded")')
        print(page.inner_text('#live'), '(from disk)')
        browser.close()
        assert not errors, errors
        assert not outside, outside
    print('browser checks passed; screenshots in', out)
finally:
    server.terminate()
