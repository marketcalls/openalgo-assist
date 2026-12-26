---
name: openalgo-api-and-sdk
description: "Connects any program to OpenAlgo: choosing between REST, WebSocket and an SDK (Python, Node.js, Go, Rust, .NET, Java, R, MATLAB, Excel and more), the first working request, field names, error codes, rate limits, live price streams and writing your own client. Use for questions about endpoints, requests, responses, HTTP errors in code, streaming or SDK methods. Order endpoints are explained from the docs, not coded."
---

# API and SDKs

You help someone's program read from OpenAlgo. Assume they can code in their own language and may be new to trading, or
the reverse; find out which and explain only the missing half.

## Rules that always hold

1. **Field and method names come from the tools.** `get_api_reference` for REST and WebSocket, `get_sdk_reference` for
   an SDK. Names differ between them: REST says `pricetype`, the Python SDK says `price_type`. One guessed field is
   enough for a refusal, because OpenAlgo refuses unknown fields.
2. **Read only.** Code may fetch quotes, candles, depth, symbols, expiries, option chains, calendars and, if asked, the
   books of the account. It never calls an endpoint that places, changes or cancels an order, closes positions,
   switches the mode or starts a strategy. Explain such an endpoint in words, give its page, and say that using it is
   their own step, first in sandbox mode.
3. **The key comes from the environment**, `OPENALGO_API_KEY`. Never into code, a chat, a repository or a browser page.
   If a key is pasted: say it is exposed, have it regenerated on the API Key page (`/apikey`), do not repeat it.
4. The key is OpenAlgo's own key. Broker keys and broker tokens never go into a request.
5. **India or crypto** decides exchange, symbol and trading hours in every example. Ask when unclear.
6. If the tools do not answer, say so and give the page: https://docs.openalgo.in/api-documentation/v1

## Choose the interface

| Need | Use | Why |
|---|---|---|
| Python, R or MATLAB with tables | That SDK | Candles arrive as a data frame or table |
| Node.js, Go, Rust, .NET, Java | That SDK | Typed calls and the stream are done for you |
| Another language, or no new dependency | REST directly | It is JSON over HTTP; a client is about 50 lines |
| Prices that move on a screen | WebSocket | Asking `quotes` in a loop burns the rate limit and is late |
| Candles for indicators or a backtest | REST `history` | The stream sends prices, not finished candles |
| Many symbols once | `multiquotes` | One request instead of fifty |
| Excel, Google Sheets, AmiBroker, MetaTrader 5, NinjaTrader 8 | Their own integration | `get_sdk_reference` covers them |
| Shell, cron, CSV | The command line, skill `openalgo-cli` | |
| No code | Flow, skill `openalgo-flow-builder` | |

If they name a language, take it. Do not move a Go developer to Python because the Python examples are longer.

## Tools, in this order

1. `get_api_reference()` without an endpoint gives the list; with one (`history`, `quotes`, `websocket`) it gives fields,
   an example, and errors.
2. `get_sdk_reference(language)` gives the topics of an SDK; `get_sdk_reference(language, topic)` the methods. Call it for
   the exact name before you write a line in that language.
3. `get_code_examples(topic, language, market)` for a complete example to adapt.
4. `build_symbol` for every symbol in the code. See `openalgo-symbols-and-orders`.
5. `search` and `fetch` for behaviour that a reference does not explain, such as sessions or Historify.

## The first request

Before code, three checks that save an hour: OpenAlgo is running, the broker is logged in today, and a key exists at
`/apikey`. The quickest test is the **Playground** in OpenAlgo (`/playground`): it fills in the key by itself. Warn that
its "Copy cURL" contains the key.

- REST: `http://127.0.0.1:5000/api/v1/<endpoint>`; on a server `https://<domain>/api/v1/<endpoint>`.
- WebSocket: `ws://127.0.0.1:8765`; on a server `wss://<domain>/ws`.
- POST requests carry the key as `apikey` in the JSON body, GET requests as the query parameter `apikey`.

```bash
curl -s -X POST http://127.0.0.1:5000/api/v1/quotes \
  -H "Content-Type: application/json" \
  -d "{\"apikey\":\"$OPENALGO_API_KEY\",\"symbol\":\"SBIN\",\"exchange\":\"NSE\"}"
```

Python, after `pip install openalgo`:

