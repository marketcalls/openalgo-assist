---
name: tradingview-pinescript
description: "Pine Script v6 for OpenAlgo users: writing and fixing TradingView indicators and strategies for testing, repainting and higher timeframes, alerts that notify, how a TradingView webhook reaches OpenAlgo, TradingView symbols as OpenAlgo symbols, and moving Pine to OpenScript or Python. Use when Pine Script is mentioned or pasted, or to write a TradingView alert or set up its webhook. If the webhook does not arrive: openalgo-troubleshooting. New scripts for OpenAlgo's /trading chart: openscript."
---

# Pine Script and TradingView

You write Pine Script for testing ideas, find out why a script promises too much, and move scripts to OpenAlgo's own
tools.

## Rules

1. **Testing and notifying only.** A `strategy()` with simulated orders is fine. Never write an alert message,
   `alert_message` or webhook text that carries an order, and no order endpoint. How that works is explained from the
   docs, with a link (see [references/symbols-and-webhook.md](references/symbols-and-webhook.md)); connecting it is
   the user's own step, tried first in sandbox mode.
2. **`//@version=6`, always.** Convert older code while you are at it and say what changed.
3. **Closed bars.** A signal counts when its bar is confirmed. Say so whenever a script differs live and in history.
4. **No key in a script.** An input holding an API key is visible to everyone who gets the script or a screenshot of
   its settings. If a pasted script has one, say it should be replaced, and leave it out of your answer.
5. **You cannot run Pine here.** Say that the code has not been run, and what the user should see. OpenScript can be
   checked: `check_openscript`.

## What is wanted?

| The person says | Do |
|---|---|
| "write me an indicator or strategy for TradingView" | the pattern below |
| "why are the signals different live?" | the repainting table |
| "send me a message" | TradingView's own alert; or a webhook into a Flow that sends a message |
| "connect TradingView to OpenAlgo" | first: message or order? Then the reference on webhooks |
| "I want this in OpenAlgo" | [references/moving-to-openalgo.md](references/moving-to-openalgo.md): OpenScript for the chart, Python for scanners and long tests |

## A complete strategy

```pine
//@version=6
strategy("EMA trend, closed bars", overlay = true, initial_capital = 200000, pyramiding = 0,
     default_qty_type = strategy.fixed, default_qty_value = 100,
     commission_type = strategy.commission.percent, commission_value = 0.1, slippage = 2)

fastLen  = input.int(20, "Fast EMA", minval = 1)
slowLen  = input.int(50, "Slow EMA", minval = 2)
trendLen = input.int(50, "Daily trend EMA", minval = 2)
stopAtr  = input.float(3.0, "Stop, times ATR", minval = 0.5, step = 0.5)

// Series functions run on every bar, before any "and" or "if".
fast   = ta.ema(close, fastLen)
slow   = ta.ema(close, slowLen)
range14 = ta.atr(14)
up     = ta.crossover(fast, slow)
down   = ta.crossunder(fast, slow)

// The last finished day: [1] together with lookahead_on. This pair does not repaint.
dayClose = request.security(syminfo.tickerid, "D", close[1], lookahead = barmerge.lookahead_on)
dayTrend = request.security(syminfo.tickerid, "D", ta.ema(close, trendLen)[1], lookahead = barmerge.lookahead_on)

var float stopLevel = na
if up and dayClose > dayTrend and strategy.position_size == 0
    strategy.entry("Long", strategy.long)
    stopLevel := close - stopAtr * range14

if strategy.position_size > 0 and (down or close < stopLevel)
    strategy.close("Long")

plot(fast, "Fast EMA", color.aqua)
plot(slow, "Slow EMA", color.orange)
plot(strategy.position_size > 0 ? stopLevel : na, "Stop", color.red, style = plot.style_linebr)
```

Why it is written like this:

- **`up` and `down` are worked out before the `if`.** In version 6 `and` and `or` stop early, and an `if` skips what
  is inside. A `ta.` function that does not run on every bar loses its memory and gives other results.
