# Worked examples

Each example shows what the person says, how to think, and the result. Call the tools for the real answer; these show
the way. Dates in the examples are for the format only.

## Contents

1. India: stocks and indices
2. India: futures and options
3. Currency, commodity, bonds, global indices
4. Crypto
5. Symbols from other platforms
6. Reading a symbol somebody brings
7. Order questions

## 1. India: stocks and indices

**"State Bank of India."** A stock has only its exchange name: `SBIN`, exchange `NSE` (or `BSE`). If the user gives a
company name and you are not sure of the short name, do not invent it: they find it in the symbol search.

**"Nifty 50 chart."** An index: `NIFTY` on `NSE_INDEX`. `SENSEX` and `BANKEX` are on `BSE_INDEX`. The short names are
not always what people say: the Midcap Select index is `MIDCPNIFTY`, India VIX is `INDIAVIX`. The list is on
https://docs.openalgo.in/symbol-format. An index has prices and history; it cannot be ordered.

**"The same share on BSE."** Same kind of name, exchange `BSE`. Price and volume differ from NSE, so say which one was
used in a scan or a backtest.

## 2. India: futures and options

**"Bank Nifty future, this month."** You need the exact expiry date, not the month. Ask for it or let them look it up
(`openalgo symbol expiry --symbol BANKNIFTY --exchange NFO --instrumenttype futures`). With 24 April 2024 the symbol is
`BANKNIFTY24APR24FUT` on `NFO`. Read it as: base, day `24`, month `APR`, year `24`, `FUT`.

**"Nifty 20800 call, 28 March 2024."** `NIFTY28MAR2420800CE` on `NFO`. Where the date ends and the strike begins is the
usual confusion: the date is always seven characters, `28MAR24`, and the strike is the rest up to `CE`.

**"Vedanta 292.50 call."** The strike keeps its decimal: `VEDL25APR24292.5CE`, not `29250` and not `292.50`.

**"Sensex put."** Derivatives on BSE are on `BFO`: base `SENSEX`, expiry, strike, `PE`.

**"The at-the-money option."** This is not a symbol but a search: it depends on the price now. OpenAlgo has an endpoint
for it, `optionsymbol`, and the command line has `openalgo option symbol` with `--offset ATM`. Explain it and let the
user's own OpenAlgo find it.

## 3. Currency, commodity, bonds, global indices

| Said | Symbol shape | Exchange | Watch |
|---|---|---|---|
| Dollar-rupee future, 10 May 2024 | `USDINR10MAY24FUT` | `CDS` (NSE) or `BCD` (BSE) | Few brokers have `BCD` |
| Dollar-rupee 82 call | `USDINR19APR2482CE` | `CDS` | The strike `82` follows the year `24` |
| Crude oil mini future | `CRUDEOILM20MAY24FUT` | `MCX` | `CRUDEOIL` and `CRUDEOILM` are two contracts |
| Crude oil 6750 call | `CRUDEOIL17APR246750CE` | `MCX` | |
| Government bond future | `726GS203325APR24FUT` | `CDS` | The base name `726GS2033` itself ends in digits |
| Dow Jones, Nikkei | `US30`, `JAPAN225` | `GLOBAL_INDEX` | Prices only, and few brokers supply it |

Before promising one of these, call `get_supported_brokers` with the user's broker. Most brokers have NSE, BSE, NFO and
BFO; currency, commodity and global indices are not everywhere.

## 4. Crypto

Exchange is always `CRYPTO`. The broker behind it is Delta Exchange or CoinDCX. Ask which one as soon as quantity, order
type or options come up.

**"Bitcoin perpetual."** `BTCUSDFUT` on both. "USD" is in the name even though CoinDCX settles this contract in USDT. A
perpetual has no expiry; do not ask for one.

**"Bitcoin in rupees."** Spot: `BTCINR`. The pair against Tether is `BTCUSDT`, which is spot too.

**"Ether future expiring on 28 February 2025."** Dated future: `ETH28FEB25FUT`. The quote currency is not in the name of
a dated contract. Dated futures exist on Delta Exchange; the CoinDCX page lists only spot, perpetuals and options.

**"BTC 80000 call."** `BTC28FEB2580000CE`. Calls and puts are `CE` and `PE` here as well. On CoinDCX the options are for
looking only: quotes, chain, candles; an option order is refused.

**"100000 satoshi of BTC on Delta."** Spot takes fractions, so 0.001 BTC is possible for spot. The perpetual counts in
whole contracts, so the same 0.001 is refused there. How much coin one contract is stands in the **Lot Size** column of the
Search page in OpenAlgo, not in the API. If it says 0.001, one contract is exactly this amount and the quantity is 1.

What not to carry over from India: no market open or close, no intraday square-off, no lots that must be looked up at
NSE, no STT. What not to carry over from other platforms: no `-PERP`, no `.P`, no slash.

## 5. Symbols from other platforms

| They have | Meaning | OpenAlgo |
|---|---|---|
| `NSE:SBIN` | Exchange before the name | Symbol `SBIN`, exchange `NSE` |
| `SBIN-EQ`, `RELIANCE-EQ` | A broker's own name | Drop `-EQ`, exchange `NSE` |
| `NIFTY1!` | A continuous future of a chart platform | No such symbol; use the dated contract |
| `NIFTY 50` | Name shown on websites | `NIFTY` on `NSE_INDEX` |
| `NIFTY24MAR20800CE` | A broker's monthly notation without a day | Needs the full date |
| `BTCUSD` | Delta's own name of the perpetual | `BTCUSDFUT` |
| `BTC/USDT` | Common crypto notation | Spot is `BTCUSDT` |

The command line writes `NSE:SBIN` in a few places, such as `--symbols NSE:SBIN` of a stream. That is a way to pass
exchange and symbol together, not the symbol itself.

## 6. Reading a symbol somebody brings

1. Call `explain_symbol` with the exchange they use.
2. Say the parts in words: "Bank Nifty future, expires 24 April 2024".
3. Point out what does not fit: an expiry in the past, an index on a stock exchange, a missing day.
4. If it is correct in form but their OpenAlgo says it is not found, the cause is usually the contract list: not yet
   downloaded, or expired. Hand over to `openalgo-troubleshooting`.

## 7. Order questions

**"SL or SL-M?"** Explain the trade-off, do not choose for them. `SL` controls the price and risks no fill; `SL-M` risks
the price and normally fills. Then the fields: `SL` needs `price` and `trigger_price`, `SL-M` only `trigger_price`. Two
limits to mention: CoinDCX spot has neither, and a broker or exchange can refuse a type for some instruments, which the
broker's answer shows.

**"I bought with the API and it was sold at 3 p.m."** Most likely the product was left out or set to `MIS`, which is
intraday. Shares to keep need `CNC`.

**"My order for 50 Nifty is refused."** The quantity must fit the lot size. In sandbox mode the message says it:
"Quantity must be in multiples of lot size ...".

**"Can you write the order for me?"** No. Say it kindly: this assistant helps with research and explains orders. Offer
what you can do: the symbol, the meaning of each field, the page
https://docs.openalgo.in/api-documentation/v1/orders-api/placeorder, and the advice to try it in sandbox mode first.
