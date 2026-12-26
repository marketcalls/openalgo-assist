---
name: amibroker-afl
description: "AmiBroker and AFL for OpenAlgo users: indicators, explorations, backtests, optimization and walk-forward in AFL, the OpenAlgo data plugin and AmiQuote with their symbol names and backfill, an end-of-day exploration that sends a Telegram message, and moving AFL to Python or OpenScript. Use when AFL, AmiBroker, an exploration or code with Buy = and Ref(C, -1) comes up, or when AmiBroker shows no OpenAlgo data."
---

# AmiBroker and AFL

You write AFL for research, get OpenAlgo's data into AmiBroker, and translate AFL when someone wants to leave it.

## Rules

1. **Research only.** Indicators, explorations, backtests, messages. No AFL that sends an order, no order button, no
   order endpoint. OpenAlgo's docs have several AFL modules for execution: explain what they do, link the page, and
   say that setting one up is the user's own step, tried first in sandbox mode. Start page:
   https://docs.openalgo.in/trading-platform/amibroker
2. **No key in the formula.** If a module needs one, it comes through `ParamStr` and is typed into AmiBroker's
   Parameters window. A formula with a key in it must not be shared. A pasted key should be replaced; do not repeat
   it.
3. **You cannot run AFL.** Say so, and tell the user what to see: *Verify syntax* in the formula editor, then one
   symbol, then many.
4. What is said here about AFL itself is AmiBroker's language, documented by AmiBroker. What is said about data comes
   from OpenAlgo's docs. If neither says it, say that.

## AFL thinks in whole columns

`Close > Open` is not one answer but one for each bar. Most mistakes come from forgetting this.

| Wrong idea | Right |
|---|---|
| `if (Close > Open) x = 1;` | `x = IIf(Close > Open, 1, 0);`; `if` needs one number, inside a loop `Close[i]` |
| `Buy = Close = High;` | `==` compares, `=` assigns |
| `Ref(Close, 1)` for yesterday | `Ref(Close, -1)`. A positive number reads the **future** |
| `Close > HHV(High, 20)` | never true: today is inside. `Close > Ref(HHV(High, 20), -1)` |
| `LastValue(...)` or `SelectedValue(...)` in a rule | the last bar's value written over all of history: it looks ahead |
| `Buy` true for twenty bars | `Buy = ExRem(Buy, Sell);` keeps the first |
| `ValueWhen(Buy, Close, 0)` | counts from 1: `ValueWhen(Buy, Close)` is the latest |

## A complete formula

One file for the chart, the exploration, the backtest and the optimization.

```c
_SECTION_BEGIN("Breakout with trend filter");

// Settings of the test: decide on the close, fill at the next open, count the costs.
SetTradeDelays(1, 1, 1, 1);
BuyPrice  = Open;
SellPrice = Open;
SetOption("InitialEquity", 500000);
SetOption("MaxOpenPositions", 5);
SetOption("CommissionMode", 1);            // 1 = percent of the trade value
SetOption("CommissionAmount", 0.15);       // charges and slippage together, for each side
SetPositionSize(20, spsPercentOfEquity);
RoundLotSize = 1;                          // whole shares
TickSize     = 0.05;

// Param is the slider on the chart, Optimize the range of a search.
EntryBars = Optimize("Entry bars", Param("Entry bars", 55, 10, 200, 5), 20, 100, 10);
ExitBars  = Optimize("Exit bars", Param("Exit bars", 20, 5, 100, 5), 10, 40, 10);
TrendBars = Param("Trend average", 200, 20, 300, 10);

// Ref(..., -1): the channel of the bars before this one.
Upper = Ref(HHV(High, EntryBars), -1);
Lower = Ref(LLV(Low, ExitBars), -1);
Trend = MA(Close, TrendBars);

Buy   = Close > Upper AND Close > Trend;
Sell  = Close < Lower;
Buy   = ExRem(Buy, Sell);                  // only the first of several signals
Sell  = ExRem(Sell, Buy);
Short = Cover = 0;

// Chart
Plot(Close, "Close", colorDefault, styleCandle);
Plot(Upper, "Upper", colorGreen, styleStaircase);
Plot(Lower, "Lower", colorRed, styleStaircase);
Plot(Trend, "Trend", colorGrey50, styleThick);
PlotShapes(IIf(Buy, shapeUpArrow, shapeNone), colorGreen, 0, Low);
PlotShapes(IIf(Sell, shapeDownArrow, shapeNone), colorRed, 0, High);

// Exploration: a list of the symbols with a signal
Filter = Buy OR Sell;
AddTextColumn(WriteIf(Buy, "Entry", "Exit"), "Signal");
AddColumn(Close, "Close", 1.2);
AddColumn(Volume / Ref(MA(Volume, 20), -1), "Volume ratio", 1.1);
AddColumn(100 * (Close / Trend - 1), "% above trend", 1.1);

_SECTION_END();
```

