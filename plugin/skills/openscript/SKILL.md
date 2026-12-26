---
name: openscript
description: "Writes, ports, explains and fixes OpenScript (.oscript), OpenAlgo's own language for chart studies and backtest strategies on /trading. Use when someone wants an indicator, bands, a signal label, a table or a strategy test on the OpenAlgo chart, shows an OSxxxx compiler message, or wants code from another platform brought into OpenScript (Pine Script: tradingview-pinescript). Every script is compiled before it is shown. Not for Python (openalgo.ta) and not for JavaScript chart indicators."
---

# OpenScript

OpenScript (also called OpenAlgo Script) is the language of the **Scripts** panel on `/trading`. A **study** draws on the
chart. A **strategy** draws and also buys and sells, which here means: simulated trades in the Backtest panel.

Three unrelated things in OpenAlgo are called "indicator". Settle which one it is before writing:

| The person wants | It is | Skill |
|---|---|---|
| Something on their OpenAlgo chart, a `.oscript` file, a backtest on the chart | OpenScript | this one |
| A `.js` file with `registerIndicator` | JavaScript chart indicator | `openalgo-charts` |
| `ta.ema(df["close"], 20)` in a script or notebook | Python `openalgo.ta` | `openalgo-python-strategy` |

"Add an indicator to my chart" with nothing more said: OpenScript, because it is checked by a compiler and cannot reach
anything outside the chart.

## Rules

1. **Never show a script that `check_openscript` has not accepted.** Write, check, fix, check again, then show. Say that
   it was compiled, and that compiling proves the names and types, not that the idea is good.
2. **Look names up, do not recall them.** The library describes 350 names and 95 of them are planned: they exist in the
   docs and are refused by the compiler (`OS2020`). The dangerous slip is a neighbour that compiles and computes
   something else.
3. **Research only.** Strategies here are for the Backtest panel. Deploying one on the Strategies panel sends orders;
   you may explain that page, it is the user's own step, and sandbox mode comes first.
4. **No key, token or webhook address in a script**, not even in a comment.
5. If `check_openscript` cannot be reached: say that the script is not compiled yet, and that the editor checks it when
   it is saved.

## Order of work

1. **Ask only what is missing.** Market (India or crypto), symbol type, chart interval, study or strategy. For a
   strategy also: long, short or both; when out; size; whether positions may stay overnight. A reasonable default that
   you state is better than a fifth question.
2. **Look for a finished one.** `get_indicator(name, language: "openscript")` returns a study from the library with
   source. Adapting it beats writing from zero. For syntax questions use `search` ("openscript sessions").
3. **Write it** with the skeletons below. For a strategy read [references/strategies.md](references/strategies.md) first.
4. **`check_openscript(source)`.** Fix every error. Read every warning: `OS8001`, `OS8005` and `OS8010` usually mean a
   wrong result, not untidy code.
5. **Show the script, then three short things:** what it does in trading words, the settings and what to try, and how to
   put it on the chart. Name one weakness of the idea honestly.

**How the user installs it** (nothing is written to a folder by hand):

> Open `/trading`, click **Scripts** on the right edge, choose **New script**, give it a name and pick **Study** or
> **Strategy**. Replace the starter text with this script and press **Save**. The status bar should say **Ready**. Then
> press the play button (**Apply to chart**). A strategy opens the **Backtest** panel as well.

## The language in two minutes

- First line `version 1`. Then inputs, then exactly one `study(...)` or `strategy(...)`.
- The whole script runs once per bar, oldest first. `x[1]` is `x` on the previous bar.
- A block is four spaces of indentation. No braces, no semicolons, no tabs.
- `=` assigns and reassigns; there is no `:=`. `var x = 0.0` keeps its value from bar to bar; a plain name is computed
  fresh on every bar.
- `and`, `or`, `not`, `c ? a : b`, `pow(a, b)`. Text plus number needs `text(value, 2)`.
- A missing value is `none`, not zero. Arithmetic on it stays `none`; a comparison with it does not fire. That is what
  keeps a signal silent until its average exists. Do not paper over it with `orElse(x, 0)`.
- A call that returns several values is read by index: `macd(close, 12, 26, 9)[0]`. Order: `bollinger` is basis, upper,
  lower; `adx(14, 14)` is ADX, plus DI, minus DI; `supertrend(factor, atrLen)` is line, direction, and **direction below
  zero means uptrend**.
- `plot`, `fill`, `level`, `input` and `table` stand at the top level, never inside an `if`. To hide a value on some
  bars, plot `none`. Every plot needs its own title.
- Colours are bare names (`red`, `lime`, `aqua`, 19 in all) or `#ff8800`.

A study:

```openscript
version 1

len = input(20, "Length", min = 2, max = 500)
mult = input(2.0, "Width", min = 0.1, max = 10)

study("Deviation bands", overlay = true, precision = 2)

mid = sma(close, len)
width = stdev(close, len) * mult
upper = mid + width
lower = mid - width

plot(mid, "Mean", gray)
top = plot(upper, "Upper", aqua, width = 2)
bottom = plot(lower, "Lower", aqua, width = 2)
fill(top, bottom, aqua, opacity = 0.08)

if crossUp(close, lower)
    signal("Back inside", color = lime, at = "below", shape = "triangleUp")
    alert("Close is back above the lower band", id = "lowerBand")
```

A strategy for the Backtest panel, with costs filled in:

