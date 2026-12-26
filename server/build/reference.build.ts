/**
 * Writes `data/api/`, `data/markets/` and `data/brokers/`.
 *
 * The fields of an endpoint come from the CLI's OpenAPI file, their explanations and the examples from its docs page.
 * Both are compared with the request schemas of the OpenAlgo server: the build fails on a difference that is not in
 * `KNOWN` below, because then one of the three has changed and somebody has to look.
 */
import { posix } from "node:path";
import { orderBody, sendsOrders } from "../src/orders.ts";
import { correctionsIn } from "./corrections.ts";
import { cleanMarkdown, docsUrl, list, prove, read, writeFolder, type Proof } from "./lib.ts";
import { BROKER_PAGES, GENERAL, REDIRECT_LINE } from "./markets/brokers.ts";
import { crypto } from "./markets/crypto.ts";
import { TOPICS, type Fact, type MarketFacts } from "./markets/facts.ts";
import { india } from "./markets/india.ts";
import { EXCHANGES } from "../src/symbols/format.ts";

const V1 = "api-documentation/v1";
/** One answer holds at most 20,000 characters; the rest of the page is one click away. */
const MAX_ENTRY = 16_000;

// ---------------------------------------------------------------------------------------------------------------------
// The endpoints: which docs page and which server schema belong to a path, and the words people use for it.

interface Entry {
  page: string;
  /** Headings of the page that belong to this endpoint. Without it, the whole page. */
  part?: string[];
  schema?: string;
  /** Schemas of nested lists: field name to class. */
  items?: Record<string, string>;
  words: string;
  orders?: true;
}

