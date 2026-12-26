"""Parameter sweep on crypto with a held-out period (VectorBT)

Idea: test many settings of one rule on the older part of the data, then check on newer
bars, which the sweep never saw, how much of the result remains. The best of many tries
always looks good, so its own profit proves little.

What to look at: how many settings make money at all, whether the good ones sit next to
each other, and whether the ranking of the first period says anything about the second.

How it trades: signals on closed bars, orders fill at the next bar's open, long only,
around the clock.

openalgo.backtest does not support crypto symbols yet, so this template uses VectorBT.
A backtest shows what would have happened in the past. It is not a forecast.
"""
import os

import numpy as np
import pandas as pd
import vectorbt as vbt
from openalgo import api, ta

# ---- Settings: change these ----
SOURCE = "openalgo"         # "openalgo": your crypto broker in OpenAlgo; "ccxt": public data
SYMBOL = "BTCUSDFUT"        # OpenAlgo symbol (exchange CRYPTO)
CCXT_EXCHANGE, CCXT_SYMBOL = "binance", "BTC/USDT:USDT"  # used with SOURCE = "ccxt"
INTERVAL = "4h"             # must be one that your source offers
START, END = "2023-01-01", "2026-11-30"
SPLIT = "2025-07-01"        # the sweep sees only the bars before this date
FAST_VALUES = (10, 15, 20, 30, 40)     # keep the grid small: every extra try adds luck
SLOW_VALUES = (60, 80, 100, 130, 160)
PLAIN = (20, 100)           # the setting you would use without any sweep
CAPITAL = 10_000            # in the currency the symbol is quoted in
SIZE_PCT = 50               # percent of the cash in each trade
QTY_STEP = 0.001            # smallest quantity step in coins: look it up at your exchange
# Costs. These numbers are EXAMPLES, not your fees: fill in those of your exchange.
FEE_PCT = 0.05              # percent of the order value, for each order
SLIPPAGE_PCT = 0.02         # percent that a fill is worse than the open
FUNDING_PCT_YEAR = 10       # yearly cost of holding a perpetual, percent; 0 for spot

BAR = pd.Timedelta("1D" if INTERVAL == "D" else INTERVAL)
GRID = [(fast, slow) for fast in FAST_VALUES for slow in SLOW_VALUES]


