"""Donchian breakout on crypto spot with a fractional size (VectorBT)

Idea: buy when the price closes above the highest high of the last weeks, because a new
high often starts a longer move. Sell when it closes below the lowest low of the last
days. Most breakouts fail; a few long moves have to pay for them.

How it trades: signals on closed daily bars, orders fill at the next bar's open, long
only, coins bought in fractions. A daily crypto bar runs from 00:00 to 24:00 UTC, which
is 05:30 to 05:30 in India. There is no session, no weekend and no square-off.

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
SYMBOL = "BTCUSDT"          # OpenAlgo spot symbol (exchange CRYPTO); some brokers list BTCINR
CCXT_EXCHANGE, CCXT_SYMBOL = "binance", "BTC/USDT"  # used with SOURCE = "ccxt"
INTERVAL = "D"              # must be one that your source offers
START, END = "2022-01-01", "2026-11-30"
SPLIT = "2025-01-01"        # tune on the bars before this date; look at the rest last, and once
ENTRY_BARS = 20             # buy above the highest high of this many bars
EXIT_BARS = 10              # sell below the lowest low of this many bars
CAPITAL = 10_000            # in the currency the coin is quoted in
SIZE_PCT = 50               # percent of the cash in each trade
QTY_STEP = 0.00001          # smallest quantity step in coins: look it up at your exchange
# Costs. These numbers are EXAMPLES, not your fees: fill in those of your exchange.
FEE_PCT = 0.10              # percent of the order value, for each order
SLIPPAGE_PCT = 0.05         # percent that a fill is worse than the open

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
    """Two columns, entry and exit: known at each bar's close."""
    top, _, _ = ta.donchian(bars["high"], bars["low"], ENTRY_BARS)
    _, _, bottom = ta.donchian(bars["high"], bars["low"], EXIT_BARS)
    # shift(1): the channel before this bar. With this bar inside, no close could break it.
    return pd.DataFrame({"entry": bars["close"] > top.shift(1),
                         "exit": bars["close"] < bottom.shift(1)})


def backtest(bars, wanted):
    orders = wanted.shift(1, fill_value=False)  # decided at the close, traded at the next open
    return vbt.Portfolio.from_signals(
        close=bars["close"], price=bars["open"], entries=orders["entry"], exits=orders["exit"],
        size=SIZE_PCT / 100, size_type="percent", size_granularity=QTY_STEP, min_size=QTY_STEP,
        fees=FEE_PCT / 100, slippage=SLIPPAGE_PCT / 100, init_cash=CAPITAL, freq=BAR)


def report(name, bars, portfolio):
    equity, trades = portfolio.value(), portfolio.trades.closed
    daily = equity.resample("1D").last().pct_change().dropna()
    print(f"\n{name}: {bars.index[0]:%Y-%m-%d} to {bars.index[-1]:%Y-%m-%d}")
    print(f"Net return      : {equity.iloc[-1] / CAPITAL - 1:.2%} "
          f"(coin itself {bars['close'].iloc[-1] / bars['open'].iloc[0] - 1:.2%})")
    print(f"Max drawdown    : {portfolio.max_drawdown():.2%}")
    # Crypto trades every day, so a year has 365 days and not 252.
    print(f"Sharpe (365 d)  : {daily.mean() / daily.std() * np.sqrt(365):.2f}")
    print(f"Closed trades   : {trades.count()} (30 or more are needed to judge)")
    print(f"Fees paid       : {portfolio.orders.fees.sum():,.2f}")
    table = trades.records_readable[["Entry Timestamp", "Exit Timestamp", "Size", "PnL"]].tail(3)
    table.insert(1, "Entry in India", table["Entry Timestamp"].dt.tz_convert("Asia/Kolkata"))
    print("Last trades (UTC, with the entry also in Indian time):")
    print(table.to_string(index=False))


def main():
    bars = load_bars()
    wanted = signals(bars)  # looks only back, so it may run over both periods at once
    print(f"Costs used: fee {FEE_PCT}% per order, slippage {SLIPPAGE_PCT}%. "
          "Replace these example values with those of your exchange.")
    results = {}
    for name, part in {"In-sample": bars.index < SPLIT, "Out-of-sample": bars.index >= SPLIT}.items():
        portfolio = backtest(bars[part], wanted[part])
        report(name, bars[part], portfolio)
        results[name] = portfolio
    return results


if __name__ == "__main__":
    main()