const ENDPOINTS: Record<string, Entry> = {
  "POST /placeorder": { page: "orders-api/placeorder", schema: "OrderSchema", orders: true, words: "place order, new order, send order, buy, sell, market order, limit order, stop loss order, sl order, order request" },
  "POST /placesmartorder": { page: "orders-api/placesmartorder", schema: "SmartOrderSchema", orders: true, words: "smart order, place smart order, position size, target position, reverse position" },
  "POST /optionsorder": { page: "orders-api/optionsorder", schema: "OptionsOrderSchema", orders: true, words: "options order, option order, atm order, order by offset, strike offset" },
  "POST /optionsmultiorder": { page: "orders-api/optionsmultiorder", schema: "OptionsMultiOrderSchema", items: { legs: "OptionsMultiOrderLegSchema" }, orders: true, words: "options multi order, multi leg order, multileg, legs, iron condor, straddle, strangle, spread order" },
  "POST /basketorder": { page: "orders-api/basketorder", schema: "BasketOrderSchema", items: { orders: "BasketOrderItemSchema" }, orders: true, words: "basket order, several orders at once, many orders, bulk orders" },
  "POST /splitorder": { page: "orders-api/splitorder", schema: "SplitOrderSchema", orders: true, words: "split order, slice order, iceberg, large order, freeze quantity order" },
  "POST /modifyorder": { page: "orders-api/modifyorder", schema: "ModifyOrderSchema", orders: true, words: "modify order, change order, edit order, change price of an order" },
  "POST /cancelorder": { page: "orders-api/cancelorder", schema: "CancelOrderSchema", orders: true, words: "cancel order, delete order, cancel one order" },
  "POST /cancelallorder": { page: "orders-api/cancelallorder", schema: "CancelAllOrderSchema", orders: true, words: "cancel all orders, cancel all, cancel everything" },
  "POST /closeposition": { page: "orders-api/closeposition", schema: "ClosePositionSchema", orders: true, words: "close position, close all positions, square off, exit all, flatten" },
  "POST /placegttorder": { page: "orders-api/placegttorder", schema: "PlaceGTTOrderSchema", orders: true, words: "place gtt, gtt, gtt order, good till triggered, oco, trigger order" },
  "POST /modifygttorder": { page: "orders-api/modifygttorder", schema: "ModifyGTTOrderSchema", orders: true, words: "modify gtt, change gtt, edit gtt" },
  "POST /cancelgttorder": { page: "orders-api/cancelgttorder", schema: "CancelGTTOrderSchema", orders: true, words: "cancel gtt, delete gtt" },
  "POST /gttorderbook": { page: "orders-api/gttorderbook", schema: "GTTOrderBookSchema", words: "gtt order book, list gtt, open gtt" },
  "POST /orderstatus": { page: "orders-api/orderstatus", schema: "OrderStatusSchema", words: "order status, status of an order, was my order filled" },
  "POST /openposition": { page: "orders-api/openposition", schema: "OpenPositionSchema", words: "open position, position of one symbol, net quantity, current position" },
  "POST /funds": { page: "accounts-api/funds", schema: "FundsSchema", words: "funds, balance, cash, account balance, available margin, available cash" },
  "POST /margin": { page: "accounts-api/margin", schema: "MarginCalculatorSchema", items: { positions: "MarginPositionSchema" }, words: "margin, margin calculator, required margin, span, exposure" },
  "POST /charges": { page: "accounts-api/charges", schema: "ChargesSchema", words: "charges, brokerage, fees, stt, taxes, costs of an order" },
  "POST /orderbook": { page: "accounts-api/orderbook", schema: "OrderbookSchema", words: "order book, orders of today, list orders, all orders" },
  "POST /tradebook": { page: "accounts-api/tradebook", schema: "TradebookSchema", words: "trade book, trades, fills, executed trades" },
  "POST /positionbook": { page: "accounts-api/positionbook", schema: "PositionbookSchema", words: "position book, positions, all positions, open positions" },
  "POST /holdings": { page: "accounts-api/holdings", schema: "HoldingsSchema", words: "holdings, demat, delivery shares, portfolio holdings" },
  "POST /ping": { page: "accounts-api/ping", schema: "PingSchema", words: "ping, test connection, check the api key, health check" },
  "POST /analyzer": { page: "accounts-api/analyzer-status", schema: "AnalyzerSchema", words: "analyzer status, sandbox status, is sandbox mode on" },
  "POST /analyzer/toggle": { page: "accounts-api/analyzer-toggle", schema: "AnalyzerToggleSchema", words: "analyzer toggle, turn sandbox mode on, switch to live, live mode, enable sandbox" },
  "POST /pnl/symbols": { page: "accounts-api/pnl-symbols", schema: "PnlSymbolsSchema", words: "pnl, profit and loss, mtm, sandbox pnl" },
  "GET /chart": { page: "accounts-api/chart-preferences", part: ["Read Preferences"], words: "read chart preferences" },
  "POST /chart": { page: "accounts-api/chart-preferences", part: ["Update Preferences"], words: "chart preferences, chart settings, update chart preferences" },
  "POST /quotes": { page: "data-api/quotes", schema: "QuotesSchema", words: "quote, quotes, ltp, last price, current price, live price" },
  "POST /multiquotes": { page: "data-api/multiquotes", schema: "MultiQuotesSchema", items: { symbols: "SymbolExchangePair" }, words: "multi quotes, multiple quotes, quotes of many symbols, prices of several symbols" },
  "POST /depth": { page: "data-api/depth", schema: "DepthSchema", words: "depth, market depth, bid and ask, level 2, best bids" },
  "POST /history": { page: "data-api/history", schema: "HistorySchema", words: "history, historical data, candles, ohlc, ohlcv, bars, past prices" },
  "POST /intervals": { page: "data-api/intervals", schema: "IntervalsSchema", words: "intervals, timeframes, supported intervals, candle size" },
  "GET /ticker/{symbol}": { page: "data-api/ticker", schema: "TickerSchema", words: "ticker, ticker history, candles as text" },
  "POST /symbol": { page: "data-api/symbol", schema: "SymbolSchema", words: "symbol, symbol details, lot size, tick size, freeze quantity, token, instrument details" },
  "POST /search": { page: "data-api/search", schema: "SearchSchema", words: "search, search symbol, find symbol, look up a symbol" },
  "POST /expiry": { page: "data-api/expiry", schema: "ExpirySchema", words: "expiry, expiry dates, expiries, next expiry" },
  "GET /instruments": { page: "data-api/instruments", schema: "InstrumentsSchema", words: "instruments, master contract, all symbols, symbol list, csv of symbols" },
  "POST /optionsymbol": { page: "data-api/optionsymbol", schema: "OptionSymbolSchema", words: "option symbol, find the atm option, strike by offset" },
  "POST /optionchain": { page: "data-api/option-chain", schema: "OptionChainSchema", words: "option chain, options chain, chain, open interest of strikes, strikes" },
  "POST /syntheticfuture": { page: "data-api/syntheticfuture", schema: "SyntheticFutureSchema", words: "synthetic future, synthetic price" },
  "POST /optiongreeks": { page: "data-api/optiongreeks", schema: "OptionGreeksSchema", words: "option greeks, greeks, delta, gamma, theta, vega, implied volatility, iv" },
  "POST /multioptiongreeks": { page: "data-api/multioptiongreeks", schema: "MultiOptionGreeksSchema", items: { symbols: "OptionSymbolRequest" }, words: "multi option greeks, greeks of many options, batch greeks" },
  "POST /market/holidays": { page: "utilities-api/holidays", schema: "MarketHolidaysSchema", words: "holidays, market holidays, trading holidays" },
  "POST /market/timings": { page: "utilities-api/timings", schema: "MarketTimingsSchema", words: "timings, market timings, trading hours, market open, session times" },
  "POST /telegram/notify": { page: "utilities-api/telegram", part: ["Direct Notification", "Bot-Running Gate On Notify"], words: "telegram, telegram notify, telegram message, telegram alert" },
  "POST /telegram/broadcast": { page: "utilities-api/telegram", part: [], words: "telegram broadcast" },
  "GET /telegram/config": { page: "utilities-api/telegram", part: [], words: "read telegram config" },
  "POST /telegram/config": { page: "utilities-api/telegram", part: [], words: "telegram config, set telegram token" },
  "POST /telegram/start": { page: "utilities-api/telegram", part: [], words: "start telegram bot" },
  "POST /telegram/stop": { page: "utilities-api/telegram", part: [], words: "stop telegram bot" },
  "GET /telegram/users": { page: "utilities-api/telegram", part: [], words: "telegram users" },
  "GET /telegram/stats": { page: "utilities-api/telegram", part: [], words: "telegram stats" },
  "GET /telegram/preferences": { page: "utilities-api/telegram", part: [], words: "read telegram preferences" },
  "POST /telegram/preferences": { page: "utilities-api/telegram", part: [], words: "telegram preferences" },
  "POST /telegram/webhook": { page: "utilities-api/telegram", part: ["Webhook Authentication"], words: "telegram webhook" },
  "POST /whatsapp/notify": { page: "utilities-api/whatsapp", words: "whatsapp, whatsapp message, whatsapp alert" },
  "POST /slack/notify": { page: "utilities-api/slack", words: "slack, slack message, slack alert" },
  "POST /discord/notify": { page: "utilities-api/discord", words: "discord, discord message, discord alert" },
  "GET /portfolio/benchmarks": { page: "portfolio", part: ["GET `/benchmarks`"], words: "portfolio benchmarks, benchmark indices" },
  "POST /portfolio/backtest": { page: "portfolio", part: ["POST `/backtest`", "Request fields", "Errors"], schema: "PortfolioBacktestSchema", items: { holdings: "HoldingSchema" }, words: "portfolio backtest, backtest a portfolio, weights, rebalance" },
  "POST /portfolio/tearsheet": { page: "portfolio", part: ["POST `/tearsheet`", "Errors"], schema: "PortfolioBacktestSchema", items: { holdings: "HoldingSchema" }, words: "portfolio tearsheet, portfolio report" },
  "POST /portfolio/holdings": { page: "portfolio", part: ["POST `/holdings`", "Errors"], schema: "HoldingsAnalysisSchema", words: "portfolio holdings analysis, analyse my holdings" },
  "POST /sectorrotation": { page: "sectorrotation", schema: "SectorRotationSchema", items: { instruments: "InstrumentSchema" }, words: "sector rotation, relative strength, rrg" },
  "GET /sectorrotation/options": { page: "sectorrotation", part: [], words: "sector rotation options" },
  "GET /sip/frequencies": { page: "utilities-api/sip-backtest", part: ["List Frequencies"], words: "sip frequencies" },
  "POST /sip/backtest": { page: "utilities-api/sip-backtest", part: ["Run a Backtest", "Sample Request", "Request Body", "The SIP itself", "Costs", "Benchmark and data", "Response", "Notes"], schema: "SipBacktestSchema", words: "sip backtest, sip, monthly investment, systematic investment" },
  "POST /strategy/list": { page: "strategy-rms-api/list", schema: "StrategyListSchema", words: "strategy list, list strategies" },
  "POST /strategy/status": { page: "strategy-rms-api/status", schema: "StrategyRefSchema", words: "strategy status" },
  "POST /strategy/start": { page: "strategy-rms-api/start", schema: "StrategyStartSchema", orders: true, words: "strategy start, start strategy, run a strategy" },
  "POST /strategy/stop": { page: "strategy-rms-api/stop", schema: "StrategyRefSchema", orders: true, words: "strategy stop, stop strategy" },
  "POST /strategy/close_all": { page: "strategy-rms-api/close-all", schema: "StrategyRefSchema", orders: true, words: "strategy close all, close all legs" },
  "POST /strategy/close_leg": { page: "strategy-rms-api/close-leg", schema: "StrategyCloseLegSchema", orders: true, words: "strategy close leg, close one leg" },
  "POST /strategy/runs": { page: "strategy-rms-api/runs", schema: "StrategyRunsSchema", words: "strategy runs" },
  "POST /strategy/orders": { page: "strategy-rms-api/orders", schema: "StrategyOrdersSchema", words: "strategy orders" },
  "POST /strategy/events": { page: "strategy-rms-api/events", schema: "StrategyEventsSchema", words: "strategy events, risk events" },
};

