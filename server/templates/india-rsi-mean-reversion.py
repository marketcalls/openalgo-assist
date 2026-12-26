"""RSI mean reversion with a trend filter (India, openalgo.backtest)

Idea: in a share that is rising over the long run, a sharp dip is often bought back.
RSI measures how one-sided the last few days were: a low value marks the dip. The
long average keeps the rule away from shares that are simply falling.

How it trades: signals on closed daily bars, orders fill at the next day's open,
shares kept overnight (CNC), long only. It leaves when RSI has recovered, after
MAX_BARS days, or at the stop-loss.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE, INTERVAL = "INFY", "NSE", "D"
TREND = 200          # days in the long average: buy dips only above it
RSI_PERIOD = 5       # days in the RSI
BUY_BELOW = 30       # a dip: RSI under this
SELL_ABOVE = 60      # recovered: RSI over this
MAX_BARS = 10        # leave after this many days whatever happened
STOP_PCT = 6         # stop-loss: percent below the entry price
SIZE_PCT = 50        # percent of the account in each trade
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


class RsiMeanReversion(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL

    def init(self):
        self.trend = self.I(ta.sma, self.close, TREND)
        self.rsi = self.I(ta.rsi, self.close, RSI_PERIOD)
        self.held = 0  # days in the open trade

    def on_bar(self, bar):
        if self.position.is_flat:
            self.held = 0
            if bar.close > self.trend[-1] and self.rsi[-1] < BUY_BELOW:
                self.buy(size=bt.size.percent(SIZE_PCT), stop=bt.pct(STOP_PCT))
            return
        self.held += 1
        if self.rsi[-1] > SELL_ABOVE or self.held >= MAX_BARS:
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(RsiMeanReversion, client, start=start, end=end, capital=CAPITAL,
                             benchmark="NIFTY")
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        # The engine's own Indian charges and slippage, already inside the net profit.
        # Short trades pay them often, so compare them with the net profit.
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
