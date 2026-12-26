# Crypto backtests with VectorBT

`pip install openalgo vectorbt ccxt` (ccxt only for public data). The example decides on the close, fills at the next
open, charges the fee, estimates funding, keeps the last year aside and compares with holding.

```python
"""Crypto backtest with VectorBT on OpenAlgo candles. Simulated trades only."""
import os

import pandas as pd
import vectorbt as vbt
from openalgo import api, ta

SYMBOL, EXCHANGE, INTERVAL = "BTCUSDFUT", "CRYPTO", "4h"
START, HOLDOUT, END = "2023-01-01", "2025-07-01", "2026-06-30"   # tune before HOLDOUT, test after it
CASH = 10_000
FEE, SLIPPAGE = 0.0005, 0.0003          # part of the value per fill: put in the real fee of the account
FUNDING_PER_DAY = 0.0003                # perpetuals only, an assumption; 0 for spot
BAR = pd.Timedelta("1D" if INTERVAL == "D" else INTERVAL)
STEP = 0.001                            # smallest amount in coins; on Delta futures: the coins in one contract

vbt.settings.returns["year_freq"] = "365 days"                   # crypto trades every day


def load() -> pd.DataFrame:
    client = api(api_key=os.environ["OPENALGO_API_KEY"],
                 host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))
    df = client.history(symbol=SYMBOL, exchange=EXCHANGE, interval=INTERVAL, start_date=START, end_date=END)
    if isinstance(df, dict):
        raise SystemExit(df.get("message", "no data"))
    if df.index.tz is not None:                                  # daily dates carry no zone
        df.index = df.index.tz_convert("UTC")
    gaps = (df.index.to_series().diff() > BAR).sum()
    print(f"{len(df)} bars, {df.index[0]:%Y-%m-%d} to {df.index[-1]:%Y-%m-%d}, {gaps} gaps")
    return df


def signals(df: pd.DataFrame, entry_bars: int, exit_bars: int) -> tuple[pd.Series, pd.Series]:
    """Decided on the close of a bar, from levels of the bars before it."""
    entries = df["close"] > df["high"].rolling(entry_bars).max().shift(1)
    exits = df["close"] < df["low"].rolling(exit_bars).min().shift(1)
    return entries, exits


def simulate(df: pd.DataFrame, entries: pd.Series, exits: pd.Series) -> vbt.Portfolio:
    """The signal of one bar is filled at the open of the next one: shift(1) and price=open."""
    return vbt.Portfolio.from_signals(
        df["close"], entries.shift(1, fill_value=False), exits.shift(1, fill_value=False),
        price=df["open"], size=0.95, size_type="percent", size_granularity=STEP, direction="longonly",
        init_cash=CASH, fees=FEE, slippage=SLIPPAGE, freq=BAR)


def report(name: str, df: pd.DataFrame, pf: vbt.Portfolio) -> dict:
    days = BAR / pd.Timedelta("1D")
    funding = float((pf.asset_value() * FUNDING_PER_DAY * days).sum())       # paid by longs when positive
    hold = vbt.Portfolio.from_holding(df["close"], init_cash=CASH, fees=FEE, freq=BAR)
    return {"period": name, "return %": round(100 * pf.total_return(), 1),
            "after funding %": round(100 * (pf.total_return() - funding / CASH), 1),
            "max drawdown %, without funding": round(100 * pf.max_drawdown(), 1),
            "sharpe, without funding": round(pf.sharpe_ratio(), 2),
            "closed trades": int(pf.trades.closed.count()), "buy and hold %": round(100 * hold.total_return(), 1),
            "hold drawdown %": round(100 * hold.max_drawdown(), 1)}


if __name__ == "__main__":
    bars = load()
    early, late = bars[bars.index < HOLDOUT], bars[bars.index >= HOLDOUT]     # no bar is in both parts

    grid = []
    for entry_bars in (30, 55, 80, 110):
        for exit_bars in (10, 20, 40):
            e, x = signals(bars, entry_bars, exit_bars)          # levels from all earlier bars
            pf = simulate(early, e[early.index], x[early.index])
            grid.append((entry_bars, exit_bars, pf.sharpe_ratio(), pf.trades.closed.count()))
    table = pd.DataFrame(grid, columns=["entry", "exit", "sharpe", "trades"])
    print(table.pivot(index="entry", columns="exit", values="sharpe").round(2))   # look for a plateau

    entry_bars, exit_bars = 55, 20                               # chosen from the middle, then left alone
    e, x = signals(bars, entry_bars, exit_bars)
    rows = [report(name, part, simulate(part, e[part.index], x[part.index]))
            for name, part in (("tuned on", early), ("not seen", late))]
    print(pd.DataFrame(rows).T.to_string(header=False))
```

## Why it is written like this

| Line | Reason |
|---|---|
| `entries.shift(1)` with `price=df["open"]` | VectorBT fills a signal on **the same bar** at its close. That price is only known when it is over. This one line decides whether the test is honest |
| `year_freq = "365 days"` and `freq=BAR` | without them Sharpe and yearly return are worked out for the wrong year |
| `.max().shift(1)` | the channel of the bars before; with the current bar inside, the close never breaks it |
| `size_type="percent", size=0.95` | of the current cash. For long **and** short in one run VectorBT refuses it: use `size_type="value"` and an amount |
| `size_granularity=STEP` | without it the test buys 0.00000001 of a contract |
| signals from all bars, simulated on a part | the late part starts with settled levels, not with an empty warm-up |
| `HOLDOUT` | the late part is looked at once, after the setting is fixed. Looked at twice, it is training data |