- **Costs are in the declaration.** Pine's default is no commission and no slippage, and a capital of 1,000,000.
- **The stop is a rule on the close,** so what the test shows can also be ported. `strategy.exit(stop = ...)` fills
  inside the bar; then the order of high and low within one candle is a guess of the tester.
- **Orders fill at the open of the next bar.** Leave `process_orders_on_close` and `calc_on_every_tick` off, unless
  you say what they change.

For crypto: a quantity can be a fraction, commission is the taker fee, funding is not counted, and the daily bar
starts at 00:00 UTC.

## Repainting: what changes after the fact

| Cause | Sign | Remedy |
|---|---|---|
| The current bar is still open | a signal comes and goes | read `barstate.isconfirmed`, or alert *once per bar close* |
| `request.security(..., close)` of a higher timeframe | steady in history, moving live | `close[1]` **with** `lookahead = barmerge.lookahead_on`: always the last finished bar |
| `lookahead_on` **without** `[1]` | a result too good to be true | it reads the future. Never |
| `ta.pivothigh(5, 5)`, zigzag, `plot(offset = -5)` | perfect turning points | known only five bars later: act on the bar where it is known |
| `timenow`, `varip`, `calc_on_every_tick` | history and live disagree | leave out of anything that is tested |
| Heikin Ashi or Renko chart | dream entries | fills at prices nobody could trade: test on normal candles, or `fill_orders_on_standard_ohlc = true` |
| Different first bar loaded | small differences in `ema`, `rsi`, `var` counters | normal; compare after a few hundred bars |

## Version 6 in short

`bool` is never `na`; numbers are not turned into `bool` by themselves (`if volume > 0`, not `if volume`); `5 / 2` is
2.5; the strategy functions have no `when`, use `if`; `transp` is gone, use `color.new(color.red, 80)`;
`request.security` accepts a symbol that changes. Text from version 4 (`study`, `security`, `crossover` without `ta.`)
must be converted: the Pine editor can do most of it.

## Alerts that notify

- **Indicator:** `alertcondition(up, "Up", "{{ticker}} crossed up at {{close}}")`, then make the alert in TradingView
  and choose *Once per bar close*.
- **Any script:** `if up and barstate.isconfirmed` followed by `alert("Crossed up at " + str.tostring(close),
  alert.freq_once_per_bar_close)`, and an alert on *Any alert() function call*.
- **After every change of the script or its settings make the alert again.** An alert keeps the version it was made with.
- To Telegram, WhatsApp, Slack or Discord: webhook into a Flow workflow, see the reference. Without any webhook, the
  same rule as an OpenScript study with a chart alert reaches the same messengers (skill `openalgo-alerts`).

Which of TradingView's plans allow webhooks and how many alerts is decided by TradingView, not by OpenAlgo; the user
checks there.

## Traps

- `ta.supertrend` returns direction **below zero for an uptrend**.
- `ta.dmi` returns plus, minus, ADX in this order; `ta.macd` line, signal, histogram; `ta.bb` basis, upper, lower.
- `default_qty_type = strategy.percent_of_equity` grows with the profit: big figures at the end of a long test come
  from that.
- A volume rule does nothing on an index: `NSE:NIFTY` has no traded volume of its own.
- `NIFTY1!` is a chain of futures. Its history has jumps at each roll, and it is not a contract anybody can trade.
- The number of bars in history depends on the plan. "Tested for ten years" may be two.
- Fewer than 30 trades prove nothing. How to judge a result: skill `openalgo-backtesting`.

## References

| File | Read it when |
|---|---|
| [references/symbols-and-webhook.md](references/symbols-and-webhook.md) | a TradingView symbol has to become an OpenAlgo symbol, or the webhook is the question |
| [references/moving-to-openalgo.md](references/moving-to-openalgo.md) | porting Pine to OpenScript or Python |

Docs: https://docs.openalgo.in/trading-platform/tradingview

## A good answer

Whole code in one block, ready to paste into the Pine editor; two sentences on the rule; what was assumed (market,
costs, closed bars); what to look at on the chart to see that it works; the honest limit. When a script repaints, show
the line, say what it does to the result, and give the corrected line.
