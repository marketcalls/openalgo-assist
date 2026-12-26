"""Supertrend trend following with risk-based size (India, openalgo.backtest)

Idea: Supertrend draws a line below the price in an uptrend and above it in a
downtrend. Hold the share while the trend is up, stay in cash while it is down.

How it trades: signals on closed daily bars, orders fill at the next day's open,
shares kept overnight (CNC), long only. Each trade is sized so that the stop-loss
costs about RISK_PCT of the account, so a wild share gets a smaller position.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE, INTERVAL = "RELIANCE", "NSE", "D"
ATR_PERIOD = 10      # days in the average true range (a typical day's move)
MULTIPLIER = 3.0     # how many of those moves the line stays away from the price
STOP_PCT = 6         # stop-loss: percent below the entry price
RISK_PCT = 1         # percent of the account lost when the stop-loss is hit
CAPITAL = 200_000    # rupees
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


class SupertrendLong(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    atr_period, multiplier = ATR_PERIOD, MULTIPLIER

    def init(self):
        self.line, self.direction = self.I(
            ta.supertrend, self.high, self.low, self.close, self.atr_period, self.multiplier)

    def on_bar(self, bar):
        # In openalgo.ta the direction is -1 in an uptrend and 1 in a downtrend.
        turned_up = self.direction[-1] == -1 and self.direction[-2] == 1
        if self.position.is_flat and turned_up:
            self.buy(size=bt.size.fixed_risk(RISK_PCT), stop=bt.pct(STOP_PCT))
        elif self.position.is_long and self.direction[-1] == 1:
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(SupertrendLong, client, start=start, end=end, capital=CAPITAL,
                             benchmark="NIFTY")
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        # The engine's own Indian charges and slippage, already inside the net profit.
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        # How the trades ended: "signal" is the flip, "leg_sl" is the stop-loss.
        print(result.trade_list()["exit_reason"].value_counts().to_string())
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
