# Complete examples

Each file compiles with `openalgo-script` 0.9.0, and each strategy was run on test bars to see that it opens and closes
trades. They show the shape of a script; none is a recommendation. After changing one, run `check_openscript` again.

| Example | Kind |
|---|---|
| Long only | strategy |
| Short only | strategy |
| Stop and reverse | strategy |
| Stop and target | strategy |
| Intraday, flat before the close (India) | strategy |
| Coin breakout (crypto) | strategy |
| Bands (a study) | study |
| Two timeframes (a study) | study |

## Long only

In the market or flat, never short.

```openscript
version 1

// LONG ONLY: in the market or flat, never short.
//
// The shape is two calls that cannot both fire on one bar, and a guard on each
// so neither repeats. `buy` opens; `close` flattens. Nothing here can take the
// position past zero, which is what makes it long only rather than a reversal
// that happens not to have reversed yet.

fastLen = input(10, "Fast length", min = 1, max = 200)
slowLen = input(30, "Slow length", min = 1, max = 500)
units = input(1, "Quantity", min = 1)

strategy("Long only cross", overlay = true, qty = units,
         commissionType = "percent", commission = 0.03, slippage = 1)

fast = ema(close, fastLen)
slow = ema(close, slowLen)

plot(fast, "Fast", aqua, width = 2)
plot(slow, "Slow", orange, width = 2)

// `pos.isFlat` is the guard that makes this idempotent. Without it a second
// crossing while already long would add to the position, and the strategy would
// pyramid by accident rather than by declaration.
if crossUp(fast, slow) and pos.isFlat
    buy(qty = units, tag = "Long")

if crossDown(fast, slow) and pos.isLong
    close(tag = "Long")
```

## Short only

The mirror of long only. The guards are what changes: `pos.isLong` copied from the long version would never cover. In
the Indian cash market a short is intraday only; use a futures chart for longer ones.

```openscript
version 1

// SHORT ONLY: short or flat, never long.
//
// The mirror of the long only shape, and worth having as its own example
// because the guards are the part that changes. `sell` opens the short and
// `close` covers it, and the guards are `pos.isFlat` and `pos.isShort`: using
// `pos.isLong` here, by copying the long version and changing only the call
// names, produces a strategy that opens and never covers.

len = input(20, "Length", min = 2, max = 500)
mult = input(2.0, "Band width", min = 0.1, max = 10)
units = input(1, "Quantity", min = 1)

strategy("Short only fade", overlay = true, qty = units,
         commissionType = "percent", commission = 0.03, slippage = 1)

mid = sma(close, len)
width = stdev(close, len) * mult
upper = mid + width

plot(mid, "Mean", gray)
plot(upper, "Upper", red, width = 2)

// A short is opened when price closes back below a band it had left, which is
// a fade rather than a breakout. `crossDown` is false during warmup, because
// both of its arguments are absent then, so no guard against warmup is needed:
// absence is not a crossing.
if crossDown(close, upper) and pos.isFlat
    sell(qty = units, tag = "Short")

if crossUp(close, mid) and pos.isShort
    close(tag = "Short")
```

## Stop and reverse

Always in the market, turning round on each signal.

```openscript
version 1

// STOP AND REVERSE: always in the market, turning round on each signal.
//
// THE SIZE IS WHAT MAKES ONE CALL ENOUGH, and getting it wrong is the trap.
// `buy` and `sell` move a position BY an amount; they do not set it TO a side.
// So `sell(qty = units)` while long one leaves the position flat and never
// short: a long only strategy wearing a short's clothing, which takes about
// half the trades and looks plausible in a report.
//
// `units + abs(pos.size)` is the amount that covers what is open and opens the
// new side in one order. It is correct from flat too, where `pos.size` is zero
// and the order is simply the entry.
//
// One order rather than `close()` then `buy()` also matters at the broker: two
// orders are two units of brokerage and two chances to be half filled. The
// engine still reports it as the two trades it is.
//
// THERE IS ALSO `order.reverse()`, AND IT IS NOT THE SAME CALL. It closes what
// is open and opens the same size the other way, as two orders. So:
//
//   order.reverse()                   two orders, new size = the size that was open
//   buy(qty = units + abs(pos.size))   one order,  new size = units
//
// They agree only while the open size is already `units`. They part the moment
// it is not: after a pyramided entry, or after somebody changes the quantity
// input, `order.reverse()` carries the old size forward and this line
// does not. Neither is the right one in general. Pick the one whose sentence is
// the sentence you mean, and this script means "hold `units`, whichever way".

atrLen = input(10, "ATR length", min = 1, max = 200)
factor = input(3.0, "Factor", min = 0.1, max = 20)
units = input(1, "Quantity", min = 1)

strategy("Stop and reverse", overlay = true, qty = units,
         commissionType = "percent", commission = 0.03, slippage = 1)

// supertrend answers two series: the band, and the direction. The direction is
// negative while the trend is up, which is the library's convention and not
// something this script decides.
s = supertrend(factor, atrLen)
band = s[0]
dir = s[1]
isLong = dir < 0

// The first bar has no previous direction to compare against, so it can flip
// neither way. Without this guard the run opens a position on bar zero
// whichever way the trend happened to start.
turnedUp = not bar.isFirst and isLong and not isLong[1]
turnedDown = not bar.isFirst and not isLong and isLong[1]

plot(bar.isFirst ? none : band, "Supertrend", isLong ? lime : red, width = 2)

if turnedUp
    buy(qty = units + abs(pos.size), tag = "Up")

if turnedDown
    sell(qty = units + abs(pos.size), tag = "Down")
```

