# A JavaScript indicator for /trading

One `.js` file becomes an entry in the indicator picker of OpenAlgo's `/trading`, with a settings dialog, a legend and
saving in layouts. No build.

**Say this first:** such a file is not sandboxed. It runs in the logged-in page and can do whatever the user can do
there, orders included. Only files that the user has read. What you write must only calculate and draw: no `fetch`, no
page elements, no storage.

## Install

1. Save the file as `strategies/indicators/<name>.js` inside the OpenAlgo folder.
2. Open the indicator picker on `/trading` again. It reads the folder each time; no restart.
3. In Docker the folder is inside the container for most setups, and OpenAlgo has no upload for it:
   `docker exec openalgo-web mkdir -p /app/strategies/indicators`, then
   `docker exec -i openalgo-web sh -c 'cat > /app/strategies/indicators/my_breakout.js' < my_breakout.js`.

The chart checks the outer form when it loads the file and shows a notice. Much is not checked, and then simply
nothing is drawn. So go through the list below before you hand it over, and say that you have not seen it run.

## A complete example

Checked with OpenAlgo's own validator against openalgo-charts 2.7.5.

```js
// Breakout levels: the highest high and lowest low of the bars before this one, with marks on a break.
export default function ({ registerIndicator, ema, nulls }) {
  // A cleared field arrives as '' and must not become a window of zero bars.
  const whole = (value, fallback, least) => Math.max(least, Math.round(Number(value) || fallback))

  registerIndicator({
    id: 'my-breakout',                 // own prefix: a built-in id would be replaced
    name: 'My Breakout',
    category: 'Custom',
    placement: 'onchart',
    markerAnchor: 'price',             // marks sit at the candles, not at the first line

    inputs: [
      { key: 'length', type: 'number', label: 'Bars to look back', default: 20, min: 2, max: 500, step: 1 },
      { key: 'trend', type: 'number', label: 'Trend average', default: 100, min: 2, max: 1000, step: 1 },
      { key: 'marks', type: 'boolean', label: 'Show marks', default: true },
      { key: 'upColor', type: 'color', label: 'Mark colour', default: '#26a69a' },
    ],

    plots: [
      { key: 'upper', type: 'step', title: 'Highest high', style: { color: '#26a69a', lineWidth: 1 } },
      { key: 'lower', type: 'step', title: 'Lowest low', style: { color: '#ef5350', lineWidth: 1 } },
      { key: 'average', type: 'line', title: 'Trend', style: { color: '#8892a6', lineWidth: 2 } },
    ],

    calc(bars, settings) {
      const length = whole(settings.length, 20, 2)
      const trend = whole(settings.trend, 100, 2)
      const upper = new Array(bars.length).fill(null)      // null means "no value yet", never 0
      const lower = new Array(bars.length).fill(null)
      for (let i = length; i < bars.length; i++) {
        let high = -Infinity
        let low = Infinity
        for (let k = i - length; k < i; k++) {             // the bars before i, without i
          high = Math.max(high, bars[k].high)
          low = Math.min(low, bars[k].low)
        }
        upper[i] = high
        lower[i] = low
      }
      const average = nulls(ema(bars.map((bar) => bar.close), trend))
      const broke = bars.map((bar, i) => {
        if (i === 0 || upper[i] === null || upper[i - 1] === null || average[i] == null) return 0
        return bar.close > upper[i] && bars[i - 1].close <= upper[i - 1] && bar.close > average[i] ? 1 : 0
      })
      return { upper, lower, average, broke }
    },

    markers({ bars, values, settings }) {
      if (!settings.marks) return []
      return bars.flatMap((bar, i) =>
        values.broke[i] === 1
          ? [{ time: bar.time, position: 'belowBar', shape: 'arrowUp', color: settings.upColor, text: 'Break' }]
          : [])
    },

    alerts: [
      {
        id: 'broke',
        title: 'Close above the highest high',
        frequency: 'onBarClose',       // left out, only the opening of a new bar is judged
        when: ({ values, index }) => values.broke[index] === 1,
        message: ({ bars, index }) => `Close ${bars[index].close} is above the highest high`,
      },
    ],
  })
}
```

The default export gets the whole charting API as one object: take what you need out of it (`sma`, `ema`, `rsi`,
`atr`, `highest`, `getIndicator`, `securitySeries`, ...). No `import`, no TypeScript, nothing from the internet.

