import { docs, server, type MarketFacts } from "./facts.ts";

const CONSTANTS = "api-documentation/v1/order-constants.md";
const API = "api-documentation/v1/README.md";
const SYMBOLS = "symbol-format.md";
const SCHEMAS = "restx_api/schemas.py";
const PLACE = "api-documentation/v1/orders-api/placeorder.md";
const GTT = "api-documentation/v1/orders-api/placegttorder.md";
const SYMBOL = "api-documentation/v1/data-api/symbol.md";
const EXPIRY = "api-documentation/v1/data-api/expiry.md";
const SPLIT = "api-documentation/v1/orders-api/splitorder.md";
const TIMINGS = "api-documentation/v1/utilities-api/timings.md";
const HOLIDAYS = "api-documentation/v1/utilities-api/holidays.md";
const SANDBOX = "new-features/api-analyzer.md";
const MARGIN = "api-documentation/v1/accounts-api/margin.md";
const BACKTEST = "trading-platform/python/backtesting/README.md";
const VECTORBT = "skills/backtesting.md";
const OPENSCRIPT = "new-features/openscript.md";
const GREEKS = "api-documentation/v1/data-api/optiongreeks.md";

export const india: MarketFacts = {
  exchanges: {
    facts: [
      {
        text: "Shares: NSE and BSE. Futures and options on shares and indices: NFO (NSE) and BFO (BSE).",
        page: CONSTANTS,
        proofs: [docs(CONSTANTS, "* NFO: NSE Futures & Options"), docs(CONSTANTS, "* BFO: BSE Futures & Options"), docs(CONSTANTS, "* BSE: BSE Equity")],
      },
      {
        text: "Currency futures and options: CDS (NSE) and BCD (BSE).",
        page: CONSTANTS,
        proofs: [docs(CONSTANTS, "* CDS: NSE Currency"), docs(CONSTANTS, "* BCD: BSE Currency")],
      },
      {
        text: "Commodity futures and options: MCX, NCDEX, and NCO for the commodities of NSE.",
        page: CONSTANTS,
        proofs: [docs(CONSTANTS, "* MCX: MCX Commodity"), docs(CONSTANTS, "* NCDEX: NCDEX Commodity"), docs(CONSTANTS, "* NCO: NSE Commodities")],
      },
      {
        text: "Index values: NSE_INDEX, BSE_INDEX, MCX_INDEX and GLOBAL_INDEX. They give prices and charts. An index itself, such as NIFTY on NSE_INDEX, cannot be traded; trade its futures or options on NFO or BFO.",
        page: SYMBOLS,
        proofs: [
          docs("cli/scalper.md", "An index itself, such as `NIFTY` on `NSE_INDEX`, cannot be traded."),
          docs(SYMBOLS, "Quote-only feed for global indices. No trading is supported"),
          docs(CONSTANTS, "* MCX\\_INDEX: MCX Index"),
        ],
      },
      {
        text: "The connected broker decides which of these codes you can use. `get_supported_brokers` lists them per broker. An exchange code that OpenAlgo does not know is refused with HTTP 400.",
        page: CONSTANTS,
        proofs: [
          docs(CONSTANTS, "Sending anything else returns HTTP 400. Broker capability metadata decides which subset is actually usable for the connected broker."),
          server("utils/constants.py", "VALID_EXCHANGES = ["),
        ],
      },
      {
        text: "Expiry dates and option Greeks work only for the exchanges with futures and options: NFO, BFO, MCX, CDS, NCO, BCD and NCDEX.",
        page: CONSTANTS,
        proofs: [docs(CONSTANTS, "* NFO, BFO, MCX, CDS, NCO, BCD, NCDEX, CRYPTO")],
      },
    ],
  },

  symbol_format: {
    facts: [
      { text: "Share: only the base symbol, for example INFY on NSE.", page: SYMBOLS, proofs: [docs(SYMBOLS, "the OpenAlgo symbol for Infosys on the National Stock Exchange (NSE) would be `INFY`")] },
      {
        text: "Index: OpenAlgo's own short name with an index exchange, for example NIFTY, BANKNIFTY or INDIAVIX on NSE_INDEX and SENSEX on BSE_INDEX. The page lists the names.",
        page: SYMBOLS,
        proofs: [docs(SYMBOLS, "Common NSE Index Symbols (Exchange Code : NSE\\_INDEX)"), docs(SYMBOLS, "INDIAVIX"), docs(SYMBOLS, "SENSEX")],
      },
      {
        text: "Future: base symbol, expiry date as DDMMMYY, then FUT, for example BANKNIFTY24APR24FUT.",
        page: SYMBOLS,
        proofs: [docs(SYMBOLS, "**Format:** `[Base Symbol][Expiration Date]FUT`"), docs(SYMBOLS, "BANKNIFTY24APR24FUT")],
      },
      {
        text: "Option: base symbol, expiry date as DDMMMYY, strike, then CE (call) or PE (put), for example NIFTY28MAR2420800CE.",
        page: SYMBOLS,
        proofs: [docs(SYMBOLS, "**Format:** `[Base Symbol][Expiration Date][Strike Price][Option Type]`"), docs(SYMBOLS, "NIFTY28MAR2420800CE")],
      },
      {
        text: "A strike with a fraction keeps its decimal point, for example VEDL25APR24292.5CE. A whole strike has none.",
        page: SYMBOLS,
        proofs: [docs(SYMBOLS, "VEDL25APR24292.5CE")],
      },
      {
        text: "Weekly and monthly contracts are written the same way, always with the full expiry date including the day.",
        page: SYMBOLS,
        proofs: [docs(SYMBOLS, "**Format:** `[Base Symbol][Expiration Date][Strike Price][Option Type]`"), docs(EXPIRY, "Weekly expiries are included for index options")],
      },
      {
        text: "Currency and commodity contracts follow the same pattern: USDINR10MAY24FUT, USDINR19APR2482CE, CRUDEOILM20MAY24FUT, CRUDEOIL17APR246750CE. Government bonds too: 726GS203325APR24FUT.",
        page: SYMBOLS,
        proofs: ["USDINR10MAY24FUT", "USDINR19APR2482CE", "CRUDEOILM20MAY24FUT", "CRUDEOIL17APR246750CE", "726GS203325APR24FUT"].map((s) => docs(SYMBOLS, s)),
      },
      {
        text: "The expiry endpoint returns dates as DD-MMM-YY (10-JUL-25). Remove the hyphens for the symbol and for `expiry_date` (10JUL25).",
        page: EXPIRY,
        proofs: [docs(EXPIRY, "want the compact **DDMMMYY** form (e.g., 10JUL25), so strip the hyphens before pass")],
      },
    ],
  },

  order_types: {
    facts: [
      {
        text: "Price types: MARKET, LIMIT, SL (stop-loss limit) and SL-M (stop-loss market). LIMIT needs `price`, SL needs `price` and `trigger_price`, SL-M needs `trigger_price`.",
        page: PLACE,
        proofs: [
          docs(PLACE, "For **LIMIT** orders, price is required"),
          docs(PLACE, "For **SL** (Stop-Loss Limit) orders, both price and trigger_price are required"),
          docs(PLACE, "For **SL-M** (Stop-Loss Market) orders, only trigger_price is required"),
          server(SCHEMAS, 'validate.OneOf(["MARKET", "LIMIT", "SL", "SL-M"])'),
        ],
      },
      {
        text: "`action` is BUY or SELL. If you leave them out, `pricetype` is MARKET and `product` is MIS.",
        page: PLACE,
        proofs: [
          docs(PLACE, "| pricetype | Price type: MARKET, LIMIT, SL, SL-M | Optional | MARKET |"),
          docs(PLACE, "| product | Product type: MIS, CNC, NRML | Optional | MIS |"),
        ],
      },
      {
        text: "A GTT (good till triggered) order accepts only LIMIT or MARKET. In live mode it works with Angel, Dhan, Fyers, Rupeezy, Upstox and Zerodha, and in newer versions also with IndMoney and Pocketful, which take one trigger only (SINGLE, no OCO). Other brokers answer with HTTP 501. Sandbox mode has GTT with every broker.",
        page: GTT,
        proofs: [
          docs(CONSTANTS, "GTT `pricetype` is restricted to `LIMIT` or `MARKET`"),
          docs(GTT, "This checkout includes live GTT modules for **Angel, Dhan, Fyers, Rupeezy, Upstox and Zerodha**. Other brokers return `501` in live mode."),
          docs(GTT, "Sandbox GTT is routed before that live capability gate."),
        ],
      },
      {
        text: "Take care with an OCO GTT (stop-loss and target in one). On Upstox it opens a new position at market at once, on the opposite side, before its two exit rules work. To protect something you already hold there, use a SINGLE GTT. On Angel an OCO is two separate rules, and one does not cancel the other.",
        page: GTT,
        proofs: [
          docs(GTT, "It will **open a position at market** before activating its two exit rules. If you meant to protect something you already hold, use `SINGLE` instead."),
          docs(GTT, "**Do not rely on one rule automatically cancelling the other** when it fires."),
        ],
      },
      {
        text: "An order request accepts only the fields of the endpoint's page. Any other field is refused with HTTP 400. The exception is GTT: placing and changing a GTT order drops unknown fields without a message, so check the spelling.",
        page: PLACE,
        proofs: [
          docs(PLACE, "These eleven fields are the complete public `OrderSchema`. Any other field returns HTTP 400."),
          docs("api-documentation/v1/http-status-codes.md", "the GTT place and modify schemas, which silently drop unknown fields"),
          server(SCHEMAS, "unknown = EXCLUDE"),
        ],
      },
      {
        text: "An answer with an order number is not yet a trade. Check the order status or the order book to see whether the order was filled.",
        page: API,
        proofs: [docs(API, "Even a placement acknowledgement is not proof of a fill.")],
      },
    ],
  },

  products: {
    facts: [
      {
        text: "CNC: shares for delivery. NRML: futures and options that you keep overnight. MIS: intraday, closed the same day.",
        page: PLACE,
        proofs: [
          docs(PLACE, "Use **MIS** for intraday, **CNC** for equity delivery, **NRML** for F&O overnight positions"),
          docs(CONSTANTS, "* MIS: Intraday Square off"),
        ],
      },
      {
        text: "The options order endpoints accept only MIS and NRML.",
        page: "api-documentation/v1/orders-api/optionsorder.md",
        proofs: [server(SCHEMAS, "# Options only support MIS and NRML")],
      },
      {
        text: "GTT orders accept only CNC and NRML, because a GTT can wait for days.",
        page: CONSTANTS,
        proofs: [docs(CONSTANTS, "GTT placement and modification accept only `CNC` or `NRML` for `product`; `MIS` is rejected")],
      },
      {
        text: "Sandbox mode refuses NRML on NSE and BSE, and CNC on NFO, BFO, MCX, CDS, BCD and NCDEX.",
        page: SANDBOX,
        proofs: [docs("api-documentation/v1/orders-api/closeposition.md", "| NSE | MIS, CNC |"), docs("api-documentation/v1/orders-api/closeposition.md", "| NFO | MIS, NRML |")],
        code: [
          { file: "sandbox/order_manager.py", quote: "NRML product not allowed for {exchange} equity segment. Use CNC for delivery or MIS for intraday." },
          { file: "sandbox/order_manager.py", quote: "CNC product not allowed for {exchange} derivatives segment. Use NRML for carryforward or MIS for intraday." },
        ],
      },
      {
        text: "Margin and leverage come from the broker and depend on the product and the contract. The margin endpoint asks the broker; brokers without that function answer with HTTP 501 or 404.",
        page: MARGIN,
        proofs: [docs(MARGIN, "A broker that offers no margin calculation returns HTTP 501. A broker for which OpenAlgo has no `margin_api` module at all")],
      },
      {
        text: "Sandbox mode starts with its own leverage values, which you can change on the sandbox page: 5x for MIS shares, 1x for CNC, 10x for futures, 1x for options. They say nothing about your broker's margin.",
        page: SANDBOX,
        proofs: [
          docs(SANDBOX, "| Equity MIS leverage | 5x |"),
          docs(SANDBOX, "| Equity CNC leverage | 1x |"),
          docs(SANDBOX, "| Futures leverage | 10x |"),
          docs(SANDBOX, "| Option buy leverage | 1x |"),
          docs(SANDBOX, "| Option sell leverage | 1x |"),
          docs(SANDBOX, "They are not promises about the active broker's live margin or square-off policy."),
        ],
      },
    ],
  },

  quantity: {
    facts: [
      {
        text: "`quantity` is the number of shares or units, not the number of lots. For futures and options use a whole multiple of the contract's lot size. One NIFTY lot was 65 when the page was written: quantity 65 is one lot, 130 is two.",
        page: "trading-platform/n8n.md",
        proofs: [
          docs("trading-platform/n8n.md", "quantity: Total units, not lots. Set it to a whole multiple of the contract lot size."),
          docs("trading-platform/n8n.md", 'The example uses "65", one NIFTY lot at the time of writing.'),
        ],
        code: [{ file: "sandbox/order_manager.py", quote: "Quantity must be in multiples of lot size {lot_size}" }],
      },
      {
        text: "Only whole numbers. A fraction such as 1.5 is refused with HTTP 400.",
        page: PLACE,
        proofs: [
          docs(PLACE, "Other exchanges reject fractional values during schema validation."),
          server(SCHEMAS, "is not allowed for non-crypto exchanges."),
        ],
      },
      {
        text: "Lot size, tick size and freeze quantity change and differ per contract. Read `lotsize`, `tick_size` and `freeze_qty` of the exact contract from the symbol endpoint. Never use a number from memory. A `freeze_qty` of 0 means that OpenAlgo knows no limit for that symbol, not that the limit is zero.",
        page: SYMBOL,
        proofs: [
          docs(SYMBOL, "Derivative sizes vary; do not size current orders from a static underlying table"),
          docs(SYMBOL, "| freeze_qty | number | Maximum quantity per order (for F&O). `0` means that OpenAlgo knows no limit for this symbol, not that the limit is zero."),
        ],
      },
      {
        text: "An order above the freeze quantity must be split. The split order endpoint does that with `splitsize`.",
        page: SPLIT,
        proofs: [
          docs(SPLIT, "comply with freeze quantity limits"),
          docs(SPLIT, "Freeze quantities change and are loaded from `data/qtyfreeze.csv`; do not hard-code the example values"),
        ],
      },
    ],
  },

  sessions: {
    facts: [
      {
        text: "Usual hours in Indian time (IST): NSE and BSE 09:15 to 15:30; NFO and BFO 09:15 to 15:45; CDS and BCD 09:00 to 17:00; MCX and NCO 09:00 to 23:55.",
        page: TIMINGS,
        proofs: ["| NSE | 09:15 | 15:30 |", "| NFO | 09:15 | 15:45 |", "| BFO | 09:15 | 15:45 |", "| CDS | 09:00 | 17:00 |", "| BCD | 09:00 | 17:00 |", "| MCX | 09:00 | 23:55 |", "| NCO | 09:00 | 23:55 |"].map((row) => docs(TIMINGS, row)),
        code: [{ file: "database/market_calendar_db.py", quote: "15:45" }],
      },
      {
        text: "NFO and BFO close at 15:45 since 7 December 2026; before that at 15:40. Old charts and data of those exchanges end earlier.",
        page: TIMINGS,
        proofs: [docs(TIMINGS, "NFO and BFO close at 15:45 from 7 December 2026 (15:40 before).")],
      },
      {
        text: "An index future or option stops at 15:30 on its own expiry day. The later expiries of the same index trade until 15:45 on that day. The timings endpoint does not show this.",
        page: TIMINGS,
        proofs: [docs(TIMINGS, "An index future or option stops at 15:30 on its own expiry day, while the same index's later expiries trade to 15:45 that day.")],
      },
      {
        text: "Holidays and special sessions change the hours, and the person who runs an OpenAlgo server can change them too. A program should read the market timings and market holidays endpoints instead of using fixed times.",
        page: HOLIDAYS,
        proofs: [
          docs(TIMINGS, "so read the response rather than assuming this table"),
          docs(TIMINGS, "For **special sessions** (e.g., Muhurat trading), returns only the special session timings"),
          docs(HOLIDAYS, "The calendar tracks nine exchanges"),
        ],
      },
      {
        text: "In sandbox mode MIS positions are closed at 15:15 (NSE, BSE, NFO, BFO), 16:45 (CDS, BCD), 23:30 (MCX) and 17:00 (NCDEX) unless you change these times. In live mode your broker decides when it closes MIS positions.",
        page: SANDBOX,
        proofs: [
          docs(SANDBOX, "| NSE/BSE/NFO/BFO MIS square-off | 15:15 IST |"),
          docs(SANDBOX, "| CDS/BCD MIS square-off | 16:45 IST |"),
          docs(SANDBOX, "| MCX MIS square-off | 23:30 IST |"),
          docs(SANDBOX, "| NCDEX MIS square-off | 17:00 IST |"),
          docs(SANDBOX, "They are not promises about the active broker's live margin or square-off policy."),
        ],
      },
      {
        text: "For option Greeks, time to expiry ends at 15:30 for NFO and BFO, at 12:30 for CDS, and at the close of the session for MCX.",
        page: GREEKS,
        proofs: [docs(GREEKS, "**Expiry cut-off**: 15:30 IST for NFO and BFO, 12:30 for CDS, the close of that day's session for MCX")],
      },
    ],
    not_documented: ["The trading hours of NCDEX: the market timings endpoint does not return NCDEX."],
  },

  backtesting: {
    facts: [
      {
        text: "`openalgo.backtest`, the backtester in the OpenAlgo Python library, is made for Indian markets: it takes your broker's candles through your OpenAlgo server and applies Indian charges, slippage and session times. It is a preview, so names may still change.",
        page: BACKTEST,
        proofs: [
          docs(BACKTEST, "with Indian charges, slippage and session times applied to every trade"),
          docs(BACKTEST, "It is a preview: names and arguments may still change in later releases."),
        ],
      },
      {
        text: "It also runs on your own data (a DataFrame or a CSV file), without a server.",
        page: BACKTEST,
        proofs: [docs(BACKTEST, "You can also backtest your own DataFrames or CSV files, with no server at all.")],
      },
      {
        text: "It does not support every contract yet. Selling an option to open a position is one example. The page has the full list under \"Not available yet\".",
        page: BACKTEST,
        proofs: [docs(BACKTEST, "Selling an option to open a short position (short-option margin).")],
      },
      {
        text: "VectorBT backtests of Indian markets take their data from OpenAlgo and compare with NIFTY 50.",
        page: VECTORBT,
        proofs: [docs(VECTORBT, "OpenAlgo (India), yfinance (US/Global), CCXT (Crypto)"), docs(VECTORBT, "India: NIFTY 50 via OpenAlgo.")],
      },
      {
        text: "An OpenScript strategy is backtested in OpenAlgo's charting terminal, on the instrument and interval of the chart. This sends no orders.",
        page: OPENSCRIPT,
        proofs: [docs(OPENSCRIPT, "The run uses the selected chart's instrument and interval."), docs(OPENSCRIPT, "A browser backtest sends no broker orders.")],
      },
      {
        text: "Sandbox mode (Analyzer mode) is not a backtest. It practises orders on current prices.",
        page: SANDBOX,
        proofs: [docs(SANDBOX, "Analyzer Mode is an execution sandbox, not an exchange emulator or portfolio backtesting engine.")],
      },
    ],
  },
};
