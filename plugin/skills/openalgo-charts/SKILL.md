---
name: openalgo-charts
description: "Builds with openalgo-charts, OpenAlgo's open source JavaScript charting library: a candlestick chart in a web page or app (plain HTML, React, Next.js, Vue, Angular, Svelte), live data, built-in indicators, drawing tools, the ready-made widget, alerts; and custom JavaScript indicators for the /trading terminal. Use when someone is programming a chart or a .js chart indicator. Studies in OpenAlgo's own script language belong to openscript, Python charts to openalgo-python-strategy."
---

# Charts with openalgo-charts

Two different jobs share one library. Settle first which one it is:

| The person wants | Job | Continue with |
|---|---|---|
| a chart inside their own page or app | **A** | this page, then [references/app-setup.md](references/app-setup.md) |
| their own indicator in OpenAlgo's `/trading` | **B** | [references/chart-indicator.md](references/chart-indicator.md); first ask whether OpenScript would do |

For B, OpenScript is usually the better answer for a trader: written in the terminal, checked by `check_openscript`,
and unable to touch the account. A JavaScript indicator is for what OpenScript cannot do, or for someone at home in
JavaScript.

## Rules

1. **The API key never goes into the browser of a published page.** Anyone who opens the page can read it, and with it
   place orders. The page asks a small server; the server holds the key in `OPENALGO_API_KEY`. The example shows it.
2. **Charts and candles only.** The library also has a trading tier with an order engine. Explain it from its docs
   when asked, link the page, and write no code that sends orders.
3. **Names from the source:** `search("openalgo-charts ...")`, then `fetch(id)`. `get_code_examples` has no code for this
   library. Do not carry over names from other chart libraries: they look alike and differ.
4. You cannot see the page. Say what the person should see, and what an empty box means.

## What to load

`npm install openalgo-charts` (Apache-2.0, no dependencies). Import only the parts you use:

| Import | Gives |
|---|---|
| `openalgo-charts` | `createChart`, the series types, data feeds, `AlertController`, helpers |
| `openalgo-charts/indicators` | registers the built-in studies: then `chart.addIndicator("macd")` |
| `openalgo-charts/draw` | `DrawingController`: trend lines, Fibonacci and the others; it has no buttons of its own |
| `openalgo-charts/widget` | `createWidget`: chart with toolbar, drawing rail, dialogs, ready to use |
| `openalgo-charts/transform` | Heikin Ashi, Renko, range, line break, point and figure, Kagi |
| `openalgo-charts/profile` | volume and market profile, footprint |
| `openalgo-charts/webgl`, `/workspace` | faster drawing; saving layouts |

**Widget or chart?** A finished terminal look with little code: `createWidget`. A chart that belongs to your own
design: `createChart`.

## A complete example: a page with live candles

Three steps in an empty folder: `npm install openalgo-charts`, save the two files, then
`OPENALGO_API_KEY=... node server.mjs` and open http://127.0.0.1:8090 (Node 20 or newer).

`server.mjs`

```js
// A small local page: serves the chart and fetches candles. The key never reaches the browser.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

const OPENALGO = process.env.OPENALGO_HOST ?? "http://127.0.0.1:5000";
const KEY = process.env.OPENALGO_API_KEY;
const LIBRARY = "node_modules/openalgo-charts/dist/";
if (!KEY) throw new Error("Set OPENALGO_API_KEY first");

const day = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

async function candles(query) {
  const now = Date.now() / 1000;
  const answer = await fetch(`${OPENALGO}/api/v1/history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      apikey: KEY,
      symbol: query.get("symbol"),
      exchange: query.get("exchange"),
      interval: query.get("interval"),
      start_date: day(now - Number(query.get("days") ?? 30) * 86400),
      end_date: day(now + 86400),
    }),
  });
  return answer.text();
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  try {
    if (url.pathname === "/candles") {
      response.setHeader("Content-Type", "application/json");
      response.end(await candles(url.searchParams));
    } else if (url.pathname.startsWith("/charts/")) {
      response.setHeader("Content-Type", "text/javascript");
      response.end(await readFile(LIBRARY + basename(url.pathname)));
    } else {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(await readFile("index.html"));
    }
  } catch (error) {
    response.statusCode = 502;
    response.end(JSON.stringify({ status: "error", message: error.message }));
  }
}).listen(8090, "127.0.0.1", () => console.log("Open http://127.0.0.1:8090"));
```

`index.html`

```html
<!doctype html>
<meta charset="utf-8">
<title>Chart</title>
<style>
  body { margin: 0; font: 14px system-ui; }
  #chart { height: calc(100vh - 40px); }          /* without a height nothing is drawn */
  #note { height: 40px; line-height: 40px; padding: 0 12px; }