def load_bars():
    """Closed bars with UTC times. OpenAlgo needs your key, ccxt public data needs none."""
    if SOURCE == "openalgo":
        client = api(api_key=os.environ["OPENALGO_API_KEY"],
                     host=os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000"))
        bars = client.history(symbol=SYMBOL, exchange="CRYPTO", interval=INTERVAL,
                              start_date=START, end_date=END)
        if isinstance(bars, dict):  # the SDK returns a dict instead of bars on an error
            raise SystemExit(f"No data: {bars.get('message', bars)}")
        # Intraday times arrive in IST, daily ones as plain UTC dates.
        bars.index = (bars.index.tz_convert("UTC") if bars.index.tz
                      else bars.index.tz_localize("UTC"))
    else:
        import ccxt
        exchange = getattr(ccxt, CCXT_EXCHANGE)({"enableRateLimit": True})
        rows, since = [], exchange.parse8601(f"{START}T00:00:00Z")
        while since < exchange.parse8601(f"{END}T23:59:59Z"):
            page = exchange.fetch_ohlcv(CCXT_SYMBOL, "1d" if INTERVAL == "D" else INTERVAL,
                                        since=since, limit=1000)
            if not page:
                break
            rows += page
            since = page[-1][0] + 1
        bars = pd.DataFrame(rows, columns=["time", "open", "high", "low", "close", "volume"])
        bars = bars.set_index(pd.to_datetime(bars.pop("time"), unit="ms", utc=True))[:END]
    # The newest bar can still be moving. Keep only bars that have closed.
    bars = bars[bars.index + BAR <= pd.Timestamp.now("UTC")]
    if bars.empty:
        raise SystemExit("No closed bars: check the symbol, the interval and the dates.")
    missing = len(pd.date_range(bars.index[0], bars.index[-1], freq=BAR)) - len(bars)
    print(f"{len(bars)} bars, {bars.index[0]:%Y-%m-%d %H:%M} to {bars.index[-1]:%Y-%m-%d %H:%M} UTC, "
          f"{missing} missing")
    return bars[["open", "high", "low", "close", "volume"]].astype(float)


def signals(bars):
    """One column per setting: True while the fast average is above the slow one."""
    ema = {n: ta.ema(bars["close"], n) for n in {*FAST_VALUES, *SLOW_VALUES, *PLAIN}}
    up = pd.concat({pair: ema[pair[0]] > ema[pair[1]] for pair in {*GRID, PLAIN}}, axis=1)
    up.iloc[:3 * max(SLOW_VALUES)] = False  # the same warm-up for all, so that they compare
    return up.sort_index(axis=1)


def score(bars, up):
    """Yearly Sharpe ratio, return and closed trades of each setting, after costs."""
    held = up.shift(1, fill_value=False)  # decided at the close, traded at the next open
    portfolio = vbt.Portfolio.from_signals(
        close=bars["close"], price=bars["open"], entries=held, exits=~held,
        size=SIZE_PCT / 100, size_type="percent", size_granularity=QTY_STEP, min_size=QTY_STEP,
        fees=FEE_PCT / 100, slippage=SLIPPAGE_PCT / 100, init_cash=CAPITAL, freq=BAR)
    equity = portfolio.value()
    invested = portfolio.asset_value() / equity
    # Holding costs, spread evenly over the bars. A year of crypto has 365 days.
    yearly_bars = pd.Timedelta("365D") / BAR
    returns = equity.pct_change().fillna(0) - invested * FUNDING_PCT_YEAR / 100 / yearly_bars
    return pd.DataFrame({
        "sharpe": returns.mean() / returns.std() * np.sqrt(yearly_bars),
        "return_pct": ((1 + returns).prod() - 1) * 100,
        "trades": portfolio.trades.closed.count(),
    })


def main():
    bars = load_bars()
    up = signals(bars)  # looks only back, so it may run over both periods at once
    print(f"Costs used: fee {FEE_PCT}% per order, slippage {SLIPPAGE_PCT}%, holding "
          f"{FUNDING_PCT_YEAR}% a year. Replace these example values with those of your exchange.")
    seen = bars.index < SPLIT
    first, second = score(bars[seen], up[seen]), score(bars[~seen], up[~seen])

    grid = first.loc[GRID]
    print(f"\nSweep before {SPLIT}: {len(GRID)} settings tried, "
          f"{(grid['return_pct'] > 0).mean():.0%} of them in profit")
    print("Sharpe ratio by setting (fast down, slow across). Look for an area, not for a peak:")
    print(grid["sharpe"].unstack().round(2).to_string())

    best = tuple(int(n) for n in grid["sharpe"].idxmax())
    print(f"\nHeld-out period from {SPLIT}")
    for name, pair in {"Picked by the sweep": best, "Plain": PLAIN}.items():
        before, after = first.loc[pair], second.loc[pair]
        print(f"{name:<20} {pair}: Sharpe {before['sharpe']:.2f} before, {after['sharpe']:.2f} after; "
              f"return {after['return_pct']:.1f}% in {after['trades']:.0f} closed trades")
    print(f"{'Median of all':<20} : Sharpe {grid['sharpe'].median():.2f} before, "
          f"{second.loc[GRID, 'sharpe'].median():.2f} after")
    # 1: the same order in both periods. Around 0: the first period's ranking was luck.
    print(f"Rank correlation of the two periods: "
          f"{grid['sharpe'].rank().corr(second.loc[GRID, 'sharpe'].rank()):.2f}")
    return {"first": first, "second": second, "best": best}


if __name__ == "__main__":
    main()
