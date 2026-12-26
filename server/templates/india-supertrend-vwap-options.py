"""Supertrend and VWAP agreement, traded with bought index options (India, openalgo.backtest)

Idea: Supertrend shows where the last hours went, and VWAP is the average price paid today.
When both start to point the same way, a move may have begun. A bought option gains when the
move is quick and large enough. It can never lose more than its price (the premium) and charges.

How it trades: a call (CE) is bought when both turn to up, a put (PE) when both turn to down,
with the strike nearest to the NIFTY future at that moment. The signals come from closed
5-minute bars of the future: the index has no volume, so it has no VWAP. Orders fill at the
next bar's open, in whole lots, intraday (MIS). A trade ends at its stop-loss, when the two
no longer agree, after MAX_BARS bars (an option loses time value while you wait) or at
SQUARE_OFF. The engine cannot sell an option to open: no short straddle, no spread.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os
import warnings

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these (times are IST) ----
UNDERLYING, EXCHANGE, INTERVAL = "NIFTY", "NFO", "5m"
EXPIRY = "25JAN27"      # a monthly expiry: weekly ones have no future. Tuesday the 26th is a holiday
STEP = 100              # points between two strikes. NIFTY has one every 50: twice as much to load
ATR_PERIOD, MULTIPLIER = 10, 3.0  # Supertrend: bars in the average move, and how many moves away
FIRST_ENTRY = "09:30"   # VWAP jumps around in the first minutes: wait
LAST_ENTRY = "14:30"    # no new trade from this time on
SQUARE_OFF = "15:00"    # every open position is closed here
MAX_TRADES = 3          # entries a day at most
MAX_BARS = 24           # leave after this many bars (24 x 5 minutes = 2 hours). None: no limit
STOP_PCT = 15           # stop-loss: percent of the premium
RISK_PCT = 1            # a stop-loss costs about this percent of the account, or less
SLIPPAGE_PCT = 0.5      # percent of the premium lost on each fill: the engine's own figure
CAPITAL = 1_000_000     # rupees
# Tune on the first period only. Look at the second one last, and once.
# The engine knows this expiry from 11 November 2026 on.
PERIODS = {
    "In-sample": ("2026-11-11", "2026-12-04"),
    "Out-of-sample": ("2026-12-07", "2026-12-24"),
}

SERIES = f"{UNDERLYING}{EXPIRY}"
FUTURE = f"{SERIES}FUT"

# Python repeats these for every contract; report() explains them once. The last one comes
# from the engine's own trial of init().
warnings.filterwarnings("ignore", category=bt.costs.UnverifiedScheduleWarning)
warnings.filterwarnings("ignore", category=bt.errors.OrdersNotPlacedWarning)
warnings.filterwarnings("ignore", message="reference data: .* was last checked on")
warnings.filterwarnings("ignore", message="vwap: every 'Session' period holds a single bar")


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


def nearest(price):
    return round(price / STEP) * STEP


def contracts(client, start, end):
    """The future, and a call and a put for every strike it came near in these dates.

    That looks ahead, but only to decide which prices are loaded. No trade knows of it.
    """
    def closes(symbol):
        loaded = bt.data.load_bars(symbol, EXCHANGE, INTERVAL, start, end, client=client)
        return loaded.bars["close"]

    price, found, lost = closes(FUTURE), [], []
    for strike in range(nearest(price.min()), nearest(price.max()) + STEP, STEP):
        for right in ("CE", "PE"):
            option = f"{SERIES}{strike}{right}"
            try:
                closes(option)
                found.append(option)
            except (bt.errors.NoDataError, bt.errors.SymbolNotFoundError):
                lost.append(option)  # it would stop the whole run
    print(f"Options      : {len(found)} loaded, {len(lost)} without prices in these dates", *lost)
    return (FUTURE, *found)


class SupertrendVwapOptions(bt.Strategy):
    # One account for all trades. The future only gives signals. main() adds the options.
    symbols, exchange, interval = (FUTURE,), EXCHANGE, INTERVAL
    product = "MIS"
    atr_period, multiplier, stop_pct = ATR_PERIOD, MULTIPLIER, STOP_PCT
    no_price = []  # signals whose option did not trade in time

    def init(self):
        future = self.data[FUTURE]
        self.price = future.close
        self.line, self.direction = self.I(
            ta.supertrend, future.high, future.low, future.close, self.atr_period, self.multiplier)
        self.vwap = self.I(ta.vwap, future.high, future.low, future.close, future.volume)
        self.option, self.side, self.age, self.waited = None, None, 0, 0
        type(self).no_price = []

    def agreement(self, bar):
        """CE when both point up on this bar, PE when both point down, None otherwise."""
        price, vwap = self.price[bar], self.vwap[bar]
        if self.direction[bar] == -1 and price > vwap:  # -1 is an uptrend in openalgo.ta
            return "CE"
        if self.direction[bar] == 1 and price < vwap:
            return "PE"
        return None

    def on_bar(self, bars):
        if FUTURE not in bars:  # no bar, or too few earlier ones
            return
        holding = self.option and self.positions[self.option].is_long
        if self.orders:  # the option has not traded since the order
            self.waited += 1
            if not holding and self.waited == 2:  # too late to buy. A sale goes on waiting
                self.cancel_all()
                self.no_price.append((self.now, self.option))
            return
        side = self.agreement(-1)
        if holding:
            self.age += 1
            if side != self.side:  # a turn within one bar only closes, it opens nothing
                self.exit(symbol=self.option)
            elif MAX_BARS and self.age >= MAX_BARS:
                self.exit(symbol=self.option, reason="time_exit")
            return
        starts = side is not None and side != self.agreement(-2)
        in_window = FIRST_ENTRY <= f"{self.now:%H:%M}" < LAST_ENTRY
        # Not on the last day: time value goes within hours, and noise alone hits the stop.
        last_day = self.now.date() >= self.instrument(FUTURE).last_trading_day
        if starts and in_window and not last_day:
            self.enter(side, bars)

    def enter(self, side, bars):
        option = f"{SERIES}{nearest(self.price[-1])}{side}"
        if option not in bars:  # an old price would size and fill the trade wrongly
            self.no_price.append((self.now, option))
            return
        # Whole lots, rounded down. If none fits the risk, the engine skips the order.
        self.buy(symbol=option, size=bt.size.fixed_risk(RISK_PCT), stop=bt.pct(self.stop_pct))
        self.option, self.side, self.age, self.waited = option, side, 0, 0


def report(result, no_price):
    """The result, what the costs took, missed signals and the engine's notes."""
    print(result.summary())
    trades, m = result.trade_list(), result.metrics
    if len(trades):
        # Slippage sits inside the fill prices, so add it back to see what the rules earned.
        before, costs = m["gross_pnl"] + m["total_slippage"], m["total_costs"] + m["total_slippage"]
        print(f"Charges      : Rs {m['total_costs']:,.2f}, and slippage Rs {m['total_slippage']:,.2f}")
        print(f"Before both  : Rs {before:,.2f}", end="")
        print(f", they took {costs / before:.0%} of it" if before > 0 else ", so it lost even without costs")
        # "signal": they no longer agreed, "leg_sl": stop-loss, "scheduler": square-off
        print(trades.groupby([trades["symbol"].str[-2:], "exit_reason"])["net_pnl"]
              .agg(["count", "sum"]).round(0).to_string())
    small = (result.skipped["reason"] == "rounded_to_zero").sum()
    print(f"Not traded   : {small} signals where one lot risked more than {RISK_PCT} percent, "
          f"{len(no_price)} where the option did not trade in time")
    print(f"Fills, stops : on {result.assumptions['base']} bars")
    print("Contract     :", result.assumptions["instruments"].split("; ")[-1])
    for text in result.warnings:  # print(result) shows them in full
        print("Note:", text.split(". ")[0])