</style>
<div id="note">Loading</div>
<div id="chart"></div>
<script type="module">
  import { createChart, mapHistoryResponse } from "/charts/openalgo-charts.mjs";
  import "/charts/openalgo-charts.indicators.mjs";

  const market = { symbol: "BTCUSDFUT", exchange: "CRYPTO", interval: "15m" };
  const zone = market.exchange === "CRYPTO" ? "UTC" : "Asia/Kolkata";
  const note = document.getElementById("note");

  const chart = createChart(document.getElementById("chart"), { timezone: zone });
  const price = chart.addSeries("candlestick");
  chart.addIndicator("ema", { length: 20 });
  chart.addIndicator("rsi");

  async function load(days) {
    const answer = await fetch("/candles?" + new URLSearchParams({ ...market, days }));
    const json = await answer.json();
    if (json.status !== "success") throw new Error(json.message ?? "No candles");
    return mapHistoryResponse(json);              // times in UTC seconds, oldest first
  }

  try {
    price.setData(await load(30));
    chart.fitContent();
    note.textContent = `${market.symbol} ${market.interval}, times in ${zone}`;
    setInterval(async () => {                     // the last candles again, every 15 seconds
      try {
        for (const bar of (await load(1)).slice(-2)) price.update(bar);
      } catch (error) {
        note.textContent = "No update: " + error.message;
      }
    }, 15_000);
  } catch (error) {
    note.textContent = error.message;
  }
</script>
```

For an Indian share change `market` to `{ symbol: "SBIN", exchange: "NSE", interval: "15m" }`; the time zone follows.
In front of the internet this server needs a login and a list of allowed symbols.

## Facts that cost an afternoon

| Fact | What you see when it is wrong |
|---|---|
| The box needs a height before `createChart` | an empty page, no error |
| `time` is UTC in **seconds**, oldest bar first | nothing, or a chart in the year 55000 |
| `setData` for a whole history, `update` for the last or the next bar | flicker, lost zoom |
| `update` with an older time changes or inserts that old bar | a wrong time stamp spoils the history instead of failing; missed bars go through `prependData`, which merges by time |
| Default time zone is `Asia/Kolkata` | crypto shows Indian time; pass `timezone: "UTC"` |
| `import "openalgo-charts/indicators"` before `addIndicator` | the study is unknown |
| `chart.destroy()` when the component goes | several charts on top of each other, growing memory |
| The chart in React state, or in Vue's `ref()` | slow and strange; use `useRef` and `shallowRef` |
| `OpenAlgoDataFeed.getBars` needs `from` and `to` | it throws |
| Nights and weekends take no room on the axis | right for shares; crypto simply has none |
| An index has no volume, `bar.volume` can be missing | `NaN` in your own sums; write `bar.volume ?? 0` |

The OpenAlgo mark in the corner is on by default; `chart.setBranding(false)` removes it.

## Live data

- **Ask again** every few seconds, as in the example. Simple, robust, and enough for most pages.
- **Stream:** `OpenAlgoLiveDataFeed` joins history and the WebSocket and builds candles. It needs the key where it
  runs, so in a browser only for a page that nobody else opens. See
  [references/app-setup.md](references/app-setup.md).
- Any other source: write an object with `getBars(request)`, and `subscribeBars` if it can stream.

## India and crypto

India: `Asia/Kolkata`, gaps between sessions, whole-day bars dated by the session. Crypto: `UTC`, day and night,
prices from 0.00001 to 100,000, so let the chart choose the decimals or set the tick size of the instrument. Symbols
come from `build_symbol`.

## References

| File | Read it when |
|---|---|
| [references/app-setup.md](references/app-setup.md) | React, Next.js, Vue, Angular, Svelte, no bundler; widget; drawing; streaming; alerts in the page |
| [references/chart-indicator.md](references/chart-indicator.md) | writing or porting a JavaScript indicator for `/trading` |

Library docs: https://marketcalls.github.io/openalgo-charts/docs/getting-started/

## A good answer

One working page first, with the smallest set of imports, then the wish on top of it. It says where the key lives,
what to change for the other market, and how to see whether it works. For an indicator it asks once: *"OpenScript or
JavaScript?"* and gives a reason.
