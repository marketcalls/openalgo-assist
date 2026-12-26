"""Index futures breakout that rolls from month to month (India, openalgo.backtest)

Idea: a close above the highest high of the last weeks often starts a move, and so
does a close below the lowest low. Futures can be sold short, so the rule follows
both. A contract expires every month: the backtest moves an open position to the next
contract one session before the last trading day, and charges both orders.

How it trades: signals on closed daily bars, orders fill at the next day's open,
whole lots, kept overnight (NRML).

Data: brokers stop serving a contract after it expires. Download each contract into
Historify on your OpenAlgo server while it trades; SOURCE = "db" reads it from there.
Without the expired contracts this backtest stops with a data error.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api

# ---- Settings: change these ----
UNDERLYING, EXCHANGE, INTERVAL = "NIFTY", "NFO", "D"
ENTRY_BARS = 20         # break of the highest high or lowest low of this many days
EXIT_BARS = 10          # leave at the opposite extreme of this many days
STOP_PCT = 3            # stop-loss: percent away from the entry price
LOTS = 1                # lots in each trade
MARGIN = bt.pct(20)     # margin blocked, percent of the contract value: use your broker's figure
ROLL = 1                # move on this many sessions before the last trading day
CAPITAL = 500_000       # rupees
SOURCE = "db"           # Historify, which keeps the expired contracts you stored
# Tune the settings on the first period only. Look at the second one last, and once.
# Use dates for which Historify holds every monthly contract.
PERIODS = {
    "In-sample": ("2025-12-01", "2026-06-30"),
    "Out-of-sample": ("2026-07-01", "2026-11-30"),
}

# print_notes says once what this Python warning repeats for every schedule of charges.
warnings.filterwarnings("ignore", category=bt.costs.UnverifiedScheduleWarning)


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


class FuturesBreakout(bt.Strategy):
    # "underlying" instead of "symbol": the engine picks the contract and rolls it.
    underlying, exchange, interval = UNDERLYING, EXCHANGE, INTERVAL
    expiry = "current_month"
    product = "NRML"

    def init(self):
        self.days = 0

    def on_bar(self, bar):
        self.days += 1
        if self.days <= ENTRY_BARS:  # not enough days yet for the first channel
            return
        # self.high and self.low are one continuous series across the rolls. The slice
        # ends at -1, so today's own bar is not part of the channel it has to break.
        close = self.close[-1]
        if self.position.is_flat:
            if close > max(self.high[-ENTRY_BARS - 1:-1]):
                self.buy(lots=LOTS, stop=bt.pct(STOP_PCT))
            elif close < min(self.low[-ENTRY_BARS - 1:-1]):
                self.sell(lots=LOTS, stop=bt.pct(STOP_PCT))
        elif self.position.is_long and close < min(self.low[-EXIT_BARS - 1:-1]):
            self.exit()
        elif self.position.is_short and close > max(self.high[-EXIT_BARS - 1:-1]):
            self.exit()


def print_notes(result):
    """What the engine wants you to know about this run, one line each. print(result) shows all."""
    for text in result.warnings:
        if "generic cash-equity instrument" not in text:  # the normal case for a share
            print("Note:", text.split(". ")[0])


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        result = bt.backtest(FuturesBreakout, client, start=start, end=end, capital=CAPITAL,
                             margin=MARGIN, roll=ROLL, source=SOURCE)
        print(f"\n{name}: {start} to {end}")
        print(result.summary())
        print(f"Charges      : Rs {result.metrics['total_costs']:,.2f}")
        print(f"Rolls        : {len(result.rolls)} (a roll splits a trade in two)")
        print_notes(result)
        results[name] = result
    print("\nA few months of one index give few trades: treat the figures as a first look.")
    return results


if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
