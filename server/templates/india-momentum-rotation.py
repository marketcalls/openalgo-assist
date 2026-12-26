"""Monthly momentum rotation in several shares (India, openalgo.backtest)

Idea: shares that rose more than others over the last months have often kept doing so
for a while. Once a month, rank the list by its past return, hold the strongest few in
equal parts and sell the rest. A share that fell over the period is never bought, so
part of the money can stay in cash.

How it trades: ranking at the close of the first session of each month, orders fill at
the next day's open, sales first, whole shares kept overnight (CNC).

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
# Shares picked today are today's winners, which makes any past look better than it was
# (survivorship bias). Use a list as it stood at the start of the test if you can.
SYMBOLS = ("RELIANCE", "HDFCBANK", "INFY", "ITC", "SBIN", "LT", "HINDUNILVR", "SUNPHARMA")
EXCHANGE, INTERVAL = "NSE", "D"
LOOKBACK = 126        # days of past return used for the ranking (about six months)
HOLD = 3              # how many shares to hold
CASH_BUFFER = 3       # percent of the account kept in cash for charges and price moves
CAPITAL = 500_000     # rupees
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


class MomentumRotation(bt.Strategy):
    symbols, exchange, interval = SYMBOLS, EXCHANGE, INTERVAL
    product = "CNC"

    def init(self):
        # Percent change over LOOKBACK days, for each share.
        self.past = {s: self.I(ta.roc, self.data[s].close, LOOKBACK) for s in self.symbols}
        self.every("month", self.rotate)

    def rotate(self):
        # Only shares with enough history that rose take part ("nan > 0" is False).
        rising = {s: self.past[s][-1] for s in self.symbols if self.past[s][-1] > 0}
        best = sorted(rising, key=rising.get, reverse=True)[:HOLD]
        # A share left out of the weights is sold.
        self.rebalance({s: 100 / HOLD for s in best}, cash_buffer=CASH_BUFFER)


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(MomentumRotation, client, start=start, end=end, capital=CAPITAL,
                             benchmark="NIFTY")
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        held = result.final_positions[["symbol", "quantity_units", "value_rupees", "weight_pct"]]
        print(held[held["quantity_units"] > 0].round(2).to_string(index=False))
        print_notes(result)
        results[name] = result
    return results


if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