```openscript
version 1

fastLen = input(10, "Fast length", min = 1, max = 200)
slowLen = input(30, "Slow length", min = 1, max = 500)
units = input(1, "Quantity", min = 1)

strategy("Long only cross", overlay = true, qty = units, capital = 100000,
         commissionType = "percent", commission = 0.03, slippage = 1)

fast = ema(close, fastLen)
slow = ema(close, slowLen)
plot(fast, "Fast", aqua, width = 2)
plot(slow, "Slow", orange, width = 2)

if crossUp(fast, slow) and pos.isFlat
    buy(qty = units, tag = "Long")
if crossDown(fast, slow) and pos.isLong
    close(tag = "Long")
```

## Traps that compile and give a wrong report

1. **`buy` and `sell` move a position by an amount.** `sell(qty = 1)` while long 1 leaves you flat, not short. To turn
   round: `sell(qty = units + abs(pos.size), tag = "Short")` or `order.reverse()`.
2. **`exit()` and `order.bracket()` never fill in the Backtest panel.** The trade stays open for ever. Write the stop
   and the target as rules that call `close(tag = ...)`; the pattern is in
   [references/strategies.md](references/strategies.md).
3. **`session.isLastBar` with `close()` fills on the next session's first bar** in a backtest, because an order fills at
   the next bar's open. Square off earlier with a window that fits the interval. On bars of up to 10 minutes:
   `if not session.isIn("0915-1510", "Asia/Kolkata")`. The window must end no later than the start of the last bar
   but one: `1500` on 15 minutes, `1445` on 30, `1415` on 1 hour. With a later end the position is held overnight.
4. **`highest(high, 20)` contains this bar.** A breakout compares with `highest(high, 20)[1]`.
5. **`crossUp(a, b)` is one bar, `a > b` is every bar of the move.**
6. **The average goes inside the read:** `req.timeframe("1h", ema(close, 20))`, not `ema(req.timeframe("1h", close), 20)`.
7. **`"lookahead"`** (warning `OS8005`) hands the backtest tomorrow's knowledge. Never trade from it.
8. **An input read inside a `fn` body is silently empty.** Pass it in as an argument.
9. **A misspelt session window** (`"925-1500"`) compiles and never holds, so there are no trades. The form is
   `"HHMM-HHMM"`, optionally `":12345"` for Monday to Friday.
10. **Sizes:** use units, with `chart.lotSize` for contracts. `qtyType = "cash"` and `"equityPercent"` are refused
    (`OS6021`), and `"lots"` closes the wrong size. The panel does not check whether the capital was enough.
11. **Costs are zero unless declared.** `commission` and `slippage` belong into every strategy.

The full list with the compiler's codes is in [references/pitfalls.md](references/pitfalls.md).

## India and crypto

- **India:** state windows with the zone: `session.isIn("0915-1510", "Asia/Kolkata")`; trap 3 says where they end on
  15 minutes and more. Whole units; lots through `chart.lotSize`. Session times differ on MCX and CDS:
  `get_market_rules(market: "india", topic: "sessions")`.
- **Crypto:** no session, no square-off, no weekend. Remove every window rather than widening it. Spot sizes can be
  fractions (`input(0.05, "Coins", min = 0.001, step = 0.001)`), so do not `floor` them. Futures and options on
  Delta Exchange are whole contracts, and the panel counts one unit as one coin: enter the coin amount behind the
  contracts, or the profit figure is wrong by the contract size. Funding payments are not modelled. The OpenScript docs
  do not describe crypto backtests; say so, and let the user compare a few trades by hand.
  A `"1D"` read cuts the day at midnight **Indian time** in the Backtest panel, for crypto too, and in the chart's own time
  zone in a study. An exchange that counts its days in UTC has other daily highs and lows.
- The panel reports in INR whatever the instrument.

## Bringing code from elsewhere

There is no import button on `/trading`: a port is written by hand and compiled.

| Source | Read |
|---|---|
| Pine, AFL, EasyLanguage style, C-like terminals, C#, Python, a spreadsheet, a formula from a book | [references/porting.md](references/porting.md) |
| A JavaScript descriptor with `registerIndicator` and `calc(bars, settings)` | [references/porting-from-javascript.md](references/porting-from-javascript.md) |

The original is the specification. Port its arithmetic, not the textbook indicator its name suggests, and say where the
numbers may differ (seeds, population or sample deviation, forming bars).

## References

| File | Read it when |
|---|---|
| [references/strategies.md](references/strategies.md) | writing or judging any strategy: shapes, stops, sizing, what the backtest leaves out |
| [references/pitfalls.md](references/pitfalls.md) | a message with an OS code, or a script that compiles and does the wrong thing |
| [references/examples.md](references/examples.md) | a complete example is wanted: long only, short only, reverse, stop and target, intraday, bands, two timeframes |
| [references/porting.md](references/porting.md) | code or a formula from another platform |
| [references/porting-from-javascript.md](references/porting-from-javascript.md) | a JavaScript chart indicator; also for absent values, functions, tables, markers in depth |
| [references/library.md](references/library.md) | which name exists, what it answers, its first bar, and which names are only planned |

## Reading a compiler message

`OS1` syntax, `OS2` names and types, `OS3` arguments, `OS4` runtime, `OS5` limits, `OS6` data, `OS7` orders, `OS8`
warnings, `OS9` import. Fix the first error first; later ones are often its echo. Explain it in plain words, show the
corrected line, and recheck the whole script. Every code has a page: `search("OS2020")`.

If someone only pastes a message without the script, explain the code and ask for the script.

## A good answer, in short

*"Supertrend on my 5 minute chart with a label when it flips."* The answer is one compiled study, two sentences on what
the flip means (and that it is known only when the bar closes), the four installation clicks, and an offer: "Shall I turn
it into a strategy so that you can backtest it?" Not: a list of everything OpenScript can do.
