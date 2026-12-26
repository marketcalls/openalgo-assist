# Strategies in OpenScript

A strategy here is a test: the Backtest panel on `/trading` simulates its trades over the bars of the chart that is
open. Complete files for each shape are in [examples.md](examples.md).

| Ask | Example | The decision it forces |
|---|---|---|
| long only | Long only | when to be out, since there is no short to flip into |
| short only | Short only | the same, mirrored; borrowing is not modelled |
| always in the market | Stop and reverse | the size of the turning order |
| a stop and a target | Stop and target | distances, and the size that makes the stop cost what was meant |
| intraday, flat by the close | Intraday | entry window and holding window are two different things |
| only a picture | Bands | whether this should place trades at all |

## Study or strategy

A `study()` has no `pos`, `buy`, `sell` or `order.*` (`OS7001`). Only a strategy can be backtested. If something should
draw and also be tested, it is a strategy: every strategy can plot.

## The declaration

```openscript
version 1
units = input(1, "Quantity", min = 1)
strategy("Name", overlay = true, qty = units, capital = 100000,
         fillOn = "nextOpen", pyramiding = 1,
         commissionType = "percent", commission = 0.03, slippage = 1)
plot(close, "Close")
```

- `capital` is only the figure the return is measured against, 100,000 if left out. The panel does not refuse a trade
  that needs more money than that, so compare `size x price` with it yourself.
- `fillOn = "nextOpen"` (the default) fills at the next bar's open: the honest choice. `"close"` fills at the close that
  made the decision and flatters every result.
- `commission` is charged per fill (entry and exit). `commissionType` is `"percent"` of the traded value, `"perTrade"`
  (a fixed amount for each fill) or `"perUnit"`. `slippage` is counted in ticks. Both are zero when left out.
- `pyramiding` is how many entries may stack. One more than declared stops the run (`OS7008`), so guard entries with
  `pos.isFlat`.
- Write the quantity as an input, so that the panel offers it as a field.

## Entries

`crossUp` is the bar the crossing completes; `fast > slow` is true on every bar of the move and enters at a random point
inside the trend. Guard with the position:

```text
if crossUp(fast, slow) and pos.isFlat
    buy(qty = units, tag = "Long")
if crossDown(fast, slow) and pos.isLong
    close(tag = "Long")
```

`close(tag)` closes the part that this tag entered. A tag no order uses is `OS7016`. `close()` without a tag flattens
everything, which is what a square-off wants.

A flip test needs a guard on the first bar: `not bar.isFirst and isLong and not isLong[1]`.

## Short and reverse

`sell` moves the position down by an amount.

```text
sell(qty = units + abs(pos.size), tag = "Short")   // one order, the new size is `units`
order.reverse()                                    // two orders, the new size is the old size
```

They agree only while the open size is already `units`.

A short is not modelled as borrowed stock: no borrow cost, no recall. In India a short in the cash market is an intraday
trade; a multi-day short belongs in futures or options. In crypto, a short needs futures or perpetuals and pays or earns
funding, which the panel does not know.

## A stop and a target

**`exit()` and `order.bracket()` compile, and in the Backtest panel they never fill.** The entry fills and the trade
stays open for ever, with no message. Write both levels as rules on the close of each bar:

```text
hitStop = pos.isLong and close <= pos.avgPrice - stopDistance
hitTarget = pos.isLong and close >= pos.avgPrice + targetDistance
if hitStop or hitTarget
    close(tag = "Break")
```

Tell the user what this means: the level is checked when a bar closes and the exit fills at the next open, so a loss can
be larger than the stop distance. On daily bars that difference is large. A test with intrabar stops needs the Python
backtester (India) or VectorBT (crypto).

Keep the distance from the entry bar in a `var`, as the example does. An ATR recomputed on every bar moves the stop,
also away from the price.

**A trailing stop** is the same idea with one more `var`:

