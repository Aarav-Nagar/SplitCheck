# SplitCheck: the full details

This is the long version, with the method, test results, sources and limits. The short version is in [README.md](README.md).

SplitCheck shows how the winner of a model comparison depends on the test dates: it maps every window of five years of saved trading results, lets you drag across them, and will write you the cherry-picked headline along with what it leaves out.

[Open it](https://aarav-nagar.github.io/SplitCheck/) · [Watch the 2:31 demo](https://youtu.be/E-s-AH3_2eI) · [Original data](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/tree/49b129a8b2171e96af39aaea71e4a7e07653fd34/results/final) · [Local benchmark](measurement.json)

![The map: across is the start date, up is the end date, colour shows which signal had the higher mean Sharpe ratio](docs/screenshot.png)

OpenAI Codex wrote the original audit and scoring code, Antigravity helped publish it, and Claude Code did this redesign, at Aarav Nagar's request. The 30 runs come from Aarav Nagar's earlier study.

## What you are looking at

A trading agent was trained ten times in each of three setups: plain (Base FinRL), with a forecast from a small artificial neural network (ANN), and with a forecast from a matrix product state (MPS), a method borrowed from quantum physics. A **seed** is one training run with its own random starting conditions. The **Sharpe ratio** is the average daily return divided by how much it varies, scaled to a year.

Each point of the map is one window of at least 21 daily steps (764,466 of them). Across is its start date, up is its end date. Marigold means the neural network signal had the higher Sharpe ratio averaged over the ten seeds, blue (with dots) means the MPS signal did, and pale means nearly tied.

Over the full period the neural network leads by 0.037. In 2019 alone MPS leads by 0.0048. The longest window that lets MPS "win" is 956 trading days with a lead of 0.0001, and 300 of the 301 windows of that length disagree.

**The study's 95% interval for the full-period gap (MPS minus ANN), −0.113 to +0.045, includes zero. Neither signal is shown to be better. Not investment advice.**

## Use it

- Drag or tap the map, drag the two date handles, or focus the map and use the arrow keys (left and right move the start, up and down the end, Shift moves a month).
- Pick which signal you want to win to see the longest window that backs it.
- The address keeps the window, so a link reopens it. The CSV button saves the 30 rows behind it.
- Load your own CSV: two columns of daily account values or prices, optionally with a date column first, 40 to 3,000 rows. It is read in the tab and not uploaded.

`docs/index.html` also opens straight from disk, offline. No sign-in, keys or server, and the page makes no outside requests. Where a browser refuses the background worker, the map is computed on the page itself.

## Reproduce

Node.js 20 or newer, no packages.

```sh
npm test            # engine, map and CSV tests
npm run build       # regenerate docs/snapshot.js, kernel.js and font.css
npm run verify      # tests, then check the generated files are current
npm start           # serve docs/ at http://127.0.0.1:4197/
npm run benchmark -- 5
python tests/browser.py <folder>   # needs Playwright: map, drag, touch, keyboard, links, export, three widths
python video/make_demo.py <out.mp4>  # Windows voice; needs Playwright and imageio-ffmpeg
```

## Method and checks

- The [source tables](data/) are exact copies from the [pinned experiment](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/commit/49b129a8b2171e96af39aaea71e4a7e07653fd34) under its MIT license. The loader checks file hashes, aligned dates and 30 distinct model and seed pairs. The equal-weight reference is excluded.
- All **150** published values (total return, annualized return, annualized volatility, Sharpe and maximum drawdown, ten seeds, three setups) match to an absolute tolerance of 1e−10; the largest error is about 1.6e−15. Trade counts are outside this audit.
- 1,257 account observations, January 2, 2019 to December 28, 2023. Following the [source method](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/blob/49b129a8b2171e96af39aaea71e4a7e07653fd34/run_experiment.py#L789-L865), the first return in each window is zero; Sharpe uses the sample standard deviation, √252 and a zero risk-free rate. Gaps under 1e−12 are ties; a flat series is left unranked.
- [`engine.mjs`](engine.mjs) is the original scoring code, unchanged. [`map.mjs`](map.mjs) keeps the same Welford recurrence per window instead of summing by length. Tests compare it with `score` on 2,000 windows and with `sweep`'s per-seed counts at every length.
- Two counts differ on purpose. By the **ten-seed mean** (the map), MPS leads 148,462 of 764,466 windows. Counting **each seed's comparison** separately (the original sweep), there are 7,644,660 paired comparisons.
- Colour depth grows with the square root of the gap and is full at 0.25, so the small gaps of long windows stay visible.

## Benchmark

On Windows x64, Node 22.19.0, Intel Core 7 240H, [nine alternating warm trials](measurement.json) of the 7,644,660-comparison sweep had medians of 98.384 ms serial and 36.001 ms with five workers (2.73×). Timings include worker messaging and result transfer; they exclude file parsing, worker startup, verification and final aggregation. Serial and parallel results must be identical. This measures the original sweep, not the map in your browser, which reports its own time on the page.

## Limits

Windows overlap heavily and come from ten seeds in one stretch of one market, so shares describe this sample and are not probabilities. Re-scoring other dates does not retrain any agent. Only the original full-period comparison has the stated uncertainty estimate.

## Licence

MIT. The vendored [Archivo](https://github.com/Omnibus-Type/Archivo) font is under the [SIL Open Font License](docs/fonts/OFL.txt).
