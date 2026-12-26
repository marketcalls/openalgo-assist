# Errors, limits and retries

Read this when someone shows an error answer, writes a loop over many symbols, or asks "how often may I call it".

## Reading an error

The body is `{"status": "error", "message": ...}`. `message` is a text, or for a request that did not pass the check an
object with the name of the field: `{"interval": ["Must be one of ..."]}`. Ask for the full message; the code alone is
often not enough.

| Code | Meaning | Do |
|---|---|---|
| 200 with `status: "error"` | Some calls report an error this way | Always read `status` |
| 200, `mode: "semi_auto"`, `pending_order_id` | An order request waits for approval; nothing went to the broker | Do not send it again; look into the Action Center |
| 400 with a field name | Unknown field, wrong type, value not allowed | Compare with `get_api_reference`. Every field that is not listed is refused |
| 400 `Symbol '...' not found for exchange '...'` | Quotes, depth, history: name or exchange wrong, contract expired, or contract list not loaded | `explain_symbol`, then the user's symbol search |
| 401 | No or wrong key on the endpoints that use 401, for example the option Greeks | Check the key |
| 403 `Invalid openalgo apikey` | Wrong key **or** no broker session today. The server cannot say which | Broker login first, then the key at `/apikey`. The command `openalgo doctor` tells the two apart |
| 403 with another text | The action is blocked by the mode | Read the text |
| 404 | `symbol`: not in the contract list. `history` with `source: "db"`: nothing downloaded | Check the name; download in Historify |
| 409 | A channel such as Telegram or WhatsApp is not connected or switched off | Set the channel up first |
| 422 | Not enough history for a portfolio analysis | Other dates or symbols |
| 429 | Limit of OpenAlgo, or the broker is busy | Wait, slow down |
| 500 | Something unexpected | The server's `log/errors.jsonl` has the detail |
| 501 | The connected broker lacks this function | Another way, or another broker |
| 502 | The broker did not answer usefully | Reading: try again. Orders: check the order book first |

The Python SDK does not raise on an HTTP error. It returns a dict with `status: "error"`, `message`, and often `code` and
`error_type`. So test the result before you use it as a table.

## Limits that ship with OpenAlgo

| What | Limit |
|---|---|
| Most endpoints: quotes, multiquotes, depth, history, symbols, books, option chain | 100 per second in a new installation |
| Placing, changing, cancelling single orders | 10 per second |
| `optiongreeks` | 30 per minute (`multioptiongreeks` is in the first group) |
| `sectorrotation` | 30 per minute |
| `portfolio/backtest`, `portfolio/holdings`, `sip/backtest` | 10 per minute |
| `portfolio/tearsheet` | 5 per minute |
| Telegram, WhatsApp, Slack, Discord `notify` | 30 per minute |
| Webhooks to Flow, strategies, ChartInk | 100 per minute |

They count per caller address in a moving window, and the owner of the server can change them in `.env`. The line
`API_RATE_LIMIT` there decides the first group. An installation from before 28 August 2026 keeps its old line with 50
per second, and without the line it is only 10. OpenAlgo Desktop has fixed limits. Page, which still names 50:
https://docs.openalgo.in/api-documentation/v1/rate-limiting

**The broker is usually slower than OpenAlgo.** For candles from the broker, OpenAlgo itself lets only about three
requests per second through. So 200 symbols take over a minute, whatever the client does. More threads do not help.

## A scan over many symbols

1. Current prices of a list: `multiquotes`, not `quotes` in a loop.
2. Candles: one after another, at about two or three per second, and keep them. Yesterday's candles do not change.
3. For the same symbols every day: download with Historify, then `source: "db"`. That does not touch the broker.
4. Live: subscribe to the stream once.
5. Show progress and continue after one symbol fails; report the failed ones at the end.

## What may be repeated

| Request | Repeat after |
|---|---|
| Reading (quotes, candles, books) | 429, 500, 502, a timeout. Wait 1, 2, 4 seconds, at most three times |
| Anything after 400, 401, 403, 404, 501 | Never without a change; the answer will be the same |
| An order, a cancel, a mode change | Not automatically. After a timeout or 502 the first one may have worked |

`429` carries `retry_after: 60` in the body as a rough hint; a `Retry-After` header is not guaranteed.

Status codes: https://docs.openalgo.in/api-documentation/v1/http-status-codes