```text
var trail: number = none
if pos.isLong
    trail = max(orElse(trail, close - distance), close - distance)
else
    trail = none
if pos.isLong and close < trail
    close(tag = "Break")
```

## Size

- Units, always. `"cash"` and `"equityPercent"` are refused before the run (`OS6021`). Under `"lots"` a plain `close()`
  sells the wrong size.
- Contracts: `max(orElse(chart.lotSize, 1), 1) * lots`. `chart.lotSize` is absent when OpenAlgo holds no lot size.
- From the risk: `units = floor(risk / stopDistance)`, capped by what the capital can buy: `floor(capital / close)`.
  `order.qtyForRisk` reads like the call for this and is only planned (`OS2020`).
- Crypto spot: no `floor`; the division itself is the size. Crypto contracts: enter the coin amount they stand for.

## Intraday

```text
canEnter = session.isIn("0925-1500", "Asia/Kolkata")
canHold = session.isIn("0915-1510", "Asia/Kolkata")
if not canHold
    close()
```

Put the square-off first and without any condition: `close()` on a flat position does nothing.

**The two ends depend on the interval of the chart.** `close()` fills on the bar after it, so the holding window must end no
later than the start of the last bar but one of the day, and the entry window one bar earlier. With a later end, or with
`session.isLastBar`, the next bar is tomorrow's first one and the position is held overnight. For NSE and BSE:

| Chart | `canEnter` ends | `canHold` ends |
|---|---|---|
| up to 10 minutes | `1500` | `1510` |
| 15 minutes | `1445` | `1500` |
| 30 minutes | `1415` | `1445` |
| 1 hour | `1315` | `1415` |

Tell the user for which interval the script is written, and let them check the trade list for a trade that ends on
another day. For crypto leave all of this out.

## What a strategy cannot do yet

All of these are described in the library and refused by the compiler:

- read its own equity, profit, drawdown, win rate or bars held (`pos.equity`, `pos.netProfit`, `pos.barsHeld`, ...).
  Count bars yourself in a `var`;
- more than one leg (`leg.*`, `OS3023`). Option structures belong into OpenAlgo's strategy builder;
- ask whether an order filled (`order.status`, `order.filled`);
- rules for the whole book (`book.dailyLoss`, `book.squareOffAtExpiry`).

## Running the test

Open the instrument and interval on the chart, open **Backtest** on the right edge, choose the saved strategy, set
**From** and **To**, press **Run backtest**. The panel always tests what the chart shows. At most 100,000 bars per run:
about 266 NSE sessions on 1 minute, about 1,300 on 5 minutes.

## Reading the result

Read in this order: equity curve, trade list, figures.

- Fewer than 30 closed trades is a sketch; aim for 100 or more.
- One steep stretch that carries the whole run is one lucky period.
- **Max drawdown** is measured on every bar including open trades. Compare it with the net profit.
- **Profit factor** is before charges; **Net profit** and **Expectancy** are after them.
- A trade still open at the end is not in the net profit.
- Suspiciously smooth: look for `fillOn = "close"`, a `"lookahead"` read or missing costs.
- Decide before the first run which last part of the history you will not look at while you tune, and test on it once.

A better result is not automatically a better strategy: change one thing at a time and see whether neighbouring settings
do about as well.

## From test to a running strategy: the user's own step

The Strategies panel on `/trading` can deploy a saved strategy as a server process, which sends orders to wherever
OpenAlgo is switched: the sandbox or the live broker. You explain it and link
https://docs.openalgo.in/new-features/openscript; you do not prepare it. Two facts the user must know:

- The server refuses some scripts that backtest fine: `exit` and `order.bracket`, `session.isLastBar`, `req.symbol`,
  drawings and tables in a strategy, sizes in cash or percent, and a read of another timeframe that is not a whole
  multiple of the chosen interval.
- The mode belongs to OpenAlgo, not to the script. Sandbox (Analyzer) mode first, and compare the orders it simulates
  with the signals on the chart.