## The descriptor

| Field | Meaning |
|---|---|
| `id`, `name`, `category` | own prefix in the id: a built-in id (`rsi`, `vwap`, `zigzag`, `pivot-points`, ...) would be replaced for the whole terminal |
| `placement` | `'onchart'` over the candles, `'pane'` in its own pane |
| `inputs` | types that `/trading` shows: `number`, `boolean`, `color`, `text`, `select`, `source`, `interval`, `time`. Others are refused |
| `plots` | `{ key, type, title, style }`; types such as `line`, `step`, `histogram`, `area`, `candlestick` (then `ohlc` with four column names) |
| `calc(bars, settings, store, ctx)` | returns one array for each plot key. `ctx` can hold `symbol`, `interval`, `timezone`, `tickSize`: test before use |
| `markers`, `fills`, `levels`, `background`, `barColors`, `draws`, `table` | marks, shading between two plots, lines, pane colour, candle colours, zones and labels, a small table |
| `range` | fixed scale of an own pane, such as 0 to 100 |
| `alerts` | `{ id, title, frequency, when, message }`: local notices in the terminal |

## Check this list every time

1. **Every array has exactly `bars.length` entries.** A shorter one stops drawing half way, without an error.
2. **Every plot key is returned by `calc`,** spelled the same.
3. **No value yet is `null`, never 0.** Zero draws a spike and spoils the scale. `nulls(...)` turns `NaN` into `null`.
4. **`5 > null` is true in JavaScript.** Test for `null` before you compare, or signals appear in the warm-up.
5. **A cleared field arrives as `''`.** Use a floor: `Math.max(2, Math.round(Number(value) || 20))`.
6. **`atr` takes three arrays** (high, low, close), `rsi` one array of numbers.
7. **Marks:** `markerAnchor: 'price'` on an overlay; from an own pane give the mark `overlay: true`. Otherwise they
   stick to your line.
8. **Alerts:** set `frequency: 'onBarClose'`. Left out, only the first moment of a new bar is judged, and a rule about
   the close hardly ever fires.
9. **Volume can be missing** (every index). **Divide only after testing for zero.**
10. **Times are UTC seconds.** For hours of a session use `utcSecondsToZonedParts(time, zone)` with the chart's zone,
    never the computer's clock.
11. **No inputs for line colour or width:** the terminal makes them for each plot. Colours for marks and fills are
    your own inputs.
12. **Nothing kept outside `calc`** between calls: the same study can be on the chart twice.
13. **Ask a built-in instead of copying it:** `getIndicator('macd').calc(bars, settings, {})` returns `macd`,
    `signal`, `histogram`; `bollinger` returns `upper`, `basis`, `lower`; `sma`, `ema` and `wma` return `ma`.
14. **Higher timeframe:** `securitySeries(bars, interval, { offset: 1 })` reads the last completed candle. For Indian
    intraday buckets add `session: '0915-1530'`, for crypto none. `lookahead: true` repaints.

## From Pine Script

| Pine | Here |
|---|---|
| `indicator(overlay = true)` | `placement: 'onchart'` |
| `input.int`, `input.bool`, `input.string(options)` | `number`, `boolean`, `select` |
| `plot(x)` | a plot and its column |
| `plotshape` | `markers()` |
| `hline` | `levels()` |
| `fill`, `bgcolor`, `barcolor` | `fills`, `background()`, `barColors()` |
| `line.new`, `box.new`, `label.new` | `draws()` |
| `alertcondition` | an entry in `alerts` |
| `x[1]` | `x[i - 1]`, after testing that it exists |
| `var` | a variable outside the loop, inside `calc` |
| `na` | `null` |
| `request.security(syminfo.tickerid, tf, close[1], lookahead_on)` | `securitySeries(bars, tf, { offset: 1 })` |
| `strategy.*` | not possible here: an indicator draws. Use OpenScript (skill `tradingview-pinescript`) |

The exported `ema` starts from the first value; Pine and OpenScript start from an average of the first values. Early
bars differ; use `smaSeededEma` when it has to match.

## A list of forty symbols

An indicator sees the chart's own bars. Comparing with one other instrument is possible; scanning a list is the job of
a scanner (skill `openalgo-python-strategy`).
