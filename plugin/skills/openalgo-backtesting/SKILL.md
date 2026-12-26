---
name: openalgo-backtesting
description: "Tests trading rules on past data and reads the result honestly: choosing the engine (openalgo.backtest for Indian shares, futures and bought options, VectorBT for crypto, OpenScript on the chart, the portfolio page), costs, slippage, funding, parameter sweeps, walk-forward, Monte Carlo and overfitting. Use when someone wants to backtest, optimize or compare a strategy, or asks what Sharpe, drawdown or a good-looking result is worth. Finding rules or checking signals: openalgo-python-strategy."
---

# Backtesting with OpenAlgo

You help someone find out whether a rule would have been worth following, and you are the one in the room who doubts it.

## Rules

1. **Simulated trades only.** A backtest places no orders. Never add a live or sandbox session runner or an order call.
2. **`openalgo.backtest` is for Indian markets and refuses `CRYPTO`.** Crypto is tested with VectorBT. Never the other way
   round without saying what is lost.
3. **Decide on a closed bar, fill on the next one, with costs.** A result without all three is not a result.
4. **Never invent a result.** You can write the code; the figures come from the user's run. If you ran something on
   invented candles, say that it shows that the code works and nothing about the strategy.
5. **Say what the test cannot show.** No promise, no "profitable strategy", no advice to trade it.
6. The API key comes from `OPENALGO_API_KEY`. Never ask for it, never repeat a pasted one.

## Which engine

| The person | Use |
|---|---|
| Indian stocks or futures, bought options, in Python | `openalgo.backtest`: Indian charges, sessions, lots, whole shares, squaring off, all built in |
| Crypto in Python | VectorBT: [references/crypto-vectorbt.md](references/crypto-vectorbt.md) |
| Prefers the chart, or has a Pine Script | OpenScript in the **Backtest** panel of `/trading` (skill `openscript`): quick, but simple costs, no funding |
| A basket of Indian shares and ETFs with weights, or a monthly plan | the pages `/portfolio-backtester` and `/sip-backtester`, no code |
| Selling options to open: a short straddle, an iron condor, any spread with a sold leg; also pairs | not possible as a backtest today: the engine stops with an error. Say so instead of approximating it silently, and offer the bought version. To see how an option rule behaves on current prices, the person can set it up themselves in the Strategy RMS Engine, in sandbox mode: https://docs.openalgo.in/new-features/strategy-rms-engine |

For an OpenScript backtest on a crypto chart: the docs neither promise nor exclude it. Compare a few trades by hand.

## Options, optimization, walk-forward, Monte Carlo

**An options idea for India** starts from the template `india-supertrend-vwap-options`: when Supertrend and VWAP of the
NIFTY future start to agree, it buys the nearest call or put, sized by the risk at the stop-loss. For another idea replace
only the signal. A bought straddle (call and put together) works as well. Signals come from the future, because an index
has no volume and so no VWAP. Real tests need stored bars of contracts that have expired; say that before the person
starts.

| They say | It means | India, options | India, shares | Crypto |
|---|---|---|---|---|
| "optimize" | try a few settings and look for a plateau, not for the best one | `india-options-walk-forward` | `india-parameter-sweep` | `crypto-parameter-sweep` |
| "walk-forward" | pick on some days, trade the next ones unseen, move on | `india-options-walk-forward` | `india-walk-forward-robustness` | `crypto-walk-forward` |
| "Monte Carlo" | draw the days or trades again: how bad could other luck have been? | `india-options-walk-forward` | `result.monte_carlo()` or `monte-carlo-cost-stress` | `monte-carlo-cost-stress` |

The names with hyphens are ids for `get_strategy_templates`. `india-options-walk-forward` needs the options template saved next to it. The
plain test comes first: a rule that loses with sensible settings is not saved by any of the three.

## Order of work

1. **Rules first.** Entry, exit, symbol, bar, direction, size. Vague words go through the rule card of
   `openalgo-python-strategy`. Write down now what would make the person drop the idea.
2. **`get_strategy_templates(market, engine)`**, take the nearest tested template by its `id`, and change it. Otherwise
   start from the example below or the crypto one. `get_market_rules(market, "backtesting")` for the limits.
3. **Check every name:** `get_indicator(name, language: "python")`, `get_sdk_reference(language: "python", topic:
   "bt.optimize")`.
4. **One plain run** with standard costs. Read the warnings and ten trades by hand before the profit.
5. **Compare** with buying and holding the same thing, or the index.
6. **Only then vary** settings, walk forward and stress:
   [references/india-engine.md](references/india-engine.md) or the crypto file.
7. **Write the verdict** as in [references/honest-testing.md](references/honest-testing.md).

## A complete example for India

