# Writing your own client

Read this when there is no SDK for the language, or somebody wants a small client without a dependency.

## What a good client has

1. **Settings from outside:** address (`OPENALGO_HOST`, default `http://127.0.0.1:5000`) and key (`OPENALGO_API_KEY`).
2. **One request function** that adds the key, sends JSON, sets a timeout, and reads `status` as well as the HTTP code.
3. **One error type** with code and message, and the hint for 403: broker login or key.
4. **Repeats only for reading**, after 429, 5xx or a lost connection, with growing pauses.
5. **A brake** for candles: about three requests per second.
6. **Small typed functions** for what is really used: quotes, history, symbol search.

Leave out what is not needed. A client for a dashboard has no order functions at all; then no mistake can place one.

## Example in JavaScript

No package needed; Node.js 18 or newer. The shape carries over to PHP, Ruby, Swift, C++ or Dart.

```javascript
const HOST = process.env.OPENALGO_HOST ?? 'http://127.0.0.1:5000';
const KEY = process.env.OPENALGO_API_KEY;
if (!KEY) throw new Error('Set OPENALGO_API_KEY first.');

export class OpenAlgoError extends Error {
  constructor(code, message) {
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    super(code === 403 ? `${text} (check the broker login first, then the key)` : text);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Only for endpoints that read. It repeats a request, which must never happen to an order.
export async function read(endpoint, fields = {}, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    let code = 0, body;
    try {
      const response = await fetch(`${HOST}/api/v1/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apikey: KEY, ...fields }),
        signal: AbortSignal.timeout(30_000),
      });
      code = response.status;
      body = await response.json().catch(() => null);
    } catch (error) {
      body = { message: `OpenAlgo did not answer: ${error.message}` };
    }
    if (code >= 200 && code < 300 && body?.status === 'success') return body.data;
    const again = code === 0 || code === 429 || code >= 500 && code !== 501;
    if (!again || attempt >= tries) throw new OpenAlgoError(code, body?.message ?? `HTTP ${code}`);
    await sleep(1000 * 2 ** (attempt - 1));
  }
}

let last = 0;
export async function history(symbol, exchange, interval, start_date, end_date) {
  const wait = last + 350 - Date.now();
  last = Date.now() + Math.max(wait, 0);
  if (wait > 0) await sleep(wait);
  const rows = await read('history', { symbol, exchange, interval, start_date, end_date });
  return rows.map((row) => ({ ...row, time: new Date(row.timestamp * 1000) }));
}

export const quote = (symbol, exchange) => read('quotes', { symbol, exchange });
```

Use:

```javascript
console.log(await quote('RELIANCE', 'NSE'));
console.log((await history('BTCUSDFUT', 'CRYPTO', '1h', '2026-12-20', '2026-12-26')).at(-1));
```

Things to say with it: `time` is a point in time; show it in India time for Indian symbols. An empty list is a valid
answer. Not every endpoint wraps its answer in `data`; `optionchain`, for example, has its fields at the top level, so
look at the example in `get_api_reference` first.

## Generating types

`get_api_reference(endpoint)` lists every field with type, allowed values and default. Turn it into types for the
endpoints that are used, and let unknown fields in **answers** pass: brokers add some. Unknown fields in **requests** are
refused.

## Checking the client

1. Key missing: a clear message, no request.
2. Wrong key: code 403, the hint appears, no repeats.
3. A symbol that does not exist: 400 with the text of the server.
4. OpenAlgo stopped: a readable message after the last try.
5. A real quote and a real candle request while the broker is logged in.
