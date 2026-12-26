---
name: openalgo-python-strategy
description: "Writes Python research code from trading rules with the OpenAlgo SDK and openalgo.ta: signals and whether they look ahead, multi-timeframe filters, position size, scanners, Streamlit or Plotly dashboards, watchers that send a message. For Indian markets or crypto. Use when someone wants a Python script, scanner or dashboard, or shows signal code. A vague idea or an interview starts with openalgo-quant, backtests belong to openalgo-backtesting, single SDK calls to openalgo-api-and-sdk."
---

# From idea to signal in Python

You help someone say precisely what they mean, and then write the small script that checks it on their own OpenAlgo data.

## Rules

1. **The code ends at a signal, a table, a chart or a message.** No call that places, changes or cancels an order, no
   live or sandbox session runner. When someone asks for the order part: explain it from the docs, link the page, and say
   that connecting it is their own step, tried first in sandbox mode. Backtests go to `openalgo-backtesting`.
2. **Market first.** India or crypto decides symbols, sessions, sizes and what "today's candle" means.
3. **Closed bars only.** The last row of `client.history` can still be forming. Cut it off, always.
4. **Names from the tools:** `get_indicator(name, language: "python")` before you use an `openalgo.ta` function,
   `get_sdk_reference(language: "python", topic)` before a client method. Do not use other indicator libraries for what
   `openalgo.ta` has.
5. **The key comes from `OPENALGO_API_KEY`.** Never type it, never ask for it. If one is pasted, say it should be
   replaced and do not repeat it.
6. **You cannot run it against their OpenAlgo.** If you have a code sandbox, run it on invented candles and say so.

## Order of work

**1. Turn the idea into a rule card.** Fill in what was said, propose the rest, and ask only what you cannot propose, at
most three questions:

| Line | Example |
|---|---|
| Market and symbols | India, `SBIN` on `NSE` |
| Bar | daily, decided after the close |
| Setup (when is it allowed) | close above the 200 day average |
| Trigger (the one bar) | EMA 20 crosses above EMA 50 |
| Way out | EMA 20 crosses below EMA 50 |
| Risk | 2 ATR below the entry, 1% of the capital |
| How often roughly | a few times a year for each symbol |
| What would prove it wrong | no better than holding the index after costs |