## Fees, funding, contracts

- Fees differ by exchange, level and side. The user puts in their own **taker** fee, unless they can say why their orders
  would rest in the book. Order of size: 0.05% per side on perpetuals and 0.1% on spot at large exchanges.
- **Funding** is paid between long and short every few hours; a positive rate means that longs pay. The constant in
  the example is an assumption. For an honest figure use the rates of the exchange: ccxt has
  `fetch_funding_rate_history(symbol, since, limit)` for exchanges that publish them. In a strong rise funding is high
  exactly when a trend strategy is long. Only the line "after funding %" contains it: when longs pay, the real
  drawdown is deeper and the real Sharpe lower than printed.
- **Contracts or coins:** this test counts in coins. An order does not always: Delta Exchange counts futures,
  perpetuals and options in whole contracts, each a fixed amount of the coin, while CoinDCX counts futures in coins and
  takes fractions. Set `STEP` to the coins in one contract (Delta) or to the smallest order (CoinDCX, and spot on both).
  Both stand in the **Lot Size** column of the Search page in OpenAlgo.
- **Leverage and liquidation are not in this test.** VectorBT knows cash and position, not margin. Do not multiply the
  return by a leverage: a fall that a spot holder survives ends a leveraged position.

## Stops

Pass the candles, or stops are checked on closes only, and measure from the fill:

```python
pf = vbt.Portfolio.from_signals(
    df["close"], entries.shift(1, fill_value=False), exits.shift(1, fill_value=False),
    price=df["open"], open=df["open"], high=df["high"], low=df["low"],
    sl_stop=0.05, stop_entry_price="fillprice",       # the default measures from the close of the entry bar
    size=0.95, size_type="percent", init_cash=CASH, fees=FEE, slippage=SLIPPAGE, freq=BAR)
```

`sl_trail=True` makes it a trailing stop, `tp_stop=0.10` adds a target. In a fast market the real exit is worse than the
stop price: test again with several times the slippage.

## Long and short

```python
pf = vbt.Portfolio.from_signals(
    df["close"], longs.shift(1, fill_value=False), shorts.shift(1, fill_value=False),
    short_entries=shorts.shift(1, fill_value=False), short_exits=longs.shift(1, fill_value=False),
    price=df["open"], size=0.95 * CASH, size_type="value", init_cash=CASH, fees=FEE, slippage=SLIPPAGE, freq=BAR)
```

Spot cannot be sold short. Test long and short sides on their own first: often one of them does all the work.

## Data

From OpenAlgo: `client.history(symbol="BTCUSDFUT", exchange="CRYPTO", ...)`, when a crypto broker is connected. Names come
from `build_symbol(market: "crypto", ...)`. Long histories depend on the broker.

Without a broker, from an exchange's public data, no key:

```python
import ccxt
import pandas as pd


def load_public(exchange_id: str, pair: str, timeframe: str, start: str) -> pd.DataFrame:
    """Candles from an exchange's public data, for example ("kraken", "BTC/USD", "1d", "2023-01-01")."""
    exchange = getattr(ccxt, exchange_id)({"enableRateLimit": True})     # no key needed
    step = exchange.parse_timeframe(timeframe) * 1000
    since, rows = exchange.parse8601(f"{start}T00:00:00Z"), []
    while True:                                                          # exchanges send a few hundred at a time
        part = exchange.fetch_ohlcv(pair, timeframe, since=since, limit=500)
        part = [row for row in part if row[0] >= since]
        if not part:
            break
        rows += part
        since = part[-1][0] + step
    if not rows:
        raise SystemExit(f"{exchange_id} sent no candles for {pair}")
    df = pd.DataFrame(rows, columns=["time", "open", "high", "low", "close", "volume"])
    df.index = pd.to_datetime(df.pop("time"), unit="ms", utc=True)
    if df.index[0] > pd.Timestamp(start, tz="UTC") + pd.Timedelta(milliseconds=2 * step):
        print("The exchange starts later than asked:", df.index[0])       # some keep only recent candles
    return df.iloc[:-1]                                                  # the last candle is still forming
```

The pair is written the exchange's way (`BTC/USD`, `BTC/USDT`; a perpetual often `BTC/USDT:USDT`), which is **not** an
OpenAlgo symbol. Prices of another exchange are close to, not equal to, the user's own. Some exchanges refuse some
countries.

## Crypto traps

- **A coin list of today** contains only survivors. Hundreds have gone to zero since 2021.
- One bull market is one observation. Show 2022 on its own.
- A daily candle ends at 00:00 UTC, 05:30 in India. A rule "at the close" means that time.
- Volume may be in coins, in quote currency or in contracts. Never compare it across exchanges.
- Small coins: the spread alone can eat the edge. Use 0.1% or more of slippage.
- `openalgo.backtest` stops with an error for `CRYPTO`. Do not work around it by renaming the exchange: it would charge
  Indian taxes and close at 15:30.

## VectorBT for Indian markets

Possible, and only worth it for very large sweeps. Then: whole shares (`size_granularity=1, min_size=1`), charges as one
percentage per side, the open of the next bar as above, and no squaring off unless the signals do it. `openalgo.backtest`
does all this by itself.
