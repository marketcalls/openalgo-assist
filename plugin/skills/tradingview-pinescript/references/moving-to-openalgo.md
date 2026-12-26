# Moving a Pine Script to OpenAlgo

| Goal | Target | Why |
|---|---|---|
| See it on `/trading`, alert, quick test | **OpenScript** (skill `openscript`) | the closest language; `check_openscript` finds mistakes before the user does |
| Many symbols, own arithmetic, tables | **Python** with `openalgo.ta` (skill `openalgo-python-strategy`) | loops over a watchlist |
| Indian charges, walk-forward, robustness | **`openalgo.backtest`** (skill `openalgo-backtesting`) | the test is stricter than Pine's |
| Crypto test with funding | **VectorBT** (same skill) | |

## Order of work

1. Read the whole script and write down its rules in words. Port the rules, not the lines.
2. Look for repainting first. A script that reads the future has no honest port: say so, and port what it could have
   known.
3. List inputs, series, state (`var`), requests of other timeframes, orders, drawings.
4. Translate. Tables: below for Python; for OpenScript the complete one is in the skill `openscript`, file
   `references/porting.md`, section *Pine*.
5. OpenScript: `check_openscript` until it is clean. Python: `get_indicator(name, language: "python")` for each function.
6. Tell the user how to compare: the same symbol, exchange and interval, ten signals side by side, not the total profit.

There is no import button for Pine on `/trading`; the result is pasted as OpenScript.

## The example as OpenScript

The strategy of the main page, line by line. It compiles without findings.

```openscript
version 1

fastLen  = input(20, "Fast EMA", min = 1)
slowLen  = input(50, "Slow EMA", min = 2)
trendLen = input(50, "Daily trend EMA", min = 2)
stopAtr  = input(3.0, "Stop, times ATR", min = 0.5, step = 0.5)
units    = input(100, "Quantity", min = 1)

strategy("EMA trend, closed bars", overlay = true, qty = units, capital = 200000,
         commissionType = "percent", commission = 0.1, slippage = 2)

fast = ema(close, fastLen)
slow = ema(close, slowLen)
range14 = atr(14)
up   = crossUp(fast, slow)
down = crossDown(fast, slow)

// The confirmed read: the last finished day.
dayClose = req.timeframe("1D", close)
dayTrend = req.timeframe("1D", ema(close, trendLen))

var stopLevel: number = none
if up and dayClose > dayTrend and pos.isFlat
    buy(qty = units, tag = "Long")
    stopLevel = close - stopAtr * range14

if pos.isLong and (down or close < stopLevel)
    close(tag = "Long")

plot(fast, "Fast EMA", aqua)
plot(slow, "Slow EMA", orange)
plot(pos.isLong ? stopLevel : none, "Stop", red)
```

What changed: the inputs come before `strategy(...)`; `req.timeframe` reads the last finished day by itself; `:=`
becomes `=`; colours are bare names; `pos.isFlat` stands for `strategy.position_size == 0`.

## The example as Python signals

```python
import pandas as pd
from openalgo import ta


def daily_trend(df: pd.DataFrame, length: int = 50) -> pd.Series:
    """True while yesterday's close was above yesterday's average. The day of a crypto symbol ends at 00:00 UTC."""
    day = df.index.normalize()
    close = df["close"].groupby(day).last()
    above = (close > ta.ema(close, length)).shift(1, fill_value=False)      # what was known this morning
    return pd.Series(above.reindex(day).to_numpy(), index=df.index)


def signals(df: pd.DataFrame, fast: int = 20, slow: int = 50, trend: int = 50) -> pd.DataFrame:
    quick, calm = ta.ema(df["close"], fast), ta.ema(df["close"], slow)
    up = pd.Series(ta.crossover(quick, calm), index=df.index).astype(bool)
    down = pd.Series(ta.crossunder(quick, calm), index=df.index).astype(bool)
    return pd.DataFrame({"enter": up & daily_trend(df, trend), "leave": down})
```

`df` comes from `client.history` with closed bars only (see `openalgo-python-strategy`). For crypto put the index into
UTC first: `df.index = df.index.tz_convert("UTC")`, so that a day ends where the exchange ends it.

| Pine | Python with openalgo.ta |
|---|---|
| `x[1]` | `x.shift(1)` |
| `ta.sma`, `ta.ema`, `ta.rsi`, `ta.atr(14)` | `ta.sma(x, n)`, `ta.ema(x, n)`, `ta.rsi(x, n)`, `ta.atr(high, low, close, 14)` |
| `ta.crossover(a, b)` | `ta.crossover(a, b)`: an array, wrap it in `pd.Series(..., index=df.index)` |
| `ta.highest(high, 20)[1]` | `df["high"].rolling(20).max().shift(1)` |
| `[line, signal, hist] = ta.macd(close, 12, 26, 9)` | `ta.macd(close, 12, 26, 9)`: same order |
| `[basis, upper, lower] = ta.bb(close, 20, 2)` | `ta.bbands(close, 20, 2)`: upper, middle, lower |
| `[line, dir] = ta.supertrend(3, 10)` | `ta.supertrend(high, low, close, 10, 3)`: length first; -1 is up, as in Pine |
| `[plus, minus, adx] = ta.dmi(14, 14)` | `ta.adx(high, low, close, 14)`: plus, minus, ADX |
| `var x = na` with `if` | a loop over the rows, or `ffill()` |
| `na(x)`, `nz(x)` | `x.isna()`, `x.fillna(0)` |
| `request.security(..., "D", close[1], lookahead_on)` | group by day, `shift(1)`, spread back, as above |
| `strategy.*` | `openalgo.backtest` or VectorBT, never by hand in a loop without costs |

## Why numbers still differ

- **`ta.ema` in openalgo.ta answers from the first bar**; Pine starts with an average of the first values. After a few
  hundred bars they agree. The same holds for everything built on it.
- **Data:** another feed, other session, volume or adjustment for splits. TradingView's crypto price is that of the
  exchange in its name.
- **Fills:** Pine's stops fill inside a bar; an OpenScript backtest does not fill `exit()`, so the stop is a rule on
  the close, as here.
- **Capital and size:** Pine starts with 1,000,000 when nothing is written, OpenScript with 100,000. Write it out in both.
- **Costs** are none in Pine unless declared.
- **Bars:** the two charts may start at different dates.
