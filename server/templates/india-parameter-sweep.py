"""Parameter sweep with overfitting figures and a held-out period (India, openalgo.backtest)

Idea: try many settings of one rule, and then ask how much of the best result is luck.
The best of many tries always looks good, so its own profit proves little. What counts:
do most settings make money, do the neighbours of the best one do well too, and does
the choice still work in a period that the sweep never saw?

How it works: the sweep runs on the first period only. Then two settings run on the
held-out period: the one the sweep picked, and the plain one you wrote down before.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE, INTERVAL = "SBIN", "NSE", "D"
FAST_VALUES = (5, 10, 15, 20, 25)      # keep the grid small: every extra try adds luck
SLOW_VALUES = (40, 50, 60, 80, 100)
PLAIN = {"fast": 20, "slow": 50}       # the setting you would use without any sweep
OBJECTIVE = "sharpe"                   # what the sweep ranks by, after charges
SIZE_PCT = 95                          # percent of the account in each trade
CAPITAL = 100_000                      # rupees
SWEEP = ("2021-01-01", "2024-06-30")     # the sweep sees only this
HELD_OUT = ("2024-07-01", "2026-11-30")  # look here once, at the end
WORKERS = None                         # processor cores for the sweep; None uses them all

# print_notes says once what this Python warning repeats for every schedule of charges.
warnings.filterwarnings("ignore", category=bt.costs.UnverifiedScheduleWarning)


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


class EmaCrossover(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    fast, slow = PLAIN["fast"], PLAIN["slow"]

    def init(self):
        self.fast_ema = self.I(ta.ema, self.close, self.fast)
        self.slow_ema = self.I(ta.ema, self.close, self.slow)

    def on_bar(self, bar):
        if self.position.is_flat and self.fast_ema.crossed_above(self.slow_ema):
            self.buy(size=bt.size.percent(SIZE_PCT))
        elif self.position.is_long and self.fast_ema.crossed_below(self.slow_ema):
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client = connect()
    sweep = bt.optimize(EmaCrossover, client, start=SWEEP[0], end=SWEEP[1], capital=CAPITAL,
                        fast=FAST_VALUES, slow=SLOW_VALUES, objective=OBJECTIVE, workers=WORKERS)
    print(f"Sweep on {SWEEP[0]} to {SWEEP[1]}: {len(sweep.table)} settings tried")
    print(sweep.table.head(5).round(2).to_string(index=False))

    print(f"\nClosed trades of the best one  : {sweep.table['trades'].iloc[0]} (under 30 is too few)")
    # A lone peak is luck; a wide area of good settings is a better sign.
    print(f"Neighbours of the best one     : {sweep.neighbourhood.verdict}")
    print(f"Share of settings in profit    : {(sweep.table['net_profit'] > 0).mean():.0%}")
    # The chance that the best one beats what luck alone gives after this many tries.
    # Near 1 it stands out, near 0.5 or below it does not.
    print(f"Deflated Sharpe ratio          : {sweep.deflated_sharpe:.2f}")
    # How often the best setting of one half of the days lands in the bottom half on the
    # other days. Near 0.5 or above, the sweep picks luck.
    print(f"Probability of overfitting     : {sweep.overfitting_probability:.2f}")
    print_notes(sweep)

    print(f"\nHeld-out period {HELD_OUT[0]} to {HELD_OUT[1]}")
    results = {"Sweep": sweep}
    for name, params in {"Picked by the sweep": sweep.best, "Plain": PLAIN}.items():
        result = bt.backtest(EmaCrossover, client, start=HELD_OUT[0], end=HELD_OUT[1],
                             capital=CAPITAL, params=params)
        print(f"\n{name}: {params}")
        print(result.summary())
        print_notes(result)
        results[name] = result
    return results


# The sweep starts worker processes, which need this line.
if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