/** Entries that are not one path of the REST API. Their text is the docs page. */
const PAGES: { name: string; title: string; group: string; page: string; words: string; what: string; method?: string; path?: string; orders?: true; part?: string[] }[] = [
  { name: "websocket", title: "WebSocket API", group: "WebSocket", page: "websockets", method: "WS", path: "ws://127.0.0.1:8765", words: "websocket, web socket, stream, streaming, live ticks, live prices, subscribe, unsubscribe, ltp stream, realtime data, real time, market data stream", what: "Live prices (LTP, Quote, Depth) and order updates: connect, authenticate, subscribe, message formats." },
  { name: "order-constants", title: "Order constants", group: "General", page: "order-constants", words: "order constants, constants, exchange codes, product types, price types", what: "All values for exchange, product, price type and action." },
  { name: "status-codes", title: "HTTP status codes", group: "General", page: "http-status-codes", words: "status codes, http status, error codes, errors, error 400, error 403, error 429, 502", what: "What each HTTP status code of the API means." },
  { name: "rate-limits", title: "Rate limits", group: "General", page: "rate-limiting", part: ["API Rate Limits", "Order Management APIs", "Smart Order API", "General APIs", "Endpoints With Their Own Limiter", "Webhook APIs", "Configuration via .env", "What Happens When Limits Are Exceeded", "Error Response"], words: "rate limit, rate limits, rate limiting, requests per second, too many requests", what: "How many requests are allowed, per endpoint, and how to change it." },
  { name: "api-basics", title: "How the API works", group: "General", page: "README", part: ["Base URLs", "Authentication", "Signed-in devices (Bearer token)", "Strict Request Validation", "Response And Status Conventions", "Order outcomes and retries", "Client Libraries"], words: "api basics, authentication, base url, api key, how to call the api, host, retries, semi auto", what: "Base address, API key, strict fields, answers, retries after an order." },
  { name: "strategy-webhook", title: "Strategy webhook", group: "Strategies", page: "strategy-rms-api/webhook", method: "POST", path: "/strategy/webhook/<token>", orders: true, words: "strategy webhook, webhook, tradingview webhook, alert webhook", what: "Lets a TradingView or other alert start or stop a strategy, or send signals to it. Outside /api/v1." },
  { name: "strategy-api", title: "Strategy RMS API", group: "Strategies", page: "strategy-rms-api/README", words: "strategy api, strategy rms, risk management api", what: "How the strategy endpoints work together." },
  { name: "device-sign-in", title: "Device sign-in", group: "Device sign-in", page: "device-sign-in-api/README", words: "device sign in, mobile app sign in, tv app, oauth", what: "Sign in an app with a short code instead of the API key: the steps, addresses and permissions. Outside /api/v1." },
  { name: "device-discovery", title: "Device sign-in: discovery", group: "Device sign-in", page: "device-sign-in-api/discovery", method: "GET", path: "/.well-known/openalgo-device", words: "device discovery, well known", what: "Tells an app whether device sign-in is on and which addresses to use." },
  { name: "device-code", title: "Device sign-in: device code", group: "Device sign-in", page: "device-sign-in-api/device-code", method: "POST", path: "/oauth/device/code", words: "device code, user code", what: "Starts a sign-in and returns the code for the trader." },
  { name: "device-token", title: "Device sign-in: token and refresh", group: "Device sign-in", page: "device-sign-in-api/device-token", method: "POST", path: "/oauth/device/token", words: "device token, refresh token, access token", what: "Returns and refreshes the access token." },
  { name: "device-revoke", title: "Device sign-in: sign out", group: "Device sign-in", page: "device-sign-in-api/revoke", method: "POST", path: "/oauth/device/revoke", words: "device revoke, sign out device", what: "Signs a device out." },
  { name: "device-bearer-tokens", title: "Bearer tokens on /api/v1", group: "Device sign-in", page: "device-sign-in-api/bearer-tokens", words: "bearer token, scopes, permissions of a device", what: "Calls to /api/v1 with a device token: which permission each endpoint needs, and the errors." },
  { name: "device-websocket", title: "WebSocket with a device token", group: "Device sign-in", page: "device-sign-in-api/websocket", words: "device websocket", what: "Live prices with a device token." },
  { name: "device-chart-sync", title: "Chart sync for devices", group: "Device sign-in", page: "device-sign-in-api/chart-sync", method: "GET", path: "/chart-sync/api/state", words: "chart sync", what: "Reads the chart setup of the web terminal on a device." },
  { name: "device-watchlists", title: "Watchlists for devices", group: "Device sign-in", page: "device-sign-in-api/watchlists", method: "GET", path: "/watchlist/api/device/lists", words: "watchlist, watchlists", what: "Reads the web watchlists on a device." },
];

const GROUPS: Record<string, string> = {
  "order-management": "Orders",
  "order-information": "Order status and positions",
  "account-services": "Account",
  "market-data": "Market data",
  "symbol-services": "Symbols",
  "options-services": "Options",
  "market-calendar": "Market calendar",
  "analyzer-services": "Sandbox mode",
  "strategy-services": "Strategies",
  "analytics-services": "Portfolio, SIP and sectors",
  "chart-services": "Chart preferences",
  "telegram-services": "Messages",
  "whatsapp-services": "Messages",
  "slack-services": "Messages",
  "discord-services": "Messages",
  "utility-services": "General",
};
const GROUP_ORDER = ["Orders", "Order status and positions", "Account", "Market data", "Symbols", "Options", "WebSocket", "Market calendar", "Sandbox mode", "Strategies", "Portfolio, SIP and sectors", "Messages", "Chart preferences", "Device sign-in", "General"];

