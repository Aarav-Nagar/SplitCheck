"""Run with python tests/stress.py from this checkout."""
import csv
import os
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': '4215'}, stdout=subprocess.PIPE)
try:
    with sync_playwright() as playwright:
        exe = Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
        browser = playwright.chromium.launch(**({'executable_path': str(exe)} if exe.exists() else {}))
        page = browser.new_page(viewport={'width': 320, 'height': 850})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:4215/stress.html')

        # Opens on the lone win. The ruling stays hidden until the reader makes a call.
        opening = page.text_content('#read')
        expect(page.locator('#answer')).to_be_hidden()
        rulings = {'hold': 'Withhold it', 'dates': 'only with the dates', 'count': 'with the count'}
        for n, right in enumerate(rulings, 1):
            page.click(f'#claims button:nth-child({n})')
            expect(page.locator('#answer')).to_be_hidden()
            for choice in rulings:
                page.click(f'[data-call={choice}]')
                expect(page.locator('#ruling')).to_contain_text(rulings[right])
                expect(page.locator('#ruling')).to_contain_text('Same as ours' if choice == right else 'We disagree')
            assert page.locator('#runs i').count() == 11
            if right == 'dates':
                expect(page.locator('#ruling')).to_contain_text('Our publication rule requires 95%')
            if right == 'count':
                expect(page.locator('#ruling')).to_contain_text('These windows share market dates.')
        page.click('#rare')
        assert page.text_content('#read') == opening
        page.click('[data-call=hold]')
        expect(page.locator('#counts')).to_contain_text('MPS leads in 1, the neural network in 300,')
        expect(page.locator('#nearest')).to_contain_text('earlier')
        expect(page.locator('#nearCounts')).to_contain_text('lead flips 1 trading day')
        original = page.url
        initial = int(page.input_value('#start'))
        page.click('#tryShift')
        assert int(page.input_value('#start')) == initial - 1
        assert 'days=956' in page.url and page.url != original
        assert page.locator('#share').evaluate('a=>a.href') == page.url
        expect(page.locator('#tryShift')).to_contain_text('Back to')
        page.click('#tryShift')
        assert page.url == original and page.inner_text('#date') in original
        assert page.text_content('#read') == opening
        expect(page.locator('#verdict')).to_contain_text('1 of 301')
        deltas = [float(line.split()[-1]) for line in page.text_content('#omissions').splitlines()]
        assert [line.split()[2] for line in page.text_content('#omissions').splitlines()] == [str(n) for n in range(10)]
        assert len(deltas)==10 and min(deltas)<0<max(deltas)
        assert f'{sum(d>0 for d in deltas)} of 10' in page.inner_text('#verdict')
        print(page.inner_text('#verdict'), page.inner_text('#nearest'))
        page.select_option('#floor','0.05')
        expect(page.locator('#verdict')).to_contain_text('Withhold')
        expect(page.locator('#nearest')).to_be_empty()
        expect(page.locator('#material')).to_contain_text('too small')
        expected = page.inner_text('#read')
        page.reload()
        expect(page.locator('#length')).to_have_value('956')
        assert page.inner_text('#read') == expected
        expect(page.locator('#floor')).to_have_value('0.05')
        for length in [956, 63, 126, 252]:
            page.select_option('#length', str(length))
            with page.expect_download() as download:
                page.click('#export')
            with download.value.path().open() as stream:
                rows = list(csv.DictReader(stream))
            assert len(rows) == 1257 - length
            assert all(row['minimum_gap']=='0.05' for row in rows)
            chosen, = [i for i, row in enumerate(rows) if row['marker'] == 'selected']
            assert rows[chosen]['from'] == page.inner_text('#date')
            assert all(int(row['mps_pair_wins']) + int(row['ann_pair_wins']) <= 10 for row in rows)
            gaps = [float(row['mean_sharpe_mps_minus_ann']) for row in rows]
            other = [i for i,d in enumerate(gaps) if abs(d)>=0.05 and abs(gaps[chosen])>=0.05 and gaps[chosen]*d<0]
            marked = [i for i,row in enumerate(rows) if row['closest_counterexample']=='1']
            assert marked == ([min(other,key=lambda i:abs(i-chosen))] if other else [])
            local = [i for i in range(len(rows)) if 0 < abs(i-chosen) <= 5]
            counts = [sum(gaps[i] >= .05 for i in local), sum(gaps[i] <= -.05 for i in local)]
            report = page.inner_text('#nearCounts')
            assert f'Of {len(local)} other starts' in report
            assert f'leads on {counts[0]},' in report
            assert f'on {counts[1]}, and {len(local)-sum(counts)} have no qualifying lead' in report
            first = next((i for i in range(chosen + 1, len(rows)) if gaps[chosen] * gaps[i] < 0), None)
            assert [i for i, row in enumerate(rows) if row['marker'] == 'first_reversal'] == ([] if first is None else [first])

        # Verify block bootstrap CI, split-half reversal note, and Base FinRL baseline switch
        page.goto('http://127.0.0.1:4215/stress.html')
        expect(page.locator('#robust')).to_contain_text('21-day block bootstrap 95% CI')
        expect(page.locator('#robust')).to_contain_text('adjusted p=')
        expect(page.locator('#robust')).to_contain_text('Simpson reversal: both halves favor the opposite model')
        page.select_option('#pairMode', 'mps-base')
        expect(page.locator('#downLabel')).to_contain_text('Base FinRL ahead')

        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errors, errors
        browser.close()
        print('PASS', Path(__file__).stem)
finally:
    server.terminate()
    server.wait(timeout=10)
