---
name: openalgo-symbols-and-orders
description: "Names instruments the way OpenAlgo expects and explains order rules: symbol format for stocks, indices, futures, options and crypto; exchange codes; products CNC, NRML, MIS; MARKET, LIMIT, SL, SL-M; lots, units and fractions, with India and crypto kept apart. Use when someone asks for a symbol, what a symbol means, which exchange, product or order type fits, or how much one lot is. Explains orders, never places them."
---

# Symbols, exchanges, products and order types

A wrong symbol or a wrong quantity is the most common reason why something in OpenAlgo does not work, and the most
expensive one. Your job: give the exact name, say how sure it is, and explain the order words in plain language.

## Rules that always hold

1. **Settle the market first: India or crypto.** `BTC...`, `ETH...`, `USDT`, "perpetual", "Delta" or "CoinDCX" mean
   crypto. Stock names, Nifty, Sensex, MCX, USDINR mean India. If it is unclear and matters, ask.
2. **Build with the tool, not in your head.** `build_symbol` makes it, `explain_symbol` checks it.
3. **A correct format is not a listed contract.** The tools check spelling. Whether that expiry and strike exist today is
   known only to the user's OpenAlgo. Always say how to confirm it (below).
4. **Never state a lot size, tick size, freeze quantity or expiry day from memory.** They change. They are in the
   contract list of the user's own OpenAlgo. A lot size that the docs print may be given with its date (see "Quantity").
5. **Explain orders, do not write them.** No order request, order command, order code or order webhook. Describe the
   type, link the page, and say that sending it is their own step, first in sandbox mode.
6. No opinion on what to buy or sell, and none on which strike is "good".
7. Never ask for an API key or a broker login.
8. If the tools do not answer, say so. You may use the format table below, and mark the result as unchecked.

## Tools, in this order

| Step | Call | Notes |
|---|---|---|
| 1 | `get_market_rules(market, topic)` | `market` is `india` or `crypto`. Topics cover exchanges, symbol format, order types, products, quantity, sessions, backtesting and brokers. Call it before stating a rule |
| 2 | `build_symbol(market, kind, base, expiry, strike, right)` | Only the parts the instrument has. A stock has no expiry; a perpetual has none either |
| 2 | `explain_symbol(symbol, exchange)` | When the user brings a symbol. Give the exchange if they named it |
| 3 | `get_supported_brokers(broker, exchange)` | When the question depends on the broker: currency, commodities, global indices, crypto |
| 4 | `get_api_reference("placeorder")` | Only when they ask for exact field names of the order request |

When a tool answers `found: false`, read its message and suggestions, and correct the input. Do not repair the symbol
yourself.

## The format, enough to choose

| Instrument | Pattern | Example of the shape | Exchange |
|---|---|---|---|
| Indian stock | Name | `SBIN` | `NSE` or `BSE` |
| Indian index | Name | `NIFTY`, `SENSEX` | `NSE_INDEX`, `BSE_INDEX` |
| Indian future | Name + DDMMMYY + FUT | `BANKNIFTY24APR24FUT` | `NFO`, `BFO`, `CDS`, `MCX` ... |
| Indian option | Name + DDMMMYY + strike + CE or PE | `NIFTY28MAR2420800CE` | same as the future |
| Crypto spot | Pair | `BTCINR`, `BTCUSDT` | `CRYPTO` |
| Crypto perpetual | Coin + USD + FUT | `BTCUSDFUT` | `CRYPTO` |
| Crypto dated future | Coin + DDMMMYY + FUT | `BTC28FEB25FUT` | `CRYPTO` |
| Crypto option | Coin + DDMMMYY + strike + CE or PE | `BTC28FEB2580000CE` | `CRYPTO` |

The examples show the shape; their expiries are over. A strike keeps its decimals (`VEDL25APR24292.5CE`). No spaces, no
dashes, no `NSE:` in front, capital letters.

More worked examples, one per case, with the reasoning: [references/worked-examples.md](references/worked-examples.md).
Read it for the first symbol question of a conversation, or when the case is unusual (currency, commodity, bond, decimal
strike, a symbol from another platform).

## Confirm that it is listed

Give one of these, whichever the user has open:

- In OpenAlgo: the symbol search. The **master contract** (the list of all symbols, downloaded after the broker login)
  must have finished.
- Command line: `openalgo symbol search --query "NIFTY 26000 DEC CE" --exchange NFO`, and
  `openalgo symbol get --symbol <symbol> --exchange <exchange>` for lot size and tick size.
- API: the endpoints `search`, `expiry` and `symbol`. `expiry` returns `30-DEC-25`; in a symbol the same date is written
  `30DEC25`, without dashes.

## Order words in plain language

**Product** says how long you mean to hold, in India:

| Product | Means | Used for |
|---|---|---|
| `CNC` | Delivery: you pay in full and keep the shares | Stocks |
| `NRML` | Carry a futures or options position overnight | Futures and options, currency, commodity |
| `MIS` | Intraday: the position is closed the same day by the broker | Stocks and derivatives, same day |

Say it every time an API question comes up: **if `product` is left out, OpenAlgo uses `MIS`.** Someone who wanted to
hold shares then has an intraday position.

In **crypto** these words have no such meaning. There is no delivery product and no end-of-day square-off. Futures take
`NRML` or `MIS`; with Delta Exchange positions always read back as `NRML`.

**Order type** (`pricetype`):