/** The limit of each endpoint, as on the page "Rate limiting". Everything else has the general limit. */
const LIMITS: [RegExp, string][] = [
  [/^POST \/(placeorder|modifyorder|cancelorder|optionsorder|optionsmultiorder|placegttorder|modifygttorder|cancelgttorder)$/, "10 requests a second (ORDER_RATE_LIMIT)"],
  [/^POST \/placesmartorder$/, "10 requests a second (SMART_ORDER_RATE_LIMIT)"],
  [/^POST \/optiongreeks$/, "30 requests a minute (GREEKS_RATE_LIMIT)"],
  [/^POST \/portfolio\/(backtest|holdings)$/, "10 requests a minute (PORTFOLIO_API_RATE_LIMIT)"],
  [/^POST \/portfolio\/tearsheet$/, "5 requests a minute (PORTFOLIO_TEARSHEET_RATE_LIMIT)"],
  [/ \/sip\//, "10 requests a minute (SIP_API_RATE_LIMIT)"],
  [/ \/sectorrotation/, "30 requests a minute (SECTOR_ROTATION_API_RATE_LIMIT)"],
  [/ \/telegram\/broadcast/, "5 requests a minute"],
  [/ \/telegram\//, "30 requests a minute (TELEGRAM_RATE_LIMIT)"],
  [/ \/(whatsapp|slack|discord)\//, "30 requests a minute"],
  [/./, "100 requests a second in a new installation; one from before 28 August 2026 keeps its 50 (API_RATE_LIMIT in the .env file of the server)"],
];
const LIMIT_PROOFS = [
  "`/api/v1/placeorder` - Place new orders",
  "| `GREEKS_RATE_LIMIT` | 30 per minute | `/api/v1/optiongreeks` |",
  "| `PORTFOLIO_API_RATE_LIMIT` | 10 per minute | `/api/v1/portfolio/backtest`, `/api/v1/portfolio/holdings` |",
  "| `PORTFOLIO_TEARSHEET_RATE_LIMIT` | 5 per minute | `/api/v1/portfolio/tearsheet` |",
  "| `SIP_API_RATE_LIMIT` | 10 per minute | `/api/v1/sip/frequencies`, `/api/v1/sip/backtest` |",
  "| `SECTOR_ROTATION_API_RATE_LIMIT` | 30 per minute | `/api/v1/sectorrotation`, `/api/v1/sectorrotation/options` |",
  "| (hard-coded) | 5 per minute | `/api/v1/telegram/broadcast` |",
  "| `WHATSAPP_RATE_LIMIT` | 30 per minute | `/api/v1/whatsapp/notify` |",
  "| Per Second | 100 per second | All other API endpoints including market data |",
  "| Per Second | 10 per second | Position-aware smart order operations |",
];

const KEY_IN_BODY = "Send your OpenAlgo API key as the field `apikey` in the JSON body. It is on the API Key page of your own OpenAlgo. Keep it in the environment variable OPENALGO_API_KEY and never paste it into a chat.";
const KEY_IN_QUERY = KEY_IN_BODY.replace("field `apikey` in the JSON body", "query parameter `apikey`");
const NO_KEY = "This endpoint needs no API key.";

const SENDS_ORDERS = "This assistant only explains this endpoint. Try it in OpenAlgo's sandbox mode (Analyzer mode) first; the step to real orders is yours.";
const TOGGLE_NOTE = "This request sends no order, but `mode: false` switches from sandbox mode to live mode. After that, orders go to your real broker. That step is yours.";
const LEVERAGE_NOTE = "There is no `leverage` field. The crypto pages of the docs mention one, but the server refuses it with HTTP 400.";

// ---------------------------------------------------------------------------------------------------------------------
// The CLI's OpenAPI file

type Schema = { $ref?: string; type?: string | string[]; description?: string; enum?: unknown[]; default?: unknown; properties?: Record<string, Schema>; required?: string[]; items?: Schema; minimum?: number; maximum?: number };
interface Operation {
  operationId: string;
  summary: string;
  description: string;
  tags: string[];
  requestBody?: { content: Record<string, { schema: Schema }> };
  parameters?: { name: string; description?: string; required?: boolean; schema: Schema }[];
  responses: Record<string, { description?: string; content?: Record<string, { schema: Schema }> }>;
}
const spec = JSON.parse(await read("cli", "api/specs/openalgo-api.json")) as { paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema> } };

function resolve(schema: Schema): Schema {
  if (!schema.$ref) return schema;
  const { $ref, ...own } = schema;
  return { ...resolve(spec.components.schemas[$ref.split("/").at(-1)!]!), ...own };
}

/** The file is written for the command line; these words mean nothing to a caller of the API. */
const CLI_WORDS: [RegExp, string][] = [
  [/; run 'openalgo data intervals' to see what the broker supports/, "; the intervals endpoint lists what the broker supports"],
  [/ ?\(see 'openalgo portfolio benchmarks'\)/, " (the portfolio benchmarks endpoint lists them)"],
  [/Use 'openalgo stream depth' for continuous updates\./, "Use the WebSocket for continuous updates."],
  [/same shape as 'openalgo portfolio backtest'/, "same shape as the answer of /portfolio/backtest"],
  [/, for --[a-z-]+/, ""],
  [/value for --frequency/, "value for `frequency`"],
  [/--cost-model flat_bps/, "`cost_model` flat_bps"],
  [/--brokerage-percent/, "`brokerage_percent`"],
  [/--([a-z]+)-([a-z]+)/g, "`$1_$2`"],
  [/--([a-z]+)/g, "`$1`"],
];
function plain(text: string): string {
  const out = CLI_WORDS.reduce((t, [from, to]) => t.replace(from, to), text);
  if (/'openalgo |(^|\s)--\w/.test(out)) throw new Error(`command line wording is left in: ${out}`);
  return out;
}

interface Field {
  name: string;
  type: string;
  required: boolean;
  allowed?: unknown[];
  default?: unknown;
  what: string;
}

const typeName = (schema: Schema): string => {
  const types = [schema.type ?? "object"].flat().map((t) => (t === "null" ? "null" : t));
  return types.join(" or ");
};

/** The fields of an object, with those of nested objects as `orders[].symbol`. */
function specFields(schema: Schema, prefix = ""): Field[] {
  const { properties = {}, required = [] } = resolve(schema);
  return Object.entries(properties).flatMap(([name, raw]) => {
    const value = resolve(raw);
    const item = value.items && resolve(value.items);
    const allowed = value.enum ?? item?.enum;
    const range = value.minimum !== undefined && value.maximum !== undefined ? ` (${value.minimum} to ${value.maximum})` : "";
    const field: Field = {
      name: prefix + name,
      type: (item ? `array of ${typeName(item)}` : typeName(value)) + range,
      required: required.includes(name),
      ...(allowed && { allowed: allowed.filter((a) => a !== null) }),
      ...(value.default !== undefined && { default: value.default }),
      what: plain(value.description ?? ""),
    };
    if (item?.properties) return [field, ...specFields(item, `${prefix}${name}[].`)];
    return value.properties ? [field, ...specFields(value, `${prefix}${name}.`)] : [field];
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The request schemas of the server (marshmallow classes)

interface ServerField {
  required: boolean;
  allowed?: string[];
}
const classes = new Map<string, { bases: string[]; fields: Map<string, ServerField> }>();

function closing(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "#") i = text.indexOf("\n", i);
    else if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && --depth === 0) return i;
  }
  throw new Error("unbalanced brackets");
}

for (const file of await list("server", "restx_api", ".py")) {
  const text = await read("server", file);
  for (const [, name, bases, body] of text.matchAll(/^class (\w+)\(([\w., ]+)\):\n((?:[ \t].*\n|\n)+)/gm)) {
    const fields = new Map<string, ServerField>();
    for (const match of body!.matchAll(/^    (\w+) = fields\.\w+\(/gm)) {
      const start = match.index + match[0].length - 1;
      const args = body!.slice(start, closing(body!, start) + 1);
      // Only a list of plain strings; some schemas compute theirs.
      const options = /OneOf\(\s*\[((?:\s*"[^"]*",?)+)\s*\]/.exec(args)?.[1];
      fields.set(/data_key="(\w+)"/.exec(args)?.[1] ?? match[1]!, {
        required: /required=True/.test(args),
        ...(options && { allowed: [...options.matchAll(/"([^"]*)"/g)].map((m) => m[1]!) }),
      });
    }
    if (fields.size || /Schema/.test(name!)) classes.set(name!, { bases: bases!.split(",").map((b) => b.trim()), fields });
  }
}

function serverFields(name: string): Map<string, ServerField> {
  const found = classes.get(name);
  if (!found) throw new Error(`the server has no schema ${name} any more`);
  const own = found.bases.filter((b) => classes.has(b)).flatMap((b) => [...serverFields(b)]);
  return new Map([...own, ...found.fields]);
}

/** Differences that are right as they are. */
const KNOWN = new Set([
  "POST /placeorder underlying_ltp: only the server has it", // internal, the docs say not to send it
  "GET /ticker/{symbol} interval: required is false here and true on the server", // the route fills in "D" first
  "GET /ticker/{symbol} adjusted: only the server has it", // nothing reads it
  "GET /ticker/{symbol} sort: only the server has it", // nothing reads it
  "GET /ticker/{symbol} format: the server does not have it", // read before the schema
  "GET /instruments exchange: required is true here and false on the server", // the route sends null without it, and null is refused
]);

function compare(where: string, fields: Field[], schema: string, prefix: string): string[] {
  const have = new Map(fields.filter((f) => f.name.startsWith(prefix) && !/[.[]/.test(f.name.slice(prefix.length))).map((f) => [f.name.slice(prefix.length), f]));
  const want = serverFields(schema);
  const out: string[] = [];
  const same = (a: unknown[], b: string[]) => JSON.stringify([...new Set(a.map((v) => String(v).toUpperCase()))].sort()) === JSON.stringify([...new Set(b.map((v) => v.toUpperCase()))].sort());
  for (const [name, server] of want) {
    if (name === "apikey") continue;
    const field = have.get(name);
    if (!field) out.push(`${where} ${prefix}${name}: only the server has it`);
    else if (field.required !== server.required) out.push(`${where} ${prefix}${name}: required is ${field.required} here and ${server.required} on the server`);
    else if (server.allowed && field.allowed && !same(field.allowed, server.allowed)) out.push(`${where} ${prefix}${name}: allowed values differ: ${field.allowed} / ${server.allowed}`);
  }
  for (const name of have.keys()) if (!want.has(name)) out.push(`${where} ${prefix}${name}: the server does not have it`);
  return out.filter((line) => !KNOWN.has(line));
}

// ---------------------------------------------------------------------------------------------------------------------
// The docs pages

interface Section {
  title: string;
  /** The `##` heading it stands under. */
  top: string;
  body: string;
}

function sections(markdown: string): Section[] {
  const out: Section[] = [{ title: "", top: "", body: "" }];
  let fence = false;
  let top = "";
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{1,6}) (.+?)\s*$/.exec(line);
    if (heading) {
      const title = heading[2]!.replace(/<a [^>]*><\/a>/, "").trim();
      if (heading[1]!.length <= 2) top = title;
      out.push({ title: heading[1]!.length === 1 ? "" : title, top, body: "" });
    } else out.at(-1)!.body += `${line}\n`;
  }
  return out;
}

const blocks = (text: string) => [...text.matchAll(/```(\w*)[^\n]*\n([\s\S]*?)```/g)].map((m) => ({ whole: m[0], language: m[1]!, code: m[2]!.trimEnd() }));

interface Table {
  head: string[];
  rows: string[][];
}
/** The tables of a section, and its text without them. */
function tables(body: string): { found: Table[]; rest: string } {
  const found: Table[] = [];
  const rest = body.replace(/(?:^[ \t]*\|.*\n)+/gm, (block) => {
    const rows = block.trim().split("\n").map((line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cleanMarkdown(cell.trim()).replaceAll("\\|", "|")));
    if (rows.length < 3) return block;
    found.push({ head: rows[0]!, rows: rows.slice(2) });
    return "";
  });
  return { found, rest };
}

const bare = (name: string) => name.replace(/[`*\\]/g, "").trim();
const linker = (file: string) => (target: string) => (target.startsWith("#") ? null : docsUrl(posix.normalize(posix.join(posix.dirname(file), target.split("#")[0]!))));

interface Example {
  title: string;
  text: string;
}
interface PageParts {
  requests: Example[];
  responses: Example[];
  /** Explanations of the request fields, table by table. */
  request: { name: string; what: string; required: string; default: string }[][];
  response: Record<string, string[]>;
  errors: string[];
  about: string;
}

const SKIP = /^(Endpoint|Endpoint URLs?|Endpoints|Related|Related Endpoints|Use Cases|Example Use Cases|Endpoint Inventory|Converting Epoch to Readable Time|Rate Limits?|Lot Sizes)$/;

function parse(file: string, markdown: string, part?: string[]): PageParts {
  const out: PageParts = { requests: [], responses: [], request: [], response: {}, errors: [], about: "" };
  const curls: Example[] = [];
  for (const { title, top, body } of sections(markdown)) {
    if (part && !part.includes(title)) continue;
    const text = body.replace(/^\*\*Back to\*\*.*$/gm, "").replace(/^-{3,}\s*$/gm, "");
    const { found, rest } = tables(text);
    const examples = blocks(rest).map((b) => ({ ...b, title: /\((.+)\)|: (.+)$/.exec(title)?.slice(1).find(Boolean) ?? "" }));
    const isRequest = /request/i.test(`${title} ${top}`) && !/response|fields|body/i.test(title);
    const isResponse = /response|JSON Example/i.test(title) || /^Sample API Response/.test(top);
    let prose = rest;
    if (SKIP.test(title) || (SKIP.test(top) && title === top)) {
      curls.push(...examples.filter((e) => e.language === "bash").map((e) => ({ title: "curl", text: e.code })));
      prose = "";
    }
    for (const e of examples) {
      if (e.language === "bash" && e.code.includes("curl")) curls.push({ title: "curl", text: e.code });
      else if (e.language === "json" && e.code.includes('"apikey"')) out.requests.push({ title: e.title, text: e.code });
      else if (e.language === "json" && (isResponse || !isRequest)) out.responses.push({ title: e.title, text: e.code });
      else continue;
      prose = prose.replace(e.whole, "");
    }
    for (const table of found) {
      const head = table.head.map((h) => h.toLowerCase());
      const column = (...names: string[]) => head.findIndex((h) => names.some((n) => h.startsWith(n)));
      const required = column("mandatory", "required");
      const name = column("parameter", "field");
      const what = column("description", "contract", "values", "meaning");
      if (required >= 0 && name >= 0) {
        out.request.push(
          table.rows.flatMap((row) => bare(row[name] ?? "").split(/, ?/).map((n) => ({ name: n, what: row[what] ?? "", required: row[required] ?? "", default: bare(row[column("default")] ?? "") }))),
        );
      } else if (name >= 0 && column("type") >= 0 && what >= 0 && /field|response|properties|object|array/i.test(`${title} ${top}`)) {
        const group = /^Response( Fields)?$/.test(title) ? "answer" : title;
        (out.response[group] ??= []).push(...table.rows.map((row) => `${bare(row[name]!)} (${bare(row[column("type")]!)}): ${row[what]}`));
      } else if (/^Error/.test(title)) out.errors.push(...table.rows.map((row) => row.filter(Boolean).join(": ")));
      else prose += `\n${[table.head, table.head.map(() => "---"), ...table.rows].map((r) => `| ${r.join(" | ")} |`).join("\n")}\n`;
    }
    const words = cleanMarkdown(prose, linker(file)).trim();
    if (words) out.about += `${title && !/^(Request|Response|Sample|Notes$)/.test(title) ? `\n\n${title}\n` : "\n\n"}${words}`;
  }
  // A curl line is only an example when the page has no JSON one.
  if (!out.requests.length && curls.length) out.requests.push(curls[0]!);
  out.about = out.about.trim();
  return out;
}

const trimExamples = (examples: Example[], max: number): Example[] => {
  let left = max;
  return examples.flatMap((e, i) => {
    if (e.text.length > left && i > 0) return [];
    const text = e.text.length > left ? `${e.text.slice(0, e.text.lastIndexOf("\n", left))}\n... (shortened; the full answer is on the docs page)` : e.text;
    left -= text.length;
    return [{ ...(e.title && { title: e.title }), text } as Example];
  });
};

// ---------------------------------------------------------------------------------------------------------------------
// Put together

const files = new Map<string, unknown>();
const index: Record<string, unknown>[] = [];
const wrong: string[] = [];
const notes: string[] = [];

/** What is right where this text of the docs is wrong. */
const rightWords = (file: string, text: string) => correctionsIn("docs", file, text).map((right) => `Correction by OpenAlgo Assist: ${right}`);

/** The code of an order is on the page. The request examples of an entry show the fields, and that is enough to explain it. */
const withoutOrderCode = (text: string, page: string) =>
  text.replace(/```([^\n]*)\n([\s\S]*?)```/g, (block, language: string, code: string) =>
    !/^(?:env|dotenv)$/i.test(language.trim()) && (sendsOrders(code) || orderBody(code)) ? `[order code left out: it is on ${page}]` : block,
  );

/** Shortens the longest free text until the entry fits. */
function fit(entry: Record<string, unknown> & { about?: string }, page: string): void {
  const over = JSON.stringify(entry).length - MAX_ENTRY;
  if (over <= 0 || !entry.about) return;
  const cut = entry.about.slice(0, Math.max(800, entry.about.length - over - 300));
  entry.about = `${cut.slice(0, cut.lastIndexOf("\n"))}\n\n[Cut here: read the rest on ${page}]`;
}

const operations = Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => [`${method.toUpperCase()} ${path}`, op] as const));
for (const [key] of operations) if (!ENDPOINTS[key]) wrong.push(`${key} is new in the OpenAPI file: add it to ENDPOINTS`);
const paths = new Set<string>(operations.map(([key]) => key));
for (const key of Object.keys(ENDPOINTS)) if (!paths.has(key)) wrong.push(`${key} is gone from the OpenAPI file`);

const inventory = await read("docs", `${V1}/utilities-api/telegram.md`);

for (const [key, op] of operations) {
  const entry = ENDPOINTS[key];
  if (!entry) continue;
  const [method, path] = key.split(" ") as [string, string];
  const file = `${V1}/${entry.page}.md`;
  const page = docsUrl(file);
  if (!page) throw new Error(`no web address for ${file}`);
  const name = path.slice(1).replace(/\/\{\w+\}/, "").replaceAll("/", "-").replaceAll("_", "-") + (method === "GET" && paths.has(`POST ${path}`) ? "-get" : "");
  const parts = parse(file, await read("docs", file), entry.part);
  parts.about = [...rightWords(file, parts.about), entry.orders ? withoutOrderCode(parts.about, page) : parts.about].filter(Boolean).join("\n\n");

  const body = op.requestBody && Object.values(op.requestBody.content)[0]!.schema;
  const fields = body ? specFields(body) : specFields({ properties: Object.fromEntries((op.parameters ?? []).map((p) => [p.name, { ...p.schema, description: p.description }])), required: (op.parameters ?? []).filter((p) => p.required).map((p) => p.name) });

  const exchange = fields.find((f) => f.name === "exchange");
  if (key === "GET /instruments" && exchange) {
    // The OpenAPI file says "all exchanges or one exchange", but the server refuses a request without `exchange`.
    exchange.required = true;
    op.summary = "Download instruments of one exchange";
    op.description = "Download the instrument master of one exchange. `exchange` is required: without it the server answers with HTTP 400, so for all contracts send one request for each exchange. With format=csv the response is a CSV file instead of JSON.";
  }

  // The first table explains the fields of the request. A later one goes on with them, or explains the items of a list.
  const described = new Map<string, PageParts["request"][number][number]>();
  for (const [i, table] of parts.request.entries()) {
    for (const row of table) {
      if (!described.has(row.name)) described.set(row.name, row);
      if (i > 0) described.set(`*${row.name}`, row);
    }
  }
  for (const f of fields) {
    const last = f.name.split(/\[\]\.|\./).at(-1)!;
    const row = described.get(f.name) ?? (f.name === last ? undefined : described.get(`*${last}`));
    if (row?.what) f.what = row.what;
    if (row && /^(mandatory|yes|required)/i.test(row.required) !== f.required) notes.push(`${file}: ${f.name} is "${row.required}" on the page, the server says ${f.required ? "required" : "optional"}`);
  }
  if (entry.schema) {
    const known = serverFields(entry.schema);
    for (const [field, row] of described) {
      if (field === "apikey" || field.startsWith("*") || /[[.]/.test(field) || fields.some((f) => f.name === field || f.name.endsWith(`].${field}`))) continue;
      if (known.has(field)) fields.push({ name: field, type: "string", required: false, what: row.what });
      else notes.push(`${file}: ${field} is on the page and not in the server's schema`);
    }
    if (described.size) for (const f of fields) if (!/[[.]/.test(f.name) && !path.includes(`{${f.name}}`) && !described.has(f.name)) notes.push(`${file}: ${f.name} is missing in the request table`);
    wrong.push(...compare(key, fields, entry.schema, ""));
    for (const [field, schema] of Object.entries(entry.items ?? {})) wrong.push(...compare(key, fields, schema, `${field}[].`));
  }

  const ok = Object.entries(op.responses).find(([code]) => code.startsWith("2"))?.[1];
  const answerSchema = ok?.content && Object.values(ok.content)[0]?.schema;
  const response = Object.keys(parts.response).length ? parts.response : answerSchema ? { answer: specFields(answerSchema).slice(0, 60).map((f) => `${f.name} (${f.type})${f.what ? `: ${f.what}` : ""}`) } : {};

  const inInventory = new RegExp(`\\| ${method} \\| \`/api/v1${path}\` \\| [^|]+ \\| ([^|]+) \\|`).exec(inventory)?.[1]?.trim();
  const noKey = ["/sectorrotation/options", "/sip/frequencies"].includes(path);
  const data = {
    name,
    title: op.summary,
    method,
    path: `/api/v1${path}`,
    url: `http://127.0.0.1:5000/api/v1${path}`,
    group: GROUPS[op.tags[0]!]!,
    what: plain(op.description) + (inInventory ? ` ${inInventory}.` : ""),
    sends_orders: Boolean(entry.orders),
    ...(entry.orders && { orders_note: SENDS_ORDERS }),
    ...(path === "/analyzer/toggle" && { orders_note: TOGGLE_NOTE }),
    api_key: path === "/telegram/webhook" ? "Telegram calls this address itself, with the header X-Telegram-Bot-Api-Secret-Token instead of the API key." : noKey ? NO_KEY : method === "GET" ? KEY_IN_QUERY : KEY_IN_BODY,
    fields: noKey || path === "/telegram/webhook" ? fields : [{ name: "apikey", type: "string", required: true, what: "Your OpenAlgo API key" }, ...fields],
    ...(path === "/placeorder" && { crypto_note: LEVERAGE_NOTE }),
    unknown_fields: key === "POST /chart" ? "Any key is accepted: this endpoint stores your own settings." : /^\/(place|modify)gttorder$/.test(path) ? "Fields that are not in this list are ignored." : method === "GET" ? "Parameters that are not in this list are ignored." : entry.schema ? "A field that is not in this list is refused with HTTP 400." : undefined,
    request_examples: trimExamples(parts.requests, 2600),
    response_examples: trimExamples(parts.responses, 2600),
    response_fields: response,
    ...(parts.errors.length && { errors: parts.errors }),
    rate_limit: LIMITS.find(([pattern]) => pattern.test(key))![1],
    ...(parts.about && { about: parts.about }),
    page,
  };
  fit(data, page);
  files.set(`${name}.json`, data);
  index.push({ name, title: data.title, method, path: data.path, group: data.group, ...(entry.orders && { sends_orders: true }), operation: op.operationId, words: entry.words.split(", "), page });
}

for (const p of PAGES) {
  const file = `${V1}/${p.page}.md`;
  const url = docsUrl(file);
  if (!url) throw new Error(`no web address for ${file}`);
  const markdown = await read("docs", file);
  for (const title of p.part ?? []) if (!sections(markdown).some((s) => s.title === title)) wrong.push(`${file} has no section "${title}" any more`);
  const wanted = p.part ? sections(markdown).filter((s) => p.part!.includes(s.title)).map((s) => `## ${s.title}\n${s.body}`).join("\n") : markdown;
  const data = {
    name: p.name,
    title: p.title,
    ...(p.method && { method: p.method, path: p.path }),
    group: p.group,
    what: p.what,
    sends_orders: Boolean(p.orders),
    ...(p.orders && { orders_note: SENDS_ORDERS }),
    ...(p.name === "websocket" && { api_key: "Send your OpenAlgo API key as `api_key` in the first message, `authenticate`. Keep it in the environment variable OPENALGO_API_KEY and never paste it into a chat." }),
    ...(p.name === "api-basics" && { api_key: KEY_IN_BODY }),
    about: [...rightWords(file, wanted), withoutOrderCode(cleanMarkdown(wanted.replace(/^\*\*Back to\*\*.*$/gm, ""), linker(file)), url)].join("\n\n"),
    page: url,
  };
  fit(data, url);
  files.set(`${p.name}.json`, data);
  index.push({ name: p.name, title: p.title, ...(p.method && { method: p.method, path: p.path }), group: p.group, ...(p.orders && { sends_orders: true }), words: p.words.split(", "), what: p.what, page: url });
}

for (const [key, entry] of Object.entries(ENDPOINTS)) {
  const titles = new Set(sections(await read("docs", `${V1}/${entry.page}.md`)).map((s) => s.title));
  for (const title of entry.part ?? []) if (!titles.has(title)) wrong.push(`${key}: ${entry.page}.md has no section "${title}" any more`);
}
if (wrong.length) throw new Error(`the API sources disagree:\n  ${wrong.join("\n  ")}`);
if (notes.length) console.log(`api: ${notes.length} differences between docs pages and server (the server's version is used)\n  ${notes.join("\n  ")}`);

await prove(LIMIT_PROOFS.map((quote): Proof => ({ source: "docs", file: `${V1}/rate-limiting.md`, quote })));
index.sort((a, b) => GROUP_ORDER.indexOf(a.group as string) - GROUP_ORDER.indexOf(b.group as string));
files.set("index.json", { groups: GROUP_ORDER, endpoints: index });
await writeFolder("api", files);

// ---------------------------------------------------------------------------------------------------------------------
// Market rules

const proveCode = (code: { file: string; quote: string }[]) => prove(code.map((words): Proof => ({ source: "server", ...words })));

const markets = new Map<string, unknown>();
const brokerNames: Record<string, string> = { deltaexchange: "Delta Exchange", coindcx: "CoinDCX" };
for (const [market, facts] of Object.entries({ india, crypto } satisfies Record<string, MarketFacts>)) {
  for (const topic of TOPICS) {
    const { facts: entries, not_documented } = facts[topic];
    markets.set(`${market}-${topic.replace("_", "-")}.json`, {
      facts: await Promise.all(
        entries.map(async (fact: Fact) => {
          await prove(fact.proofs);
          await proveCode(fact.code ?? []);
          const page = docsUrl(fact.page);
          if (!page) throw new Error(`no web address for ${fact.page}`);
          const inCode = [...new Set([...fact.proofs.filter((p) => p.source === "server").map((p) => p.file), ...(fact.code ?? []).map((c) => c.file)])];
          return { fact: fact.text, ...(fact.broker && { only_for: brokerNames[fact.broker] ?? fact.broker }), page, ...(inCode.length && { server_code: inCode }) };
        }),
      ),
      ...(not_documented && { not_documented }),
    });
  }
}

// The index names on the docs page, for `build_symbol` and `explain_symbol`, and the exchange codes of the server.
const indices: Record<string, string[]> = {};
for (const { title, body } of sections(await read("docs", "symbol-format.md"))) {
  const code = /^Common .* Index Symbols \(Exchange Code : (\w+)\)$/.exec(title.replaceAll("\\_", "_"))?.[1];
  if (code) indices[code] = [...body.matchAll(/^\s*([A-Z0-9]{3,})\\?\s*$/gm)].map((m) => m[1]!);
}
// Some names stand only in the list of the exchange codes: "for global indices (US30, ..., GIFTNIFTY, ...)".
const globals = /for global indices \(([A-Z0-9, ]+)/.exec(await read("docs", "symbol-format.md"))?.[1]?.match(/[A-Z0-9]{3,}/g) ?? [];
indices.GLOBAL_INDEX = [...new Set([...(indices.GLOBAL_INDEX ?? []), ...globals])];
for (const [code, least] of [["NSE_INDEX", 50], ["BSE_INDEX", 35], ["GLOBAL_INDEX", 10]] as const) {
  if ((indices[code]?.length ?? 0) < least) throw new Error(`symbol-format.md: too few names found for ${code}`);
}
markets.set("indices.json", indices);
const declared = [...(await read("server", "utils/constants.py")).matchAll(/^EXCHANGE_\w+ = "(\w+)"/gm)].map((m) => m[1]!);
if (declared.toSorted().join() !== Object.keys(EXCHANGES).toSorted().join()) throw new Error(`the exchange codes of the server changed (${declared.join(", ")}): update src/symbols/format.ts`);
await writeFolder("markets", markets);

// ---------------------------------------------------------------------------------------------------------------------
// Brokers

interface Plugin {
  "Plugin Name": string;
  supported_exchanges: string[];
  broker_type: string;
  leverage_config: boolean;
}

const brokers: Record<string, unknown>[] = [];
const differences: string[] = [];
const folders = (await list("server", "broker", "plugin.json")).map((file) => file.split("/")[1]!);
for (const folder of folders) if (!BROKER_PAGES[folder]) throw new Error(`broker ${folder} is new: add it to markets/brokers.ts`);
for (const folder of Object.keys(BROKER_PAGES)) if (!folders.includes(folder)) throw new Error(`broker ${folder} is gone`);
const CODES = /`(NSE|BSE|NFO|BFO|CDS|BCD|MCX|NCDEX|NCO|NSE_INDEX|BSE_INDEX|MCX_INDEX|GLOBAL_INDEX|CRYPTO)`/g;

for (const folder of folders) {
  const plugin = JSON.parse(await read("server", `broker/${folder}/plugin.json`)) as Plugin;
  const about = BROKER_PAGES[folder]!;
  const text = await read("docs", about.page);
  const url = docsUrl(about.page);
  if (!url) throw new Error(`no web address for ${about.page}`);
  const quotes = [...(about.notes ?? []).map((n) => n.quote), ...(about.login?.quote ? [about.login.quote] : [])];
  await prove(quotes.map((quote): Proof => ({ source: "docs", file: about.page, quote })));
  if (about.login?.code) await proveCode([{ file: "utils/broker_setup_guide.py", quote: about.login.code }]);

  const redirect = text.includes(REDIRECT_LINE);
  if (redirect === Boolean(about.login)) throw new Error(`${about.page}: the login changed; check ${folder} in markets/brokers.ts`);
  const name = /Choose \*\*(.+?)\*\* in the \*\*Broker\*\* list/.exec(text)?.[1];
  const keys = /^\d\. Enter (\*\*.+)\.$/m.exec(text)?.[1]?.replaceAll("**", "");
  if (!name || !keys) throw new Error(`${about.page}: no longer says which keys to save`);

  // What the page lists, against what the plugin declares.
  const listed = sections(text).find((s) => /Supported Exchanges/i.test(s.title));
  const onPage = new Set([...(listed?.body ?? "").replaceAll("\\_", "_").matchAll(CODES)].map((m) => m[1]!));
  const crypto = plugin.broker_type === "crypto";
  if (!listed && !crypto) differences.push(`${about.page} has no section "Supported Exchanges"`);
  if (listed) {
    const extra = [...onPage].filter((e) => !plugin.supported_exchanges.includes(e));
    const missing = plugin.supported_exchanges.filter((e) => !onPage.has(e));
    if (extra.length) differences.push(`${about.page} lists ${extra.join(", ")}, broker/${folder}/plugin.json does not`);
    if (missing.length) differences.push(`${about.page} leaves out ${missing.join(", ")}, broker/${folder}/plugin.json has it`);
  }

  brokers.push({
    code: folder,
    name,
    ...(about.also && { also: about.also }),
    market: crypto ? "crypto" : "india",
    exchanges: plugin.supported_exchanges,
    leverage_setting: plugin.leverage_config,
    login: redirect ? "The button in OpenAlgo opens the broker's own login page. The Redirect URL that OpenAlgo shows must be entered in the broker's app exactly as it appears." : about.login!.text,
    keys_to_save: keys,
    notes: (about.notes ?? []).map((n) => n.text),
    page: url,
  });
}
await prove(GENERAL.map(({ page, quote }): Proof => ({ source: "docs", file: page, quote })));
if (differences.length) console.log(`brokers: ${differences.length} differences between docs pages and plugin.json (plugin.json is used)\n  ${differences.join("\n  ")}`);
await writeFolder("brokers", new Map([["index.json", { brokers, general: GENERAL.map(({ text, page, market }) => ({ fact: text, page: docsUrl(page), ...(market && { market }) })) }]]));
