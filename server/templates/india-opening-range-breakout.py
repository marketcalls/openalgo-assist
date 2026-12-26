"""Opening range breakout, intraday (India, openalgo.backtest)

Idea: the first minutes of the session set a range. A close outside it can start the
move of the day. Trade the first break, up or down, and be out before the close.

How it trades: 5-minute bars of an NSE share, signals on closed bars, orders fill at
the next bar's open, intraday (MIS), one trade a day. The stop-loss is the other side
of the range. The backtest itself closes every open position at SQUARE_OFF.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api

# ---- Settings: change these (times are IST) ----
SYMBOL, EXCHANGE, INTERVAL = "SBIN", "NSE", "5m"
RANGE_BARS = 3          # 3 bars of 5 minutes: the range from 09:15 to 09:30
LAST_ENTRY = "13:00"    # no new trade from this time on
SQUARE_OFF = "15:00"    # every open position is closed here
MAX_RANGE_PCT = 1.5     # skip the day when the range is wider than this percent
TARGET_RANGES = 2       # target: this many range widths away from the entry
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


class OpeningRangeBreakout(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    product = "MIS"

    def init(self):
        self.day = None

    def on_bar(self, bar):
        if bar.time.date() != self.day:  # first bar of a new session
            self.day, self.bars_today, self.done = bar.time.date(), 0, False
        self.bars_today += 1
        if self.bars_today == RANGE_BARS:  # the range is complete at this close
            self.top = max(self.high[-RANGE_BARS:])
            self.bottom = min(self.low[-RANGE_BARS:])
            self.done = (self.top - self.bottom) / bar.close * 100 > MAX_RANGE_PCT
        if self.bars_today <= RANGE_BARS or self.done or not self.position.is_flat:
            return
        size, width = bt.size.percent(SIZE_PCT), self.top - self.bottom
        if bar.close > self.top:
            self.buy(size=size, stop=bt.points(bar.close - self.bottom),
                     target=bt.points(TARGET_RANGES * width))
            self.done = True
        elif bar.close < self.bottom:
            self.sell(size=size, stop=bt.points(self.top - bar.close),
                      target=bt.points(TARGET_RANGES * width))
            self.done = True


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(OpeningRangeBreakout, client, start=start, end=end, capital=CAPITAL,
                             entry_until=LAST_ENTRY, square_off=SQUARE_OFF)
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        # One trade a day pays the charges every day: compare them with the net profit.
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        # "leg_sl" stop-loss, "leg_target" target, "scheduler" the square-off.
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
