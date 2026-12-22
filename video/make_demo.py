"""Record the narrated demo from the local app.

Usage: python video/make_demo.py <output.mp4> [--smoke]
--smoke checks the narration length and records only a few seconds.
Needs Playwright, imageio-ffmpeg, Node and Windows (for the computer voice).
Every spoken number comes from video/numbers.mjs.
"""
import datetime
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parents[1]
out = pathlib.Path(sys.argv[1]).resolve()
smoke = '--smoke' in sys.argv
tmp = pathlib.Path(tempfile.mkdtemp())
ff = imageio_ffmpeg.get_ffmpeg_exe()
n = json.loads(subprocess.run(['node', 'video/numbers.mjs'], cwd=root, check=True, capture_output=True, text=True).stdout)
start = datetime.date.fromisoformat(n['cherryStart'])
cherry_start = f'{start:%B} {start.day}, {start.year}'

LINES = [
    "Two trading programs are the same except for one forecast each gets as a hint. "
    "One forecast comes from a small neural network. The other comes from a matrix product state, a method borrowed from quantum physics. "
    "Which is better? That depends on the dates.",
    f"This map holds every possible test window in five years, {n['windows']:,} of them. Across is the day the test starts. "
    "Up is the day it ends. Yellow means the neural network came out ahead. Blue means the matrix product state did. "
    "Each score is a Sharpe ratio: average return divided by how bumpy the ride was.",
    f"Over the full five years the neural network leads by {n['fullGap']:.3f}. "
    f"Each program was trained ten times, and {n['fullAgree']} of those ten runs agree.",
    f"Now look only at 2019. The lead flips. The matrix product state is ahead by {n['yearGap']:.4f}, "
    f"with only {n['yearAgree']} of the ten runs agreeing.",
    "Drag anywhere on the map, and the account lines, the winner and the ten runs change with you.",
    "Here is the lesson. Pick which side you want to win, and the page finds the longest window that backs you. "
    f"It writes a headline that is true. Over {n['cherrySteps']} trading days, the matrix product state beat the neural network.",
    f"Then it shows what the headline left out. The test starts on {cherry_start}, not at the beginning. "
    f"The lead is {n['cherryGap']:.4f}, which is as good as a tie. Of {n['cherryCount']} windows with exactly this length, "
    f"{n['cherryAgainst']} say the opposite. Only {n['cherryAgree']} of ten runs agree.",
    f"We checked the arithmetic. All {n['checks']} published results from the original study are reproduced. "
    f"In a separate benchmark of {n['paired']:,} comparisons, {n['workers']} workers were {n['speedup']:.1f} times as fast as one, on one laptop.",
    "The windows overlap and come from one stretch of one market. The study's own uncertainty range "
    f"runs from minus {abs(n['low']):.3f} to plus {n['high']:.3f}. That includes zero, so neither forecast is shown to be better. "
    "This is not investment advice.",
    "OpenAI Codex wrote the original scoring code, Antigravity helped publish it, and Claude Code did this redesign, "
    "at Aarav Nagar's request. This voice is computer generated. SplitCheck. Before you believe the winner, check the dates.",
]

ps = ['Add-Type -AssemblyName System.Speech', '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer', '$s.Rate = 1']
for i, text in enumerate(LINES):
    ps += [f"$s.SetOutputToWaveFile('{tmp / f'{i}.wav'}')", "$s.Speak('%s')" % text.replace("'", "''")]
(tmp / 'say.ps1').write_text('\n'.join(ps + ['$s.Dispose()']), encoding='utf-8-sig')
subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(tmp / 'say.ps1')], check=True)


def length(path):
    with wave.open(str(path)) as w:
        return w.getnframes() / w.getframerate()


dur = [length(tmp / f'{i}.wav') + 0.6 for i in range(len(LINES))]
print('narration', round(sum(dur), 1), 's')
assert 125 <= sum(dur) <= 170, 'narration must run 125 to 170 seconds'
scenes = 2 if smoke else len(LINES)
if smoke:
    dur = [3.0] * scenes

port = '4197'
server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL)