## Stop and target

Both levels as rules, the size from the risk. For crypto spot remove `floor`.

```openscript
version 1

// A long entry with a stop and a target as rules, sized from the risk.
// exit() and order.bracket() never fill in the Backtest panel, so the script
// remembers the stop distance and checks both levels itself on every close.

atrLen = input(14, "ATR length", min = 1, max = 200)
stopMult = input(2.0, "Stop, in ATRs", min = 0.1, max = 10)
targetMult = input(3.0, "Target, in ATRs", min = 0.1, max = 20)
risk = input(2000, "Risk per trade", min = 1)
money = input(100000, "Money available", min = 1)

strategy("Risk sized breakout", overlay = true, qty = 1, capital = 100000,
         commissionType = "percent", commission = 0.03, slippage = 1)

span = atr(atrLen)
priorHigh = highest(high, 20)[1]
plot(priorHigh, "Previous 20 bar high", orange)

// Kept from the bar that decides the entry until the trade is over.
var stopDistance = 0.0

if close > priorHigh and pos.isFlat
    stopDistance = span * stopMult
    // Whole units, and never more than the money can buy: the panel does not check.
    units = floor(min(risk / stopDistance, money / close))
    if units > 0
        buy(qty = units, tag = "Break")

hitStop = pos.isLong and close <= pos.avgPrice - stopDistance
hitTarget = pos.isLong and close >= pos.avgPrice + stopDistance * targetMult / stopMult
if hitStop or hitTarget
    close(tag = "Break")

plot(pos.isLong ? pos.avgPrice - stopDistance : none, "Stop", red, style = "step")
plot(pos.isLong ? pos.avgPrice + stopDistance * targetMult / stopMult : none, "Target", lime, style = "step")
```

## Intraday, flat before the close (India)

Entry window and holding window are two different things. The two ends below fit bars of up to 10 minutes. On longer bars
change both, or the position is held overnight: 15 minutes `1445` and `1500`, 30 minutes `1415` and `1445`, 1 hour
`1315` and `1415`. MCX and currency sessions need their own times; the rule is in [strategies.md](strategies.md).

```openscript
version 1

// Intraday, flat before the close, for bars of up to 10 minutes. Two windows,
// both stated by the script: entries stop at 15:00, and whatever is open is
// closed from the 15:10 bar on. close() fills on the NEXT bar, so on longer bars
// both windows must end earlier, or that next bar is tomorrow's first one.

fast = input(9, "Fast length", min = 1, max = 200)
slow = input(21, "Slow length", min = 2, max = 400)
units = input(1, "Quantity", min = 1)

strategy("Intraday crossover", overlay = true, qty = units,
         commissionType = "percent", commission = 0.03, slippage = 1)

fastLine = sma(close, fast)
slowLine = sma(close, slow)
plot(fastLine, "Fast", aqua, width = 2)
plot(slowLine, "Slow", orange, width = 2)

canEnter = session.isIn("0925-1500", "Asia/Kolkata")
canHold = session.isIn("0915-1510", "Asia/Kolkata")

goLong = crossUp(fastLine, slowLine) and canEnter
goShort = crossDown(fastLine, slowLine) and canEnter

// First and unconditional: close() on a flat position sends nothing.
if not canHold
    close()

if goLong and not pos.isLong
    buy(qty = units + abs(pos.size), tag = "Long")

if goShort and not pos.isShort
    sell(qty = units + abs(pos.size), tag = "Short")
```

## Coin breakout (crypto)

The commission of 0.1 percent for each fill is an assumption for spot; ask for the user's real fee.

```openscript
version 1

// A crypto example: Donchian breakout on a 24/7 chart, long only, in fractions
// of a coin. No session window and no square-off, because the market has none.

entryLen = input(55, "Breakout, in bars", min = 2, max = 500)
exitLen = input(20, "Exit, in bars", min = 2, max = 500)
coins = input(0.05, "Coins per trade", min = 0.0001, step = 0.0001)

strategy("Coin breakout", overlay = true, qty = coins, capital = 100000,
         commissionType = "percent", commission = 0.1, slippage = 1)

// [1] leaves this bar out of its own channel.
upper = highest(high, entryLen)[1]
lower = lowest(low, exitLen)[1]
plot(upper, "Breakout level", lime)
plot(lower, "Exit level", red)

if close > upper and pos.isFlat
    buy(qty = coins, tag = "Long")
if close < lower and pos.isLong
    close(tag = "Long")
```