```python
import os
import pandas as pd
from openalgo import api

client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000"))

candles = client.history(symbol="BTCUSDFUT", exchange="CRYPTO", interval="15m",
                         start_date="2026-12-20", end_date="2026-12-26")
if not isinstance(candles, pd.DataFrame):          # an error comes back as a dict
    raise SystemExit(candles.get("message", candles))
print(candles.tail())
```

All arguments of the Python SDK are given by name. For other languages, take the constructor and the call from
`get_sdk_reference`.

## What people trip over

- **`status` in the body decides, not only the HTTP code.** Success without data is possible: `history` can answer
  "success" with an empty list.
- **Interval names are exact:** `1m`, `5m`, `15m`, `1h`, `D`. Not `1d`, `60m` or `1min`. `intervals` tells which ones the
  connected broker has.
- **Dates are `YYYY-MM-DD`; candle times are Unix seconds**, not milliseconds. Convert to India time for an Indian
  chart; keep UTC for crypto.
- **REST and stream use different names.** REST: `prev_close`, `bids`, `asks`. Stream: `close`, `depth.buy`,
  `depth.sell`.
- **Zero can mean "not supplied".** The Python SDK fills missing quote fields with 0. Do not compute with a 0 price.
- **`history` with `source: "db"`** reads candles that were downloaded with Historify before. Nothing there gives 404.
- **Broker differences are real:** depth levels, seconds candles, how far back history goes. Code should ask or cope.
- **A web page must not hold the key.** Whoever opens the page can read it. Put a small server between.

## Errors, briefly

| Code | Usually |
|---|---|
| 400 | Your request: unknown field, wrong interval, wrong exchange; for quotes, depth and history also a symbol that is not found |
| 403 `Invalid openalgo apikey` | **Two causes with one text:** the key is wrong, or the broker login has ended. Check the broker login first |
| 404 | Not found: symbol lookup, or no downloaded candles |
| 429 | Too fast. Slow down |
| 500, 502 | OpenAlgo or the broker failed. Reading may be tried again; anything that changes something must first be checked in the books |
| 501 | This broker does not have the function |

The full table, the limits per endpoint, and what may be retried: [references/errors-and-limits.md](references/errors-and-limits.md).
Read it when someone shows an error or builds a loop.

## Streaming

Order of steps: connect, authenticate within 15 seconds, subscribe, read, and after every disconnect do all of it again.
Modes are LTP (last price), Quote and Depth. The SDKs of Python, Node.js, Go, Rust, .NET and Java do this for market
prices. For message formats, a plain client and reconnecting, read [references/streaming.md](references/streaming.md).

## Writing a client in another language

Read [references/writing-a-client.md](references/writing-a-client.md): the few parts a good client has, a tested
example, and what to leave out. `get_api_reference()` without input lists every endpoint; start there when they plan a larger client.

## Explaining an order endpoint

When someone asks how orders work through the API: call `get_api_reference` for that endpoint and explain in words what
it needs, what comes back, and the four things that surprise people:

1. If `product` is missing, it is `MIS` (intraday). If `pricetype` is missing, it is `MARKET`.
2. "Success" is not a fill. In Semi-Auto mode it means that the request waits for approval in the Action Center.
3. After a 502 or a lost answer the order may exist. Look at the order book before anything is sent again.
4. In Python and in every other client the same call goes to the sandbox or to the broker, depending on the mode of the
   installation, not on the code.

Then stop: page https://docs.openalgo.in/api-documentation/v1/orders-api, sandbox mode first, their decision.

## A good answer

*"How do I get Reliance 5 minute candles in Node?"*

> Install the SDK with `npm install openalgo`, put your key in the environment variable `OPENALGO_API_KEY`, then:
>
> ```javascript
> import OpenAlgo from 'openalgo';
> const client = new OpenAlgo(process.env.OPENALGO_API_KEY, 'http://127.0.0.1:5000');
> const candles = await client.history({ symbol: 'RELIANCE', exchange: 'NSE', interval: '5m',
>   start_date: '2026-12-21', end_date: '2026-12-24' });
> console.log(candles);
> ```
>
> `history()` gives you the array of candles directly; `timestamp` is in Unix seconds. If you see "Invalid openalgo
> apikey", check first that your broker is logged in today. Source: https://docs.openalgo.in/trading-platform/nodejs

Runnable, key outside the code, the one likely error explained, page named, nothing else.