def stress(result):
    """The same rules with worse and later fills. A profit that vanishes here was thin."""
    runs = {
        "as above": result,
        "double slippage": result.rerun(slippage=bt.pct(2 * SLIPPAGE_PCT)),
        "entries one bar later": result.rerun(delay_entries=1),
    }
    print(f"{'Stress test':<22} trades  net profit Rs")
    for label, run in runs.items():
        other = any(text.startswith("The data differ") for text in run.warnings)
        print(f"{label:<22} {len(run.trade_list()):>6} {run.metrics['net_profit']:>14,.0f}"
              + "  (got other prices, do not compare)" * other)


def main():
    client, results = connect(), {}
    for name, (start, end) in PERIODS.items():
        print(f"\n{name}: {start} to {end}")
        SupertrendVwapOptions.symbols = contracts(client, start, end)
        result = bt.backtest(SupertrendVwapOptions, client, start=start, end=end, capital=CAPITAL,
                             slippage=bt.pct(SLIPPAGE_PCT), square_off=SQUARE_OFF,
                             max_trades_per_day=MAX_TRADES)
        report(result, SupertrendVwapOptions.no_price)
        stress(result)
        results[name] = result
    print("\nA few weeks of one expiry are a first look and no proof.")
    return results


if __name__ == "__main__":
    try:
        main()
    except bt.errors.BacktestError as problem:
        raise SystemExit(f"\nStopped: {problem}\nCheck EXPIRY and PERIODS. An expired contract needs "
                         "daily and 1-minute bars in Historify, stored while it still traded.")
