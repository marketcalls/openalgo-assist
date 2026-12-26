"""Walk-forward on crypto, written out step by step (VectorBT)

Idea: imagine that you had started years ago. Every few months you pick the settings that
did best on the bars so far, trade them until the next pick, and pick again. The joined
result of those trading periods is the fair one, because no pick ever saw them.

One round: 1. take TRAIN_DAYS of bars and score every setting on them; 2. pick the best
one that traded often enough; 3. trade it on the next TEST_DAYS; 4. move on by TEST_DAYS.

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
TRAIN_DAYS, TEST_DAYS = 365, 90
GRID = [(10, 60), (10, 100), (20, 60), (20, 100), (40, 100), (40, 160)]  # fast and slow average
MIN_TRADES = 10             # a setting with fewer trades in training is not picked
CAPITAL = 10_000            # in the currency the symbol is quoted in
SIZE_PCT = 50               # percent of the cash in each trade
QTY_STEP = 0.001            # smallest quantity step in coins: look it up at your exchange
# Costs. These numbers are EXAMPLES, not your fees: fill in those of your exchange.
FEE_PCT = 0.05              # percent of the order value, for each order
SLIPPAGE_PCT = 0.02         # percent that a fill is worse than the open
FUNDING_PCT_YEAR = 10       # yearly cost of holding a perpetual, percent; 0 for spot

BAR = pd.Timedelta("1D" if INTERVAL == "D" else INTERVAL)
YEARLY_BARS = pd.Timedelta("365D") / BAR  # crypto trades every day of the year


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
    up = {pair: ta.ema(bars["close"], pair[0]) > ta.ema(bars["close"], pair[1]) for pair in GRID}
    up = pd.concat(up, axis=1)
    up.iloc[:3 * max(slow for _, slow in GRID)] = False  # the averages need this long to settle
    return up


def run(bars, up):
    """Returns per bar and closed trades, for each column, after costs."""
    held = up.shift(1, fill_value=False)  # decided at the close, traded at the next open
    held.iloc[-1] = False  # sell at the last open, so every window pays for its own way out
    portfolio = vbt.Portfolio.from_signals(
        close=bars["close"], price=bars["open"], entries=held, exits=~held,
        size=SIZE_PCT / 100, size_type="percent", size_granularity=QTY_STEP, min_size=QTY_STEP,
        fees=FEE_PCT / 100, slippage=SLIPPAGE_PCT / 100, init_cash=CAPITAL, freq=BAR)
    equity = portfolio.value()
    funding = portfolio.asset_value() / equity * FUNDING_PCT_YEAR / 100 / YEARLY_BARS
    before = equity.shift(1).fillna(CAPITAL)
    return equity / before - 1 - funding, portfolio.trades.closed.count()


def sharpe(returns):
    return returns.mean() / returns.std() * np.sqrt(YEARLY_BARS)


def main():
    bars = load_bars()
    up = signals(bars)  # looks only back, so one pass serves every window
    print(f"Costs used: fee {FEE_PCT}% per order, slippage {SLIPPAGE_PCT}%, holding "
          f"{FUNDING_PCT_YEAR}% a year. Replace these example values with those of your exchange.")
    # The averages start to work after the warm-up; the first training window begins there.
    begin = bars.index[3 * max(slow for _, slow in GRID)]
    train, test = pd.Timedelta(days=TRAIN_DAYS), pd.Timedelta(days=TEST_DAYS)
    rounds, tested = [], []
    while begin + train + test <= bars.index[-1] + BAR:
        middle, stop = begin + train, begin + train + test
        old = (bars.index >= begin) & (bars.index < middle)
        new = (bars.index >= middle) & (bars.index < stop)

        returns, trades = run(bars[old], up[old])          # 1. score every setting
        scores = sharpe(returns).where(trades >= MIN_TRADES)
        # 2. pick the best one, or none when all traded too rarely
        pick = tuple(int(n) for n in scores.idxmax()) if scores.notna().any() else None
        if pick is None:
            result, count = pd.Series(0.0, index=bars.index[new]), 0  # stay in cash
        else:
            result, counts = run(bars[new], up.loc[new, [pick]])      # 3. trade the pick
            result, count = result.iloc[:, 0], counts.iloc[0]
        rounds.append({"test from": f"{middle:%Y-%m-%d}", "to": f"{stop:%Y-%m-%d}", "pick": pick,
                       "train sharpe": scores.max(), "test sharpe": sharpe(result),
                       "test return %": ((1 + result).prod() - 1) * 100, "trades": count})
        tested.append(result)
        begin += test                                      # 4. move on

    if not rounds:
        raise SystemExit("Not enough bars for one round: use an earlier START or shorter windows.")
    table, joined = pd.DataFrame(rounds), pd.concat(tested)
    growth = (1 + joined).cumprod()
    print("\n" + table.round(2).to_string(index=False))
    print(f"\nOut-of-sample, all test windows joined: {joined.index[0]:%Y-%m-%d} to {joined.index[-1]:%Y-%m-%d}")
    print(f"Net return      : {growth.iloc[-1] - 1:.2%}")
    print(f"Max drawdown    : {(growth / growth.cummax().clip(lower=1) - 1).min():.2%}")
    print(f"Sharpe (365 d)  : {sharpe(joined):.2f} (average in training {table['train sharpe'].mean():.2f})")
    print(f"Windows in profit: {(table['test return %'] > 0).mean():.0%} of {len(table)}")
    print(f"Closed trades   : {table['trades'].sum()} (30 or more are needed to judge)")
    return {"rounds": table, "returns": joined}


if __name__ == "__main__":
    main()