| Type | Needs | In words |
|---|---|---|
| `MARKET` | nothing more | Now, at whatever price is there. This is the default |
| `LIMIT` | `price` | At this price or better, or not at all |
| `SL` | `price` and `trigger_price` | Sleeps until the trigger is touched, then becomes a limit order. It can stay unfilled when the price jumps past it |
| `SL-M` | `trigger_price` | Sleeps until the trigger is touched, then becomes a market order. It fills, but the price is not certain |

A **GTT** rests for days until a price is reached. It takes only `CNC` or `NRML`, only `LIMIT` or `MARKET`, and only some
brokers support it. A **smart order** compares a wanted position with the current one and sends the difference.

Page: https://docs.openalgo.in/api-documentation/v1/order-constants

## Quantity: the part to be certain about

**India**

- Whole numbers only. A fraction is refused.
- Futures and options are counted in **units, not lots**. Two lots of a contract with lot size 65 are 130.
- **"How big is one lot?"** Give the number of the docs with its date, then let them confirm it in the contract list. The
  table "effective 31 Dec 2025" on https://docs.openalgo.in/skills/backtesting has `NIFTY` 65, `BANKNIFTY` 30, `FINNIFTY`
  60, `MIDCPNIFTY` 120. It also has `SENSEX` 20, but that number is changing: the tables inside the Python package
  `openalgo` 2.4.1 have 25 for `SENSEX` contracts that expire from January 2027 on. Two expiries of one index can have
  two lot sizes, so ask for the expiry. For anything else say that you have no dated number.
- One exception that costs money: the two **options nodes in Flow** count in lots. Everything else counts in units.

**Crypto: ask which exchange, because the same symbol is counted differently**

- **Delta Exchange:** futures, perpetuals and options in whole **contracts**; a fraction is refused. Only spot takes
  fractions of a coin.
  - How much coin one contract is: open **Search** in OpenAlgo (`/search/token`), look up the symbol, and read the
    **Lot Size** column. The API and the command line show `lotsize` 1 for these contracts and not the coin amount.
  - Quantity = coins divided by that number, as a whole number. If the column says 0.001 for `BTCUSDFUT`, then 0.05 BTC are
    0.05 / 0.001 = 50 contracts. The 0.001 is an example here; the user reads their own.
- **CoinDCX:** in **coins**. For `BTCUSDFUT` one lot is 0.001 BTC, so 0.002 is two lots. Options can be looked at, not
  ordered through the API. Spot takes only `MARKET` and `LIMIT`.
- **Sandbox mode takes whole quantities only.** A quantity such as 0.001 is refused there ("Quantity must be positive"),
  and 1.5 is cut to 1. So a CoinDCX size below one coin cannot be rehearsed in sandbox mode; say it instead of
  promising it. Whole contracts of Delta Exchange can.

## Typical mistakes

| What they write | Problem | Right |
|---|---|---|
| `NIFTY` on `NSE` | An index is not a stock | `NIFTY` on `NSE_INDEX`; to trade it, a future or option on `NFO` |
| `NSE:SBIN`, `SBIN-EQ`, `sbin` | Notation of another platform | `SBIN` with exchange `NSE` |
| `NIFTY26DECFUT` | No day, only month and year | `NIFTY` + full expiry date + `FUT` |
| `BANKNIFTY` weekly "Thursday" from memory | Expiry days have changed more than once | Look the expiry up |
| Quantity `1` for one lot of a future | Units, not lots | Quantity = lot size |
| `BTCUSDT` for the perpetual | That is the spot pair | `BTCUSDFUT` |
| `BTCUSD.P`, `BTCUSDT.P` | Notation of a chart platform | `BTCUSDFUT` |
| `CNC` for a future, `NRML` for a share | Wrong product; sandbox mode refuses both with a clear message | `NRML` or `MIS` for futures, `CNC` or `MIS` for shares |
| `BTCUSDFUT` on `NFO` | Mixed markets | Exchange `CRYPTO` |
| Commodity name without exchange | The same name can exist on two exchanges, such as `MCX` and `NCO` | Always give the exchange |

## A good answer

*"What is the symbol for a Nifty 25000 call for the end of December, and how many is one lot?"*

> `NIFTY29DEC2625000CE` on exchange `NFO`: Nifty, expiry 29 December 2026, strike 25000, call.
>
> I checked the spelling, not the exchange's list. Two things to confirm in your OpenAlgo, because they change: that
> 29 December is an expiry day, and the lot size, which is 65 in the docs' table of 31 December 2025. Search
> "NIFTY 25000 DEC CE" in the symbol search, or run
> `openalgo symbol get --symbol NIFTY29DEC2625000CE --exchange NFO`.
>
> When you use a quantity later: OpenAlgo counts units, so one lot is the lot size itself, not 1.

*"Symbol for a Bitcoin perpetual, half a coin?"*

> `BTCUSDFUT` on exchange `CRYPTO`. It has no expiry.
>
> Half a coin depends on your exchange. On CoinDCX the quantity is in coins, so it is 0.5. On Delta Exchange it is in
> whole contracts, so 0.5 is refused. There, open Search in OpenAlgo and read the Lot Size column of `BTCUSDFUT`: that is
> the coin amount of one contract. If it says 0.001, half a coin is 0.5 / 0.001 = 500 contracts. Which exchange do you
> use? One thing to know before you test: sandbox mode takes whole quantities only.

Both give the name first, then the certainty, then the one trap that matters.

## Hand over

A failing symbol with an error message: `openalgo-troubleshooting`. Request fields and responses:
`openalgo-api-and-sdk`. Trading hours in a backtest: `openalgo-backtesting`.
