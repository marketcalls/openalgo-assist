# Moving AFL to Python or OpenScript

| Wish | Target |
|---|---|
| The same picture and alert on `/trading` | OpenScript (skill `openscript`) |
| Explorations over a list | Python scanner (skill `openalgo-python-strategy`) |
| Backtest with Indian charges | `openalgo.backtest` (skill `openalgo-backtesting`): takes column signals directly, see below |
| Crypto backtest | VectorBT (same skill): its columns are the closest thing to AFL |

**Order of work:** write the rules down in words; find lines that look ahead and say so; list `Param`s, arrays, the
delay, the prices, the size; translate; compare ten signals, not the profit.

## The example in Python

pandas works in whole columns as AFL does. `.shift(1)` is `Ref(x, -1)`.

```python
import pandas as pd
from openalgo import ta


def signals(df: pd.DataFrame, entry_bars: int = 55, exit_bars: int = 20, trend_bars: int = 200) -> pd.DataFrame:
    upper = df["high"].rolling(entry_bars).max().shift(1)                # Ref(HHV(High, n), -1)
    lower = df["low"].rolling(exit_bars).min().shift(1)                  # Ref(LLV(Low, n), -1)
    trend = df["close"].rolling(trend_bars).mean()                       # MA(Close, n)
    enter = (df["close"] > upper) & (df["close"] > trend)
    leave = df["close"] < lower
    first = lambda a, b: pd.Series(ta.exrem(a, b), index=df.index).astype(bool)    # ExRem(a, b)
    enter = first(enter, leave)
    return pd.DataFrame({"enter": enter, "leave": first(leave, enter)})
```

The test with charges, fills at the next open:

```python
import openalgo.backtest as bt


def rules(bars):
    s = signals(bars)
    return s["enter"], s["leave"]


Breakout = bt.from_signals(rules, "SBIN", "NSE", "D")
result = bt.backtest(Breakout, client, start="2021-01-01", end="2025-12-31", capital=500_000)
print(result.summary(), *result.warnings, sep="\n")
```

`client` as in the skill `openalgo-backtesting`. For Indian markets only.

## The example in OpenScript

```openscript
version 1

entryBars = input(55, "Entry bars", min = 10, max = 200, step = 5)
exitBars  = input(20, "Exit bars", min = 5, max = 100, step = 5)
trendBars = input(200, "Trend average", min = 20, max = 300, step = 10)
units     = input(100, "Quantity", min = 1)

strategy("Breakout with trend filter", overlay = true, qty = units, capital = 500000,
         commissionType = "percent", commission = 0.15)

upper = highest(high, entryBars)[1]
lower = lowest(low, exitBars)[1]
trend = sma(close, trendBars)

if close > upper and close > trend and pos.isFlat
    buy(qty = units, tag = "Long")
if close < lower and pos.isLong
    close(tag = "Long")

plot(upper, "Upper", green, style = "step")
plot(lower, "Lower", red, style = "step")
plot(trend, "Trend", gray, width = 2)
```

OpenScript runs bar by bar: the position (`pos.isFlat`) replaces `ExRem`. It fills at the next bar's open by itself,
which is `SetTradeDelays(1, 1, 1, 1)` with `BuyPrice = Open`. One chart, one symbol: an exploration has no counterpart
there. Check it with `check_openscript`.

## Functions

| AFL | Python | OpenScript |
|---|---|---|
| `Ref(x, -1)` | `x.shift(1)` | `x[1]` |
| `MA(x, n)`, `EMA(x, n)`, `WMA(x, n)` | `ta.sma(x, n)`, `ta.ema(x, n)`, `ta.wma(x, n)` | `sma`, `ema`, `wma` |
| `RSI(14)`, `ATR(14)` | `ta.rsi(close, 14)`, `ta.atr(high, low, close, 14)` | `rsi(close, 14)`, `atr(14)` |
| `MACD(12, 26)`, `Signal(12, 26, 9)` | first and second result of `ta.macd(close, 12, 26, 9)` | `macd(close, 12, 26, 9)[0]`, `[1]` |
| `BBandTop(C, 20, 2)`, `BBandBot(C, 20, 2)` | first and third result of `ta.bbands(close, 20, 2)` | `bollinger(close, 20, 2)[1]`, `[2]` |
| `HHV(x, n)`, `LLV(x, n)` | `x.rolling(n).max()`, `.min()` | `highest(x, n)`, `lowest(x, n)` |
| `Cross(a, b)` | `ta.crossover(a, b)` in a Series | `crossUp(a, b)` |
| `Cross(b, a)` | `ta.crossunder(a, b)` | `crossDown(a, b)` |
| `ExRem(a, b)`, `Flip(a, b)` | `ta.exrem(a, b)`, `ta.flip(a, b)` | the position, or a `var` |
| `BarsSince(c)` | count since the last true, with a loop or `groupby(c.cumsum()).cumcount()` | `barsSince(c)` |
| `ValueWhen(c, x, 1)` | `x.where(c).ffill()` | `valueWhen(c, x, 0)`: counts from 0 |
| `IIf(c, a, b)` | `np.where(c, a, b)` | `c ? a : b` |
| `Sum(x, n)`, `Cum(x)`, `ROC(x, n)` | `x.rolling(n).sum()`, `x.cumsum()`, `100 * x.pct_change(n)` | `sum(x, n)`, `cum(x)`, `roc(x, n)` |
| `Nz(x)`, `IsNull(x)` | `x.fillna(0)`, `x.isna()` | `orElse(x, 0)`, `isNone(x)` |
| `TimeFrameSet(inDaily) ... TimeFrameExpand` | each day's value counts from the next day on (block "daily trend" in `openalgo-python-strategy`) | `req.timeframe("1D", x)`: the last finished day |
| `Foreign("NIFTY-NSE_INDEX", "C")` | a second `client.history` call, joined by time | `req.symbol(...)` |
| `Param`, `ParamList`, `ParamToggle` | names at the top of the file | `input(...)` |
| `Optimize` | `bt.optimize(...)` | not in the language |
| `Filter`, `AddColumn` | one row for each symbol in a table | not available |
| `Buy`, `Sell`, `Short`, `Cover` | `enter`, `leave`, and the same for short | `buy`, `close`, `sell`, `close` |
| `ApplyStop` | `stop=`, `trail=` in `openalgo.backtest` | a rule on the close |

## Why numbers differ

- `EMA`, `RSI` and `ATR` start differently in each tool. Leave out the first few hundred bars.
- AmiBroker with *mixed* data can put the exchange's daily close where Python has the last minute's price.
- AmiBroker shares the capital among symbols (`MaxOpenPositions`, `PositionScore`); a loop over symbols in Python does
  not. Compare one symbol first.
- Commission in percent on one side, charges by date and type on the other.
