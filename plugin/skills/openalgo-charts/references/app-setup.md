# openalgo-charts in an app

TypeScript shapes checked against openalgo-charts 2.7.5.

## React

```tsx
import { useEffect, useRef } from "react";
import { createChart, type Bar, type Chart, type SeriesApi } from "openalgo-charts";
import "openalgo-charts/indicators";

export function PriceChart({ bars, zone }: { bars: Bar[]; zone: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const price = useRef<SeriesApi | null>(null);

  useEffect(() => {                                  // the chart is made once
    if (!box.current) return;
    chart.current = createChart(box.current, { timezone: zone });
    price.current = chart.current.addSeries("candlestick");
    return () => {
      chart.current?.destroy();
      chart.current = price.current = null;
    };
  }, [zone]);

  useEffect(() => {                                  // new data goes into the same chart
    price.current?.setData(bars);
    chart.current?.fitContent();
  }, [bars, zone]);

  return <div ref={box} style={{ height: 480 }} />;
}
```

The chart follows the size of its box by itself: no resize listener. Live bars go to `price.current?.update(bar)`, not
through React state.

## Other frameworks

| Framework | Create in | Destroy in | Keep the chart in |
|---|---|---|---|
| Next.js | `useEffect` in a file that starts with `'use client'` | the effect's cleanup | `useRef` |
| Vue 3, Nuxt | `onMounted` | `onBeforeUnmount` | `shallowRef`, never `ref` or `reactive` |
| Angular | `ngAfterViewInit`, inside `ngZone.runOutsideAngular` | `ngOnDestroy` | a plain field |
| Svelte | `onMount` | the function returned from `onMount` | a plain `let` |
| No bundler | `<script type="module">` with `dist/openalgo-charts.mjs`, as in the example | when the page goes | a constant |

An old page without modules: load `dist/openalgo-charts.standalone.js`; everything is under the global
`OpenAlgoCharts`. From a CDN fix the version in the address, so the page does not change by itself:
https://marketcalls.github.io/openalgo-charts/docs/cdn/

Details: https://marketcalls.github.io/openalgo-charts/docs/frameworks/

## More on the chart

```ts
const volume = chart.addSeries("histogram", { paneIndex: 1 });
volume.setData(bars.map((bar) => ({ time: bar.time, value: bar.volume ?? 0 })));
chart.setPaneWeight(1, 0.3);                       // the volume pane gets less height

const rsi = chart.addIndicator("rsi", { length: 14 });
```

The name in `addIndicator` is the study's id (`sma`, `ema`, `rsi`, `macd`, `bollinger`, `supertrend`, `vwap`, ...). List:
https://marketcalls.github.io/openalgo-charts/docs/indicators/

## Your own data source

```ts
import type { Bar, BarsRequest, DataFeed } from "openalgo-charts";

const feed: DataFeed = {
  async getBars({ symbol, exchange, interval, from, to, signal }: BarsRequest): Promise<Bar[]> {
    const query = new URLSearchParams({ symbol, exchange, interval, from: String(from), to: String(to) });
    const answer = await fetch(`/candles?${query}`, { signal: signal ?? null });
    if (!answer.ok) throw new Error("The candles could not be loaded");
    return answer.json();                          // [{ time, open, high, low, close, volume }], oldest first
  },
};
```

Throw on an error; never return an empty list for it, or the chart looks as if there were no data.
`mapHistoryResponse(json)` turns the answer of OpenAlgo's history endpoint into bars. `withBarCache(feed)` keeps bars
in memory.

## The ready-made widget

```ts
import { createWidget } from "openalgo-charts/widget";
import "openalgo-charts/indicators";

const widget = createWidget(document.getElementById("chart")!, {
  symbol: "BTCUSDFUT", exchange: "CRYPTO", interval: "1h", intervals: ["15m", "1h", "D"],
  timezone: "UTC", feed,
});
// later: widget.destroy()
```

It brings the toolbar, drawing tools, indicator dialogs, shortcuts and a symbol search when the feed has
`searchSymbols`. Without a feed put bars on `widget.series`. The chart itself is `widget.chart`.

## Drawing tools with your own buttons

```ts
import { DrawingController } from "openalgo-charts/draw";

const draw = new DrawingController(chart, { magnet: true });
draw.setTool("trend-line");                        // the next two clicks place it; null goes back to the pointer
const saved = JSON.stringify(draw.toJSON());       // keep it for each symbol
draw.fromJSON(JSON.parse(saved));
```

Tool ids such as `horizontal-line`, `fib-retracement`, `parallel-channel`, `rectangle`:
https://marketcalls.github.io/openalgo-charts/docs/drawing-tools/

## Streaming from OpenAlgo

```ts
import { OpenAlgoLiveDataFeed } from "openalgo-charts";

const feed = new OpenAlgoLiveDataFeed({ baseUrl, wsUrl, apiKey });    // usually http://127.0.0.1:5000 and ws://127.0.0.1:8765
const to = Math.floor(Date.now() / 1000);
const request = { symbol: "SBIN", exchange: "NSE", interval: "5m", from: to - 7 * 86400, to };

const bars = await feed.getBars(request);
price.setData(bars);
const stop = feed.subscribeBars(request, (bar) => price.update(bar), { seedFrom: bars.at(-1) });
// when the symbol changes or the page goes: stop()
```

- The key reaches the browser this way. Only for a page on the user's own computer that nobody else can open; read the
  key from a local setting, never from a file that is published.
- `seedFrom` continues the last candle of the history; without it the current candle starts again in the middle.
- With `exactOptionalPropertyTypes` in TypeScript check that there is a last bar before you pass it.
- A browser page from another address is refused by OpenAlgo unless that address is allowed (CORS). The small server
  avoids it.
- The market is closed: no ticks come. That is not an error.

## Alerts in the page

`AlertController` from the base package watches a price, a study plot or a drawing while the page is open and reports
it as an event; it sends nothing by itself and places nothing:

```ts
import { AlertController } from "openalgo-charts";

const alerts = new AlertController(chart);
alerts.add({ title: "Above 100", source: { kind: "price", price: 100 }, condition: "crossingUp", policy: "onBarClose", repeat: "once" });
chart.on("alert:triggered", (event) => console.info(event));
```

Messages to a phone need a program that also runs without the page: skill `openalgo-alerts`.
https://marketcalls.github.io/openalgo-charts/docs/alerts/

## When the chart stays empty

1. Has the box a height? Look at it in the browser's inspector.
2. `console.log(bars.length, bars[0])`: seconds, ascending, numbers and not strings?
3. Does `/candles` answer `success`? Open it in the browser. A `message` from OpenAlgo says what is missing.
4. Did the library load, or is there a 404 in the network list?
5. Is a second chart drawn over the first one (no `destroy`)?
