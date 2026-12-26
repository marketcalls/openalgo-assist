import { docs, server, type MarketFacts } from "./facts.ts";

const CONSTANTS = "api-documentation/v1/order-constants.md";
const API = "api-documentation/v1/README.md";
const SCHEMAS = "restx_api/schemas.py";
const PLACE = "api-documentation/v1/orders-api/placeorder.md";
const GTT = "api-documentation/v1/orders-api/placegttorder.md";
const SYMBOL = "api-documentation/v1/data-api/symbol.md";
const SPLIT = "api-documentation/v1/orders-api/splitorder.md";
const TIMINGS = "api-documentation/v1/utilities-api/timings.md";
const HOSTING = "new-features/python-strategy-hosting.md";
const CHARGES = "api-documentation/v1/accounts-api/charges.md";
const GREEKS = "api-documentation/v1/data-api/optiongreeks.md";
const VECTORBT = "skills/backtesting.md";
const BACKTEST = "trading-platform/python/backtesting/README.md";
const EXCHANGES = "crypto/exchanges/README.md";
const DELTA = "crypto/exchanges/delta-exchange.md";
const COINDCX = "crypto/exchanges/coindcx.md";
const DELTA_CONTRACTS = "broker/deltaexchange/database/master_contract_db.py";
const COINDCX_CONTRACTS = "broker/coindcx/database/master_contract_db.py";
const DELTA_ORDERS = "broker/deltaexchange/api/order_api.py";
const DELTA_MAPPING = "broker/deltaexchange/mapping/transform_data.py";
const COINDCX_ORDERS = "broker/coindcx/api/order_api.py";
const COINDCX_MAPPING = "broker/coindcx/mapping/transform_data.py";
const SANDBOX_ORDERS = "sandbox/order_manager.py";

