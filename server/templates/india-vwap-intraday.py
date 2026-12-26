"""VWAP trend, intraday (India, openalgo.backtest)

Idea: VWAP is the average price of the day weighted by volume, so it shows what the
average buyer paid. A close back above it, while the longer average rises, says that
buyers are in control. A close below it says that they are not.

How it trades: 5-minute bars of an NSE share, signals on closed bars, orders fill at
the next bar's open, intraday (MIS), long only, at most MAX_TRADES a day. The backtest
itself closes every open position at SQUARE_OFF.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these (times are IST) ----
SYMBOL, EXCHANGE, INTERVAL = "RELIANCE", "NSE", "5m"
TREND = 50              # bars in the trend average
FIRST_ENTRY = "09:45"   # VWAP jumps around in the first minutes: wait
LAST_ENTRY = "14:00"    # no new trade from this time on
SQUARE_OFF = "15:00"    # every open position is closed here
MAX_TRADES = 2          # at most this many entries a day
STOP_PCT = 0.6          # stop-loss: percent below the entry price
SIZE_PCT = 95           # percent of the account in each trade, no leverage
CAPITAL = 100_000       # rupees
# Tune the settings on the first period only. Look at the second one last, and once.
PERIODS = {
    "In-sample": ("2026-03-02", "2026-08-31"),
    "Out-of-sample": ("2026-09-01", "2026-11-30"),
}

# print_notes says once what this Python warning repeats for every schedule of charges.
warnings.filterwarnings("ignore", category=bt.costs.UnverifiedScheduleWarning)


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


class VwapTrend(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    product = "MIS"

    def init(self):
        # The VWAP starts again every session. Python may print "every 'Session' period
        # holds a single bar": that comes from the engine's trial of this function on its
        # own reference bars, not from your prices.
        self.vwap = self.I(ta.vwap, self.high, self.low, self.close, self.volume)
        self.trend = self.I(ta.ema, self.close, TREND)

    def on_bar(self, bar):
        crossed_up = self.close[-1] > self.vwap[-1] and self.close[-2] <= self.vwap[-2]
        rising = self.trend[-1] > self.trend[-2]
        if self.position.is_flat and crossed_up and rising:
            self.buy(size=bt.size.percent(SIZE_PCT), stop=bt.pct(STOP_PCT))
        elif self.position.is_long and bar.close < self.vwap[-1]:
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(VwapTrend, client, start=start, end=end, capital=CAPITAL,
                             entry_from=FIRST_ENTRY, entry_until=LAST_ENTRY,
                             square_off=SQUARE_OFF, max_trades_per_day=MAX_TRADES)
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        # Frequent trades pay the charges often: compare them with the net profit.
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        print(result.trade_list()["exit_reason"].value_counts().to_string())
        print_notes(result)
        results[name] = result
    return results


if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