def drag(page, path, seconds):
    """Drag the pointer through (start day, end day) points."""
    spots = page.evaluate('p => { const r = document.querySelector("#map").getBoundingClientRect();'
                          ' return p.map(([s, e]) => [r.x + X(s), r.y + Y(e)]); }', path)
    page.mouse.move(*spots[0])
    page.mouse.down()
    steps = int(seconds / (len(spots) - 1) / 0.04)
    for x, y in spots[1:]:
        for i in range(1, steps + 1):
            px, py = page.mouse_at
            page.mouse.move(px + (x - px) / (steps - i + 1), py + (y - py) / (steps - i + 1))
            page.mouse_at = (px + (x - px) / (steps - i + 1), py + (y - py) / (steps - i + 1))
            time.sleep(0.03)
    page.mouse.up()


def trace(page, path, seconds):
    """Drag along a path, starting from its first point."""
    page.mouse_at = tuple(page.evaluate('p => { const r = document.querySelector("#map").getBoundingClientRect();'
                                        ' return [r.x + X(p[0]), r.y + Y(p[1])]; }', path[0]))
    drag(page, path, seconds)


def scroll(page, selector, gap=20):
    page.evaluate('([s, g]) => scrollTo({top: scrollY + document.querySelector(s).getBoundingClientRect().top - g, behavior: "smooth"})',
                  [selector, gap])


try:
    for _ in range(50):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=1)
            break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as p:
        exe = pathlib.Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
        browser = p.chromium.launch(**({'executable_path': str(exe)} if exe.exists() else {}))
        context = browser.new_context(viewport={'width': 1440, 'height': 900}, record_video_dir=str(tmp / 'v'),
                                      record_video_size={'width': 1440, 'height': 900})
        page = context.new_page()
        page.goto(f'http://127.0.0.1:{port}/')
        page.wait_for_selector('#busy', state='hidden')
        began = time.monotonic()
        at = 0.0

        def act(i):
            if i == 0:
                time.sleep(1.5)
                trace(page, [[0, 1256], [300, 1256], [330, 620], [560, 760], [860, 1130], [60, 330]], dur[i] - 4)
            elif i == 1:  # start date across, then end date down, as the words describe them
                time.sleep(dur[i] * 0.2)
                trace(page, [[60, 1100], [850, 1100], [60, 1100], [60, 200], [60, 900]], dur[i] * 0.6)
            elif i == 2:
                page.evaluate('select(0, data.dates.length - 1)')
            elif i == 3:
                page.get_by_role('button', name='2019', exact=True).click()
            elif i == 4:
                page.evaluate('select(0, 251)')
                path = [[60, 330], [330, 620], [560, 760], [430, 1100], [120, 1180]]
                trace(page, path, dur[i] - 2)
            elif i == 5:
                time.sleep(dur[i] / 2)
                page.click('#choose button[data-side=mps]')
            elif i == 6:
                scroll(page, '#claim')
            elif i == 7:
                scroll(page, '#how')
            elif i == 9:
                page.evaluate('select(0, data.dates.length - 1); scrollTo({top: 0, behavior: "smooth"})')

        for i in range(scenes):
            act(i)
            at += dur[i]
            late = time.monotonic() - began - at
            if late > 0.3:
                print('late in', i, round(late, 1))
            time.sleep(max(0, -late))
        raw = page.video.path()
        total = time.monotonic() - began
        context.close()
        browser.close()
finally:
    server.terminate()

inputs = []
for i in range(scenes):
    inputs += ['-i', str(tmp / f'{i}.wav')]
mix = ''.join(f'[{i}]apad=pad_dur=0.6[a{i}];' for i in range(scenes)) + ''.join(f'[a{i}]' for i in range(scenes)) + f'concat=n={scenes}:v=0:a=1[a]'
subprocess.run([ff, '-y', '-loglevel', 'error', *inputs, '-filter_complex', mix, '-map', '[a]', '-ar', '44100', str(tmp / 'all.wav')], check=True)
info = subprocess.run([ff, '-i', raw], capture_output=True, text=True).stderr
h, m, s = re.search(r'Duration: (\d+):(\d+):([\d.]+)', info).groups()
skip = max(0, int(h) * 3600 + int(m) * 60 + float(s) - total)  # recording starts before the page is ready
subprocess.run([ff, '-y', '-loglevel', 'error', '-ss', f'{skip:.2f}', '-i', raw, '-i', str(tmp / 'all.wav'),
                '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
                '-movflags', '+faststart', str(out)], check=True)
print('saved', out, out.stat().st_size)