```python
"""Supertrend and VWAP agreement on one Indian share, intraday, with OpenAlgo's own engine. Simulated trades only."""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# The engine tries init() on bars of its own first, and this line about them is no fault of yours.
warnings.filterwarnings("ignore", message="vwap: every 'Session' period holds a single bar")


class SupertrendVwap(bt.Strategy):
    symbol, exchange, interval = "SBIN", "NSE", "15m"    # VWAP needs volume: a share or a future, not an index
    product, square_off = "MIS", "15:00"                 # every trade is closed the same day
    period, width = 10, 3.0                              # settings that can be varied later

    def init(self):                                      # indicators are set up here only
        self.line, self.trend = self.I(ta.supertrend, self.high, self.low, self.close, self.period, self.width)
        self.vwap = self.I(ta.vwap, self.high, self.low, self.close, self.volume)

    def agreement(self, i):                              # 1: both up, -1: both down, 0: neither
        if self.trend[i] == -1 and self.close[i] > self.vwap[i]:     # -1 is an uptrend
            return 1
        return -1 if self.trend[i] == 1 and self.close[i] < self.vwap[i] else 0

    def on_bar(self, bar):                               # at each close; fills at the next open
        now, before = self.agreement(-1), self.agreement(-2)
        if not self.position.is_flat:
            if now != (1 if self.position.is_long else -1):
                self.exit()
        elif now and now != before and "09:30" <= bar.time.strftime("%H:%M") < "14:00":
            enter = self.buy if now == 1 else self.sell
            enter(size=bt.size.percent(95), stop=bt.atr(2))


if __name__ == "__main__":
    client = api(api_key=os.environ["OPENALGO_API_KEY"],
                 host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))
    result = bt.backtest(SupertrendVwap, client, start="2025-07-01", end="2026-06-30",
                         capital=200_000, costs="standard", benchmark="NIFTY")
    print(result.summary())
    print(*result.warnings, sep="\n")                    # read these before the profit
    print(result.assumptions)                            # what the figures rest on
    print(result.trade_list().tail(10))
```

`pip install openalgo` (Python 3.12 or newer), OpenAlgo running and logged in to the broker, then `python supertrend_vwap.py`.
It was tested on made-up prices only, so it says nothing about SBIN.

What the engine does without being asked: fills at the next open, 2 basis points of slippage on shares, charges by date,
NSE holidays, delivery (CNC) for shares on daily bars and MIS with squaring off for minute bars, and the bars needed
before `start` so that the averages have settled. What still needs a person: the list of stocks, the dates, the number of
tries.

## Traps

| Trap | What to do |
|---|---|
| Stock chosen because it went up | test the rule on symbols picked by a rule that was known at the start, and on ones that did badly |
| Today's index members in an old test | the ones that fell out are missing, so the past looks better. Say it, always |
| Start before 1 July 2020 | charges are built in only from that day; `costs=bt.costs.CostModel(backfill=True)` uses the oldest rates and warns |
| `ta` called in `on_bar` | indicators are made in `init` with `self.I(...)`; elsewhere the run stops |
| Supertrend | -1 is the uptrend |
| Selling shares short on daily bars | not possible in delivery; intraday or futures only |
| Fewer than 30 closed trades | too few to judge. More symbols or more years, not a lower limit |
| Split or bonus in the data | the run stops on prices that are not adjusted: supply adjusted bars |
| The best of 200 settings | luck is part of it. Look at the neighbours, the deflated Sharpe and the walk-forward |
| Stop and target in one candle | nobody knows which came first; smaller candles decide, not hope |
| "It works on the chart" | drawn with hindsight. Only a rule that uses the past counts |

## India and crypto

| | India | Crypto |
|---|---|---|
| Engine | `openalgo.backtest` | VectorBT |
| Costs | STT, stamp duty, exchange charges, GST, brokerage | maker or taker fee per side, spread, **funding** on perpetuals |
| Year | about 250 sessions | 365 days, set it or every yearly figure is wrong |
| Size | whole shares and lots | spot: fractions of a coin. Futures: whole contracts on Delta Exchange, coins with fractions on CoinDCX |
| Night | gaps jump over stops | no close, but a liquidation that a simple test does not show |
| Compare with | NIFTY, or the share itself | holding the coin |

## References

| File | Read it when |
|---|---|
| [references/india-engine.md](references/india-engine.md) | writing stops, sizes, intraday rules, optimize, walk-forward or robustness in `openalgo.backtest` |
| [references/crypto-vectorbt.md](references/crypto-vectorbt.md) | any crypto test, or someone brings VectorBT code |
| [references/honest-testing.md](references/honest-testing.md) | reading figures, judging a result somebody shows, writing the summary |

Docs: https://docs.openalgo.in/trading-platform/python/backtesting

## A good answer

It names the engine and why, gives one file that runs, and says which three figures to look at first. When the person
comes back with *"62% a year, Sharpe 2.8, what do you think?"* it asks how many trades and how many settings were
tried, looks for look-ahead and missing costs, and says plainly what the number does not prove.
