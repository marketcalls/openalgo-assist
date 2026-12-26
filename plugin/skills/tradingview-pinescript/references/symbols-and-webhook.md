# Symbols and the webhook

## TradingView name to OpenAlgo symbol

OpenAlgo needs a symbol **and** an exchange. Build it with `build_symbol(market, kind, base, expiry, strike, right)`,
check it with `explain_symbol(symbol, exchange)`.

| On TradingView | In OpenAlgo | Note |
|---|---|---|
| `NSE:SBIN` | `SBIN` on `NSE` | the same for most shares |
| `BSE:RELIANCE` | `RELIANCE` on `BSE` | |
| `NSE:M_M`, `NSE:BAJAJ_AUTO` | `M&M`, `BAJAJ-AUTO` on `NSE` | TradingView writes `_` for `&` and `-` |
| `NSE:NIFTY`, `NSE:BANKNIFTY` | `NIFTY`, `BANKNIFTY` on `NSE_INDEX` | an index is not on `NSE` |
| `BSE:SENSEX` | `SENSEX` on `BSE_INDEX` | |
| `NSE:NIFTY1!` | a dated contract: `NIFTY` + expiry + `FUT` on `NFO` | OpenAlgo's symbols have an expiry; ask which one, never guess it |
| `MCX:CRUDEOIL1!` | `CRUDEOIL` + expiry + `FUT` on `MCX` | the same |
| an Indian option | base + expiry + strike + `CE` or `PE` on `NFO` or `BFO` | for example `NIFTY28MAR2420800CE` |
| a USDT perpetual of a crypto exchange, `...:BTCUSDT.P` | `BTCUSDFUT` on `CRYPTO` | another exchange than the user's own: prices are close, not equal |
| a crypto spot pair | the pair at the user's own broker on `CRYPTO` | `build_symbol(market: "crypto", kind: "spot", ...)`, then search in OpenAlgo |

`{{ticker}}` in an alert gives TradingView's name (`NIFTY1!`), not OpenAlgo's. For a fixed symbol write the OpenAlgo
symbol into the message.

## A webhook that sends a message

TradingView posts the alert text to an address. In OpenAlgo a Flow workflow can receive it and pass it on to Telegram,
WhatsApp, Slack or Discord.

1. The Flow: trigger *Webhook*, then a message node. Tested workflow: skill `openalgo-flow-builder`, recipe
   "TradingView alert becomes a message". Check your version with `check_flow_workflow`.
2. In the Flow editor the user switches the webhook on, activates the workflow, and copies its address and its secret.
3. In TradingView: the alert, *Notifications*, *Webhook URL*, and as message:

```text
{"secret": "<from the Flow editor>", "symbol": "{{ticker}}", "price": "{{close}}", "note": "EMA crossed up"}
```

4. **The address must be reachable from the internet.** `127.0.0.1` never works. The docs name ngrok, Cloudflare
   Tunnel, a dev tunnel or an own domain, and `HOST_SERVER` in OpenAlgo's settings file set to that address, followed
   by a restart.
5. Test with a price alert that fires at once. Nothing arrives: look at the workflow's run history first. No run means
   that TradingView did not reach it; a refused call means a wrong or missing secret.

Valid JSON needs straight quotes and no line break inside a value. The secret is not an API key, and still a secret.

## A webhook that places orders: only explain

OpenAlgo has a page for it: **Platforms**, then **TradingView**, address `/tradingview`. It makes the webhook address
and the alert text. Two kinds:

| Tab | Meant for | How it works |
|---|---|---|
| Strategy Alert | a Pine `strategy()` | TradingView sends the side and the position the strategy now has; OpenAlgo compares it with the real position and sends only the difference |
| Line Alert | an indicator, a line, a price | one fixed side and one fixed quantity for each alert |

What to tell someone who asks:

- The text contains the user's **API key**. It belongs in the alert on TradingView and nowhere else: not in a
  published script, a chat or a screenshot.
- Quantity is counted in **units, not lots**, and must be a whole number outside crypto.
- The market conditions of the test (fill at the next open, no gaps, enough volume) do not hold live.
- First in **sandbox mode**, for some weeks, with the order log next to TradingView's list of trades.

Do not write the text, the address or a script that produces it. Link:
https://docs.openalgo.in/trading-platform/tradingview. A long Pine template for option orders is described at
https://docs.openalgo.in/trading-platform/tradingview/futures-to-options-module; it takes the API key as a script
input, so such a script must not be shared.
