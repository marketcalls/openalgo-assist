"""EMA crossover on daily bars (India, openalgo.backtest)

Idea: when a fast average of the price rises above a slow one, the price has been
climbing lately. Buy at that cross, sell when the fast average falls back below.

How it trades: signals on closed daily bars, orders fill at the next day's open,
shares kept overnight (CNC), long only, one position at a time.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE, INTERVAL = "SBIN", "NSE", "D"
FAST, SLOW = 20, 50  # length of the two averages, in days
STOP_PCT = 8         # stop-loss: percent below the entry price
SIZE_PCT = 95        # percent of the account in each trade; the rest pays the charges
CAPITAL = 100_000    # rupees
# Tune the settings on the first period only. Look at the second one last, and once.
PERIODS = {
    "In-sample": ("2021-01-01", "2024-06-30"),
    "Out-of-sample": ("2024-07-01", "2026-11-30"),
}

# print_notes says once what this Python warning repeats for every schedule of charges.
warnings.filterwarnings("ignore", category=bt.costs.UnverifiedScheduleWarning)


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


class EmaCrossover(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    fast, slow = FAST, SLOW

    def init(self):
        # self.I shows each bar only the values known at that bar.
        self.fast_ema = self.I(ta.ema, self.close, self.fast)
        self.slow_ema = self.I(ta.ema, self.close, self.slow)

    def on_bar(self, bar):
        if self.position.is_flat and self.fast_ema.crossed_above(self.slow_ema):
            self.buy(size=bt.size.percent(SIZE_PCT), stop=bt.pct(STOP_PCT))
        elif self.position.is_long and self.fast_ema.crossed_below(self.slow_ema):
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(EmaCrossover, client, start=start, end=end, capital=CAPITAL,
                             benchmark="NIFTY")
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        # The engine's own Indian charges and slippage, already inside the net profit.
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        print(f"Slippage     : Rs {result.metrics['total_slippage']:,.2f}")
        print_notes(result)
        results[name] = result
    print("\nUnder 30 closed trades is too few to judge a rule. Test more symbols or years.")
    return results


if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
