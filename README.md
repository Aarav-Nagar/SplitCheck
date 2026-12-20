# SplitCheck

[Open the interactive experiment](https://aarav-nagar.github.io/SplitCheck/) · [Original data](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/tree/49b129a8b2171e96af39aaea71e4a7e07653fd34/results/final) · [Local benchmark](measurement.json)

**Can changing just the evaluation dates flip the ranking of two signals in a trading agent?**

Open the full period, then select **2019**. The mean MPS minus ANN Sharpe changes from −0.0366 to +0.0048. Both use the same saved policies. The small 2019 lead is an exploratory example of date sensitivity. It provides no evidence of a dependable trading edge.

## Try it

Open `docs/index.html` directly in a browser, even offline. No sign-in, keys, account data or server are needed. The chart rescales each seed's account value to $100 at the selected start. Choose a calendar year or drag the date controls. Compare individual seeds, export the 30 rows as CSV, or change the holding period to see every possible starting date.

The reference policy is Base FinRL. The other two versions add a prediction from an artificial neural network (ANN) or a matrix product state (MPS) to the agent's observations. Each comparison matches the seed and evaluation dates. A seed sets the random starting conditions of a particular training run.

## Reproduce locally

Use Node.js 20 or newer. No package installation is needed.

```sh
npm test
npm run build
npm run verify
npm run benchmark -- 5
```

The benchmark prints local timing to the terminal. To replace the stored timing intentionally, run `node benchmark.mjs 5 --save` and then `npm run build`. The saved file describes one machine. Hardware, other activity and worker count affect runtimes. The tests independently check arithmetic on small examples, verify every seed against the source metrics, and compare the rolling calculation against a direct two-pass calculation.

## What was measured

- The [source tables](data/) are exact copies from the [pinned experiment](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/commit/49b129a8b2171e96af39aaea71e4a7e07653fd34) under its MIT license. The loader checks file hashes, aligned dates and 30 distinct model/seed pairs. The separate equal-weight reference is excluded.
- Across ten seeds and three conditions, all **150** published values for total return, annualized return, annualized volatility, Sharpe and maximum drawdown match to absolute tolerance 1e−10. The largest observed error was about 1.6e−15. Trade counts are outside this audit.
- There are 1,257 account observations, from January 2, 2019 through December 28, 2023. For each seed, every contiguous interval with 21 to 1,256 return steps is scored. That gives 764,466 intervals per seed and **7,644,660 paired comparisons** across ten seeds. Model paths, dates and overlapping windows are reused. These are not millions of independent experiments.
- Following the [source method](https://github.com/Aarav-Nagar/QINN-FinRL-Evaluation/blob/49b129a8b2171e96af39aaea71e4a7e07653fd34/run_experiment.py#L789-L865), the first daily return in each interval is zero. Sharpe is mean return divided by sample standard deviation, multiplied by √252, with zero risk-free rate. A zero standard deviation makes the comparison undefined. Absolute differences below 1e−12 are ties. No such ties or undefined pairs occurred in this dataset.
- `score` uses a direct two-pass calculation. `sweep` updates the mean and sum of squared deviations from each possible start using Welford's algorithm. Decomposing by seed lets workers share no mutable state. Both serial and parallel variants run the same kernel. All per-seed, per-horizon counts and sums are compared after each timed run.
- On Windows x64, Node 22.19.0, Intel Core 7 240H, [nine alternating warm trials](measurement.json) had medians of 98.384 ms serial and 36.001 ms with five workers, or **2.73×**. Timings include worker messaging and transfer of results. They exclude file parsing, worker startup, verification and final aggregation. There is no claim about training speed or real-time execution.

## Interpretation and provenance

The original full-period comparison had MPS ahead in three of ten seeds. The [original paired-seed bootstrap interval](data/primary_inference.json) was −0.113 to +0.045 and includes zero. Changing the displayed interval does not refit the agents. Only the original interval has the stated uncertainty estimate. The exploratory sweep reuses the same historical observations and cannot predict future performance.

Aarav Nagar's earlier research supplied the question, model comparisons and frozen evidence. OpenAI Codex implemented this separate interactive audit, scoring code, tests and documentation at his request. The existing study's data and results have not been changed. This is an educational software artifact. It provides no investment advice.
