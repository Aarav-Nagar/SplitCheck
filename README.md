# SplitCheck

**[Interactive test](https://aarav-nagar.github.io/SplitCheck/stress.html)** · Three true headlines from one experiment. Move the dates, compare against Base FinRL as well as ANN, check the 21-day block bootstrap 95% CI, White's Reality Check data-snooping p-value, split-half out-of-sample stability, and the ten runs, then decide whether to withhold it, print it with its dates, or print it with the win count. Added December 28 with OpenAI Codex.

**Pick the right dates and the losing model can look like the winner. SplitCheck shows how.**

[**Open the site**](https://aarav-nagar.github.io/SplitCheck/) · [Watch the 2:31 demo](https://youtu.be/E-s-AH3_2eI) · [Full details](DETAILS.md)

![A map of every date window, colored by which model wins](docs/screenshot.png)

## What it does

Two trading models were tested on the same five years of market data. Over all five years, model A does slightly better. But if you only show certain dates, model B "wins". Better here means a higher Sharpe ratio, which compares the return with how bumpy the ride was.

SplitCheck draws every possible date window on one map, 764,466 of them. Orange means A did better, blue means B did better, and pale means nearly tied.

- **Drag across the map** to see who wins in any window.
- **Pick a winner** and it finds the longest window that backs that model, writes the misleading headline, and lists what the headline leaves out.
- **Load your own CSV** of two sets of daily prices or account values. It stays in your browser.

## What it found

- Model B wins in about 1 of every 5 windows, even though it loses over the full five years.
- The longest window where B wins is 956 trading days, but 300 of the 301 windows of that same length say the opposite.
- The full five-year gap is too small to say either model is really better.

A is a small neural network signal. B is a signal from a method borrowed from quantum physics (a matrix product state). Each was trained ten times. A third, plain version was also trained ten times but is not on the map.

## Run it on your computer

You need Node.js 20 or newer. There is nothing to install.

```sh
npm start      # open http://127.0.0.1:4197
npm test
```

You can also open `docs/index.html` directly, even offline.

## Good to know

- This is one stretch of one market. The shares describe this data and are not odds for the future.
- Nothing here is investment advice.
- The method, exact checks and speed test are in [DETAILS.md](DETAILS.md).

## Credits

The 30 training runs come from Aarav Nagar's earlier study, [QINN-FinRL-Evaluation](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation). **AI help:** OpenAI Codex wrote the first audit and scoring code, Antigravity helped publish it, and Claude Code did the redesign, at Aarav's request. Code: [MIT](LICENSE). Font: Archivo, SIL Open Font License.
