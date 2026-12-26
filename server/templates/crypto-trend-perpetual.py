"""Trend following on a crypto perpetual, with fees, slippage and funding (VectorBT)

Idea: hold a perpetual long while a fast average is above a slow one, and short while it
is below. A perpetual never expires. Instead, one side pays the other a small amount every
few hours, the funding, which adds up when a position is held for weeks.

How it trades: signals on closed bars, orders fill at the next bar's open, around the
clock, always long or short after the warm-up, each position worth POSITION. Not
included: leverage limits, margin calls and liquidation.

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
SYMBOL = "BTCUSDFUT"        # OpenAlgo symbol of the perpetual (exchange CRYPTO)
CCXT_EXCHANGE, CCXT_SYMBOL = "binance", "BTC/USDT:USDT"  # used with SOURCE = "ccxt"
INTERVAL = "4h"             # must be one that your source offers
START, END = "2023-01-01", "2026-11-30"
SPLIT = "2025-07-01"        # tune on the bars before this date; look at the rest last, and once
FAST, SLOW = 20, 100        # length of the two averages, in bars
CAPITAL = 10_000            # in the currency the contract is quoted in
POSITION = 5_000            # value of each position, in the same currency
QTY_STEP = 0.001            # smallest quantity step in coins: look it up at your exchange
# Costs. These numbers are EXAMPLES, not your fees: fill in those of your exchange.
FEE_PCT = 0.05              # percent of the order value, for each order
SLIPPAGE_PCT = 0.02         # percent that a fill is worse than the open
FUNDING_PCT = 0.01          # percent of the position, longs pay shorts (negative: shorts pay)
FUNDING_HOURS = 8           # hours between two fundings, counted from 00:00 UTC

BAR = pd.Timedelta("1D" if INTERVAL == "D" else INTERVAL)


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
    """1 for long, -1 for short, 0 for none: known at each bar's close."""
    side = np.sign(ta.ema(bars["close"], FAST) - ta.ema(bars["close"], SLOW))
    side.iloc[:3 * SLOW] = 0  # an EMA needs a few lengths of history before its value settles
    return side.fillna(0)


def backtest(bars, side):
    held = side.shift(1, fill_value=0)  # decided at the close, traded at the next open
    portfolio = vbt.Portfolio.from_signals(
        close=bars["close"], price=bars["open"],
        entries=held == 1, exits=held != 1, short_entries=held == -1, short_exits=held != -1,
        size=POSITION, size_type="value", size_granularity=QTY_STEP, min_size=QTY_STEP,
        fees=FEE_PCT / 100, slippage=SLIPPAGE_PCT / 100, init_cash=CAPITAL, freq=BAR)
    # Funding is no fee per order: it is due at fixed hours on the position held then.
    step = FUNDING_HOURS * 3600
    opened = bars.index.as_unit("s").asi8
    times = (opened + int(BAR.total_seconds())) // step - opened // step
    funding = portfolio.assets() * bars["close"] * FUNDING_PCT / 100 * times
    return portfolio, funding


def report(name, bars, portfolio, funding):
    equity = portfolio.value() - funding.cumsum()
    daily = equity.resample("1D").last().pct_change().dropna()
    drawdown = (equity / equity.cummax().clip(lower=CAPITAL) - 1).min()
    trades = portfolio.trades.closed
    print(f"\n{name}: {bars.index[0]:%Y-%m-%d} to {bars.index[-1]:%Y-%m-%d}")
    print(f"Net return      : {equity.iloc[-1] / CAPITAL - 1:.2%} "
          f"(coin itself {bars['close'].iloc[-1] / bars['open'].iloc[0] - 1:.2%})")
    print(f"Max drawdown    : {drawdown:.2%}")
    # Crypto trades every day, so a year has 365 days and not 252.
    print(f"Sharpe (365 d)  : {daily.mean() / daily.std() * np.sqrt(365):.2f}")
    print(f"Closed trades   : {trades.count()} (30 or more are needed to judge)")
    print(f"Fees paid       : {portfolio.orders.fees.sum():,.2f}")
    print(f"Funding paid    : {funding.sum():,.2f} (negative: received)")


def main():
    bars = load_bars()
    side = signals(bars)  # looks only back, so it may run over both periods at once
    print(f"Costs used: fee {FEE_PCT}% per order, slippage {SLIPPAGE_PCT}%, funding {FUNDING_PCT}% "
          f"every {FUNDING_HOURS} h. Replace these example values with those of your exchange.")
    results = {}
    for name, part in {"In-sample": bars.index < SPLIT, "Out-of-sample": bars.index >= SPLIT}.items():
        portfolio, funding = backtest(bars[part], side[part])
        report(name, bars[part], portfolio, funding)
        results[name] = portfolio
    return results


if __name__ == "__main__":
    main()