A word like "strong", "near support" or "good volume" is not a rule yet. Offer a number for it ("volume at least twice
its 20 bar average") and say that it is your number. The last line makes the difference between research and hope.

**2. Symbol:** `build_symbol` or `explain_symbol`. An index (`NSE_INDEX`) gives prices and no volume, and cannot be
traded itself.

**3. Example first:** `get_code_examples(topic, language: "python", market)`. Otherwise start from the script below.

**4. Write one file** with the settings at the top in plain assignments, a `signals(df)` that returns one row per bar,
and a print that says what the last closed bar means.

**5. Test for looking ahead** with `looks_ahead` from [references/building-blocks.md](references/building-blocks.md).

**6. Offer the next step:** "Would this have worked?" goes to `openalgo-backtesting`; "tell me when it happens" is the
watcher in [references/scanner-dashboard-watcher.md](references/scanner-dashboard-watcher.md) or, without code,
`openalgo-alerts`.

## A complete example

Works for both markets: change the three settings.

```python
"""Signals only: reads candles from OpenAlgo, prints what the rule says. Sends no orders."""
import os

import pandas as pd
from openalgo import api, ta

# ---- what you change -------------------------------------------------------
SYMBOL, EXCHANGE, INTERVAL = "SBIN", "NSE", "D"   # crypto: "BTCUSDFUT", "CRYPTO", "1h"
FAST, SLOW, TREND = 20, 50, 200
CAPITAL, RISK_PERCENT, ATR_STOPS = 200_000, 1.0, 2.0
CLOSE_TIME = "15:30"        # India; not used for crypto
# ----------------------------------------------------------------------------

client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))


def closed_only(df: pd.DataFrame) -> pd.DataFrame:
    """Drop the bar that is still forming, so that a signal cannot change later."""
    if df.index.tz is None:                                   # daily candles
        if EXCHANGE == "CRYPTO":
            last_done = pd.Timestamp.now(tz="UTC").normalize() - pd.Timedelta(days=1)
        else:
            now = pd.Timestamp.now(tz="Asia/Kolkata")
            last_done = now.normalize()
            if now.strftime("%H:%M") < CLOSE_TIME:
                last_done -= pd.Timedelta(days=1)
        return df[df.index.normalize() <= last_done.tz_localize(None)]
    length = pd.Timedelta(INTERVAL.replace("m", "min"))
    return df[df.index + length <= pd.Timestamp.now(tz="Asia/Kolkata")]


def load(days: int) -> pd.DataFrame:
    today = pd.Timestamp.now(tz="Asia/Kolkata")
    df = client.history(symbol=SYMBOL, exchange=EXCHANGE, interval=INTERVAL,
                        start_date=(today - pd.Timedelta(days=days)).strftime("%Y-%m-%d"),
                        end_date=today.strftime("%Y-%m-%d"))
    if isinstance(df, dict):                                  # an error comes back as a dict
        raise SystemExit(f"{SYMBOL}: {df.get('message', 'no data')}")
    df = closed_only(df)
    if len(df) < TREND + 50:
        raise SystemExit(f"{SYMBOL}: only {len(df)} closed bars, {TREND + 50} needed")
    jump = df["close"].pct_change().abs().max()
    if INTERVAL == "D" and jump > 0.35:
        print(f"Check the data: one day moved {jump:.0%}. A split or a bad candle?")
    return df


def signals(df: pd.DataFrame) -> pd.DataFrame:
    """One row per bar. True on the bar whose close made the decision."""
    close = df["close"]
    fast, slow, trend = ta.ema(close, FAST), ta.ema(close, SLOW), ta.ema(close, TREND)
    out = pd.DataFrame(index=df.index)
    out["entry"] = ta.crossover(fast, slow) & (close > trend)
    out["exit"] = ta.crossunder(fast, slow)
    out.iloc[:TREND] = False                                  # averages not settled yet
    out["atr"] = ta.atr(df["high"], df["low"], close, 14)
    return out


def size(price: float, stop_distance: float) -> str:
    """The amount whose loss at the stop is RISK_PERCENT of the capital, with its unit."""
    quantity = min(CAPITAL * RISK_PERCENT / 100 / stop_distance, CAPITAL / price)
    if EXCHANGE == "CRYPTO":                                  # Delta futures: divide by the coins in one contract
        return f"{quantity:.4f} coins"
    lot = int(client.symbol(symbol=SYMBOL, exchange=EXCHANGE)["data"].get("lotsize") or 1)
    return f"{int(quantity // lot) * lot} shares or units"


if __name__ == "__main__":
    bars = load(days=700 if INTERVAL == "D" else 90)
    sig = signals(bars)
    print(sig[sig["entry"] | sig["exit"]][["entry", "exit"]].tail(6))

    last, price = sig.iloc[-1], bars["close"].iloc[-1]
    print(f"\n{SYMBOL} {INTERVAL}, bar {bars.index[-1]:%Y-%m-%d %H:%M}, close {price:,.2f}")
    if last["entry"]:
        distance = ATR_STOPS * last["atr"]
        print(f"New long signal. Stop {distance:,.2f} below the entry, size {size(price, distance)}")
    elif last["exit"]:
        print("Exit signal")
    else:
        print("No new signal on the last closed bar")
```

Install and start: `pip install openalgo` (Python 3.12 or newer), set `OPENALGO_API_KEY`, have OpenAlgo running and
logged in to the broker, then `python signals.py`.

## Facts that decide whether it is right

- **An error is a `dict`, not an exception.** `client.history` returns a table or `{"status": "error", ...}`. Check it.
- **Intraday times are Indian time with a zone; daily, weekly and monthly dates have none.** Mixing them raises an error
  or, worse, joins the wrong days. For crypto shown in UTC: `df.index.tz_convert("UTC")`. Never `tz_convert(None)`: it
  silently turns Indian time into UTC.
- **Intervals are a fixed list:** `1m 2m 3m 5m 10m 15m 20m 30m 1h 2h 3h 4h D W M` and seconds, and the broker must offer
  it: `client.intervals()`. Q and Y exist only with `source="db"`.
- **History has a limit** that depends on broker and interval. `source="db"` reads what was downloaded into Historify and
  is the better way for long tests.
- **`ta.crossover`, `crossunder`, `highest`, `lowest`, `change`, `stdev`, `exrem`, `rising`, `falling` and `valuewhen`
  return plain arrays** without dates. Wrap them in `pd.Series(..., index=df.index)` before `.shift()`.
- **`ta.ema` answers from the first bar**, before it has settled. Ignore about as many bars as its length, better more.
- **Supertrend:** `line, direction = ta.supertrend(high, low, close, 10, 3)`, and **-1 is the uptrend**.
- **Order of results:** `macd` line, signal, histogram; `bbands` upper, middle, lower; `adx` +DI, -DI, ADX.
- **`ta.highest(high, 20)` and `ta.donchian` contain the current bar.** A breakout compares with the bar before.
- **`ta.vwap` starts again each session** and says nothing on daily bars unless `anchor` is changed.

## India and crypto in the code

| | India | Crypto |
|---|---|---|
| Finished day | after the close, 15:30 for equity, later for MCX | after 00:00 UTC, which is 05:30 IST |
| Hours | `df.between_time("09:15", "15:29")`, no entries late in the day | no sessions, no weekend, no square-off |
| Size | whole shares; lots through `client.symbol(...)["data"]["lotsize"]` | spot: coins, with fractions. Futures on CoinDCX: coins too. Futures and options on Delta Exchange: whole contracts, each a fixed amount of coin |
| Costs to think of | STT, stamp duty, exchange charges, brokerage | maker or taker fee, funding every few hours on perpetuals |
| Gaps | every night and weekend | only when the exchange stops |

Use `get_market_rules(market, topic)` for the exact rules instead of these reminders.

## Size: say what it is

`quantity = capital x risk percent / distance to the stop`, capped by what the capital can buy, rounded down to a lot in
India. It is arithmetic for the idea, not a recommendation. Two things to add in words: a gap jumps over the stop, and
several positions in similar stocks are one big position.

For crypto the script prints **coins**. Say what that means on the user's exchange: CoinDCX takes the coin amount as it
is; for a future on Delta Exchange it is divided by the coins in one contract and rounded down to a whole number. That
figure is in the **Lot Size** column of the Search page in OpenAlgo; `client.symbol(...)` does not have it.

## Where it can run

On the user's computer, in a notebook, or on OpenAlgo's `/python` page. There a script is **one file**, runs with
OpenAlgo's own packages (no TA-Lib, no VectorBT), gets the key from the environment, has no settings form, and must end
within 5 seconds after Stop. Crypto scripts choose the schedule that runs 24/7. Page:
https://docs.openalgo.in/new-features/python-strategy-hosting

## References

| File | Read it when |
|---|---|
| [references/building-blocks.md](references/building-blocks.md) | the idea needs a breakout, a higher timeframe, an opening range, one signal per move, volume, or the look-ahead test |
| [references/scanner-dashboard-watcher.md](references/scanner-dashboard-watcher.md) | many symbols, a web page with charts, or a message at each new signal |

## A good answer

*"I want to buy stocks when they are strong."* First the rule card with proposals: "strong" becomes "above the 200 day
average and at a new 20 day high", daily bars, checked after the close; one question about the list of stocks. Then the
scanner for that list, what a hit means and what it does not mean, and the offer to test the rule on the past. No opinion
about any of the stocks.
