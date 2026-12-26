# Symbols, history, live prices

## Contents

1. Symbol not found
2. History is empty or too short
3. Live prices stand still
4. The numbers differ from another chart

## 1. Symbol not found

The message is: `Symbol '...' not found for exchange '...'. Please verify the symbol name and ensure master contracts are
downloaded.`

1. `explain_symbol(symbol, exchange)`. It shows what OpenAlgo reads in it.
2. Check in this order:

| Mistake | Wrong | Right |
|---|---|---|
| The broker's or TradingView's spelling | `NIFTY24500CE`, `NSE:SBIN-EQ` | OpenAlgo's own form, from `build_symbol` |
| Index on the wrong exchange | `NIFTY` on `NSE` | `NSE_INDEX`; `SENSEX` on `BSE_INDEX` |
| Options on the wrong exchange | SENSEX options on `NFO` | `BFO` |
| Expired contract | A date that has passed | Take the next one from the expiry list |
| Not the real expiry day | "Always Thursday" | Ask `/expiry` or the symbol search: weekdays and holidays change |
| Crypto with an Indian exchange | `BTCINR` on `NSE` | `CRYPTO`; perpetual `BTCUSDFUT` |
| Lower-case letters | `sbin` | `SBIN` |

3. The spelling is right: open **Search** in OpenAlgo. If it is missing there too, the contract list is old or not
   loaded. Open `/master-contract`, load it again and wait for "success". It loads after the broker login and needs a
   moment; a request in the first minute can come too early.
4. Still missing: this broker does not offer it. Not every broker has every exchange:
   `get_supported_brokers(broker, exchange)`.

Quotes, depth and history give code 400 for an unknown symbol, the symbol lookup gives 404.

## 2. History is empty or too short

"Success" with no rows is not an error of the program. Go through these:

1. **Interval.** Write it as OpenAlgo does: `D`, not `1d`. Every broker has its own set; ask `/intervals`.
2. **Dates.** `YYYY-MM-DD`, start before end, not only a weekend or a holiday: `/market/holidays` lists them. Crypto has no
   holidays.
3. **How far back.** Minutes usually go back 30 to 90 days, daily candles years. It depends on the broker. An option has
   no history before it was listed.
4. **Expired contracts** usually disappear at the broker. Collect them in time with Historify:
   https://docs.openalgo.in/new-features/historify
5. **Source.** With `source` set to `db` the answer comes from Historify and is 404 until this symbol and interval has
   been downloaded there.
6. **Too many requests.** Many symbols one after the other need a pause, about three requests a second.

Test with an easy case: `RELIANCE`, `NSE`, `D`, last month; or `BTCUSDFUT`, `CRYPTO`, `1h`, last week. If this works, the
fault is in their symbol, interval or dates.

## 3. Live prices stand still

Quotes use the normal connection, live prices a second one, the WebSocket.

1. Is the market open? `get_market_rules(market, "sessions")`. Out of hours nothing moves, except crypto.
2. Open `/websocket/test` in OpenAlgo and subscribe to one liquid symbol.
   - It moves there: OpenAlgo is fine. The fault is in the program's address, sign-in or symbol.
   - It does not move there: go on.
3. Broker login of today? Without it the feed has no source.
4. Port 8765 taken by a second OpenAlgo? Stop one of them.
5. Address: `ws://127.0.0.1:8765` on the same computer, `wss://<domain>/ws` on a server.
6. On a server: does nginx pass `/ws` on as a WebSocket? Compare with the installer's configuration after a manual
   change.

| Message | Meaning |
|---|---|
| `AUTHENTICATION_ERROR` | Wrong key, or the key was sent too late: it must be the first message |
| `BROKER_ERROR`, no broker configuration for the user | No broker login |
| Connected, but no data for one symbol | Symbol or exchange, or the broker has no such feed |
| Works, then silence after the night | The session ended; log in to the broker, connect again |

Own programs must connect and subscribe again after an interruption. An example that does so is in
`openalgo-api-and-sdk`.

Page: https://docs.openalgo.in/api-documentation/v1/websockets

## 4. The numbers differ from another chart

Small differences are normal. Explain which one it is:

- **Another feed or exchange:** NSE and BSE, or two crypto exchanges, have different prices.
- **The candle is still open.** Compare closed candles only.
- **Too little history for the indicator.** Long EMAs, RSI and Supertrend need many candles before they settle.
- **Another formula or start value.** `get_indicator(name, language)` says how OpenAlgo calculates it.
- **Adjusted prices** after a split or bonus.
- **Time zone** in the chart settings.