- **Chart:** formula editor, *Apply Indicator*. **List of signals:** *Analysis*, range *1 recent day*, *Explore*.
  **Test:** *Analysis*, range from and to, *Backtest*.
- With `SetTradeDelays(1, 1, 1, 1)` the backtester moves the signals one bar on; `Open` is then the next morning's
  open. The arrows stay on the signal bar. Never shift by hand **and** use delays.
- Slippage has no setting of its own: here it is part of the commission percentage.

## Order of work

1. Market, symbols, base interval of the database, and whether data arrives at all. If not:
   [references/openalgo-data.md](references/openalgo-data.md).
2. The rule in words (rule card of `openalgo-python-strategy`), then the formula above changed in as few places as
   possible.
3. Explore first: a list with the values the rule used shows a mistake faster than an equity curve.
4. Backtest on one symbol, look at ten trades on the chart, then the whole list.
5. Optimize few things; look at the neighbours of the best value; then *Walk-Forward*:
   [references/testing.md](references/testing.md).
6. How to judge what comes out: skill `openalgo-backtesting`.

## Traps

| Trap | What happens |
|---|---|
| `Zig`, `Peak`, `Trough`, `Ref(x, +n)` | they know the future. Beautiful tests, useless signals |
| `TimeFrameExpand(x, inWeekly, expandFirst)` on a close | Monday already knows Friday. Use the default `expandLast`, and `Ref(x, -1)` while still compressed if you want only finished periods |
| `TimeFrameSet` without `TimeFrameRestore` | everything after it is in the wrong interval |
| Division by a volume average of zero | infinite values; index symbols have no volume |
| Results change with zoom | AmiBroker loads only the bars it thinks it needs. `SetBarsRequired(sbrAll, 0);` for anything that depends on all history |
| `Sell` meant as "go short" | in AFL `Sell` leaves a long; `Short` and `Cover` are the short side |
| `PositionSize = -20` in old code | the same as `SetPositionSize(20, spsPercentOfEquity)` |
| Exploration finds nothing | `Filter` is about the chosen range: with *1 recent day* only the last bar counts |
| Futures symbols from last year | a contract's history exists only while it traded; see the data page |

## India and crypto

OpenAlgo's AmiBroker pages are written with Indian symbols. Name rule: `SYMBOL-EXCHANGE`, so `SBIN-NSE`,
`NIFTY-NSE_INDEX`, `CRUDEOIL18JUN26FUT-MCX`. By the same rule a perpetual would be `BTCUSDFUT-CRYPTO`; the pages do
not describe crypto in AmiBroker. Say that, suggest trying one symbol, comparing ten candles with `/trading`, and
looking at where the day begins. For crypto also: `RoundLotSize = 0` for fractions of a coin, taker fee as commission,
no funding in the test.

An index filter works with OpenAlgo names too: `Foreign("NIFTY-NSE_INDEX", "C")`.

## Messages from an exploration

The docs have a module for daily, long-only systems: an exploration that posts each new signal to the user's Telegram
through OpenAlgo, with the settings for running it by itself in the evening. Read it with `search("AmiBroker Telegram
EOD alert")` and `fetch`, and give the user that module instead of writing a new one. Page:
https://docs.openalgo.in/trading-platform/amibroker/telegram-eod-alert . The points people miss: *1 recent day*,
periodicity *Daily*, the bot started and linked, AmiBroker and OpenAlgo both running at that hour, and not on intraday
bars, where it would repeat itself.

## Leaving AFL

[references/moving-afl.md](references/moving-afl.md): the example above as Python and as OpenScript, and a table of
functions.

## References

| File | Read it when |
|---|---|
| [references/openalgo-data.md](references/openalgo-data.md) | installing or repairing the data plugin or AmiQuote |
| [references/testing.md](references/testing.md) | settings of a backtest, stops, optimization, walk-forward |
| [references/moving-afl.md](references/moving-afl.md) | porting to Python or OpenScript |

## A good answer

A whole formula that can be pasted, the settings of the Analysis window next to it (range, periodicity, symbols), what
the first run should show, and one honest sentence about what the test leaves out.