## Bands (a study)

Draws and nothing else.

```openscript
version 1

// A STUDY: plots and nothing else. It places no orders and holds no position,
// so `pos.` and `buy` are not available to it and using one is refused at
// compile time rather than at run time.
//
// A study is what a chart adds from its indicator list. A strategy can also be
// drawn on a chart, but only a study can be added as an ordinary indicator.

len = input(20, "Length", min = 2, max = 500)
mult = input(2.0, "Width", min = 0.1, max = 10)
shade = input(true, "Shade between the bands")

study("Deviation bands", overlay = true, precision = 2)

mid = sma(close, len)
width = stdev(close, len) * mult

// Absence propagates: for the first `len - 1` bars `mid` is absent, so `upper`
// and `lower` are absent too, and the chart draws nothing there rather than
// drawing a line at zero. That is the behaviour to want.
upper = mid + width
lower = mid - width

plot(mid, "Mean", gray)

// A plot call answers a handle, and fill() takes two of those rather than two
// names. Passing the titles as strings is OS3020.
top = plot(upper, "Upper", aqua, width = 2)
bottom = plot(lower, "Lower", aqua, width = 2)

// A declaration cannot sit inside an `if`: it defines part of the study's fixed
// shape, and a shape that changed per bar would be a different study on every
// bar. That is OS3006. To hide one per bar, pass `none` for its value instead.
fill(top, bottom, shade ? aqua : none, opacity = 0.08)
```

## Two timeframes (a study)

The 15 minute and the hourly EMA on a 5 minute chart, with labels where they cross.

```openscript
version 1

// A MULTI TIMEFRAME STUDY, meant for a 5 minute chart: the 15 minute EMA and
// the hourly EMA, each computed on its own timeframe's bars, with BUY and SELL
// labels where the 15 minute line crosses the hourly one, and a step line at
// the level of the last crossing.
//
// A study draws and places no orders. To trade the crossings, the same logic
// goes into a strategy() with buy and sell calls.

fastTf    = input("15m", "Fast timeframe", kind = "interval")
fastLen   = input(20, "Fast EMA length", min = 1, max = 500)
slowTf    = input("1h", "Slow timeframe", kind = "interval")
slowLen   = input(20, "Slow EMA length", min = 1, max = 500)
showLevel = input(true, "Show the last crossing level")
levelBars = input(75, "Crossing level length, in bars", min = 1, max = 5000)

study("MTF EMA crossover", overlay = true, precision = 2)

// The EMA is written INSIDE the read, so it is an EMA of 15 minute closes and
// of hourly closes. ema(close, 20) on the 5 minute chart, read afterwards,
// would be a 20 bar average of 5 minute closes, which is a different line.
//
// The default mode is "confirmed": each read holds the value of the last
// 15 minute or hourly bar that has closed and steps only when the next one
// closes, so nothing here repaints. Intraday bars are counted from the session
// open, so on NSE the hourly bars are 09:15 to 10:15, 10:15 to 11:15 and on,
// and the 09:15 bar enters the hourly EMA on the 10:15 chart bar. Until then
// the line holds the last hourly bar of the session before. mode = "developing"
// would move with the forming hour instead, and repaint inside it.
fastEma = req.timeframe(fastTf, ema(close, fastLen))
slowEma = req.timeframe(slowTf, ema(close, slowLen))

plot(fastEma, "Fast EMA", aqua, width = 2, style = "step")
plot(slowEma, "Slow EMA", orange, width = 2, style = "step")

// Both are absent until enough coarse bars have closed (20 hourly bars is about
// three sessions), and a cross needs both, so no label fires during warmup.
bullish = crossUp(fastEma, slowEma)
bearish = crossDown(fastEma, slowEma)

// The level of a crossing is where the fast line went through the slow one,
// which is the slow EMA on the bar it happened. var keeps it until the next
// crossing replaces it; side remembers which way that crossing went, and
// sinceCross how many bars ago. A crossing weeks old is a level far from the
// price, and drawing it would stretch the price scale, so the line is drawn
// for levelBars bars after the crossing: 75 is one NSE session on 5 minutes.
var crossLevel: number = none
var side = 0
var sinceCross = 0
sinceCross = sinceCross + 1

if bullish
    crossLevel = slowEma
    side = 1
    sinceCross = 0
    signal("BUY " + text(slowEma, 2), color = lime, at = "below", shape = "label")

if bearish
    crossLevel = slowEma
    side = -1
    sinceCross = 0
    signal("SELL " + text(slowEma, 2), color = red, at = "above", shape = "label")

// Hidden by plotting none, never by wrapping the plot in an if (OS3006).
plot(showLevel and sinceCross < levelBars ? crossLevel : none, "Last crossing level",
     color = side > 0 ? lime : red, width = 1, style = "step")
```