export const crypto: MarketFacts = {
  exchanges: {
    facts: [
      {
        text: "All crypto instruments use the one exchange code CRYPTO: spot pairs, perpetual futures, dated futures and options.",
        page: EXCHANGES,
        proofs: [
          docs(DELTA, "Every Delta instrument sits on the single OpenAlgo exchange `CRYPTO`."),
          docs(COINDCX, "Spot pairs, perpetual futures and options all sit on the single OpenAlgo exchange `CRYPTO`."),
          server("utils/constants.py", 'CRYPTO_EXCHANGES: set[str] = {EXCHANGE_CRYPTO}'),
        ],
      },
      {
        text: "OpenAlgo connects to two crypto exchanges: Delta Exchange (India) and CoinDCX. The code CRYPTO is the same for both; the name of the exchange itself is in the field `brexchange`.",
        page: EXCHANGES,
        proofs: [
          docs(EXCHANGES, "OpenAlgo ships two crypto integrations"),
          docs(CONSTANTS, "CRYPTO: Crypto exchanges (broker-agnostic; the broker name is carried in `brexchange`)"),
          server("utils/constants.py", 'CRYPTO_BROKERS: set[str] = {"coindcx", "deltaexchange"}'),
        ],
      },
      {
        text: "Delta Exchange has spot pairs, perpetual futures, dated futures and options. It also lists a few special kinds, such as MOVE options and spreads.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [docs(DELTA, "Instrument types you will see include `PERPFUT` (perpetual futures), `FUT`, `CE` and `PE` (options), `SPOT`, `MOVE`, `SPREAD`, `COMBO`, `IRS`"), server(DELTA_CONTRACTS, '"perpetual_futures": "PERPFUT"')],
      },
      {
        text: "CoinDCX has spot pairs (against INR or USDT), perpetual futures margined in USDT, and options for viewing only: OpenAlgo shows option prices, but CoinDCX has no API for option orders. There are no dated futures.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [
          docs(COINDCX, "CoinDCX has no API for option orders."),
          docs(COINDCX, "holds spot pairs, perpetual futures, and call and put options"),
          server(COINDCX_CONTRACTS, "def process_futures_instruments"),
        ],
      },
    ],
  },

  symbol_format: {
    facts: [
      {
        text: "Perpetual future: the coin, USD, then FUT, for example BTCUSDFUT or TRXUSDFUT. A perpetual has no expiry date.",
        page: COINDCX,
        proofs: [
          docs(COINDCX, "| Perpetual futures | `BTCUSDFUT`, `TRXUSDFUT`"),
          docs(DELTA, "Perpetuals have no expiry date"),
          server(DELTA_CONTRACTS, 'if instrument_type == "PERPFUT": return delta_symbol + "FUT"'),
          server(COINDCX_CONTRACTS, 'return futures_underlying(pair) + "USDFUT"'),
        ],
      },
      {
        text: "Option: the coin, expiry date as DDMMMYY, strike, then CE (call) or PE (put), for example BTC19DEC2644500CE.",
        page: COINDCX,
        proofs: [
          docs(COINDCX, "Option symbols follow the pattern `BTC19DEC2644500CE` (underlying, expiry, strike, `CE` or `PE`)."),
          server(DELTA_CONTRACTS, 'return f"{underlying}{expiry_alpha}{strike_part}{suffix}"'),
        ],
      },
      {
        text: "Dated future: the coin, expiry date as DDMMMYY, then FUT, for example BTC28FEB25FUT. The USD of the exchange's own name is left out.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [server(DELTA_CONTRACTS, 'return f"{base[:-len(suffix)]}{expiry_alpha}FUT"')],
      },
      {
        text: "Spot: the pair without any sign between the two coins, for example BTCINR or BTCUSDT. The exchange's own name may have one (BTC_INR).",
        page: COINDCX,
        proofs: [
          docs(COINDCX, "| Spot | `BTCINR`, `TRXINR`, `BTCUSDT` | Traded against INR or USDT |"),
          server(DELTA_CONTRACTS, 'return delta_symbol.replace("_", "")'),
          server(COINDCX_CONTRACTS, 'return coindcx_name.replace("-", "").replace("_", "").upper()'),
        ],
      },
      {
        text: "BTCUSDT without FUT is the spot pair. The perpetual future is BTCUSDFUT.",
        page: COINDCX,
        proofs: [docs(COINDCX, "`BTCUSDT`"), server(DELTA_CONTRACTS, "avoids colliding # with BTCUSDT (Binance BTC/Tether spot pair")],
      },
      {
        text: "The exchanges' own names are not OpenAlgo symbols: C-BTC-80000-280225 and BTCUSD (Delta Exchange), B-BTC_USDT (CoinDCX). The symbol endpoint returns them as `brsymbol`.",
        page: SYMBOL,
        proofs: [
          server(DELTA_CONTRACTS, 'Delta-native, e.g. "C-BTC-80000-280225"'),
          server(COINDCX_CONTRACTS, "B-BTC_USDT -> BTCUSDFUT"),
          docs(SYMBOL, "brsymbol"),
        ],
      },
      {
        text: "Special kinds on Delta Exchange (MOVE, spreads, combinations, interest rate swaps) keep the exchange's own symbol.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [server(DELTA_CONTRACTS, "All other types (SPREAD, COMBO, IRS, …): keep as-is")],
      },
    ],
  },

  order_types: {
    facts: [
      {
        text: "Delta Exchange: MARKET, LIMIT, SL (stop limit) and SL-M (stop market).",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [docs(DELTA, "`MARKET` and `SL-M` become `market_order`"), docs(DELTA, "`LIMIT` and `SL` become `limit_order`, with `SL` adding the stop trigger")],
        code: [{ file: DELTA_MAPPING, quote: 'if data["pricetype"] in ("SL", "SL-M"):' }],
      },
      {
        text: "CoinDCX futures: MARKET, LIMIT, SL and SL-M. CoinDCX spot: only MARKET and LIMIT; stop orders are refused.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [
          docs(COINDCX, "| Spot | `MARKET`, `LIMIT` |"),
          docs(COINDCX, "| Futures | `MARKET`, `LIMIT`, `SL`, `SL-M` |"),
          docs(COINDCX, "Spot does not support stop orders (`SL`, `SL-M`)."),
        ],
        code: [{ file: COINDCX_MAPPING, quote: "CoinDCX spot supports MARKET and LIMIT orders" }],
      },
      {
        text: "LIMIT needs `price`, SL needs `price` and `trigger_price`, SL-M needs `trigger_price`.",
        page: PLACE,
        proofs: [
          docs(PLACE, "For **LIMIT** orders, price is required"),
          docs(PLACE, "For **SL** (Stop-Loss Limit) orders, both price and trigger_price are required"),
          docs(PLACE, "For **SL-M** (Stop-Loss Market) orders, only trigger_price is required"),
        ],
      },
      {
        text: "On CoinDCX only LIMIT orders can be changed. On spot only the price can change, on futures also the quantity.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [docs(COINDCX, "Modify supports a price change on `LIMIT` orders.")],
        code: [
          { file: COINDCX_ORDERS, quote: "CoinDCX can modify the price of LIMIT orders only" },
          { file: COINDCX_ORDERS, quote: "CoinDCX spot orders can change price only, not quantity" },
        ],
      },
      {
        text: "GTT (good till triggered) orders are not available in live mode: OpenAlgo has no GTT module for Delta Exchange or CoinDCX and answers with HTTP 501.",
        page: GTT,
        proofs: [
          docs(GTT, "This checkout includes live GTT modules for **Angel, Dhan, Fyers, Rupeezy, Upstox and Zerodha**. Other brokers return `501` in live mode."),
        ],
      },
      {
        text: "Do not send a `leverage` field with an order. The crypto pages mention one, but the server refuses any field that is not on the place order page, `leverage` included, with HTTP 400. Set the leverage in OpenAlgo instead; see the topic products.",
        page: PLACE,
        proofs: [docs(PLACE, "These eleven fields are the complete public `OrderSchema`. Any other field returns HTTP 400."), server(SCHEMAS, "class OrderSchema(Schema):")],
      },
    ],
  },

  products: {
    facts: [
      {
        text: "Delta Exchange has no products like CNC, NRML or MIS. OpenAlgo still accepts the field but does not use it for the order. Futures and options are shown as NRML afterwards.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [docs(DELTA, "Delta has no equity-style product types. Whatever product you pass is forwarded untouched, and every position read back reports as `NRML`.")],
        code: [{ file: DELTA_MAPPING, quote: "All crypto futures/options map to NRML." }],
      },
      {
        text: "CoinDCX futures: use NRML or MIS. Afterwards spot is shown as CNC and futures as NRML.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [docs(COINDCX, "Use product `NRML` or `MIS` for futures.")],
        code: [{ file: COINDCX_MAPPING, quote: 'return "CNC" if instrument_type == SPOT else "NRML"' }],
      },
      {
        text: "MIS does not close a crypto position for you. The market never closes, so close positions yourself or in your strategy.",
        page: COINDCX,
        proofs: [docs(COINDCX, "Because the market never closes, do not rely on an end-of-day square-off.")],
      },
      {
        text: "Sandbox mode accepts only NRML and MIS on CRYPTO, also for spot. CNC is refused there.",
        page: "api-documentation/v1/orders-api/closeposition.md",
        proofs: [docs("api-documentation/v1/orders-api/closeposition.md", "| CRYPTO | MIS, NRML |")],
        code: [
          { file: SANDBOX_ORDERS, quote: 'if exchange in ["NFO", "BFO", "MCX", "CDS", "BCD", "NCDEX", "CRYPTO"]: if product == "CNC":' },
        ],
      },
      {
        text: "Leverage for futures is one common setting on OpenAlgo's leverage page, a whole number. Without it OpenAlgo uses DELTA_DEFAULT_LEVERAGE or COINDCX_DEFAULT_LEVERAGE from the server's settings. If nothing is set, OpenAlgo sends no leverage and the exchange's own setting applies.",
        page: DELTA,
        proofs: [
          docs(DELTA, "then the common leverage saved in OpenAlgo's leverage settings, then the environment fallback. Leverage must be a whole number."),
          docs(COINDCX, "then the leverage you set on the OpenAlgo leverage configuration page, then the `COINDCX_DEFAULT_LEVERAGE` environment variable. If none is set, no leverage is sent."),
        ],
        code: [
          { file: DELTA_ORDERS, quote: 'os.getenv("DELTA_DEFAULT_LEVERAGE", "")' },
          { file: "blueprints/leverage.py", quote: "Leverage must be a whole number" },
        ],
      },
      {
        text: "On Delta Exchange the leverage is set in a separate step before the order. If that step fails, the order is still sent with the leverage that the exchange has at that moment, unless the server setting DELTA_ABORT_ON_LEVERAGE_FAILURE is true. So check the leverage on the exchange too.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [docs(DELTA, "Delta requires leverage to be configured by a separate call before the order is submitted, so OpenAlgo sets it for you.")],
        code: [{ file: DELTA_ORDERS, quote: 'os.getenv("DELTA_ABORT_ON_LEVERAGE_FAILURE", "false")' }],
      },
      {
        text: "CoinDCX futures need USDT in the futures wallet. Rupees in that wallet do not count, and the order fails with \"Insufficient funds\".",
        page: COINDCX,
        broker: "coindcx",
        proofs: [docs(COINDCX, "An INR balance in the futures wallet cannot back a USDT contract, and an order with no USDT there returns `Insufficient funds`.")],
      },
      {
        text: "The charges endpoint counts no costs for crypto until you enter the fee of your exchange on the page /sandbox/commissions.",
        page: CHARGES,
        proofs: [docs(CHARGES, "**Crypto pays nothing** until a venue fee is entered on")],
      },
    ],
    not_documented: ["The highest leverage per contract and the funding fee of perpetual futures. The exchange decides both."],
  },

  quantity: {
    facts: [
      {
        text: "The same number means different things on the two exchanges. Quantity 1 of BTCUSDFUT is one contract on Delta Exchange, a small part of a bitcoin. On CoinDCX it is one whole bitcoin. Always check the unit before you change the exchange in a program.",
        page: EXCHANGES,
        proofs: [
          docs(DELTA, "Futures, perpetuals and options are still counted in **whole contracts**"),
          docs(COINDCX, "Quantities are in coin units, not shares or whole lots."),
          docs(CHARGES, "(60000 x 1 x 0.001 here)"),
        ],
      },
      {
        text: "Delta Exchange: spot accepts fractions of a coin. Futures and options take whole contracts only; a fraction is refused before the order is sent.",
        page: DELTA,
        broker: "deltaexchange",
        proofs: [docs(DELTA, "Delta spot instruments accept fractional sizes"), docs(DELTA, "passing a fractional quantity for a derivative is rejected before the order is sent")],
        code: [{ file: DELTA_MAPPING, quote: "not allowed for derivative contracts." }],
      },
      {
        text: "CoinDCX: the quantity is in coins for spot and for futures, so a fraction such as 0.001 is normal.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [docs(COINDCX, "Quantities are in coin units, not shares or whole lots.")],
      },
      {
        text: "Read the smallest quantity and the price step (`lotsize`, `tick_size`) of the exact instrument from the symbol endpoint. Never use a number from memory.",
        page: SYMBOL,
        proofs: [docs(DELTA, "the lot size stored for each instrument comes from the exchange's own `min_order_size`"), docs(SYMBOL, "Derivative sizes vary; do not size current orders from a static underlying table")],
      },
      {
        text: "Order requests accept a fraction only when `exchange` is CRYPTO. The options order endpoints and `splitsize` always take whole numbers.",
        page: API,
        proofs: [
          docs(API, "Fractional quantities are allowed only for `CRYPTO`; non-crypto quantities must be whole numbers. Options order quantities remain positive integers."),
          docs(SPLIT, "`splitsize` is always a positive integer."),
        ],
      },
      {
        text: "Sandbox mode counts only whole numbers, also for crypto: it refuses a quantity below 1 and drops the decimals of a larger one. Fractional orders, such as 0.001 on CoinDCX, cannot be practised there.",
        page: "new-features/api-analyzer.md",
        proofs: [],
        code: [
          { file: SANDBOX_ORDERS, quote: 'quantity = int(order_data["quantity"]) if quantity <= 0: return False, "Quantity must be positive"' },
          { file: SANDBOX_ORDERS, quote: 'action = order_data["action"].upper() quantity = int(order_data["quantity"])' },
        ],
      },
    ],
  },

  sessions: {
    facts: [
      {
        text: "Crypto trades 24 hours a day, 7 days a week, weekends and Indian holidays included. There is no opening or closing bell.",
        page: TIMINGS,
        proofs: [docs(TIMINGS, "| CRYPTO | 00:00 | 23:59:59 |"), docs(TIMINGS, "since crypto trades 24/7"), docs(COINDCX, "The market is open 24 hours a day, 7 days a week")],
      },
      {
        text: "A Python strategy hosted in OpenAlgo needs the option \"Run 24/7\" to run without a stop time. Schedule times are Indian time (IST).",
        page: HOSTING,
        proofs: [docs(HOSTING, "For `CRYPTO`, turn on **Run 24/7** to run every day with no stop time"), docs(HOSTING, "Scheduling is required and all times are IST.")],
      },
      {
        text: "A server used for crypto should have DISABLE_SESSION_EXPIRY = 'true'. With the usual setting OpenAlgo logs every session out at 03:00 Indian time, which can stop a strategy.",
        page: DELTA,
        proofs: [docs(DELTA, "Left at its default of `false`, `DISABLE_SESSION_EXPIRY` logs every session out at `SESSION_EXPIRY_TIME` (03:00 IST by default), which would interrupt a strategy mid-session.")],
      },
      {
        text: "The list of instruments is renewed at the first login after 00:00 UTC when CRYPTO_MASTER_CONTRACT_CUTOFF_TIME is '00:00'.",
        page: DELTA,
        proofs: [docs(DELTA, "the first login of each UTC day fetches a fresh instrument list")],
      },
      {
        text: "CoinDCX options expire at 08:00 UTC, which is 13:30 Indian time.",
        page: COINDCX,
        broker: "coindcx",
        proofs: [docs(COINDCX, "Options expire at 08:00 UTC and exist only from listing to expiry.")],
      },
      {
        text: "For option Greeks OpenAlgo counts the time to expiry until 17:30 Indian time for every crypto option (21:30 for XAUT). This does not fit CoinDCX options, which expire at 13:30, so treat their Greeks with care on the last day.",
        page: GREEKS,
        proofs: [docs(GREEKS, "17:30 for CRYPTO (21:30 for XAUT)"), docs(COINDCX, "Options expire at 08:00 UTC")],
        code: [{ file: "services/option_greeks_service.py", quote: '"CRYPTO": (17, 30)' }],
      },
    ],
  },

  backtesting: {
    facts: [
      {
        text: "`openalgo.backtest` in the OpenAlgo Python library does not support crypto. It is made for Indian markets, with Indian charges and session times.",
        page: BACKTEST,
        proofs: [docs(BACKTEST, "with Indian charges, slippage and session times applied to every trade")],
      },
      {
        text: "Use VectorBT for crypto. OpenAlgo's backtesting skills take public prices from CCXT or yfinance, compare with Bitcoin, and need no API key for that.",
        page: VECTORBT,
        proofs: [
          docs(VECTORBT, "**Crypto Markets**: no setup needed for public data (yfinance or CCXT)."),
          docs(VECTORBT, "Crypto: Bitcoin (`BTC-USD`)"),
          docs(VECTORBT, "Supports **Indian markets**, **US markets**, and **Crypto markets**"),
        ],
      },
      {
        text: "In CCXT the names are written with a slash (BTC/USDT). That is not an OpenAlgo symbol.",
        page: VECTORBT,
        proofs: [docs(VECTORBT, "`BTC/USDT`, `ETH/USDT` (higher resolution data)")],
      },
      {
        text: "Costs are counted as maker and taker fees. The skill starts with the fees of one large exchange as an example, so put in those of your own exchange. Fractions of a coin are allowed in the position size.",
        page: VECTORBT,
        proofs: [docs(VECTORBT, "Maker/taker model"), docs(VECTORBT, "fractional crypto")],
      },
      {
        text: "Sandbox mode (Analyzer mode) is not a backtest. It practises orders on current prices.",
        page: "new-features/api-analyzer.md",
        proofs: [docs("new-features/api-analyzer.md", "Analyzer Mode is an execution sandbox, not an exchange emulator or portfolio backtesting engine.")],
      },
    ],
    not_documented: ["Whether an OpenScript strategy can be backtested on a CRYPTO chart: the pages neither promise nor exclude it."],
  },
};
