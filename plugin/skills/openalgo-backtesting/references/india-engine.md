# openalgo.backtest: the parts you need

For Indian markets. Names below are from openalgo 2.4.1; for the full signature use
`get_sdk_reference(language: "python", topic: ...)`. The engine is a preview, so names can still change.

## The class

| Part | Meaning |
|---|---|
| `symbol, exchange, interval = "SBIN", "NSE", "D"` | what and which bars |
| `init(self)` | set up indicators with `self.I(...)`: `self.line, self.trend = self.I(ta.supertrend, self.high, self.low, self.close, 10, 3.0)`. It runs twice: put nothing else in it but starting values |
| `on_bar(self, bar)` | at each close. `self.close[-1]` is this bar, `[-2]` the one before; `bar.time` is when the bar opened |
| `a.crossed_above(b)`, `a.crossed_below(30)` | crossing, also of a number |
| `self.position.is_flat`, `.is_long`, `.is_short`, `.qty`, `.avg_price` | what the simulation holds |
| `self.buy()`, `self.sell()`, `self.exit()`, `self.exit(fraction=0.5)` | simulated orders, filled at the next open |

**Stops and size**, given on the simulated buy or as class settings: `stop=bt.pct(5)`, `bt.points(20)` or `bt.atr(2)`;
`target=bt.pct(10)`; `trail=bt.trail_pct(10)`; `size=bt.size.percent(95)`, `bt.size.value(25_000)`,
`bt.size.fixed_risk(1)` (loses about 1% of the equity at the stop, needs `stop`), `bt.size.lots(2)`; `max_hold = 15` and
`cooldown = 3` count bars.

## Intraday

```python
import openalgo.backtest as bt


class OpeningRange(bt.Strategy):
    """Buy the first 5 minute close above the 09:15 to 09:30 range, stop at its low, out by 15:00."""
    symbol, exchange, interval = "SBIN", "NSE", "5m"
    product = "MIS"
    square_off = "15:00"

    def init(self):
        self.range_high = self.range_low = 0.0
        self.waiting = False

    def on_bar(self, bar):
        clock = bar.time.strftime("%H:%M")              # when this bar opened, Indian time
        if clock == "09:25":                            # it closes at 09:30: the range is complete
            self.range_high, self.range_low = max(self.high[-3:]), min(self.low[-3:])
            self.waiting = True
        elif self.waiting and "09:25" < clock < "14:30" and bar.close > self.range_high:
            self.buy(size=bt.size.percent(95), stop=bt.points(bar.close - self.range_low))
            self.waiting = False                        # one trade a day
```

Without `product` and `square_off` the engine still trades minute bars as MIS and closes them the same day. Intraday
entries stop at 14:50 unless changed. How far back minute bars go depends on the broker; download them into Historify and
use `source="db"` for long tests.

## Settings of a run

| Setting | Choices |
|---|---|
| `costs` | `"standard"`, `"zero_brokerage"`, `bt.costs.flat(20)`, `bt.costs.percent(0.03, 20)`; `None` leaves all charges out and overstates the profit |
| `slippage` | default table: shares 2 basis points, index futures 1 tick, stock futures 2 ticks, index options 0.5% and stock options 1% of the premium; or `bt.ticks(3)`, `bt.pct(0.1)` |
| `fill` | `"next_open"` (default), `"next_close"` and others. There is no fill on the bar that decided |
| `delay_entries`, `delay_exits` | bars of delay, a good stress test |
| `source` | `"auto"`, `"db"` (Historify), `"api"` (broker) |
| `benchmark` | `"NIFTY"` or a series of closes |
| `data` | own bars instead of a client; intraday bars without a zone need `tz="Asia/Kolkata"` |

**What comes back:** `result.summary()`, `.warnings`, `.assumptions`, `.trade_list()`, `.metrics`, `.costs`, `.equity`,
`.tearsheet("report.html")` (one file for the browser), `.robustness()`.

## Vary, walk forward, stress

Save the example of `SKILL.md` as `supertrend_vwap.py` and this next to it. For options take the template
`india-options-walk-forward` instead.

```python
"""Vary, walk forward, stress: only after the plain backtest made sense."""
import os

import openalgo.backtest as bt
from openalgo import api

from supertrend_vwap import SupertrendVwap               # the class from the first script

RUN = dict(start="2024-07-01", end="2026-06-30", capital=200_000)

if __name__ == "__main__":                               # needed: the search starts more processes
    client = api(api_key=os.environ["OPENALGO_API_KEY"],
                 host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))

    sweep = bt.optimize(SupertrendVwap, client, period=(7, 10, 14, 20), width=(2.0, 2.5, 3.0, 3.5),
                        objective="sharpe", workers=2, **RUN)
    print(sweep.table.head(16))                          # a plateau of good neighbours, or one peak?
    print("Deflated Sharpe:", sweep.deflated_sharpe)
    print("Probability of overfitting:", sweep.overfitting_probability)

    forward = bt.walk_forward(SupertrendVwap, client, period=(7, 10, 14), width=(2.0, 3.0), folds=4,
                              in_sample=0.7, workers=2, **RUN)
    print(forward.folds)
    print("Efficiency:", forward.efficiency, "| folds with a profit:", forward.profitable_share)

    plain = bt.backtest(SupertrendVwap, client, **RUN)   # your own setting, not the best one
    study = plain.monte_carlo(simulations=1000, seed=7, resample="trades")
    print(study.percentiles.loc[[0.05, 0.5, 0.95], ["final_return", "max_drawdown"]])

    report = bt.robustness(SupertrendVwap, client, runs=100, workers=2, **RUN)
    print(report.verdicts.to_string())
```

On an ordinary laptop with two processes this took a little over a minute on two years of 15 minute bars, once they were
loaded, and with made-up prices. 1 minute bars take far longer: start with fewer settings. Loading takes its own time: two
years of minute bars are many requests to the broker, and some brokers do not go back that far.

- **The sweep** shows a landscape. A setting whose neighbours are almost as good is believable; a single peak is luck.
  `sweep.neighbourhood` and `sweep.heatmap("period", "width")` show it.
- **Deflated Sharpe** is a probability from 0 to 1 that the best setting is better than luck among that many tries.
  **Probability of overfitting** is better when small; around 0.5 means that picking the best told you nothing.
- **Walk-forward** picks on one stretch and trades the next, unseen one. `efficiency` compares what was earned on the
  unseen part with what the search promised. The engine's own check passes when the unseen part makes money, the
  efficiency is at least 0.5 and at least 60% of the stretches have a profit; it needs 30 closed trades in the unseen
  part.
- **Monte Carlo** draws the closed trades again at random, a thousand times. The row 0.05 is a bad run: only one in twenty
  was worse. It shows how much luck was in the result and how deep the fall could have been, not whether the rule has an
  edge. `resample="sessions"` draws whole days instead.
- **Robustness** runs seventeen checks: reshuffled trades, worse fills, late orders, shifted bars, invented markets, other
  symbols (`others=["INFY", "ITC"]`). *Passed* means "did not fail this one". *Not judged* is not a pass. When the
  plain run loses money, most checks say *not judged*: there is nothing to defend.

## Not available

Selling an option to open (so no short straddle, no iron condor, no spread with a sold leg), pairs, crypto, filling at the
close of the deciding bar, `bt.rebalance`. `bt.walk_forward` refuses a futures series that rolls from month to month; one
single contract works. The page lists all:
https://docs.openalgo.in/trading-platform/python/backtesting . Running a strategy live is described in the docs and is not
part of this skill.
