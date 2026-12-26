# Building blocks for signals

Each block takes `df`, the closed bars from `client.history` (columns `open`, `high`, `low`, `close`, `volume`), and gives
one value per bar. They were run together on test data. Put the ones you need into `signals(df)`.

```python
import numpy as np
import pandas as pd
from openalgo import ta


def flag(values, index) -> pd.Series:
    """openalgo.ta returns plain arrays for crossovers and the like; give them their dates back."""
    return pd.Series(np.asarray(values), index=index).fillna(False).astype(bool)


# 1. Breakout: the level comes from the bars BEFORE this one
def breakout(df, bars=20):
    return df["close"] > df["high"].rolling(bars).max().shift(1)


# 2. One signal for each move: the first entry after an exit, and the reverse
def first_only(entries, exits):
    index = entries.index
    return flag(ta.exrem(entries, exits), index), flag(ta.exrem(exits, entries), index)


# 3. In or out on every bar: 1 from the entry bar on, 0 from the exit bar on
def holding(entries, exits):
    state = pd.Series(np.nan, index=entries.index)
    state[exits] = 0
    state[entries] = 1
    return state.ffill().fillna(0).astype(int)


# 4. Daily trend on intraday bars. Only yesterday's finished day is known today, so each day's answer counts from
#    the next date on. Moving the dates, not the rows, stays right when `daily` ends with yesterday, as it does live.
def daily_trend(intraday, daily, bars=50, day_zone="Asia/Kolkata"):   # crypto: day_zone="UTC"
    up = (daily["close"] > ta.ema(daily["close"], bars)).astype(float)
    up.index = up.index + pd.Timedelta(days=1)
    day = intraday.index.tz_convert(day_zone).tz_localize(None).normalize()
    return pd.Series(up.reindex(day, method="ffill").to_numpy(), index=intraday.index) == 1


# 5. Opening range, India: the first 15 minutes set the range, entries only after them
def opening_range(df, start="09:15", end="09:29", last_entry="14:30"):
    day = df.index.normalize()
    first = df.between_time(start, end)
    high = first["high"].groupby(first.index.normalize()).max().reindex(day).to_numpy()
    above = pd.Series(df["close"].to_numpy() > high, index=df.index)
    clock = df.index.strftime("%H:%M")
    crossed = above & ~above.shift(1, fill_value=False) & (clock > end) & (clock <= last_entry)
    return crossed & (crossed.astype(int).groupby(day).cumsum() == 1)    # only the first one of a day


# 6. Is the volume unusual? Compare with earlier bars, without this one
def volume_ratio(df, bars=20):
    return df["volume"] / df["volume"].rolling(bars).mean().shift(1)


# 7. The test for looking ahead: a signal must not change when later bars are cut off
def looks_ahead(signals, df, cuts=20):
    full = signals(df)
    for end in np.linspace(len(df) // 2, len(df) - 1, cuts, dtype=int):
        part = signals(df.iloc[:end])
        a, b = part.iloc[-1], full.iloc[end - 1]
        if not a.equals(b) and not np.allclose(a.astype(float), b.astype(float), rtol=1e-3, equal_nan=True):
            return f"bar {df.index[end - 1]} changes when the future is known"
    return None
```

## How to choose

| The idea says | Block | Watch out |
|---|---|---|
| "breaks out", "new high" | 1 | without `shift(1)` the bar is compared with itself and never breaks out |
| "buy when ... until ..." | 2 and 3 | `holding` starts on the signal bar; a trade could only start on the next one |
| "only in an uptrend on the daily chart" | 4 | the daily value of today is not known at 10:00; the block uses yesterday's |
| "first 15 minutes", "opening range" | 5 | India only; for crypto choose a fixed hour in UTC and say that it is arbitrary |
| "with volume" | 6 | an index has no volume; crypto volume can be in coins or in contracts |

Run block 7 on every `signals(df)` you write: `print(looks_ahead(signals, bars) or "no look-ahead found")`. It catches
`shift(-1)`, centred windows, and results filled in later. It cannot see a list of stocks that was chosen with today's
knowledge.

## Common ideas as rules

| Said | A first rule to propose |
|---|---|
| "oversold and turning" | RSI 14 was below 30 on the bar before and is above 30 now |
| "trend following" | EMA 20 crosses above EMA 50 while the close is above EMA 200 |
| "volatility squeeze" | Bollinger width at its lowest of 120 bars, then a close above the upper band |
| "gap up that holds" (India) | open at least 1% above yesterday's close, and after 15 minutes the low is still above that close |
| "relative strength" | the 60 day change of the stock minus the 60 day change of the index is among the best five of the list |
| "momentum in crypto" | close above the highest high of the last 55 four-hour bars |

These are starting points to argue about, not tips.
